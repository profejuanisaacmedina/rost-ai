import { Hono } from 'hono';
import { z } from 'zod';
import {
  auditar, claveTemporal, empresaDe, filtroAlcance, hashClave, puede, requierePermiso, requiereSesion, type Usuario, type Vars,
} from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { almacen, decodificarImagen } from '../lib/almacen.js';
import { cuerpo, error, fechaOpc, texto, textoOpc, uuidOpc } from '../lib/http.js';
import { coseno, evaluarSecuencia, masParecido, pasosAleatorios, promedio, r2, type Paso } from '../lib/biometria.js';
import { cifrarVector } from '../lib/cifrado.js';
import { config } from '../lib/config.js';
import { capturasEsquema, registrarIntento } from './comun.js';
import { correoClaveTemporal, enviarCorreo } from '../lib/correo.js';

export const empleados = new Hono<Vars>();
empleados.use('*', requiereSesion);

const ve = requierePermiso('empleados.ver');
const gestiona = requierePermiso('empleados.gestionar');

const empleadoEsquema = z.object({
  codigo: textoOpc(40),
  cedula: texto(30).min(1, 'La cédula es obligatoria'),
  nombres: texto(100).min(1, 'Los nombres son obligatorios'),
  apellidos: texto(100).min(1, 'Los apellidos son obligatorios'),
  sexo: z.enum(['F', 'M', 'X']).nullish().transform((v) => v ?? null),
  fecha_nacimiento: fechaOpc,
  correo: z.string().trim().toLowerCase().email('Correo inválido').max(150).nullish().or(z.literal('')).transform((v) => (v ? v : null)),
  telefono: textoOpc(40),
  cargo: textoOpc(120),
  dependencia_id: uuidOpc,
  unidad_id: uuidOpc,
  jornada_id: uuidOpc,
  jefe_id: uuidOpc,
  fecha_ingreso: fechaOpc,
  estado: z.enum(['activo', 'inactivo', 'suspendido', 'licencia']).default('activo'),
  datos: z.record(z.string(), z.unknown()).default({}),
  // Expediente ampliado (R9)
  estado_civil: z.enum(['soltero', 'casado', 'unido', 'divorciado', 'viudo']).nullish().transform((v) => v ?? null),
  nacionalidad: textoOpc(80),
  seguro_social: textoOpc(40),
  res_provincia_id: z.number().int().nullish().transform((v) => v ?? null),
  res_distrito_id: z.number().int().nullish().transform((v) => v ?? null),
  res_corregimiento_id: z.number().int().nullish().transform((v) => v ?? null),
  res_direccion: textoOpc(400),
  lugar_trabajo: textoOpc(200),
  nivel_academico: textoOpc(80),
  profesion: textoOpc(150),
  perfil_profesional: textoOpc(4000),
  discapacidad: z.boolean().default(false),
  vip: z.boolean().default(false), // Empleado VIP: no registra asistencia
  cargo_id: uuidOpc,
  res_pais: z.string().length(2).toUpperCase().nullish().or(z.literal('')).transform((v) => (v ? v : null)),
  // Sector público (planilla MITRADEL / ANTAI)
  posicion: textoOpc(20),
  objeto_gasto: textoOpc(20),
  condicion: textoOpc(40),
});
const COLS = ['codigo', 'cedula', 'nombres', 'apellidos', 'sexo', 'fecha_nacimiento', 'correo', 'telefono', 'cargo', 'dependencia_id',
  'unidad_id', 'jornada_id', 'jefe_id', 'fecha_ingreso', 'estado', 'datos', 'estado_civil', 'nacionalidad', 'seguro_social',
  'res_provincia_id', 'res_distrito_id', 'res_corregimiento_id', 'res_direccion', 'lugar_trabajo', 'nivel_academico', 'profesion',
  'perfil_profesional', 'discapacidad', 'cargo_id', 'res_pais', 'vip', 'posicion', 'objeto_gasto', 'condicion'] as const;

/**
 * Normaliza antes de guardar: el cargo se toma del catálogo (se guarda también su nombre),
 * la ubicación de residencia solo aplica a Panamá y, si no viene código, se genera con la secuencia.
 */
async function preparar(tx: Tx, d: z.infer<typeof empleadoEsquema>, nuevo: boolean) {
  if (d.cargo_id) {
    const c = await una<{ nombre: string }>(tx, "select nombre from catalogo_items where id = $1 and tipo = 'cargo'", [d.cargo_id]);
    if (!c) throw error(400, 'El cargo no existe en el catálogo.');
    d.cargo = c.nombre;
  }
  if (d.res_pais && d.res_pais !== 'PA') Object.assign(d, { res_provincia_id: null, res_distrito_id: null, res_corregimiento_id: null });
  if (nuevo && !d.codigo) d.codigo = await siguienteCodigo(tx);
  return d;
}

/** Siguiente código de empleado según el prefijo y la secuencia de la empresa (salta los ya usados). */
export async function siguienteCodigo(tx: Tx): Promise<string> {
  for (let i = 0; i < 1000; i++) {
    const s = await una<{ prefijo: string; digitos: number; n: number }>(tx, `
      insert into secuencias (empresa_id, nombre) values (app_empresa(), 'empleado') on conflict (empresa_id, nombre) do update set siguiente = secuencias.siguiente
      returning prefijo, digitos, siguiente as n`);
    await tx.query("update secuencias set siguiente = siguiente + 1 where empresa_id = app_empresa() and nombre = 'empleado'");
    const codigo = `${s!.prefijo}${String(s!.n).padStart(s!.digitos, '0')}`;
    if (!(await una(tx, 'select 1 from empleados where codigo = $1', [codigo]))) return codigo;
  }
  throw error(409, 'No se pudo generar un código libre. Revisa la secuencia de códigos.');
}

/** Verifica que el empleado existe y está dentro del alcance del usuario. */
export async function dentroDeAlcance(tx: Tx, u: Usuario, id: string) {
  const params: unknown[] = [id];
  const f = await una(tx, `select 1 from empleados e where e.id = $1 ${filtroAlcance(u, params)}`, params);
  if (!f) throw error(404, 'Empleado no encontrado.');
}

function traducirDuplicado(e: unknown): never {
  const m = (e as { constraint?: string; code?: string });
  if (m.code === '23505') {
    if (m.constraint?.includes('cedula')) throw error(409, 'Ya existe un empleado con esa cédula.');
    if (m.constraint?.includes('codigo')) throw error(409, 'Ya existe un empleado con ese código.');
  }
  throw e;
}

// ------------------------------------------------------------------ Lista y detalle
empleados.get('/', ve, async (c) => {
  const u = c.get('usuario');
  const q = c.req.query();
  const params: unknown[] = [];
  let where = 'where true';
  if (q.buscar) { params.push(`%${q.buscar}%`); where += ` and (e.cedula ilike $${params.length} or e.nombres || ' ' || e.apellidos ilike $${params.length} or e.codigo ilike $${params.length})`; }
  if (q.dependencia) { params.push(q.dependencia); where += ` and e.dependencia_id = $${params.length}`; }
  if (q.unidad) { params.push(q.unidad); where += ` and e.unidad_id = $${params.length}`; }
  if (q.estado) { params.push(q.estado); where += ` and e.estado = $${params.length}`; }
  where += filtroAlcance(u, params);
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `
    select e.id, e.codigo, e.cedula, e.nombres, e.apellidos, coalesce(ci.nombre, e.cargo) as cargo, e.vip, e.estado, e.correo, e.foto is not null as tiene_foto, e.unidad_id, e.dependencia_id,
           d.nombre as dependencia, un.nombre as unidad, j.nombre as jornada,
           r.empleado_id is not null as tiene_rostro, us.id is not null as tiene_acceso
      from empleados e
      left join dependencias d on d.id = e.dependencia_id
      left join unidades un on un.id = e.unidad_id
      left join jornadas j on j.id = e.jornada_id
      left join rostros r on r.empleado_id = e.id
      left join usuarios us on us.empleado_id = e.id
      left join catalogo_items ci on ci.id = e.cargo_id
      ${where} order by e.apellidos, e.nombres limit 2000`, params)));
});

empleados.get('/:id', ve, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    await dentroDeAlcance(tx, u, c.req.param('id'));
    return una(tx, `
      select e.*, e.foto is not null as tiene_foto,
             r.empleado_id is not null as tiene_rostro, r.actualizado as rostro_actualizado, r.calidad as rostro_calidad,
             us.id as usuario_id, us.email as usuario_email, us.rol as usuario_rol, us.activo as usuario_activo,
             jf.nombres || ' ' || jf.apellidos as jefe
        from empleados e
        left join rostros r on r.empleado_id = e.id
        left join usuarios us on us.empleado_id = e.id
        left join empleados jf on jf.id = e.jefe_id
       where e.id = $1`, [c.req.param('id')]);
  }));
});

// ------------------------------------------------------------------ Crear y editar
empleados.post('/', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, empleadoEsquema);
  const id = await conEmpresa(empresaDe(u), async (tx) => {
    await preparar(tx, d, true);
    const r = await una<{ id: string }>(tx, `insert into empleados (empresa_id, ${COLS.join(', ')})
      values ($1, ${COLS.map((_, i) => `$${i + 2}`).join(', ')}) returning id`, [u.empresa_id, ...COLS.map((k) => d[k])]).catch(traducirDuplicado);
    await auditar(tx, c, u, 'crear', 'empleado', r!.id, { cedula: d.cedula });
    return r!.id;
  });
  return c.json({ id });
});

empleados.put('/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, empleadoEsquema);
  const id = c.req.param('id');
  if (d.jefe_id === id) throw error(400, 'Un empleado no puede ser su propio jefe.');
  await conEmpresa(empresaDe(u), async (tx) => {
    await dentroDeAlcance(tx, u, id);
    await preparar(tx, d, false);
    await tx.query(`update empleados set ${COLS.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`,
      [id, ...COLS.map((k) => d[k])]).catch(traducirDuplicado);
    // Un empleado inactivo no puede entrar ni marcar
    if (d.estado === 'inactivo') await tx.query('update usuarios set activo = false where empleado_id = $1', [id]);
    await auditar(tx, c, u, 'editar', 'empleado', id, { cedula: d.cedula, estado: d.estado });
  });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Foto del expediente
empleados.post('/:id/foto', gestiona, async (c) => {
  const u = c.get('usuario');
  const { foto } = await cuerpo(c, z.object({ foto: z.string() }));
  const img = decodificarImagen(foto, 3_000_000);
  if (!img) throw error(400, 'La foto debe ser JPG o PNG de hasta 3 MB.');
  const emp = empresaDe(u);
  await conEmpresa(emp, async (tx) => {
    await dentroDeAlcance(tx, u, c.req.param('id'));
    const ant = await una<{ foto: string | null }>(tx, 'select foto from empleados where id = $1', [c.req.param('id')]);
    const clave = await almacen.guardar(`${emp}/empleados`, img.datos, img.tipo);
    await tx.query('update empleados set foto = $2 where id = $1', [c.req.param('id'), clave]);
    if (ant?.foto) await almacen.borrar(ant.foto);
    await auditar(tx, c, u, 'editar', 'empleado', c.req.param('id'), { foto: true });
  });
  return c.json({ ok: true });
});

empleados.get('/:id/foto', async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  // El propio empleado puede ver su foto; los demás necesitan permiso y alcance
  if (u.empleado_id !== id && !puede(u, 'empleados.ver')) throw error(403, 'No tienes permiso.');
  const f = await conEmpresa(empresaDe(u), async (tx) => {
    if (u.empleado_id !== id) await dentroDeAlcance(tx, u, id);
    return una<{ foto: string | null }>(tx, 'select foto from empleados where id = $1', [id]);
  });
  const datos = f?.foto ? await almacen.leer(f.foto) : null;
  if (!datos) throw error(404, 'Sin foto.');
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': f!.foto!.includes('.png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, no-store' });
});

// ------------------------------------------------------------------ Acceso al portal
empleados.post('/:id/acceso', requierePermiso('usuarios.gestionar'), async (c) => {
  const u = c.get('usuario');
  const { rol, email, enviar_correo } = await cuerpo(c, z.object({
    enviar_correo: z.boolean().default(false),
    rol: z.enum(['empleado', 'recepcion', 'supervisor', 'planilla', 'rrhh', 'jefe_rrhh', 'admin']).default('empleado'),
    email: z.string().trim().toLowerCase().email('Correo inválido').max(150),
  }));
  const id = c.req.param('id');
  const clave = claveTemporal();
  const datosCorreo = await conEmpresa(empresaDe(u), async (tx) => {
    const e = await una<{ nombre: string; empresa: string }>(tx, `select e.nombres || ' ' || e.apellidos as nombre, emp.nombre as empresa
      from empleados e join empresas emp on emp.id = e.empresa_id where e.id = $1`, [id]);
    if (!e) throw error(404, 'Empleado no encontrado.');
    // usuarios.email es único en toda la plataforma: se valida sin filtro de empresa
    await tx.query("select set_config('app.bypass', 'on', true)");
    const ya = await una<{ id: string; empleado_id: string | null; empresa_id: string | null; rol: string }>(tx,
      'select id, empleado_id, empresa_id, rol from usuarios where email = $1', [email]);
    const actual = await una<{ id: string }>(tx, 'select id from usuarios where empleado_id = $1', [id]);
    if (actual?.id === u.id) throw error(400, 'Esta es tu propia cuenta: cambia tu contraseña en Mi cuenta.');
    // Una cuenta que ya existe (p. ej. un administrador) se vincula al empleado sin cambiar su rol ni su contraseña
    if (ya && !actual && ya.empresa_id === u.empresa_id && !ya.empleado_id) {
      await tx.query('update usuarios set empleado_id = $2 where id = $1', [ya.id, id]);
      await tx.query("select set_config('app.bypass', 'off', true)");
      await auditar(tx, c, u, 'vincular_cuenta', 'empleado', id, { email, rol: ya.rol });
      return { ...e, vinculado: ya.rol };
    }
    if (ya && ya.id !== actual?.id) {
      throw error(409, ya.empleado_id && ya.empresa_id === u.empresa_id ? 'Ese correo ya es la cuenta de otro empleado.' : 'Ese correo ya está en uso por otra cuenta.');
    }
    if (actual) {
      await tx.query('update usuarios set email = $2, rol = $3, hash = $4, debe_cambiar = true, activo = true, intentos_fallidos = 0, bloqueado_hasta = null where id = $1',
        [actual.id, email, rol, await hashClave(clave)]);
      await tx.query('delete from sesiones where usuario_id = $1', [actual.id]);
    } else {
      await tx.query(`insert into usuarios (empresa_id, email, nombre, hash, rol, empleado_id, debe_cambiar) values ($1, $2, $3, $4, $5, $6, true)`,
        [u.empresa_id, email, e.nombre, await hashClave(clave), rol, id]);
    }
    await tx.query("select set_config('app.bypass', 'off', true)");
    await auditar(tx, c, u, actual ? 'restablecer_acceso' : 'crear_acceso', 'empleado', id, { email, rol, enviar_correo });
    return { ...e, vinculado: null as string | null };
  });
  if (datosCorreo.vinculado) return c.json({ email, vinculado: true, rol: datosCorreo.vinculado });
  const correo = enviar_correo
    ? await enviarCorreo(correoClaveTemporal(email, datosCorreo.nombre, datosCorreo.empresa, clave)).then(() => 'enviado', (err) => (err as Error).message)
    : null;
  return c.json({ email, clave_temporal: clave, correo });
});

// ------------------------------------------------------------------ Rostro (registro biométrico)
const PASOS_REGISTRO: Paso[] = ['izquierda', 'derecha'];

empleados.post('/:id/rostro/reto', requierePermiso('rostros.gestionar'), async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    await dentroDeAlcance(tx, u, id);
    return una<{ nonce: string }>(tx, `insert into retos (empresa_id, empleado_id, proposito, pasos, datos, expira)
      values ($1, $2, 'enrolar', $3, $4, now() + interval '3 minutes') returning nonce`,
      [u.empresa_id, id, JSON.stringify(PASOS_REGISTRO), JSON.stringify({ por: u.id })]);
  });
  return c.json({ nonce: r!.nonce, pasos: PASOS_REGISTRO });
});

empleados.post('/:id/rostro', requierePermiso('rostros.gestionar'), async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  const b = await cuerpo(c, z.object({ nonce: z.string().uuid(), capturas: capturasEsquema }));
  const emp = empresaDe(u);
  const res = await conEmpresa(emp, async (tx) => {
    const reto = await una<{ pasos: Paso[]; expira: Date; usado: boolean }>(tx,
      "select pasos, expira, usado from retos where nonce = $1 and empleado_id = $2 and proposito = 'enrolar' for update", [b.nonce, id]);
    if (!reto) throw error(400, 'Sesión de captura no válida. Empieza de nuevo.');
    await tx.query('update retos set usado = true where nonce = $1', [b.nonce]);
    if (reto.usado || reto.expira < new Date()) throw error(400, 'La sesión de captura venció. Empieza de nuevo.');

    const sec = await evaluarSecuencia(b.capturas, reto.pasos);
    if (!sec.ok) {
      await registrarIntento(tx, c, emp, id, 'enrolar', sec.motivo!, sec.detalle);
      return { error: sec.motivo! };
    }
    const plantilla = promedio(sec.frontales!);
    const calidad = Math.min(...sec.frontales!.map((v) => coseno(v, plantilla)));
    if (calidad < Math.max(config.biometria.sesion, 0.5)) {
      return { error: 'Las muestras no son consistentes. Repite la captura con buena luz y sin moverte al mirar de frente.' };
    }
    // Un rostro no puede pertenecer a dos empleados
    const rival = await masParecido(tx, plantilla, id);
    if (rival && rival.sim >= config.biometria.coincidencia) {
      await registrarIntento(tx, c, emp, id, 'enrolar', 'Rostro ya registrado para otro empleado', { otro: `${rival.nombre} (${rival.cedula})`, sim: r2(rival.sim) });
      return { error: `Este rostro ya está registrado como ${rival.nombre} (${rival.cedula}).` };
    }
    await tx.query(`insert into rostros (empleado_id, empresa_id, modelo, plantilla, muestras, calidad) values ($1, $2, $3, $4, $5, $6)
      on conflict (empleado_id) do update set modelo = excluded.modelo, plantilla = excluded.plantilla, muestras = excluded.muestras,
      calidad = excluded.calidad`, [id, emp, sec.modelo, cifrarVector(plantilla), sec.frontales!.length, calidad]);

    // Si el empleado no tiene foto en el expediente, se usa la de frente de este registro
    const sinFoto = await una(tx, 'select 1 from empleados where id = $1 and foto is null', [id]);
    if (sinFoto) {
      const img = Buffer.from(b.capturas.final[0].split(',')[1], 'base64');
      await tx.query('update empleados set foto = $2 where id = $1', [id, await almacen.guardar(`${emp}/empleados`, img, 'jpg')]);
    }
    await auditar(tx, c, u, 'registrar_rostro', 'empleado', id, { muestras: sec.frontales!.length, calidad: r2(calidad) });
    return { ok: true, calidad: r2(calidad) };
  });
  if ('error' in res) throw error(422, res.error!);
  return c.json(res);
});

empleados.delete('/:id/rostro', requierePermiso('rostros.gestionar'), async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    await dentroDeAlcance(tx, u, c.req.param('id'));
    await tx.query('delete from rostros where empleado_id = $1', [c.req.param('id')]);
    await auditar(tx, c, u, 'borrar_rostro', 'empleado', c.req.param('id'));
  });
  return c.json({ ok: true });
});
