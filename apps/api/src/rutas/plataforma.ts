// Superadministrador de la plataforma: empresas (clientes) y API keys de IA.
import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, claveTemporal, hashClave, MODULOS, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { almacen, decodificarImagen } from '../lib/almacen.js';
import { comoSistema, una, varias } from '../lib/db.js';
import { cifrar, descifrarTexto } from '../lib/cifrado.js';
import { cuerpo, error, texto, textoOpc } from '../lib/http.js';
import { ErrorIA, llamarProveedor, marcarProveedor, type Proveedor } from '../lib/ia.js';
import { inicializarEmpresa } from '../lib/feriados.js';
import { correoClaveTemporal, enviarCorreo } from '../lib/correo.js';

export const plataforma = new Hono<Vars>();
plataforma.use('*', requiereSesion, requierePermiso('plataforma'));

// ================================================================== Empresas
plataforma.get('/empresas', async (c) => c.json(await comoSistema((tx) => varias(tx, `
  select emp.id, emp.codigo, emp.nombre, emp.razon_social, emp.ruc, emp.dv, emp.sector, emp.tipo_estatal, emp.activo, emp.creado, emp.zona_horaria, emp.modulos,
         emp.logo is not null as tiene_logo,
         (select count(*) from empleados e where e.empresa_id = emp.id and e.estado <> 'inactivo')::int as empleados,
         (select count(*) from usuarios u where u.empresa_id = emp.id and u.activo)::int as usuarios,
         (select count(*) from marcaciones m where m.empresa_id = emp.id and m.fecha_hora > now() - interval '30 days')::int as marcaciones_30d
    from empresas emp order by emp.nombre`))));

const empresaEsquema = z.object({
  codigo: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,30}$/, 'El código usa solo letras minúsculas, números y guiones (2 a 30).'),
  nombre: texto(150).min(1, 'El nombre es obligatorio'),
  razon_social: textoOpc(200), ruc: textoOpc(40), dv: textoOpc(4),
  sector: z.enum(['privado', 'publico']),
  // Estatal: centralizada (paga con el archivo de Caja de Ahorros) o descentralizada (la Contraloría paga o refrenda)
  tipo_estatal: z.enum(['centralizada', 'descentralizada']).nullish().transform((v) => v ?? null),
  zona_horaria: z.string().max(60).default('America/Panama'),
  activo: z.boolean().default(true),
  modulos: z.array(z.enum(MODULOS)).default([...MODULOS]),
});

plataforma.post('/empresas', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, empresaEsquema.extend({
    admin_email: z.string().trim().toLowerCase().email('Correo del administrador inválido'),
    admin_nombre: texto(150).min(1, 'Nombre del administrador obligatorio'),
    enviar_correo: z.boolean().default(false),
  }));
  const clave = claveTemporal();
  const id = await comoSistema(async (tx) => {
    if (await una(tx, 'select 1 from empresas where codigo = $1', [d.codigo])) throw error(409, 'Ese código de empresa ya existe.');
    if (await una(tx, 'select 1 from usuarios where email = $1', [d.admin_email])) throw error(409, 'Ese correo ya está en uso.');
    const e = await una<{ id: string }>(tx, `insert into empresas (codigo, nombre, razon_social, ruc, dv, sector, tipo_estatal, zona_horaria, activo, modulos)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [d.codigo, d.nombre, d.razon_social, d.ruc, d.dv, d.sector, d.sector === 'publico' ? d.tipo_estatal ?? 'centralizada' : null, d.zona_horaria, d.activo, d.modulos]);
    await inicializarEmpresa(tx, e!.id);
    await tx.query(`insert into usuarios (empresa_id, email, nombre, hash, rol, debe_cambiar) values ($1, $2, $3, $4, 'admin', true)`,
      [e!.id, d.admin_email, d.admin_nombre, await hashClave(clave)]);
    await auditar(tx, c, u, 'crear', 'empresa', e!.id, { codigo: d.codigo });
    return e!.id;
  });
  const correo = d.enviar_correo ? await enviarCorreo(correoClaveTemporal(d.admin_email, d.admin_nombre, d.nombre, clave)).then(() => 'enviado', (e) => (e as Error).message) : null;
  return c.json({ id, admin_email: d.admin_email, clave_temporal: clave, correo });
});

plataforma.put('/empresas/:id', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, empresaEsquema);
  await comoSistema(async (tx) => {
    const otra = await una<{ id: string }>(tx, 'select id from empresas where codigo = $1', [d.codigo]);
    if (otra && otra.id !== c.req.param('id')) throw error(409, 'Ese código de empresa ya existe.');
    const r = await tx.query('update empresas set codigo = $2, nombre = $3, razon_social = $4, ruc = $5, dv = $6, sector = $7, zona_horaria = $8, activo = $9, modulos = $10, tipo_estatal = $11 where id = $1',
      [c.req.param('id'), d.codigo, d.nombre, d.razon_social, d.ruc, d.dv, d.sector, d.zona_horaria, d.activo, d.modulos,
        d.sector === 'publico' ? d.tipo_estatal ?? 'centralizada' : null]);
    if (!r.rowCount) throw error(404, 'Empresa no encontrada.');
    if (!d.activo) await tx.query('delete from sesiones s using usuarios us where us.id = s.usuario_id and us.empresa_id = $1', [c.req.param('id')]);
    await auditar(tx, c, u, 'editar', 'empresa', c.req.param('id'), { codigo: d.codigo, activo: d.activo });
  });
  return c.json({ ok: true });
});

// ================================================================== IA: proveedores y llaves
const PROVEEDORES = ['gemini', 'anthropic', 'openai', 'openai_compatible'] as const;

plataforma.get('/ia', async (c) => c.json(await comoSistema((tx) => varias(tx, `
  select p.id, p.etiqueta, p.proveedor, p.modelo, p.base_url, p.llave_pista, p.prioridad, p.activo, p.tope_tokens_mes,
         p.precio_entrada, p.precio_salida, p.estado, p.ultimo_error, p.pausado_hasta, p.ultimo_uso, p.creado,
         coalesce(sum(u.tokens_entrada) filter (where u.fecha >= date_trunc('month', now())), 0)::bigint as entrada_mes,
         coalesce(sum(u.tokens_salida) filter (where u.fecha >= date_trunc('month', now())), 0)::bigint as salida_mes,
         count(u.id) filter (where u.fecha >= date_trunc('month', now()))::int as solicitudes_mes
    from ia_proveedores p left join ia_uso u on u.proveedor_id = p.id
   group by p.id order by p.prioridad, p.creado`))));

const iaEsquema = z.object({
  etiqueta: texto(80).min(1, 'Ponle un nombre a la llave'),
  proveedor: z.enum(PROVEEDORES),
  modelo: texto(120).min(1, 'Indica el modelo'),
  base_url: z.string().trim().url('URL base inválida').max(300).nullish().or(z.literal('')).transform((v) => (v ? v : null)),
  llave: z.string().trim().max(500).optional(),     // vacío al editar = se conserva la actual
  prioridad: z.number().int().min(0).max(10000).default(100),
  activo: z.boolean().default(true),
  tope_tokens_mes: z.number().int().positive().nullish().transform((v) => v ?? null),
  precio_entrada: z.number().min(0).nullish().transform((v) => v ?? null),
  precio_salida: z.number().min(0).nullish().transform((v) => v ?? null),
}).refine((d) => d.proveedor !== 'openai_compatible' || !!d.base_url, { message: 'El proveedor compatible necesita la URL base.' });

plataforma.post('/ia', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, iaEsquema);
  if (!d.llave) throw error(400, 'Pega la API key.');
  const id = await comoSistema(async (tx) => {
    const r = await una<{ id: string }>(tx, `insert into ia_proveedores (etiqueta, proveedor, modelo, base_url, llave_cifrada, llave_pista, prioridad,
      activo, tope_tokens_mes, precio_entrada, precio_salida) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
      [d.etiqueta, d.proveedor, d.modelo, d.base_url, cifrar(d.llave!), d.llave!.slice(-4), d.prioridad, d.activo, d.tope_tokens_mes,
        d.precio_entrada, d.precio_salida]);
    await auditar(tx, c, u, 'crear', 'ia_proveedor', r!.id, { etiqueta: d.etiqueta, proveedor: d.proveedor, modelo: d.modelo });
    return r!.id;
  });
  return c.json({ id });
});

plataforma.put('/ia/:id', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, iaEsquema);
  await comoSistema(async (tx) => {
    const r = await tx.query(`update ia_proveedores set etiqueta = $2, proveedor = $3, modelo = $4, base_url = $5, prioridad = $6, activo = $7,
      tope_tokens_mes = $8, precio_entrada = $9, precio_salida = $10,
      llave_cifrada = coalesce($11, llave_cifrada), llave_pista = coalesce($12, llave_pista),
      estado = case when $11::bytea is null then estado else 'sin_probar' end,
      pausado_hasta = case when $11::bytea is null then pausado_hasta end where id = $1`,
      [c.req.param('id'), d.etiqueta, d.proveedor, d.modelo, d.base_url, d.prioridad, d.activo, d.tope_tokens_mes, d.precio_entrada, d.precio_salida,
        d.llave ? cifrar(d.llave) : null, d.llave ? d.llave.slice(-4) : null]);
    if (!r.rowCount) throw error(404, 'Llave no encontrada.');
    await auditar(tx, c, u, 'editar', 'ia_proveedor', c.req.param('id'), { etiqueta: d.etiqueta, llave_nueva: !!d.llave });
  });
  return c.json({ ok: true });
});

plataforma.delete('/ia/:id', async (c) => {
  const u = c.get('usuario');
  await comoSistema(async (tx) => {
    await tx.query('delete from ia_proveedores where id = $1', [c.req.param('id')]);
    await auditar(tx, c, u, 'eliminar', 'ia_proveedor', c.req.param('id'));
  });
  return c.json({ ok: true });
});

/** Prueba la llave con una pregunta mínima; si responde, la reactiva. */
plataforma.post('/ia/:id/probar', async (c) => {
  const u = c.get('usuario');
  const p = await comoSistema((tx) => una<{ id: string; proveedor: Proveedor; modelo: string; base_url: string | null; llave_cifrada: Buffer | null }>(tx,
    'select id, proveedor, modelo, base_url, llave_cifrada from ia_proveedores where id = $1', [c.req.param('id')]));
  if (!p?.llave_cifrada) throw error(404, 'Llave no encontrada.');
  const inicio = Date.now();
  try {
    const r = await llamarProveedor(p, descifrarTexto(p.llave_cifrada), {
      sistema: 'Responde solo con la palabra OK.', texto: 'Prueba de conexión de Rost-AI.', maxTokens: 200, plazoMs: 30_000,
    });
    await comoSistema(async (tx) => {
      await marcarProveedor(tx, p.id, 'ok');
      await tx.query("insert into ia_uso (usuario_id, proveedor_id, modelo, tipo, tokens_entrada, tokens_salida) values ($1, $2, $3, 'prueba', $4, $5)",
        [u.id, p.id, r!.modelo, r!.tokensEntrada, r!.tokensSalida]);
    });
    return c.json({ ok: true, modelo: r!.modelo, respuesta: r!.texto.slice(0, 200), ms: Date.now() - inicio });
  } catch (e) {
    const err = e instanceof ErrorIA ? e : new ErrorIA('error', String(e));
    await comoSistema((tx) => marcarProveedor(tx, p.id, err.tipo, err.message));
    return c.json({ ok: false, tipo: err.tipo, mensaje: err.message.slice(0, 400) });
  }
});

// ================================================================== Correo saliente (Resend o Gmail)
plataforma.get('/correo', async (c) => {
  const f = await comoSistema((tx) => una<Record<string, unknown>>(tx,
    'select proveedor, usuario, remitente, activo, clave_cifrada is not null as tiene_clave, actualizado, doble_factor, probado from config_correo where id = 1'));
  return c.json(f ?? null);
});

plataforma.put('/correo', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    proveedor: z.enum(['resend', 'gmail']),
    usuario: textoOpc(200),                  // Gmail: la cuenta
    clave: z.string().max(500).optional(),   // Resend: API key · Gmail: contraseña de aplicación (vacío = conservar)
    remitente: texto(200).min(3, 'Indica el remitente, p. ej. "Rost-AI <no-responder@empresa.com>"'),
    activo: z.boolean(),
  }).refine((x) => x.proveedor !== 'gmail' || (!!x.usuario && x.usuario.includes('@')), { message: 'Indica la cuenta de Gmail.' })
    .refine((x) => x.proveedor !== 'resend' || !x.clave || x.clave.trim().startsWith('re_'), { message: 'La API key de Resend empieza con "re_".' }));
  const apagado = await comoSistema(async (tx) => {
    const antes = await una<{ proveedor: string; usuario: string | null; remitente: string; activo: boolean; doble_factor: boolean }>(tx,
      'select proveedor, usuario, remitente, activo, doble_factor from config_correo where id = 1');
    // Al cambiar de proveedor hay que escribir la clave nueva
    if (!d.clave && (!antes || antes.proveedor !== d.proveedor)) {
      throw error(400, d.proveedor === 'resend' ? 'Escribe la API key de Resend.' : 'Escribe la contraseña de aplicación de Gmail.');
    }
    const [host, puerto] = d.proveedor === 'gmail' ? ['smtp.gmail.com', 465] : ['api.resend.com', 443];
    await tx.query(`insert into config_correo (id, proveedor, host, puerto, seguro, usuario, clave_cifrada, remitente, activo, actualizado)
      values (1, $1, $2, $3, true, $4, $5, $6, $7, now())
      on conflict (id) do update set proveedor = excluded.proveedor, host = excluded.host, puerto = excluded.puerto, seguro = true,
        usuario = excluded.usuario, clave_cifrada = coalesce(excluded.clave_cifrada, config_correo.clave_cifrada), remitente = excluded.remitente,
        activo = excluded.activo, actualizado = now()`,
      [d.proveedor, host, puerto, d.proveedor === 'gmail' ? d.usuario : null, d.clave ? cifrar(d.clave.trim()) : null, d.remitente, d.activo]);
    // Si cambia cómo se envía, hay que volver a probarlo; mientras tanto el doble factor se apaga (nadie queda sin poder entrar)
    const cambio = !antes || !!d.clave || antes.proveedor !== d.proveedor || (antes.usuario ?? null) !== (d.proveedor === 'gmail' ? d.usuario : null)
      || antes.remitente !== d.remitente || !d.activo;
    if (cambio) await tx.query('update config_correo set probado = null, doble_factor = false where id = 1');
    await auditar(tx, c, u, 'editar', 'config_correo', '1', { proveedor: d.proveedor, usuario: d.usuario, doble_factor_apagado: cambio && !!antes?.doble_factor });
    return cambio && !!antes?.doble_factor;
  });
  return c.json({ ok: true, doble_factor_apagado: apagado });
});

plataforma.post('/correo/probar', async (c) => {
  const { para } = await cuerpo(c, z.object({ para: z.string().trim().email('Correo inválido') }));
  try {
    await enviarCorreo({ para, asunto: 'Prueba de correo de Rost-AI', titulo: 'El correo funciona',
      parrafos: ['Este es un mensaje de prueba. Si lo recibiste, Rost-AI ya puede enviar contraseñas, recuperaciones y avisos.'] });
    await comoSistema((tx) => tx.query('update config_correo set probado = now() where id = 1'));
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ ok: false, mensaje: (e as Error).message.slice(0, 400) });
  }
});

// Doble factor de los administradores: solo se enciende si el correo pasó una prueba de envío
plataforma.put('/correo/doble-factor', async (c) => {
  const u = c.get('usuario');
  const { activo } = await cuerpo(c, z.object({ activo: z.boolean() }));
  await comoSistema(async (tx) => {
    const f = await una<{ activo: boolean; probado: string | null }>(tx, 'select activo, probado from config_correo where id = 1');
    if (activo && (!f?.activo || !f.probado)) throw error(400, 'Primero guarda la configuración del correo y envía un correo de prueba con éxito.');
    await tx.query('update config_correo set doble_factor = $1 where id = 1', [activo]);
    await auditar(tx, c, u, 'editar', 'config_correo', '1', { doble_factor: activo });
  });
  return c.json({ ok: true });
});

// ================================================================== Logo de la empresa
plataforma.post('/empresas/:id/logo', async (c) => {
  const u = c.get('usuario');
  const { logo } = await cuerpo(c, z.object({ logo: z.string().max(2_000_000) }));
  const img = decodificarImagen(logo, 1_000_000);
  if (!img) throw error(400, 'El logo debe ser PNG o JPG de hasta 1 MB.');
  await comoSistema(async (tx) => {
    const ant = await una<{ logo: string | null }>(tx, 'select logo from empresas where id = $1', [c.req.param('id')]);
    if (!ant) throw error(404, 'Empresa no encontrada.');
    const clave = await almacen.guardar(`${c.req.param('id')}/marca`, img.datos, img.tipo);
    await tx.query('update empresas set logo = $2, logo_tipo = $3 where id = $1', [c.req.param('id'), clave, img.tipo === 'png' ? 'image/png' : 'image/jpeg']);
    if (ant.logo) await almacen.borrar(ant.logo);
    await auditar(tx, c, u, 'editar', 'empresa', c.req.param('id'), { logo: true });
  });
  return c.json({ ok: true });
});

plataforma.delete('/empresas/:id/logo', async (c) => {
  const u = c.get('usuario');
  await comoSistema(async (tx) => {
    const ant = await una<{ logo: string | null }>(tx, 'select logo from empresas where id = $1', [c.req.param('id')]);
    await tx.query('update empresas set logo = null, logo_tipo = null where id = $1', [c.req.param('id')]);
    if (ant?.logo) await almacen.borrar(ant.logo);
    await auditar(tx, c, u, 'editar', 'empresa', c.req.param('id'), { logo: false });
  });
  return c.json({ ok: true });
});

plataforma.get('/empresas/:id/logo', async (c) => {
  const f = await comoSistema((tx) => una<{ logo: string | null; logo_tipo: string | null }>(tx, 'select logo, logo_tipo from empresas where id = $1', [c.req.param('id')]));
  const datos = f?.logo ? await almacen.leer(f.logo) : null;
  if (!datos) throw error(404, 'Sin logo.');
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': f!.logo_tipo ?? 'image/png', 'Cache-Control': 'private, max-age=60' });
});

// ================================================================== Usuarios de la plataforma (superusuarios)
plataforma.get('/usuarios', async (c) => c.json(await comoSistema((tx) => varias(tx, `
  select id, email, nombre, activo, debe_cambiar, ultimo_acceso, bloqueado_hasta > now() as bloqueado, creado
    from usuarios where rol = 'superadmin' order by activo desc, nombre`))));

const superEsquema = z.object({
  email: z.string().trim().toLowerCase().email('Correo inválido').max(150),
  nombre: texto(150).min(1, 'El nombre es obligatorio'),
  activo: z.boolean().default(true),
  enviar_correo: z.boolean().default(false),
});

plataforma.post('/usuarios', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, superEsquema);
  const clave = claveTemporal();
  const id = await comoSistema(async (tx) => {
    if (await una(tx, 'select 1 from usuarios where email = $1', [d.email])) throw error(409, 'Ese correo ya está en uso.');
    const r = await una<{ id: string }>(tx, "insert into usuarios (email, nombre, hash, rol, activo, debe_cambiar) values ($1, $2, $3, 'superadmin', $4, true) returning id",
      [d.email, d.nombre, await hashClave(clave), d.activo]);
    await auditar(tx, c, u, 'crear', 'superusuario', r!.id, { email: d.email });
    return r!.id;
  });
  const correo = d.enviar_correo ? await enviarCorreo(correoClaveTemporal(d.email, d.nombre, 'La plataforma Rost-AI', clave)).then(() => 'enviado', (e) => (e as Error).message) : null;
  return c.json({ id, clave_temporal: clave, correo });
});

plataforma.put('/usuarios/:id', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, superEsquema);
  if (c.req.param('id') === u.id && !d.activo) throw error(400, 'No puedes desactivarte a ti mismo.');
  await comoSistema(async (tx) => {
    const otro = await una<{ id: string }>(tx, 'select id from usuarios where email = $1', [d.email]);
    if (otro && otro.id !== c.req.param('id')) throw error(409, 'Ese correo ya está en uso.');
    const r = await tx.query("update usuarios set email = $2, nombre = $3, activo = $4 where id = $1 and rol = 'superadmin'", [c.req.param('id'), d.email, d.nombre, d.activo]);
    if (!r.rowCount) throw error(404, 'Usuario no encontrado.');
    if (!d.activo) await tx.query('delete from sesiones where usuario_id = $1', [c.req.param('id')]);
    // Siempre debe quedar al menos un superusuario activo
    const n = await una<{ n: number }>(tx, "select count(*)::int as n from usuarios where rol = 'superadmin' and activo");
    if ((n?.n ?? 0) === 0) throw error(400, 'Debe quedar al menos un superusuario activo.');
    await auditar(tx, c, u, 'editar', 'superusuario', c.req.param('id'), { email: d.email, activo: d.activo });
  });
  return c.json({ ok: true });
});

// ================================================================== Usuarios administrativos de cada empresa
plataforma.get('/empresas/:id/usuarios', async (c) => c.json(await comoSistema((tx) => varias(tx, `
  select id, email, nombre, rol, activo, debe_cambiar, ultimo_acceso, bloqueado_hasta > now() as bloqueado
    from usuarios where empresa_id = $1 order by (rol = 'admin') desc, activo desc, nombre`, [c.req.param('id')]))));

plataforma.post('/empresas/:id/usuarios', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, superEsquema.extend({ rol: z.enum(['admin', 'jefe_rrhh', 'rrhh', 'planilla']).default('admin') }));
  const clave = claveTemporal();
  const r = await comoSistema(async (tx) => {
    const emp = await una<{ nombre: string }>(tx, 'select nombre from empresas where id = $1', [c.req.param('id')]);
    if (!emp) throw error(404, 'Empresa no encontrada.');
    if (await una(tx, 'select 1 from usuarios where email = $1', [d.email])) throw error(409, 'Ese correo ya está en uso.');
    const x = await una<{ id: string }>(tx, `insert into usuarios (empresa_id, email, nombre, hash, rol, activo, debe_cambiar) values ($1, $2, $3, $4, $5, $6, true) returning id`,
      [c.req.param('id'), d.email, d.nombre, await hashClave(clave), d.rol, d.activo]);
    await auditar(tx, c, u, 'crear', 'usuario', x!.id, { empresa: c.req.param('id'), email: d.email, rol: d.rol });
    return { id: x!.id, empresa: emp.nombre };
  });
  const correo = d.enviar_correo ? await enviarCorreo(correoClaveTemporal(d.email, d.nombre, r.empresa, clave)).then(() => 'enviado', (e) => (e as Error).message) : null;
  return c.json({ id: r.id, clave_temporal: clave, correo });
});

/** Activar o desactivar y cambiar el rol de un usuario de empresa. */
plataforma.put('/usuarios-empresa/:id', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ activo: z.boolean(), rol: z.enum(['admin', 'jefe_rrhh', 'rrhh', 'planilla', 'supervisor', 'recepcion', 'empleado']) }));
  await comoSistema(async (tx) => {
    const r = await tx.query('update usuarios set activo = $2, rol = $3 where id = $1 and empresa_id is not null', [c.req.param('id'), d.activo, d.rol]);
    if (!r.rowCount) throw error(404, 'Usuario no encontrado.');
    if (!d.activo) await tx.query('delete from sesiones where usuario_id = $1', [c.req.param('id')]);
    await auditar(tx, c, u, 'editar', 'usuario', c.req.param('id'), d);
  });
  return c.json({ ok: true });
});

/** Contraseña temporal nueva para cualquier usuario (superusuario o de empresa); desbloquea la cuenta. */
plataforma.post('/usuarios/:id/restablecer', async (c) => {
  const u = c.get('usuario');
  const { enviar_correo } = await cuerpo(c, z.object({ enviar_correo: z.boolean().default(false) }));
  const clave = claveTemporal();
  const r = await comoSistema(async (tx) => {
    const x = await una<{ email: string; nombre: string; empresa_id: string | null }>(tx, `update usuarios set hash = $2, debe_cambiar = true, intentos_fallidos = 0,
      bloqueado_hasta = null where id = $1 returning email, nombre, empresa_id`, [c.req.param('id'), await hashClave(clave)]);
    if (!x) throw error(404, 'Usuario no encontrado.');
    const emp = x.empresa_id ? await una<{ nombre: string }>(tx, 'select nombre from empresas where id = $1', [x.empresa_id]) : null;
    await tx.query('delete from sesiones where usuario_id = $1', [c.req.param('id')]);
    await auditar(tx, c, u, 'restablecer_clave', 'usuario', c.req.param('id'), { enviar_correo });
    return { ...x, empresa: emp?.nombre ?? 'La plataforma Rost-AI' };
  });
  const correo = enviar_correo ? await enviarCorreo(correoClaveTemporal(r.email, r.nombre, r.empresa, clave)).then(() => 'enviado', (e) => (e as Error).message) : null;
  return c.json({ email: r.email, clave_temporal: clave, correo });
});
