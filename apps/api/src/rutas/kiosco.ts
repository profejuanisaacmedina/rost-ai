// Kioscos de marcación: equipos fijos (tableta o PC en la entrada) que SOLO registran asistencia biométrica.
// El equipo se vincula una vez con un código; después envía el token en la cabecera X-Kiosco.
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, ipDe, requiereModulo, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { comoSistema, conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { almacen } from '../lib/almacen.js';
import { sha256, tokenAleatorio } from '../lib/cifrado.js';
import { cuerpo, error, texto, uuidOpc } from '../lib/http.js';
import { evaluarSecuencia, identificar, pasosAleatorios, r2, verificarIdentidad, type Paso } from '../lib/biometria.js';
import { descifrarVector } from '../lib/cifrado.js';
import { ahoraLocal, capturasEsquema, demasiadosIntentos, registrarIntento } from './comun.js';
import { permitidos, TIPOS, type TipoMarcacion } from './portal.js';

export const kiosco = new Hono<Vars>();

// ================================================================== Administración de kioscos
const admin = new Hono<Vars>();
admin.use('*', requiereSesion, requiereModulo('kiosco'), requierePermiso('estructura.gestionar'));

admin.get('/', async (c) => c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, `
  select k.id, k.nombre, k.modo, k.activo, k.ultimo_uso, k.creado, k.dependencia_id, d.nombre as dependencia, k.token_hash is not null as vinculado,
         (select count(*) from marcaciones m where m.dispositivo_id = k.id and m.fecha_hora > now() - interval '30 days')::int as marcaciones_30d
    from dispositivos k left join dependencias d on d.id = k.dependencia_id order by k.activo desc, k.nombre`))));

const kioscoEsquema = z.object({
  nombre: texto(100).min(1, 'Ponle un nombre al kiosco'),
  dependencia_id: uuidOpc,
  modo: z.enum(['rostro', 'cedula_rostro']),
  activo: z.boolean().default(true),
});

/** Código de vinculación: se muestra una sola vez; en la base solo queda su huella. */
const nuevoCodigo = () => tokenAleatorio(18);

admin.post('/', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, kioscoEsquema);
  const codigo = nuevoCodigo();
  const id = await conEmpresa(empresaDe(u), async (tx) => {
    const r = await una<{ id: string }>(tx, `insert into dispositivos (empresa_id, nombre, dependencia_id, modo, activo, token_hash, creado_por)
      values ($1, $2, $3, $4, $5, $6, $7) returning id`, [u.empresa_id, d.nombre, d.dependencia_id, d.modo, d.activo, sha256(codigo), u.id]);
    await auditar(tx, c, u, 'crear', 'kiosco', r!.id, { nombre: d.nombre, modo: d.modo });
    return r!.id;
  });
  return c.json({ id, codigo });
});

admin.put('/:id', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, kioscoEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query('update dispositivos set nombre = $2, dependencia_id = $3, modo = $4, activo = $5 where id = $1',
      [c.req.param('id'), d.nombre, d.dependencia_id, d.modo, d.activo]);
    if (!r.rowCount) throw error(404, 'Kiosco no encontrado.');
    await auditar(tx, c, u, 'editar', 'kiosco', c.req.param('id'), d);
  });
  return c.json({ ok: true });
});

/** Genera un código nuevo (el equipo anterior queda desvinculado). */
admin.post('/:id/codigo', async (c) => {
  const u = c.get('usuario');
  const codigo = nuevoCodigo();
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query('update dispositivos set token_hash = $2 where id = $1', [c.req.param('id'), sha256(codigo)]);
    if (!r.rowCount) throw error(404, 'Kiosco no encontrado.');
    await auditar(tx, c, u, 'regenerar_codigo', 'kiosco', c.req.param('id'));
  });
  return c.json({ codigo });
});


// ================================================================== Uso desde el equipo
interface Kiosco { id: string; empresa_id: string; nombre: string; modo: 'rostro' | 'cedula_rostro'; dependencia_id: string | null }

async function equipo(c: Context): Promise<Kiosco> {
  const token = c.req.header('x-kiosco') || '';
  if (token.length < 20) throw error(401, 'Este equipo no está vinculado como kiosco.');
  const k = await comoSistema((tx) => una<Kiosco>(tx, `select k.id, k.empresa_id, k.nombre, k.modo, k.dependencia_id
    from dispositivos k join empresas e on e.id = k.empresa_id where k.token_hash = $1 and k.activo and e.activo and 'kiosco' = any(e.modulos)`, [sha256(token)]));
  if (!k) throw error(401, 'Kiosco desactivado o código inválido. Pide a RRHH un código nuevo.');
  return k;
}

const nombreTipo = (t: string) => ({ entrada: 'entrada', inicio_almuerzo: 'inicio de almuerzo', fin_almuerzo: 'fin de almuerzo', salida: 'salida' }[t] ?? t);

/** Más de 20 fallos en 5 minutos en un mismo kiosco lo pausa (protege contra pruebas con fotos). */
async function kioscoSaturado(tx: Tx, k: Kiosco) {
  const r = await una<{ n: number }>(tx, "select count(*)::int as n from intentos_marcacion where dispositivo_id = $1 and fecha_hora > now() - interval '5 minutes'", [k.id]);
  return (r?.n ?? 0) >= 20;
}

kiosco.get('/estado', async (c) => {
  const k = await equipo(c);
  return c.json(await conEmpresa(k.empresa_id, async (tx) => {
    const a = await ahoraLocal(tx, k.empresa_id);
    const info = await una<{ empresa: string; dependencia: string | null }>(tx, `select e.nombre as empresa, d.nombre as dependencia
      from empresas e left join dependencias d on d.id = $2 where e.id = $1`, [k.empresa_id, k.dependencia_id]);
    await tx.query('update dispositivos set ultimo_uso = now() where id = $1', [k.id]);
    return { nombre: k.nombre, modo: k.modo, ...info, fecha: a.fecha, hora: a.hora };
  }));
});

kiosco.post('/reto', async (c) => {
  const k = await equipo(c);
  const d = await cuerpo(c, z.object({ tipo: z.enum(TIPOS as [TipoMarcacion, ...TipoMarcacion[]]), cedula: z.string().trim().max(30).optional() }));
  const pasos = pasosAleatorios(2);
  const r = await conEmpresa(k.empresa_id, async (tx) => {
    if (await kioscoSaturado(tx, k)) throw error(429, 'Demasiados intentos fallidos en este kiosco. Espera unos minutos.');
    let empleadoId: string | null = null;
    if (k.modo === 'cedula_rostro') {
      if (!d.cedula) throw error(400, 'Escribe tu cédula.');
      const e = await una<{ id: string; tiene_rostro: boolean }>(tx, `select e.id, exists(select 1 from rostros r where r.empleado_id = e.id) as tiene_rostro
        from empleados e where e.cedula = $1 and e.estado = 'activo'`, [d.cedula]);
      if (!e) throw error(404, 'Cédula no encontrada. Consulta con Recursos Humanos.');
      if (!e.tiene_rostro) throw error(400, 'Tu rostro aún no está registrado. Pide a Recursos Humanos que lo registre.');
      if (await demasiadosIntentos(tx, e.id)) throw error(429, 'Demasiados intentos fallidos. Espera 15 minutos o avisa a tu supervisor.');
      const a = await ahoraLocal(tx, k.empresa_id);
      const ok = await permitidos(tx, e.id, a.fecha);
      if (!ok.includes(d.tipo)) throw error(409, `Ahora te corresponde marcar: ${ok.map(nombreTipo).join(' o ')}.`);
      empleadoId = e.id;
    }
    return una<{ nonce: string }>(tx, `insert into retos (empresa_id, empleado_id, dispositivo_id, proposito, pasos, datos, expira)
      values ($1, $2, $3, 'kiosco', $4, $5, now() + interval '2 minutes') returning nonce`,
      [k.empresa_id, empleadoId, k.id, JSON.stringify(pasos), JSON.stringify({ tipo: d.tipo })]);
  });
  return c.json({ nonce: r!.nonce, pasos });
});

kiosco.post('/marcar', async (c) => {
  const k = await equipo(c);
  const b = await cuerpo(c, z.object({ nonce: z.string().uuid(), capturas: capturasEsquema }));
  const agente = (c.req.header('user-agent') || '').slice(0, 300);
  const res = await conEmpresa(k.empresa_id, async (tx) => {
    const reto = await una<{ empleado_id: string | null; pasos: Paso[]; datos: { tipo: TipoMarcacion }; expira: Date; usado: boolean }>(tx,
      "select empleado_id, pasos, datos, expira, usado from retos where nonce = $1 and dispositivo_id = $2 and proposito = 'kiosco' for update", [b.nonce, k.id]);
    if (!reto) return { error: 'Sesión de marcación no válida. Intenta de nuevo.' };
    await tx.query('update retos set usado = true where nonce = $1', [b.nonce]);
    if (reto.usado || reto.expira < new Date()) return { error: 'Se agotó el tiempo. Intenta de nuevo.' };
    const tipo = reto.datos.tipo;
    const fallo = async (motivo: string, empleadoId: string | null, detalle?: unknown) => {
      await registrarIntento(tx, c, k.empresa_id, empleadoId, 'kiosco', motivo, { ...(detalle as object ?? {}), kiosco: k.nombre }, k.id);
      return { error: motivo };
    };

    // 1) Biometría en el servidor
    const sec = await evaluarSecuencia(b.capturas, reto.pasos);
    if (!sec.ok) return fallo(sec.motivo!, reto.empleado_id, sec.detalle);

    // 2) ¿Quién es? Con cédula: verificación 1:1. Solo rostro: identificación 1:N.
    let empleadoId: string, sim: number;
    if (reto.empleado_id) {
      const rostro = await una<{ plantilla: Buffer }>(tx, 'select plantilla from rostros where empleado_id = $1', [reto.empleado_id]);
      if (!rostro) return fallo('Tu rostro no está registrado.', reto.empleado_id);
      const v = await verificarIdentidad(tx, reto.empleado_id, descifrarVector(rostro.plantilla), sec);
      if (!v.ok) return fallo(v.motivo, reto.empleado_id, v.detalle);
      empleadoId = reto.empleado_id; sim = v.sim;
    } else {
      const v = await identificar(tx, sec);
      if (!v.ok) return fallo(v.motivo, null, v.detalle);
      empleadoId = v.empleado_id; sim = v.sim;
    }

    // 3) Orden de las marcaciones del día
    const ahora = await ahoraLocal(tx, k.empresa_id);
    const ok = await permitidos(tx, empleadoId, ahora.fecha);
    const persona = await una<{ nombres: string; apellidos: string }>(tx, 'select nombres, apellidos from empleados where id = $1', [empleadoId]);
    if (!ok.includes(tipo)) {
      return fallo(`${persona?.nombres}, ahora te corresponde marcar: ${ok.map(nombreTipo).join(' o ')}.`, empleadoId, { pedido: tipo });
    }

    // 4) Registro con foto; la ubicación es la del kiosco (su dependencia)
    const dep = await una<{ lat: number | null; lng: number | null }>(tx, 'select lat, lng from dependencias where id = $1', [k.dependencia_id]);
    const foto = await almacen.guardar(`${k.empresa_id}/marcaciones/${ahora.fecha}`, Buffer.from(b.capturas.final[0].split(',')[1], 'base64'), 'jpg');
    const m = await una<{ id: string; hora: string }>(tx, `insert into marcaciones
      (empresa_id, empleado_id, tipo, fecha, dependencia_id, lat, lng, foto, similitud, metodo, dispositivo_id, ip, agente, observacion)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'rostro', $10, $11, $12, $13)
      returning id, to_char(fecha_hora at time zone $14, 'HH24:MI') as hora`,
      [k.empresa_id, empleadoId, tipo, ahora.fecha, k.dependencia_id, dep?.lat ?? null, dep?.lng ?? null, foto, sim, k.id,
        (ipDe(c) || null), agente, `Kiosco: ${k.nombre}`, ahora.zona]);
    await tx.query('update dispositivos set ultimo_uso = now() where id = $1', [k.id]);
    // Sin usuario (es un equipo), pero dentro de la empresa del kiosco
    await auditar(tx, c, { id: null as unknown as string, empresa_id: k.empresa_id }, 'marcar_kiosco', 'marcacion', m!.id, { kiosco: k.nombre, tipo });
    return { ok: true, tipo, hora: m!.hora, nombre: `${persona?.nombres} ${persona?.apellidos}`, similitud: r2(sim) };
  });
  if ('error' in res) throw error(422, res.error!);
  return c.json(res);
});

// ================================================================== Fondo de los kioscos (foto o video de la empresa)
const TIPOS_FONDO: Record<string, (b: Buffer) => boolean> = {
  'video/mp4': (b) => b.subarray(4, 8).toString() === 'ftyp',
  'video/webm': (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50,
};
const MAX_FONDO = 30 * 1024 * 1024;

/** Se envía el archivo tal cual (no JSON) para admitir videos de hasta 30 MB. */
admin.post('/fondo', async (c) => {
  const u = c.get('usuario');
  const tipo = (c.req.header('content-type') || '').split(';')[0].trim();
  if (!TIPOS_FONDO[tipo]) throw error(400, 'El fondo debe ser un video MP4 o WebM, o una imagen JPG o PNG.');
  const datos = Buffer.from(await c.req.arrayBuffer());
  if (datos.length > MAX_FONDO) throw error(400, 'El archivo pesa más de 30 MB.');
  if (datos.length < 100 || !TIPOS_FONDO[tipo](datos)) throw error(400, 'El archivo no corresponde al tipo indicado.');
  const emp = empresaDe(u);
  await comoSistema(async (tx) => {
    const ant = await una<{ kiosco_fondo: string | null }>(tx, 'select kiosco_fondo from empresas where id = $1', [emp]);
    const clave = await almacen.guardar(`${emp}/kiosco`, datos, tipo.split('/')[1]);
    await tx.query('update empresas set kiosco_fondo = $2, kiosco_fondo_tipo = $3 where id = $1', [emp, clave, tipo]);
    if (ant?.kiosco_fondo) await almacen.borrar(ant.kiosco_fondo);
    await auditar(tx, c, u, 'editar', 'kiosco_fondo', emp, { tipo, bytes: datos.length });
  });
  return c.json({ ok: true });
});

admin.delete('/fondo', async (c) => {
  const u = c.get('usuario');
  const emp = empresaDe(u);
  await comoSistema(async (tx) => {
    const ant = await una<{ kiosco_fondo: string | null }>(tx, 'select kiosco_fondo from empresas where id = $1', [emp]);
    await tx.query('update empresas set kiosco_fondo = null, kiosco_fondo_tipo = null where id = $1', [emp]);
    if (ant?.kiosco_fondo) await almacen.borrar(ant.kiosco_fondo);
    await auditar(tx, c, u, 'editar', 'kiosco_fondo', emp, { quitado: true });
  });
  return c.json({ ok: true });
});

async function enviarFondo(c: Context, empresaId: string) {
  const f = await comoSistema((tx) => una<{ kiosco_fondo: string | null; kiosco_fondo_tipo: string | null }>(tx,
    'select kiosco_fondo, kiosco_fondo_tipo from empresas where id = $1', [empresaId]));
  const datos = f?.kiosco_fondo ? await almacen.leer(f.kiosco_fondo) : null;
  if (!datos) return c.json({ error: 'Sin fondo propio' }, 404);
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': f!.kiosco_fondo_tipo!, 'Cache-Control': 'private, max-age=600' });
}

admin.get('/fondo', async (c) => enviarFondo(c, empresaDe(c.get('usuario'))));
kiosco.get('/fondo', async (c) => enviarFondo(c, (await equipo(c)).empresa_id));
/** Logo de la empresa para el encabezado del kiosco (si no hay, el kiosco usa el de Rost-AI). */
kiosco.get('/logo', async (c) => {
  const k = await equipo(c);
  const f = await comoSistema((tx) => una<{ logo: string | null; logo_tipo: string | null }>(tx, 'select logo, logo_tipo from empresas where id = $1', [k.empresa_id]));
  const datos = f?.logo ? await almacen.leer(f.logo) : null;
  if (!datos) return c.json({ error: 'Sin logo' }, 404);
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': f!.logo_tipo ?? 'image/png', 'Cache-Control': 'private, max-age=300' });
});

// Se monta al final: Hono copia las rutas al montar el grupo
kiosco.route('/dispositivos', admin);
