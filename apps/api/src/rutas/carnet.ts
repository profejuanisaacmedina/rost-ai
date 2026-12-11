// Carné digital del empleado (con QR) y evaluaciones de atención.
// El QR lleva a una página PÚBLICA con los datos generales del empleado (nunca salud) donde
// cualquier persona atendida puede calificar la atención.
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, filtroAlcance, puede, requiereModulo, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { comoSistema, conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { almacen } from '../lib/almacen.js';
import { descifrarTexto, sha256, tokenAleatorio } from '../lib/cifrado.js';
import { cuerpo, error, textoOpc } from '../lib/http.js';
import { ipDe } from '../lib/auth.js';
import { URL_APP } from '../lib/correo.js';

export const carnet = new Hono<Vars>();
export const publico = new Hono();

async function tokenDe(tx: Tx, empleadoId: string): Promise<string> {
  const e = await una<{ carnet_token: string | null }>(tx, 'select carnet_token from empleados where id = $1', [empleadoId]);
  if (e?.carnet_token) return e.carnet_token;
  const t = tokenAleatorio(12);
  await tx.query('update empleados set carnet_token = $2 where id = $1', [empleadoId, t]);
  return t;
}

async function resumenEvaluaciones(tx: Tx, empleadoId: string) {
  return una<{ total: number; promedio: number | null }>(tx, `select count(*)::int as total, round(avg(puntuacion)::numeric, 1)::float as promedio
    from evaluaciones_atencion where empleado_id = $1`, [empleadoId]);
}

// ------------------------------------------------------------------ Mi carné (empleado)
carnet.get('/mio', requiereSesion, requiereModulo('carnet'), async (c) => {
  const u = c.get('usuario');
  if (!u.empleado_id) throw error(400, 'Tu cuenta no está vinculada a un empleado.');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const e = await una<Record<string, unknown>>(tx, `
      select e.id, e.nombres, e.apellidos, e.cedula, e.codigo, e.cargo, e.fecha_ingreso, e.foto is not null as tiene_foto,
             d.nombre as dependencia, un.nombre as unidad, emp.nombre as empresa, emp.logo is not null as tiene_logo
        from empleados e join empresas emp on emp.id = e.empresa_id
        left join dependencias d on d.id = e.dependencia_id left join unidades un on un.id = e.unidad_id where e.id = $1`, [u.empleado_id]);
    const salud = await una<{ datos: Buffer }>(tx, 'select datos from empleado_salud where empleado_id = $1', [u.empleado_id]);
    const s = salud ? JSON.parse(descifrarTexto(salud.datos)) : {};
    const token = await tokenDe(tx, u.empleado_id!);
    return { ...e, tipo_sangre: s.tipo_sangre ?? null, alergias: s.alergias ?? null, url_publica: `${URL_APP}/e/${token}`,
      evaluaciones: await resumenEvaluaciones(tx, u.empleado_id!) };
  }));
});

/** RRHH genera un QR nuevo (el anterior deja de funcionar, p. ej. si se perdió el carné). */
carnet.post('/:empleadoId/regenerar', requiereSesion, requiereModulo('carnet'), requierePermiso('empleados.gestionar'), async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query('update empleados set carnet_token = $2 where id = $1', [c.req.param('empleadoId'), tokenAleatorio(12)]);
    if (!r.rowCount) throw error(404, 'Empleado no encontrado.');
    await auditar(tx, c, u, 'regenerar_qr', 'empleado', c.req.param('empleadoId'));
  });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Evaluaciones (RRHH, supervisores y el propio empleado)
carnet.get('/evaluaciones/:empleadoId', requiereSesion, requiereModulo('carnet'), async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('empleadoId');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    if (u.empleado_id !== id) {
      if (!puede(u, 'evaluaciones.ver')) throw error(403, 'No tienes permiso.');
      const p: unknown[] = [id];
      if (!(await una(tx, `select 1 from empleados e where e.id = $1 ${filtroAlcance(u, p)}`, p))) throw error(404, 'Empleado no encontrado.');
    }
    const resumen = await resumenEvaluaciones(tx, id);
    const distribucion = await varias<{ puntuacion: number; n: number }>(tx,
      'select puntuacion, count(*)::int as n from evaluaciones_atencion where empleado_id = $1 group by 1', [id]);
    const lista = await varias(tx, `select id, puntuacion, comentario, nombre, contacto, fecha from evaluaciones_atencion
      where empleado_id = $1 order by fecha desc limit 200`, [id]);
    return { ...resumen, distribucion: [1, 2, 3, 4, 5].map((p) => ({ puntuacion: p, n: distribucion.find((x) => x.puntuacion === p)?.n ?? 0 })), lista };
  }));
});

// ================================================================== Página pública del QR (sin sesión)
async function porToken(token: string) {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(token)) return null;
  return comoSistema((tx) => una<{ id: string; empresa_id: string }>(tx, `select e.id, e.empresa_id from empleados e join empresas emp on emp.id = e.empresa_id
    where e.carnet_token = $1 and e.estado <> 'inactivo' and emp.activo and 'carnet' = any(emp.modulos)`, [token]));
}

publico.get('/carnet/:token', async (c) => {
  const e = await porToken(c.req.param('token'));
  if (!e) return c.json({ error: 'Este código QR no es válido o ya no está activo.' }, 404);
  const datos = await conEmpresa(e.empresa_id, (tx) => una(tx, `
    select e.nombres, e.apellidos, e.codigo, e.cargo, e.foto is not null as tiene_foto, d.nombre as dependencia, un.nombre as unidad,
           emp.nombre as empresa, emp.logo is not null as tiene_logo
      from empleados e join empresas emp on emp.id = e.empresa_id
      left join dependencias d on d.id = e.dependencia_id left join unidades un on un.id = e.unidad_id where e.id = $1`, [e.id]));
  return c.json(datos);
});

async function archivoPublico(c: Context, clave: string | null | undefined, tipo = 'image/jpeg') {
  const datos = clave ? await almacen.leer(clave) : null;
  if (!datos) return c.json({ error: 'No disponible' }, 404);
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': tipo, 'Cache-Control': 'public, max-age=300' });
}

publico.get('/carnet/:token/foto', async (c) => {
  const e = await porToken(c.req.param('token'));
  if (!e) return c.json({ error: 'No disponible' }, 404);
  const f = await conEmpresa(e.empresa_id, (tx) => una<{ foto: string | null }>(tx, 'select foto from empleados where id = $1', [e.id]));
  return archivoPublico(c, f?.foto, f?.foto?.includes('.png') ? 'image/png' : 'image/jpeg');
});

publico.get('/carnet/:token/logo', async (c) => {
  const e = await porToken(c.req.param('token'));
  if (!e) return c.json({ error: 'No disponible' }, 404);
  const f = await comoSistema((tx) => una<{ logo: string | null; logo_tipo: string | null }>(tx, 'select logo, logo_tipo from empresas where id = $1', [e.empresa_id]));
  return archivoPublico(c, f?.logo, f?.logo_tipo ?? 'image/png');
});

publico.post('/carnet/:token/evaluar', async (c) => {
  const e = await porToken(c.req.param('token'));
  if (!e) return c.json({ error: 'Este código QR no es válido o ya no está activo.' }, 404);
  let datos: unknown;
  try { datos = await c.req.json(); } catch { return c.json({ error: 'Solicitud inválida.' }, 400); }
  const r = z.object({
    puntuacion: z.number().int().min(1).max(5),
    comentario: textoOpc(1000), nombre: textoOpc(120), contacto: textoOpc(120),
  }).safeParse(datos);
  if (!r.success) return c.json({ error: 'Elige una calificación de 1 a 5 estrellas.' }, 400);
  const ip = sha256(`${ipDe(c)}|rostai`);
  // Límite anti-abuso: 3 evaluaciones por hora al mismo empleado y 20 en total desde la misma conexión
  const lim = await conEmpresa(e.empresa_id, (tx) => una<{ mismo: number; total: number }>(tx, `select
      count(*) filter (where empleado_id = $1)::int as mismo, count(*)::int as total
    from evaluaciones_atencion where ip_hash = $2 and fecha > now() - interval '1 hour'`, [e.id, ip]));
  if ((lim?.mismo ?? 0) >= 3 || (lim?.total ?? 0) >= 20) return c.json({ error: 'Ya enviaste varias evaluaciones. Intenta más tarde.' }, 429);
  await conEmpresa(e.empresa_id, (tx) => tx.query(`insert into evaluaciones_atencion (empresa_id, empleado_id, puntuacion, comentario, nombre, contacto, ip_hash)
    values ($1, $2, $3, $4, $5, $6, $7)`, [e.empresa_id, e.id, r.data.puntuacion, r.data.comentario, r.data.nombre, r.data.contacto, ip]));
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Verificación pública de documentos firmados (QR)
publico.get('/firma/:codigo', async (c) => {
  const codigo = c.req.param('codigo').toUpperCase();
  if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(codigo)) return c.json({ error: 'El código de verificación no es válido.' }, 404);
  const f = await comoSistema((tx) => una(tx, `
    select f.codigo, f.tipo, f.titulo, f.firmante_nombre, f.firmante_cargo, f.firmado, f.huella, f.anulado, f.motivo_anulacion,
           em.nombre as empresa, nullif(trim(coalesce(e.nombres, '') || ' ' || coalesce(e.apellidos, '')), '') as titular
      from firmas_documento f join empresas em on em.id = f.empresa_id left join empleados e on e.id = f.empleado_id
     where f.codigo = $1`, [codigo]));
  if (!f) return c.json({ error: 'No existe ningún documento firmado con este código.' }, 404);
  return c.json(f);
});
