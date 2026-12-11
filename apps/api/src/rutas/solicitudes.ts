// Solicitudes del empleado y flujos de aprobación (R3, R4, R12).
// Cada proceso define sus pasos: jefe inmediato → director → analista de RRHH. Si un paso no tiene
// a quién asignarse (p. ej., el empleado no tiene jefe), se omite y queda registrado.
// El último paso de RRHH decide el resultado: aplicar (mueve el saldo), descontar (para nómina) o archivar.
import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, filtroAlcance, puede, requiereModulo, requierePermiso, requiereSesion, type Usuario, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { cuerpo, error, fechaOpc, horaOpc, texto, textoOpc } from '../lib/http.js';
import { calcularSaldos, disponible, type ConceptoSaldo } from '../lib/saldos.js';
import { documentoEsquema, guardarDocumento } from './expediente.js';
import { avisar, URL_APP, type Mensaje } from '../lib/correo.js';

export const solicitudes = new Hono<Vars>();
solicitudes.use('*', requiereSesion, requiereModulo('solicitudes'));

type Rol = 'jefe' | 'director' | 'rrhh';
interface Paso { rol: Rol; nombre: string }
interface Proceso {
  id: string; codigo: string; nombre: string; categoria: string; unidad: 'dias' | 'horas' | 'ninguna'; requiere_evidencia: boolean;
  saldo_concepto: ConceptoSaldo | null; saldo_signo: number | null; flujo: Paso[];
  tiempo_min_horas: number; tiempo_max_horas: number; activo: boolean;
  limite_cantidad: number | null; limite_periodo: 'anio' | 'mes' | 'evento' | null;
}
interface Solicitud {
  id: string; numero: number; empleado_id: string; proceso_id: string; estado: string; paso_actual: number; aprobadores: string[];
  cantidad: number | null; fecha_inicio: string | null; fecha_fin: string | null;
}

function miEmpleado(u: Usuario): string {
  if (!u.empleado_id) throw error(400, 'Tu cuenta no está vinculada a un empleado.');
  return u.empleado_id;
}

// ------------------------------------------------------------------ Motor del flujo
/** Usuarios que pueden atender un paso para un empleado (nunca el propio solicitante). */
async function resolverAprobadores(tx: Tx, rol: Rol, procesoId: string, empleadoId: string): Promise<string[]> {
  if (rol === 'jefe' || rol === 'director') {
    const r = await varias<{ id: string }>(tx, `
      select u.id from empleados e
        join empleados j on j.id = e.jefe_id
        ${rol === 'director' ? 'join empleados d on d.id = j.jefe_id join usuarios u on u.empleado_id = d.id' : 'join usuarios u on u.empleado_id = j.id'}
       where e.id = $1 and u.activo and u.empleado_id <> $1`, [empleadoId]);
    return r.map((x) => x.id);
  }
  // RRHH: analistas asignados al proceso; si no hay, RRHH y administradores con alcance sobre el empleado
  const asignados = await varias<{ id: string }>(tx, `
    select u.id from proceso_analistas pa join usuarios u on u.id = pa.usuario_id
     where pa.proceso_id = $1 and u.activo and coalesce(u.empleado_id::text, '') <> $2::text`, [procesoId, empleadoId]);
  if (asignados.length) return asignados.map((x) => x.id);
  const rrhh = await varias<{ id: string; rol: string }>(tx, `
    select u.id, u.rol from usuarios u, empleados e
     where e.id = $1 and u.activo and u.rol in ('rrhh', 'jefe_rrhh', 'admin') and coalesce(u.empleado_id::text, '') <> $1::text
       and (not exists (select 1 from usuario_alcances a where a.usuario_id = u.id)
            or exists (select 1 from usuario_alcances a where a.usuario_id = u.id and (a.dependencia_id = e.dependencia_id or a.unidad_id = e.unidad_id)))`,
    [empleadoId]);
  // Preferir a los analistas de RRHH; luego al jefe de RRHH; los administradores atienden solo si no hay nadie de RRHH
  const analistas = rrhh.filter((x) => x.rol === 'rrhh'), jefes = rrhh.filter((x) => x.rol === 'jefe_rrhh');
  return (analistas.length ? analistas : jefes.length ? jefes : rrhh).map((x) => x.id);
}

/**
 * Avanza la solicitud al primer paso desde `desde` que tenga a quién asignarse.
 * Devuelve false si ya no quedan pasos (la solicitud está lista para cerrarse).
 */
async function avanzar(tx: Tx, s: Solicitud, p: Proceso, desde: number): Promise<boolean> {
  for (let i = desde; i < p.flujo.length; i++) {
    const paso = p.flujo[i];
    const aprobadores = await resolverAprobadores(tx, paso.rol, p.id, s.empleado_id);
    if (aprobadores.length) {
      await tx.query(`update solicitudes set paso_actual = $2, aprobadores = $3, vence = now() + make_interval(hours => $4) where id = $1`,
        [s.id, i, aprobadores, p.tiempo_max_horas]);
      const quien = await una<{ nombre: string }>(tx, "select nombres || ' ' || apellidos as nombre from empleados where id = $1", [s.empleado_id]);
      for (const a of await varias<{ email: string; nombre: string }>(tx, 'select email, nombre from usuarios where id = any($1)', [aprobadores])) {
        encolarAviso(tx, {
          para: a.email, asunto: `Solicitud #${s.numero} por atender: ${p.nombre}`, titulo: `Hola, ${a.nombre}`,
          parrafos: [`${quien?.nombre} envió una solicitud de "${p.nombre}" que te toca atender como ${paso.nombre}.`,
            `Tienes hasta ${p.tiempo_max_horas} horas para atenderla.`],
          boton: { texto: 'Ver solicitudes por atender', url: `${URL_APP}/aprobaciones` },
        });
      }
      return true;
    }
    await evento(tx, s.id, i, paso.nombre, null, 'omitido', paso.rol === 'rrhh' ? 'No hay analista disponible.' : `Sin ${paso.rol === 'jefe' ? 'jefe inmediato' : 'director'} asignado.`);
  }
  return false;
}

async function evento(tx: Tx, solicitudId: string, paso: number | null, pasoNombre: string | null, usuarioId: string | null, accion: string, comentario?: string | null) {
  await tx.query(`insert into solicitud_eventos (empresa_id, solicitud_id, paso, paso_nombre, usuario_id, accion, comentario)
    values (app_empresa(), $1, $2, $3, $4, $5, $6)`, [solicitudId, paso, pasoNombre, usuarioId, accion, comentario ?? null]);
}

/** Cierra la solicitud como aprobada con su resultado; si es "aplicada" y el proceso mueve saldo, lo registra. */
async function cerrarAprobada(tx: Tx, s: Solicitud, p: Proceso, resultado: 'aplicada' | 'descontada' | 'archivada', u: Usuario | null) {
  await tx.query("update solicitudes set estado = 'aprobada', resultado = $2, aprobadores = '{}', vence = null, cerrado = now() where id = $1", [s.id, resultado]);
  if (resultado === 'aplicada' && p.saldo_concepto && s.cantidad) {
    await tx.query(`insert into saldo_movimientos (empresa_id, empleado_id, concepto, cantidad, fecha, origen, solicitud_id, nota, registrado_por)
      values (app_empresa(), $1, $2, $3, coalesce($4::date, current_date), 'solicitud', $5, $6, $7)`,
      [s.empleado_id, p.saldo_concepto, p.saldo_signo! * Number(s.cantidad), s.fecha_inicio, s.id, `${p.nombre} #${s.numero}`, u?.id ?? null]);
  }
  await evento(tx, s.id, null, null, u?.id ?? null, resultado);
  await avisarSolicitante(tx, s, p, `fue aprobada (${{ aplicada: 'aplicada a tu saldo', descontada: 'marcada para descuento', archivada: 'archivada en tu expediente' }[resultado]})`);
}

// ------------------------------------------------------------------ Avisos por correo (se envían al terminar la transacción)
const avisosPendientes = new WeakMap<Tx, Mensaje[]>();
function encolarAviso(tx: Tx, m: Mensaje) {
  avisosPendientes.set(tx, [...(avisosPendientes.get(tx) ?? []), m]);
}
/** Ejecuta `fn` en la transacción y, solo si termina bien, envía los avisos que se encolaron. */
async function conAvisos<T>(empresaId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  let cola: Mensaje[] = [];
  const r = await conEmpresa(empresaId, async (tx) => {
    try { return await fn(tx); } finally { cola = avisosPendientes.get(tx) ?? []; avisosPendientes.delete(tx); }
  });
  for (const m of cola) avisar(m);
  return r;
}
async function avisarSolicitante(tx: Tx, s: Solicitud, p: Proceso, que: string) {
  const d = await una<{ email: string; nombre: string }>(tx, 'select email, nombre from usuarios where empleado_id = $1 and activo', [s.empleado_id]);
  if (!d || d.email.endsWith('.rostai')) return; // cuentas creadas por rostro sin correo real
  encolarAviso(tx, {
    para: d.email, asunto: `Tu solicitud #${s.numero} ${que.split(' (')[0]}`, titulo: `Hola, ${d.nombre}`,
    parrafos: [`Tu solicitud de "${p.nombre}" ${que}.`], boton: { texto: 'Ver mis solicitudes', url: `${URL_APP}/portal/solicitudes` },
  });
}

async function cargarProceso(tx: Tx, id: string) {
  const p = await una<Proceso>(tx, 'select * from procesos where id = $1', [id]);
  if (!p) throw error(404, 'Proceso no encontrado.');
  return p;
}

// ------------------------------------------------------------------ Procesos disponibles para solicitar
solicitudes.get('/procesos', async (c) => {
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, `
    select id, codigo, nombre, categoria, descripcion, unidad, requiere_evidencia, saldo_concepto, saldo_signo, flujo, tiempo_min_horas, tiempo_max_horas,
           limite_cantidad, limite_periodo, remunerado, base_legal
      from procesos where activo order by orden, nombre`)));
});

// ------------------------------------------------------------------ Crear (el empleado, para sí mismo)
solicitudes.post('/', requierePermiso('portal'), async (c) => {
  const u = c.get('usuario');
  const yo = miEmpleado(u);
  const d = await cuerpo(c, z.object({
    proceso_id: z.string().uuid(),
    fecha_inicio: fechaOpc, fecha_fin: fechaOpc, hora_inicio: horaOpc, hora_fin: horaOpc,
    cantidad: z.number().min(0).max(10000).nullish().transform((v) => v ?? null),
    motivo: texto(3000).min(5, 'Describe el motivo de tu solicitud.'),
    evidencias: z.array(documentoEsquema).max(10).default([]),
  }));
  const r = await conAvisos(empresaDe(u), async (tx) => {
    const p = await cargarProceso(tx, d.proceso_id);
    if (!p.activo) throw error(400, 'Este tipo de solicitud no está disponible.');
    if (p.categoria === 'incidencia' && !d.fecha_inicio) throw error(400, 'Indica la fecha.');
    if (d.fecha_inicio && d.fecha_fin && d.fecha_fin < d.fecha_inicio) throw error(400, 'La fecha final no puede ser anterior a la inicial.');
    if (p.unidad !== 'ninguna' && p.saldo_concepto && !(d.cantidad && d.cantidad > 0)) throw error(400, `Indica la cantidad de ${p.unidad === 'dias' ? 'días' : 'horas'}.`);
    if (p.requiere_evidencia && !d.evidencias.length) throw error(400, 'Este tipo de solicitud requiere adjuntar una evidencia.');
    // Límite del tipo de solicitud (parametrizable por la empresa): por evento, por mes o por año
    if (p.limite_cantidad && p.limite_periodo) {
      const unidad = p.unidad === 'horas' ? 'horas' : 'días';
      const pedido = Number(d.cantidad ?? 0);
      const limite = Number(p.limite_cantidad);
      if (p.limite_periodo === 'evento') {
        if (pedido > limite) throw error(400, `Este tipo de solicitud permite hasta ${limite} ${unidad} por evento.`);
      } else {
        const ref = d.fecha_inicio ?? new Date().toISOString().slice(0, 10);
        const usado = await una<{ n: number }>(tx, `select coalesce(sum(cantidad), 0)::float as n from solicitudes
          where empleado_id = $1 and proceso_id = $2 and estado in ('pendiente', 'aprobada')
            and date_trunc($3, coalesce(fecha_inicio, creado::date)) = date_trunc($3, $4::date)`,
          [yo, p.id, p.limite_periodo === 'anio' ? 'year' : 'month', ref]);
        const libre = limite - (usado?.n ?? 0);
        if (pedido > libre) throw error(400, `Superas el límite de ${limite} ${unidad} por ${p.limite_periodo === 'anio' ? 'año' : 'mes'}: te quedan ${Math.max(0, libre)} ${unidad}.`);
      }
    }
    // Vacaciones, permisos y uso de compensatorio no pueden pasar del saldo (incluye lo que ya está pendiente).
    // Las tardanzas sí se pueden justificar sin saldo: RRHH decide si las aplica al saldo o las descuenta.
    if (p.saldo_signo === -1 && p.saldo_concepto !== 'incapacidad' && p.codigo !== 'tardanza' && d.cantidad) {
      const saldos = await calcularSaldos(tx, u.empresa_id!, yo);
      const pend = await una<{ n: number }>(tx, `select coalesce(sum(s.cantidad), 0)::float as n from solicitudes s join procesos pr on pr.id = s.proceso_id
        where s.empleado_id = $1 and s.estado = 'pendiente' and pr.saldo_concepto = $2 and pr.saldo_signo = -1`, [yo, p.saldo_concepto]);
      const libre = disponible(saldos, p.saldo_concepto!) - (pend?.n ?? 0);
      if (d.cantidad > libre) throw error(400, `Saldo insuficiente: tienes ${Math.max(0, Math.round(libre * 100) / 100)} ${p.unidad === 'dias' ? 'días' : 'horas'} disponibles (descontando solicitudes pendientes).`);
    }
    const s = await una<Solicitud>(tx, `insert into solicitudes (empresa_id, empleado_id, proceso_id, fecha_inicio, fecha_fin, hora_inicio, hora_fin, cantidad, motivo, creado_por)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning *`,
      [u.empresa_id, yo, p.id, d.fecha_inicio, d.fecha_fin ?? d.fecha_inicio, d.hora_inicio, d.hora_fin, d.cantidad, d.motivo, u.id]);
    await evento(tx, s!.id, null, null, u.id, 'creada');
    for (const ev of d.evidencias) await guardarDocumento(tx, u, yo, { categoria: 'evidencia', nombre: ev.nombre, archivo: ev.archivo, solicitud_id: s!.id });
    // Sin pasos con responsable: queda aprobada y archivada (registro informativo)
    if (!(await avanzar(tx, s!, p, 0))) await cerrarAprobada(tx, s!, p, 'archivada', null);
    await auditar(tx, c, u, 'crear', 'solicitud', s!.id, { proceso: p.codigo });
    return { id: s!.id, numero: s!.numero };
  });
  return c.json(r);
});

// ------------------------------------------------------------------ Listas
const COLS_LISTA = `s.id, s.numero, s.estado, s.resultado, s.paso_actual, s.fecha_inicio, s.fecha_fin, s.hora_inicio, s.hora_fin, s.cantidad,
  s.motivo, s.creado, s.vence, s.cerrado, p.nombre as proceso, p.codigo as proceso_codigo, p.unidad, p.flujo,
  e.id as empleado_id, e.nombres, e.apellidos, e.cedula, d.nombre as dependencia,
  (s.estado = 'pendiente' and s.vence < now()) as vencida,
  (select count(*) from documentos doc where doc.solicitud_id = s.id)::int as documentos`;
const FROM_LISTA = `from solicitudes s join procesos p on p.id = s.proceso_id join empleados e on e.id = s.empleado_id
  left join dependencias d on d.id = e.dependencia_id`;

solicitudes.get('/mias', requierePermiso('portal'), async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `select ${COLS_LISTA} ${FROM_LISTA} where s.empleado_id = $1 order by s.creado desc limit 300`, [miEmpleado(u)])));
});

/** Pendientes que me tocan atender. */
solicitudes.get('/bandeja', async (c) => {
  const u = c.get('usuario');
  if (!u.empresa_id) return c.json([]);
  return c.json(await conEmpresa(u.empresa_id, (tx) => varias(tx, `select ${COLS_LISTA} ${FROM_LISTA}
    where s.estado = 'pendiente' and $1 = any(s.aprobadores) order by s.vence nulls last, s.creado`, [u.id])));
});

solicitudes.get('/bandeja/cuenta', async (c) => {
  const u = c.get('usuario');
  if (!u.empresa_id) return c.json({ pendientes: 0, vencidas: 0 });
  return c.json(await conEmpresa(u.empresa_id, (tx) => una(tx, `select count(*)::int as pendientes, count(*) filter (where vence < now())::int as vencidas
    from solicitudes where estado = 'pendiente' and $1 = any(aprobadores)`, [u.id])));
});

/** Todas (RRHH / supervisores), dentro del alcance. */
solicitudes.get('/', requierePermiso('solicitudes.ver'), async (c) => {
  const u = c.get('usuario');
  const q = c.req.query();
  const p: unknown[] = [];
  let w = 'where true';
  if (q.estado) { p.push(q.estado); w += ` and s.estado = $${p.length}`; }
  if (q.proceso) { p.push(q.proceso); w += ` and s.proceso_id = $${p.length}`; }
  if (q.empleado) { p.push(q.empleado); w += ` and s.empleado_id = $${p.length}`; }
  if (q.desde) { p.push(q.desde); w += ` and s.creado >= $${p.length}::date`; }
  if (q.hasta) { p.push(q.hasta); w += ` and s.creado < $${p.length}::date + 1`; }
  if (q.vencidas === '1') w += " and s.estado = 'pendiente' and s.vence < now()";
  w += filtroAlcance(u, p);
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `select ${COLS_LISTA} ${FROM_LISTA} ${w} order by s.creado desc limit 1000`, p)));
});

// ------------------------------------------------------------------ Detalle
async function puedeVerSolicitud(tx: Tx, u: Usuario, id: string) {
  const s = await una<Solicitud>(tx, 'select * from solicitudes where id = $1', [id]);
  if (!s) throw error(404, 'Solicitud no encontrada.');
  if (s.empleado_id === u.empleado_id || s.aprobadores.includes(u.id)) return s;
  if (await una(tx, 'select 1 from solicitud_eventos where solicitud_id = $1 and usuario_id = $2', [id, u.id])) return s;
  if (puede(u, 'solicitudes.ver')) {
    const p: unknown[] = [s.empleado_id];
    if (await una(tx, `select 1 from empleados e where e.id = $1 ${filtroAlcance(u, p)}`, p)) return s;
  }
  throw error(404, 'Solicitud no encontrada.');
}

solicitudes.get('/:id', async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const s = await puedeVerSolicitud(tx, u, c.req.param('id'));
    const fila = await una<Record<string, unknown>>(tx, `select ${COLS_LISTA}, p.requiere_evidencia, p.saldo_concepto, p.saldo_signo, p.tiempo_min_horas,
      p.tiempo_max_horas, p.categoria, p.codigo as proceso_codigo, e.cargo, un.nombre as unidad_nombre ${FROM_LISTA} left join unidades un on un.id = e.unidad_id where s.id = $1`, [s.id]);
    const eventos = await varias(tx, `select ev.id, ev.paso, ev.paso_nombre, ev.accion, ev.comentario, ev.fecha, us.nombre as usuario
      from solicitud_eventos ev left join usuarios us on us.id = ev.usuario_id where ev.solicitud_id = $1 order by ev.fecha, ev.id`, [s.id]);
    const documentos = await varias(tx, `select d.id, d.categoria, d.nombre, d.tipo_mime, d.tamano, d.creado, us.nombre as subido_por,
           f.codigo as firma_codigo, f.tipo as firma_tipo, f.firmante_nombre
      from documentos d left join lateral (select codigo, tipo, firmante_nombre from firmas_documento x
        where x.documento_id = d.id and x.anulado is null order by x.firmado desc limit 1) f on true left join usuarios us on us.id = d.subido_por where d.solicitud_id = $1 order by d.creado`, [s.id]);
    const aprobadores = await varias(tx, 'select nombre from usuarios where id = any($1)', [s.aprobadores]);
    const saldos = fila!.saldo_concepto ? await calcularSaldos(tx, u.empresa_id!, s.empleado_id) : null;
    const esVacaciones = fila!.saldo_concepto === 'vacaciones' && fila!.saldo_signo === -1;
    const resolucion = esVacaciones ? await una(tx, `select r.numero, r.fecha, r.documento_id, r.validado, us.nombre as validado_por,
           f.codigo as firma_codigo, f.tipo as firma_tipo, r.estado, r.preparado, pr.nombre as preparado_por
      from resoluciones r left join usuarios us on us.id = r.validado_por left join usuarios pr on pr.id = r.preparado_por
      left join firmas_documento f on f.documento_id = r.documento_id and f.anulado is null where r.solicitud_id = $1`, [s.id]) : null;
    // Nadie emite documentos de su propia solicitud, salvo que no haya en la empresa otra persona que pueda hacerlo
    const propia = s.empleado_id === u.empleado_id;
    const otroPuede = async (roles: string[]) => !!(await una(tx, `select 1 from usuarios where empresa_id = app_empresa() and activo and id <> $1
      and rol = any($2) and empleado_id is distinct from $3 limit 1`, [u.id, roles, s.empleado_id]));
    const vigente = !['rechazada', 'anulada'].includes(String(fila!.estado));
    const puedoResolucion = esVacaciones && puede(u, 'empleados.gestionar') && (!propia || !(await otroPuede(['admin', 'jefe_rrhh', 'rrhh'])));
    const puedoDocumento = fila!.categoria === 'documento' && vigente && puede(u, 'documentos.gestionar') && u.modulos.includes('documentos')
      && (!propia || !(await otroPuede(['admin', 'jefe_rrhh', 'rrhh', 'planilla'])));
    // Quien no la gestiona (el empleado) solo ve la resolución ya emitida: no la que está por firmar
    const resolucionVisible = resolucion && (puedoResolucion || resolucion.documento_id) ? resolucion : null;
    return {
      resolucion: resolucionVisible, puedo_resolucion: puedoResolucion, puedo_firmar: puede(u, 'documentos.firmar'),
      puedo_documento: puedoDocumento, modelo_categoria: fila!.proceso_codigo === 'cert_horario' ? 'horario' : 'certificacion',
      ...fila, eventos, documentos, aprobadores: aprobadores.map((a) => a.nombre),
      puedo_decidir: s.estado === 'pendiente' && s.aprobadores.includes(u.id),
      soy_solicitante: s.empleado_id === u.empleado_id, saldos,
    };
  }));
});

// ------------------------------------------------------------------ Decidir (aprobar / rechazar)
solicitudes.post('/:id/decidir', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    decision: z.enum(['aprobar', 'rechazar']),
    comentario: textoOpc(2000),
    resultado: z.enum(['aplicada', 'descontada', 'archivada']).optional(),
    documento: documentoEsquema.optional(),
  }).refine((x) => x.decision === 'aprobar' || (x.comentario && x.comentario.length >= 3), { message: 'Indica el motivo del rechazo.' }));
  const r = await conAvisos(empresaDe(u), async (tx) => {
    const s = await una<Solicitud>(tx, 'select * from solicitudes where id = $1 for update', [c.req.param('id')]);
    if (!s) throw error(404, 'Solicitud no encontrada.');
    if (s.estado !== 'pendiente' || !s.aprobadores.includes(u.id)) throw error(403, 'Esta solicitud no está pendiente de tu aprobación.');
    const p = await cargarProceso(tx, s.proceso_id);
    const paso = p.flujo[s.paso_actual];
    if (d.documento) {
      await guardarDocumento(tx, u, s.empleado_id, { categoria: 'respuesta', nombre: d.documento.nombre, archivo: d.documento.archivo, solicitud_id: s.id });
      await evento(tx, s.id, s.paso_actual, paso?.nombre ?? null, u.id, 'documento', d.documento.nombre);
    }
    if (d.decision === 'rechazar') {
      await evento(tx, s.id, s.paso_actual, paso?.nombre ?? null, u.id, 'rechazada', d.comentario);
      await tx.query("update solicitudes set estado = 'rechazada', aprobadores = '{}', vence = null, cerrado = now() where id = $1", [s.id]);
      await avisarSolicitante(tx, s, p, `fue rechazada${d.comentario ? `. Motivo: ${d.comentario}` : ''}`);
      await auditar(tx, c, u, 'rechazar', 'solicitud', s.id);
      return { estado: 'rechazada' };
    }
    await evento(tx, s.id, s.paso_actual, paso?.nombre ?? null, u.id, 'aprobada', d.comentario);
    if (await avanzar(tx, s, p, s.paso_actual + 1)) {
      await auditar(tx, c, u, 'aprobar', 'solicitud', s.id, { paso: s.paso_actual });
      return { estado: 'pendiente' };
    }
    // Último paso: el resultado lo decide quien cierra (por defecto aplica si mueve saldo, si no archiva)
    const resultado = d.resultado ?? (p.saldo_concepto ? 'aplicada' : 'archivada');
    if (resultado === 'aplicada' && p.saldo_concepto && !s.cantidad) throw error(400, 'La solicitud no tiene cantidad para aplicar al saldo.');
    await cerrarAprobada(tx, s, p, resultado, u);
    await auditar(tx, c, u, 'aprobar', 'solicitud', s.id, { resultado });
    return { estado: 'aprobada', resultado };
  });
  return c.json(r);
});

solicitudes.post('/:id/comentar', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ comentario: texto(2000).min(1), documento: documentoEsquema.optional() }));
  await conEmpresa(empresaDe(u), async (tx) => {
    const s = await puedeVerSolicitud(tx, u, c.req.param('id'));
    if (d.documento) {
      const categoria = s.empleado_id === u.empleado_id ? 'evidencia' : 'respuesta';
      await guardarDocumento(tx, u, s.empleado_id, { categoria, nombre: d.documento.nombre, archivo: d.documento.archivo, solicitud_id: s.id });
    }
    await evento(tx, s.id, s.estado === 'pendiente' ? s.paso_actual : null, null, u.id, 'comentario', d.comentario);
  });
  return c.json({ ok: true });
});

solicitudes.post('/:id/anular', async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const s = await una<Solicitud>(tx, 'select * from solicitudes where id = $1 for update', [c.req.param('id')]);
    if (!s || s.empleado_id !== u.empleado_id) throw error(404, 'Solicitud no encontrada.');
    if (s.estado !== 'pendiente') throw error(400, 'Solo puedes anular solicitudes pendientes.');
    await tx.query("update solicitudes set estado = 'anulada', aprobadores = '{}', vence = null, cerrado = now() where id = $1", [s.id]);
    await evento(tx, s.id, null, null, u.id, 'anulada');
  });
  return c.json({ ok: true });
});

// ================================================================== Configuración de procesos (R12)
const pasoEsquema = z.object({ rol: z.enum(['jefe', 'director', 'rrhh']), nombre: texto(80).min(1) });
const procesoEsquema = z.object({
  nombre: texto(120).min(1, 'El nombre es obligatorio'),
  descripcion: textoOpc(500),
  categoria: z.enum(['incidencia', 'documento', 'otro']),
  unidad: z.enum(['dias', 'horas', 'ninguna']),
  requiere_evidencia: z.boolean(),
  saldo_concepto: z.enum(['vacaciones', 'compensatorio', 'incapacidad', 'permisos']).nullish().transform((v) => v ?? null),
  saldo_signo: z.union([z.literal(1), z.literal(-1)]).nullish().transform((v) => v ?? null),
  flujo: z.array(pasoEsquema).min(1, 'El flujo necesita al menos un paso').max(8),
  tiempo_min_horas: z.number().int().min(0).max(2000),
  tiempo_max_horas: z.number().int().min(1).max(4000),
  activo: z.boolean(),
  orden: z.number().int().min(0).max(10000).default(100),
  limite_cantidad: z.number().positive().max(10000).nullish().transform((v) => v ?? null),
  limite_periodo: z.enum(['anio', 'mes', 'evento']).nullish().transform((v) => v ?? null),
  remunerado: z.boolean().default(true),
  base_legal: textoOpc(300),
  analistas: z.array(z.string().uuid()).max(50).default([]),
}).refine((x) => x.tiempo_min_horas <= x.tiempo_max_horas, { message: 'El tiempo mínimo no puede ser mayor que el máximo.' })
  .refine((x) => (x.limite_cantidad === null) === (x.limite_periodo === null), { message: 'Indica la cantidad y el periodo del límite (o deja ambos vacíos).' })
  .refine((x) => (x.saldo_concepto === null) === (x.saldo_signo === null), { message: 'Indica si el proceso suma o resta del saldo.' });

const gestionaProcesos = requierePermiso('procesos.gestionar');

solicitudes.get('/config/procesos', gestionaProcesos, async (c) => {
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, `
    select p.*, coalesce((select json_agg(json_build_object('id', u.id, 'nombre', u.nombre)) from proceso_analistas pa
             join usuarios u on u.id = pa.usuario_id where pa.proceso_id = p.id), '[]') as analistas,
           (select count(*) from solicitudes s where s.proceso_id = p.id and s.estado = 'pendiente')::int as pendientes,
           (select round(avg(extract(epoch from (s.cerrado - s.creado)) / 3600)::numeric, 1) from solicitudes s
             where s.proceso_id = p.id and s.cerrado is not null) as horas_promedio
      from procesos p order by p.orden, p.nombre`)));
});

solicitudes.get('/config/analistas', gestionaProcesos, async (c) => {
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx,
    "select id, nombre, rol from usuarios where activo and rol in ('rrhh', 'jefe_rrhh', 'admin') order by nombre")));
});

async function guardarAnalistas(tx: Tx, procesoId: string, analistas: string[]) {
  await tx.query('delete from proceso_analistas where proceso_id = $1', [procesoId]);
  for (const a of analistas) {
    await tx.query(`insert into proceso_analistas (empresa_id, proceso_id, usuario_id)
      select app_empresa(), $1, id from usuarios where id = $2 and rol in ('rrhh', 'jefe_rrhh', 'admin') on conflict do nothing`, [procesoId, a]);
  }
}

solicitudes.post('/config/procesos', gestionaProcesos, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, procesoEsquema);
  const id = await conEmpresa(empresaDe(u), async (tx) => {
    const codigo = `p_${Date.now().toString(36)}`;
    const r = await una<{ id: string }>(tx, `insert into procesos (empresa_id, codigo, nombre, descripcion, categoria, unidad, requiere_evidencia,
      saldo_concepto, saldo_signo, flujo, tiempo_min_horas, tiempo_max_horas, activo, orden, limite_cantidad, limite_periodo, remunerado, base_legal)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) returning id`,
      [u.empresa_id, codigo, d.nombre, d.descripcion, d.categoria, d.unidad, d.requiere_evidencia, d.saldo_concepto, d.saldo_signo,
        JSON.stringify(d.flujo), d.tiempo_min_horas, d.tiempo_max_horas, d.activo, d.orden, d.limite_cantidad, d.limite_periodo, d.remunerado, d.base_legal]);
    await guardarAnalistas(tx, r!.id, d.analistas);
    await auditar(tx, c, u, 'crear', 'proceso', r!.id, { nombre: d.nombre });
    return r!.id;
  });
  return c.json({ id });
});

solicitudes.put('/config/procesos/:pid', gestionaProcesos, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, procesoEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query(`update procesos set nombre = $2, descripcion = $3, categoria = $4, unidad = $5, requiere_evidencia = $6,
      saldo_concepto = $7, saldo_signo = $8, flujo = $9, tiempo_min_horas = $10, tiempo_max_horas = $11, activo = $12, orden = $13,
      limite_cantidad = $14, limite_periodo = $15, remunerado = $16, base_legal = $17 where id = $1`,
      [c.req.param('pid'), d.nombre, d.descripcion, d.categoria, d.unidad, d.requiere_evidencia, d.saldo_concepto, d.saldo_signo,
        JSON.stringify(d.flujo), d.tiempo_min_horas, d.tiempo_max_horas, d.activo, d.orden, d.limite_cantidad, d.limite_periodo, d.remunerado, d.base_legal]);
    if (!r.rowCount) throw error(404, 'Proceso no encontrado.');
    await guardarAnalistas(tx, c.req.param('pid'), d.analistas);
    await auditar(tx, c, u, 'editar', 'proceso', c.req.param('pid'), { nombre: d.nombre });
  });
  return c.json({ ok: true });
});
