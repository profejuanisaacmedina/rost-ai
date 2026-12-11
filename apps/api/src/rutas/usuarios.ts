// Usuarios de la empresa, roles y alcances (R17)
import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, claveTemporal, empresaDe, hashClave, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias } from '../lib/db.js';
import { cuerpo, error, texto, uuidOpc } from '../lib/http.js';
import { correoClaveTemporal, enviarCorreo } from '../lib/correo.js';

export const usuarios = new Hono<Vars>();
usuarios.use('*', requiereSesion, requierePermiso('usuarios.gestionar'));

const ROLES = ['admin', 'jefe_rrhh', 'rrhh', 'planilla', 'supervisor', 'recepcion', 'empleado'] as const;

usuarios.get('/', async (c) => {
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, `
    select u.id, u.email, u.nombre, u.rol, u.activo, u.debe_cambiar, u.hash is not null as tiene_clave, u.ultimo_acceso,
           u.bloqueado_hasta > now() as bloqueado, u.empleado_id, e.cedula,
           coalesce((select json_agg(json_build_object('dependencia_id', a.dependencia_id, 'unidad_id', a.unidad_id,
                     'nombre', coalesce(d.nombre, un.nombre)))
                       from usuario_alcances a left join dependencias d on d.id = a.dependencia_id left join unidades un on un.id = a.unidad_id
                      where a.usuario_id = u.id), '[]') as alcance
      from usuarios u left join empleados e on e.id = u.empleado_id
     order by u.activo desc, u.nombre`)));
});

const usuarioEsquema = z.object({
  email: z.string().trim().toLowerCase().email('Correo inválido').max(150),
  nombre: texto(150).min(1, 'El nombre es obligatorio'),
  rol: z.enum(ROLES),
  empleado_id: uuidOpc,
  activo: z.boolean().default(true),
  alcance: z.array(z.object({ dependencia_id: uuidOpc, unidad_id: uuidOpc })).max(100).default([]),
});

async function guardarAlcance(tx: import('pg').PoolClient, empresa: string, usuarioId: string, alcance: { dependencia_id: string | null; unidad_id: string | null }[]) {
  await tx.query('delete from usuario_alcances where usuario_id = $1', [usuarioId]);
  for (const a of alcance) {
    if (!!a.dependencia_id === !!a.unidad_id) continue;
    await tx.query('insert into usuario_alcances (empresa_id, usuario_id, dependencia_id, unidad_id) values ($1, $2, $3, $4)',
      [empresa, usuarioId, a.dependencia_id, a.unidad_id]);
  }
}

usuarios.post('/', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, usuarioEsquema.extend({ enviar_correo: z.boolean().default(false) }));
  const clave = claveTemporal();
  const id = await conEmpresa(empresaDe(u), async (tx) => {
    await tx.query("select set_config('app.bypass', 'on', true)");
    if (await una(tx, 'select 1 from usuarios where email = $1', [d.email])) throw error(409, 'Ese correo ya está en uso.');
    if (d.empleado_id && await una(tx, 'select 1 from usuarios where empleado_id = $1', [d.empleado_id])) throw error(409, 'Ese empleado ya tiene una cuenta.');
    await tx.query("select set_config('app.bypass', 'off', true)");
    const r = await una<{ id: string }>(tx, `insert into usuarios (empresa_id, email, nombre, hash, rol, empleado_id, activo, debe_cambiar)
      values ($1, $2, $3, $4, $5, $6, $7, true) returning id`, [u.empresa_id, d.email, d.nombre, await hashClave(clave), d.rol, d.empleado_id, d.activo]);
    await guardarAlcance(tx, u.empresa_id!, r!.id, d.alcance);
    await auditar(tx, c, u, 'crear', 'usuario', r!.id, { email: d.email, rol: d.rol });
    return r!.id;
  });
  const correo = d.enviar_correo ? await enviarCorreo(correoClaveTemporal(d.email, d.nombre, await nombreEmpresa(u.empresa_id!), clave)).then(() => 'enviado', (e) => (e as Error).message) : null;
  return c.json({ id, clave_temporal: clave, correo });
});

usuarios.put('/:id', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, usuarioEsquema);
  const id = c.req.param('id');
  if (id === u.id && (d.rol !== 'admin' || !d.activo)) throw error(400, 'No puedes quitarte el rol de administrador ni desactivarte.');
  await conEmpresa(empresaDe(u), async (tx) => {
    await tx.query("select set_config('app.bypass', 'on', true)");
    const otro = await una<{ id: string }>(tx, 'select id from usuarios where email = $1', [d.email]);
    if (otro && otro.id !== id) throw error(409, 'Ese correo ya está en uso.');
    await tx.query("select set_config('app.bypass', 'off', true)");
    if (d.empleado_id && await una(tx, 'select 1 from usuarios where empleado_id = $1 and id <> $2', [d.empleado_id, id])) {
      throw error(409, 'Ese empleado ya tiene otra cuenta. Desvincúlala o desactívala primero.');
    }
    const r = await tx.query('update usuarios set email = $2, nombre = $3, rol = $4, empleado_id = $5, activo = $6 where id = $1',
      [id, d.email, d.nombre, d.rol, d.empleado_id, d.activo]);
    if (!r.rowCount) throw error(404, 'Usuario no encontrado.');
    await guardarAlcance(tx, u.empresa_id!, id, d.alcance);
    if (!d.activo) {
      await tx.query("select set_config('app.bypass', 'on', true)");
      await tx.query('delete from sesiones where usuario_id = $1', [id]);
    }
    await auditar(tx, c, u, 'editar', 'usuario', id, { email: d.email, rol: d.rol, activo: d.activo });
  });
  return c.json({ ok: true });
});

usuarios.post('/:id/restablecer', async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  const clave = claveTemporal();
  const { enviar_correo } = await cuerpo(c, z.object({ enviar_correo: z.boolean().default(false) }));
  const dest = await conEmpresa(empresaDe(u), async (tx) => {
    const r = await una<{ email: string; nombre: string }>(tx, `update usuarios set hash = $2, debe_cambiar = true, intentos_fallidos = 0,
      bloqueado_hasta = null where id = $1 returning email, nombre`, [id, await hashClave(clave)]);
    if (!r) throw error(404, 'Usuario no encontrado.');
    await tx.query("select set_config('app.bypass', 'on', true)");
    await tx.query('delete from sesiones where usuario_id = $1', [id]);
    await tx.query("select set_config('app.bypass', 'off', true)");
    await auditar(tx, c, u, 'restablecer_clave', 'usuario', id, { enviar_correo });
    return r;
  });
  const correo = enviar_correo
    ? await enviarCorreo(correoClaveTemporal(dest.email, dest.nombre, await nombreEmpresa(u.empresa_id!), clave)).then(() => 'enviado', (e) => (e as Error).message)
    : null;
  return c.json({ clave_temporal: clave, correo });
});

usuarios.get('/auditoria', requierePermiso('auditoria.ver'), async (c) => {
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, `
    select a.id, a.accion, a.entidad, a.entidad_id, a.detalle, a.ip, a.fecha, us.nombre as usuario
      from auditoria a left join usuarios us on us.id = a.usuario_id
     order by a.fecha desc limit 500`)));
});

async function nombreEmpresa(id: string) {
  return (await conEmpresa(id, (tx) => una<{ nombre: string }>(tx, 'select nombre from empresas where id = $1', [id])))?.nombre ?? 'Tu empresa';
}
