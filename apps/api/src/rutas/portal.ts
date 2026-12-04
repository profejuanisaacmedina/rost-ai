// Portal del empleado: marcar (entrada, inicio y fin de almuerzo, salida) y ver lo propio.
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, ipDe, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { almacen } from '../lib/almacen.js';
import { cuerpo, distanciaM, error, fecha } from '../lib/http.js';
import { evaluarSecuencia, pasosAleatorios, r2, verificarIdentidad, type Paso } from '../lib/biometria.js';
import { descifrarVector } from '../lib/cifrado.js';
import { ahoraLocal, capturasEsquema, demasiadosIntentos, registrarIntento } from './comun.js';

export const portal = new Hono<Vars>();
portal.use('*', requiereSesion, requierePermiso('portal'));

export type TipoMarcacion = 'entrada' | 'inicio_almuerzo' | 'fin_almuerzo' | 'salida';
export const TIPOS: TipoMarcacion[] = ['entrada', 'inicio_almuerzo', 'fin_almuerzo', 'salida'];
const SIGUIENTES: Record<string, TipoMarcacion[]> = {
  ninguna: ['entrada'],
  entrada: ['inicio_almuerzo', 'salida'],
  inicio_almuerzo: ['fin_almuerzo', 'salida'],
  fin_almuerzo: ['salida'],
  salida: ['entrada'], // segundo turno el mismo día
};

function miEmpleado(c: { get: (k: 'usuario') => { empleado_id: string | null } }): string {
  const id = c.get('usuario').empleado_id;
  if (!id) throw error(400, 'Tu cuenta no está vinculada a un empleado. Consulta con Recursos Humanos.');
  return id;
}

/** Marcaciones que corresponden ahora. Si el turno no exige marcar almuerzo, después de la entrada va la salida. */
export async function permitidos(tx: Tx, empleadoId: string, fechaLocal: string): Promise<TipoMarcacion[]> {
  const ult = await una<{ tipo: string }>(tx, 'select tipo from marcaciones where empleado_id = $1 and fecha = $2 order by fecha_hora desc limit 1', [empleadoId, fechaLocal]);
  const j = await una<{ marcar_almuerzo: boolean }>(tx, 'select j.marcar_almuerzo from empleados e join jornadas j on j.id = e.jornada_id where e.id = $1', [empleadoId]);
  const siguientes = SIGUIENTES[ult?.tipo ?? 'ninguna'];
  return j && !j.marcar_almuerzo ? siguientes.filter((t) => t !== 'inicio_almuerzo' && t !== 'fin_almuerzo') : siguientes;
}

/**
 * Registra una marcación ya verificada biométricamente: geocerca de la dependencia asignada (si está activa),
 * orden de las marcaciones del día, foto y registro. La usan el portal y la marcación rápida del inicio de sesión.
 */
export async function guardarMarcacion(tx: Tx, c: Context, o: {
  emp: string; empleadoId: string; tipo: TipoMarcacion; capturas: { final: string[] }; sim: number;
  lat?: number | null; lng?: number | null; precision?: number | null; observacion?: string | null;
}): Promise<{ error: string; detalle?: unknown; contar: boolean } | { id: string; fecha: string; hora: string }> {
  const lat = o.lat ?? null, lng = o.lng ?? null;
  const asignada = await una<{ id: string; nombre: string; geocerca_activa: boolean; lat: number | null; lng: number | null; radio_m: number }>(tx,
    'select d.id, d.nombre, d.geocerca_activa, d.lat, d.lng, d.radio_m from empleados e join dependencias d on d.id = e.dependencia_id where e.id = $1', [o.empleadoId]);
  let dependenciaId = asignada?.id ?? null;
  if (asignada?.geocerca_activa && asignada.lat !== null && asignada.lng !== null) {
    if (lat === null || lng === null) return { error: 'Activa la ubicación del dispositivo para marcar.', contar: true };
    const d = distanciaM(lat, lng, asignada.lat, asignada.lng);
    if (d > asignada.radio_m + Math.min(o.precision ?? 0, 100)) {
      // ¿Está en otra dependencia de la empresa con geocerca? (por ejemplo, en una misión)
      const otras = await varias<{ id: string; lat: number; lng: number; radio_m: number }>(tx,
        'select id, lat, lng, radio_m from dependencias where geocerca_activa and activo and lat is not null and id <> $1', [asignada.id]);
      const otra = otras.find((x) => distanciaM(lat, lng, x.lat, x.lng) <= x.radio_m);
      if (!otra) return { error: `Estás fuera de ${asignada.nombre} (${Math.round(d)} m).`, detalle: { distancia_m: Math.round(d) }, contar: true };
      dependenciaId = otra.id;
    }
  }
  // Orden de las marcaciones del día (por si marcó en otro dispositivo mientras tanto)
  const ahora = await ahoraLocal(tx, o.emp);
  if (!(await permitidos(tx, o.empleadoId, ahora.fecha)).includes(o.tipo)) return { error: 'Esta marcación ya no corresponde. Revisa tus marcaciones de hoy.', contar: false };
  // Foto (la primera de frente al final) y registro
  const foto = await almacen.guardar(`${o.emp}/marcaciones/${ahora.fecha}`, Buffer.from(o.capturas.final[0].split(',')[1], 'base64'), 'jpg');
  const m = await una<{ id: string; hora: string }>(tx, `insert into marcaciones
    (empresa_id, empleado_id, tipo, fecha, dependencia_id, lat, lng, precision_m, foto, similitud, ip, agente, observacion)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
    returning id, to_char(fecha_hora at time zone $14, 'HH24:MI:SS') as hora`,
    [o.emp, o.empleadoId, o.tipo, ahora.fecha, dependenciaId, lat, lng, o.precision ?? null, foto, o.sim,
      (ipDe(c) || null), (c.req.header('user-agent') || '').slice(0, 300), o.observacion ?? null, ahora.zona]);
  return { id: m!.id, fecha: ahora.fecha, hora: m!.hora };
}

portal.get('/estado', async (c) => {
  const u = c.get('usuario');
  const yo = miEmpleado(c);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const ahora = await ahoraLocal(tx, u.empresa_id!);
    const emp = await una(tx, `
      select e.id, e.nombres, e.apellidos, e.cedula, e.cargo, e.vip, e.foto is not null as tiene_foto,
             d.nombre as dependencia, d.geocerca_activa, j.nombre as jornada,
             to_char(j.entrada, 'HH24:MI') as hora_entrada, to_char(j.salida, 'HH24:MI') as hora_salida,
             to_char(j.almuerzo_fin, 'HH24:MI') as hora_almuerzo_fin, j.marcar_almuerzo,
             exists(select 1 from rostros r where r.empleado_id = e.id) as tiene_rostro
        from empleados e left join dependencias d on d.id = e.dependencia_id left join jornadas j on j.id = e.jornada_id
       where e.id = $1`, [yo]);
    const hoy = await varias(tx, `select id, tipo, to_char(fecha_hora at time zone $3, 'HH24:MI') as hora, foto is not null as tiene_foto
      from marcaciones where empleado_id = $1 and fecha = $2 order by fecha_hora`, [yo, ahora.fecha, ahora.zona]);
    return { empleado: emp, fecha: ahora.fecha, hora: ahora.hora.slice(0, 5), hoy, permitidos: await permitidos(tx, yo, ahora.fecha) };
  }));
});

portal.post('/reto', async (c) => {
  const u = c.get('usuario');
  const yo = miEmpleado(c);
  const { tipo } = await cuerpo(c, z.object({ tipo: z.enum(TIPOS as [TipoMarcacion, ...TipoMarcacion[]]) }));
  const pasos = pasosAleatorios(3);
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const tiene = await una(tx, "select 1 from rostros r join empleados e on e.id = r.empleado_id where r.empleado_id = $1 and e.estado = 'activo'", [yo]);
    if (!tiene) throw error(400, 'Tu rostro aún no está registrado. Pide a Recursos Humanos que lo registre.');
    if (await demasiadosIntentos(tx, yo)) throw error(429, 'Demasiados intentos fallidos. Espera 15 minutos o avisa a tu supervisor.');
    const ahora = await ahoraLocal(tx, u.empresa_id!);
    const ok = await permitidos(tx, yo, ahora.fecha);
    if (!ok.includes(tipo)) throw error(409, `Ahora corresponde marcar: ${ok.map((t) => t.replace('_', ' de ')).join(' o ')}.`);
    return una<{ nonce: string }>(tx, `insert into retos (empresa_id, empleado_id, proposito, pasos, datos, expira)
      values ($1, $2, 'marcar', $3, $4, now() + interval '2 minutes') returning nonce`, [u.empresa_id, yo, JSON.stringify(pasos), JSON.stringify({ tipo })]);
  });
  return c.json({ nonce: r!.nonce, pasos });
});

portal.post('/marcar', async (c) => {
  const u = c.get('usuario');
  const yo = miEmpleado(c);
  const b = await cuerpo(c, z.object({
    nonce: z.string().uuid(),
    capturas: capturasEsquema,
    lat: z.number().min(-90).max(90).nullish(),
    lng: z.number().min(-180).max(180).nullish(),
    precision: z.number().min(0).max(100000).nullish(),
  }));
  const emp = empresaDe(u);
  const res = await conEmpresa(emp, async (tx) => {
    const reto = await una<{ pasos: Paso[]; datos: { tipo: TipoMarcacion }; expira: Date; usado: boolean }>(tx,
      "select pasos, datos, expira, usado from retos where nonce = $1 and empleado_id = $2 and proposito = 'marcar' for update", [b.nonce, yo]);
    if (!reto) return { error: 'Sesión de marcación no válida. Intenta de nuevo.' };
    await tx.query('update retos set usado = true where nonce = $1', [b.nonce]);
    if (reto.usado || reto.expira < new Date()) return { error: 'Se agotó el tiempo. Intenta de nuevo.' };
    const tipo = reto.datos.tipo;
    const fallo = async (motivo: string, detalle?: unknown) => {
      await registrarIntento(tx, c, emp, yo, 'marcar', motivo, detalle);
      return { error: motivo };
    };

    // 1) Biometría verificada en el servidor
    const sec = await evaluarSecuencia(b.capturas, reto.pasos);
    if (!sec.ok) return fallo(sec.motivo!, sec.detalle);
    const rostro = await una<{ plantilla: Buffer }>(tx, 'select plantilla from rostros where empleado_id = $1', [yo]);
    if (!rostro) return fallo('Tu rostro no está registrado.');
    const v = await verificarIdentidad(tx, yo, descifrarVector(rostro.plantilla), sec);
    if (!v.ok) return fallo(v.motivo, v.detalle);

    // 2) Geocerca, orden del día, foto y registro
    const m = await guardarMarcacion(tx, c, { emp, empleadoId: yo, tipo, capturas: b.capturas, sim: v.sim, lat: b.lat, lng: b.lng, precision: b.precision });
    if ('error' in m) return m.contar ? fallo(m.error, m.detalle) : { error: m.error };
    await auditar(tx, c, u, 'marcar', 'marcacion', m.id, { tipo });
    return { ok: true, tipo, fecha: m.fecha, hora: m.hora, similitud: r2(v.sim) };
  });
  if ('error' in res) throw error(422, res.error!);
  return c.json(res);
});

portal.get('/marcaciones', async (c) => {
  const u = c.get('usuario');
  const yo = miEmpleado(c);
  const desde = fecha.parse(c.req.query('desde'));
  const hasta = fecha.parse(c.req.query('hasta'));
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const { zona } = await ahoraLocal(tx, u.empresa_id!);
    return varias(tx, `select m.id, m.tipo, m.fecha, to_char(m.fecha_hora at time zone $4, 'HH24:MI') as hora, d.nombre as dependencia, m.metodo
      from marcaciones m left join dependencias d on d.id = m.dependencia_id
      where m.empleado_id = $1 and m.fecha between $2 and $3 order by m.fecha_hora`, [yo, desde, hasta, zona]);
  }));
});

/**
 * Agenda del empleado: marcaciones, días con tardanza o ausencia (según su jornada) y las
 * solicitudes que los cubren. Permite justificar desde la misma agenda (R5).
 */
portal.get('/agenda', async (c) => {
  const u = c.get('usuario');
  const yo = miEmpleado(c);
  const desde = fecha.parse(c.req.query('desde'));
  const hasta = fecha.parse(c.req.query('hasta'));
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const { zona, fecha: hoy } = await ahoraLocal(tx, u.empresa_id!);
    const marcaciones = await varias(tx, `select m.id, m.tipo_efectivo as tipo, m.tipo as tipo_marcado, m.fecha, to_char(m.fecha_hora at time zone $4, 'HH24:MI') as hora, m.metodo
      from marcaciones_v m where m.empleado_id = $1 and m.fecha between $2 and $3 order by m.fecha_hora`, [yo, desde, hasta, zona]);
    const solicitudes = await varias<{ id: string; numero: number; estado: string; fecha_inicio: string; fecha_fin: string; proceso: string; codigo: string }>(tx, `
      select s.id, s.numero, s.estado, s.fecha_inicio, coalesce(s.fecha_fin, s.fecha_inicio) as fecha_fin, p.nombre as proceso, p.codigo
        from solicitudes s join procesos p on p.id = s.proceso_id
       where s.empleado_id = $1 and s.estado in ('pendiente', 'aprobada') and s.fecha_inicio <= $3 and coalesce(s.fecha_fin, s.fecha_inicio) >= $2
       order by s.fecha_inicio`, [yo, desde, hasta]);
    // Días laborables según la jornada, hasta hoy, con la primera entrada de cada día
    const dias = await varias<{ fecha: string; entrada: string | null; hora_jornada: string; tolerancia: number }>(tx, `
      select to_char(g.d, 'YYYY-MM-DD') as fecha,
             (select to_char(min((m.fecha_hora at time zone $4)::time), 'HH24:MI') from marcaciones m
               where m.empleado_id = e.id and m.fecha = g.d::date and m.tipo = 'entrada') as entrada,
             to_char(j.entrada, 'HH24:MI') as hora_jornada, j.tolerancia_min as tolerancia
        from empleados e join jornadas j on j.id = e.jornada_id
        cross join generate_series($2::date, least($3::date, $5::date), interval '1 day') g(d)
       where e.id = $1 and not e.vip and extract(isodow from g.d)::int = any(j.dias) and (e.fecha_ingreso is null or g.d >= e.fecha_ingreso)`,
      [yo, desde, hasta, zona, hoy]);
    const feriados = await varias<{ fecha: string; nombre: string; tipo: string }>(tx,
      'select fecha, nombre, tipo from feriados where fecha between $1 and $2 order by fecha', [desde, hasta]);
    const esFeriado = new Set(feriados.map((f) => f.fecha));
    const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
    const incidencias = [];
    for (const d of dias) {
      if (esFeriado.has(d.fecha)) continue;
      let tipo: 'tardanza' | 'ausencia' | null = null;
      let minutos = 0;
      if (!d.entrada) { if (d.fecha < hoy) tipo = 'ausencia'; }
      else if (min(d.entrada) > min(d.hora_jornada) + d.tolerancia) { tipo = 'tardanza'; minutos = min(d.entrada) - min(d.hora_jornada); }
      if (!tipo) continue;
      const cubre = solicitudes.find((s) => s.fecha_inicio <= d.fecha && s.fecha_fin >= d.fecha);
      incidencias.push({ fecha: d.fecha, tipo, minutos, entrada: d.entrada, solicitud: cubre ? { id: cubre.id, numero: cubre.numero, estado: cubre.estado, proceso: cubre.proceso } : null });
    }
    return { marcaciones, incidencias, solicitudes, feriados };
  }));
});

portal.get('/marcaciones/:id/foto', async (c) => {
  const u = c.get('usuario');
  const yo = miEmpleado(c);
  const f = await conEmpresa(empresaDe(u), (tx) => una<{ foto: string | null }>(tx, 'select foto from marcaciones where id = $1 and empleado_id = $2', [c.req.param('id'), yo]));
  const datos = f?.foto ? await almacen.leer(f.foto) : null;
  if (!datos) throw error(404, 'Sin foto.');
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' });
});
