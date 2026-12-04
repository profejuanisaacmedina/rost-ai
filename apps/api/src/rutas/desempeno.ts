// Evaluación del desempeño: plantillas (criterios con peso y escala), períodos parametrizables (mensual, bimestral,
// trimestral, cuatrimestral, semestral, anual o personalizado) y evaluaciones por trabajador y período.
// Flujo: borrador → enviada (el trabajador la ve en su portal) → acusada (el trabajador la firma con su comentario).
import { Hono, type MiddlewareHandler } from 'hono';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { auditar, empresaDe, filtroAlcance, puede, requiereModulo, requierePermiso, requiereSesion, type Usuario, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { cuerpo, error, fecha, texto, textoOpc } from '../lib/http.js';
import { notificar, usuariosDeEmpleados } from '../lib/notificaciones.js';

export const desempeno = new Hono<Vars>();
desempeno.use('*', requiereSesion, requiereModulo('desempeno'));
const gestiona = requierePermiso('desempeno.gestionar');
/** RRHH evalúa a cualquiera; el jefe, a su equipo. */
const evalua: MiddlewareHandler<Vars> = async (c, next) => {
  const u = c.get('usuario');
  if (!puede(u, 'desempeno.gestionar') && !puede(u, 'desempeno.evaluar')) throw error(403, 'No tienes permiso para evaluar el desempeño.');
  await next();
};

export const PERIODICIDADES: Record<string, { meses: number; nombre: (i: number, anio: number) => string }> = {
  mensual: { meses: 1, nombre: (i, a) => `${['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'][i]} ${a}` },
  bimestral: { meses: 2, nombre: (i, a) => `${['1.er', '2.º', '3.er', '4.º', '5.º', '6.º'][i]} bimestre ${a}` },
  trimestral: { meses: 3, nombre: (i, a) => `${['1.er', '2.º', '3.er', '4.º'][i]} trimestre ${a}` },
  cuatrimestral: { meses: 4, nombre: (i, a) => `${['1.er', '2.º', '3.er'][i]} cuatrimestre ${a}` },
  semestral: { meses: 6, nombre: (i, a) => `${['1.er', '2.º'][i]} semestre ${a}` },
  anual: { meses: 12, nombre: (_i, a) => `Año ${a}` },
};

// ================================================================== Plantillas
const plantillaEsquema = z.object({
  nombre: texto(120).min(3), descripcion: textoOpc(500), activo: z.boolean().default(true),
  escala: z.array(z.object({ valor: z.number().int().min(0).max(10), etiqueta: texto(40).min(1) })).min(2).max(10),
  rangos: z.array(z.object({ desde: z.number().min(0).max(100), etiqueta: texto(40).min(1) })).min(1).max(8),
  criterios: z.array(z.object({
    id: z.string().uuid().nullish(), nombre: texto(120).min(2), descripcion: textoOpc(500),
    peso: z.number().positive().max(100), tipo: z.enum(['manual', 'asistencia']).default('manual'),
  })).min(1).max(30),
}).refine((x) => Math.abs(x.criterios.reduce((s, k) => s + k.peso, 0) - 100) < 0.01, { message: 'Los pesos de los criterios deben sumar 100 %.' });

async function plantillas(tx: Tx) {
  const ps = await varias<{ id: string; escala: { valor: number; etiqueta: string }[]; rangos: { desde: number; etiqueta: string }[] }>(tx, `select p.*, (select count(*) from desempeno_evaluaciones x join desempeno_periodos pe on pe.id = x.periodo_id
    where pe.plantilla_id = p.id)::int as usada from desempeno_plantillas p order by p.activo desc, p.nombre`);
  const cs = await varias<{ id: string; plantilla_id: string; peso: number }>(tx, 'select id, plantilla_id, nombre, descripcion, peso::float as peso, tipo, orden from desempeno_criterios order by orden, nombre');
  return ps.map((p) => ({ ...p, criterios: cs.filter((k) => k.plantilla_id === p.id) }));
}

desempeno.get('/plantillas', evalua, async (c) => c.json(await conEmpresa(empresaDe(c.get('usuario')), plantillas)));

desempeno.post('/plantillas', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, plantillaEsquema);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const p = await una<{ id: string }>(tx, `insert into desempeno_plantillas (empresa_id, nombre, descripcion, escala, rangos, activo) values ($1,$2,$3,$4,$5,$6)
      on conflict (empresa_id, nombre) do nothing returning id`, [u.empresa_id, d.nombre, d.descripcion, JSON.stringify(d.escala), JSON.stringify(d.rangos), d.activo]);
    if (!p) throw error(409, 'Ya existe una plantilla con ese nombre.');
    for (const [i, k] of d.criterios.entries()) {
      await tx.query('insert into desempeno_criterios (empresa_id, plantilla_id, nombre, descripcion, peso, tipo, orden) values ($1,$2,$3,$4,$5,$6,$7)',
        [u.empresa_id, p.id, k.nombre, k.descripcion, k.peso, k.tipo, i + 1]);
    }
    await auditar(tx, c, u, 'crear', 'plantilla_desempeno', p.id, { nombre: d.nombre });
    return p;
  }));
});

/** Editar: si la plantilla ya tiene evaluaciones, solo cambian el nombre, la descripción y si está activa (los criterios quedan fijos). */
desempeno.put('/plantillas/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, plantillaEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    const usada = await una(tx, `select 1 from desempeno_evaluaciones x join desempeno_periodos pe on pe.id = x.periodo_id where pe.plantilla_id = $1 limit 1`, [c.req.param('id')]);
    const r = await tx.query('update desempeno_plantillas set nombre = $2, descripcion = $3, activo = $4 where id = $1', [c.req.param('id'), d.nombre, d.descripcion, d.activo]);
    if (!r.rowCount) throw error(404, 'Plantilla no encontrada.');
    if (!usada) {
      await tx.query('update desempeno_plantillas set escala = $2, rangos = $3 where id = $1', [c.req.param('id'), JSON.stringify(d.escala), JSON.stringify(d.rangos)]);
      await tx.query('delete from desempeno_criterios where plantilla_id = $1', [c.req.param('id')]);
      for (const [i, k] of d.criterios.entries()) {
        await tx.query('insert into desempeno_criterios (empresa_id, plantilla_id, nombre, descripcion, peso, tipo, orden) values ($1,$2,$3,$4,$5,$6,$7)',
          [u.empresa_id, c.req.param('id'), k.nombre, k.descripcion, k.peso, k.tipo, i + 1]);
      }
    }
    await auditar(tx, c, u, 'editar', 'plantilla_desempeno', c.req.param('id'), { nombre: d.nombre, criterios_bloqueados: !!usada });
  });
  return c.json({ ok: true });
});

// ================================================================== Períodos
/** La plantilla debe ser de la empresa (las llaves foráneas no pasan por la seguridad por empresa). */
async function plantillaPropia(tx: Tx, id: string) {
  if (!(await una(tx, 'select 1 from desempeno_plantillas where id = $1', [id]))) throw error(400, 'La plantilla indicada no existe.');
}
desempeno.get('/periodos', evalua, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `
    select pe.id, pe.nombre, pe.periodicidad, pe.desde, pe.hasta, pe.estado, pe.plantilla_id, p.nombre as plantilla,
           count(x.id)::int as evaluaciones, count(x.id) filter (where x.estado <> 'borrador')::int as enviadas,
           count(x.id) filter (where x.estado = 'acusada')::int as acusadas, round(avg(x.puntaje) filter (where x.estado <> 'borrador'), 1)::float as promedio,
           (select count(*) from empleados e where e.estado = 'activo' and (e.fecha_ingreso is null or e.fecha_ingreso <= pe.hasta))::int as trabajadores
      from desempeno_periodos pe join desempeno_plantillas p on p.id = pe.plantilla_id left join desempeno_evaluaciones x on x.periodo_id = pe.id
     group by pe.id, p.nombre order by pe.hasta desc, (pe.hasta - pe.desde) desc, pe.nombre`)));
});

const periodoEsquema = z.object({
  nombre: texto(80).min(3), periodicidad: z.enum(['mensual', 'bimestral', 'trimestral', 'cuatrimestral', 'semestral', 'anual', 'personalizado']),
  desde: fecha, hasta: fecha, plantilla_id: z.string().uuid(), estado: z.enum(['abierto', 'cerrado']).default('abierto'),
}).refine((x) => x.hasta >= x.desde, { message: 'La fecha final debe ser posterior a la inicial.' });

desempeno.post('/periodos', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, periodoEsquema);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    await plantillaPropia(tx, d.plantilla_id);
    const x = await una<{ id: string }>(tx, `insert into desempeno_periodos (empresa_id, nombre, periodicidad, desde, hasta, plantilla_id, estado, creado_por)
      values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (empresa_id, nombre) do nothing returning id`,
      [u.empresa_id, d.nombre, d.periodicidad, d.desde, d.hasta, d.plantilla_id, d.estado, u.id]);
    if (!x) throw error(409, 'Ya existe un período con ese nombre.');
    await auditar(tx, c, u, 'crear', 'periodo_desempeno', x.id, d);
    return x;
  }));
});

/** Genera todos los períodos de un año según la periodicidad (p. ej. trimestral 2026 → 4 períodos). */
desempeno.post('/periodos/generar', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ periodicidad: z.enum(['mensual', 'bimestral', 'trimestral', 'cuatrimestral', 'semestral', 'anual']),
    anio: z.number().int().min(2000).max(2100), plantilla_id: z.string().uuid() }));
  const per = PERIODICIDADES[d.periodicidad];
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    await plantillaPropia(tx, d.plantilla_id);
    let nuevos = 0;
    for (let i = 0; i < 12 / per.meses; i++) {
      const m0 = i * per.meses, m1 = m0 + per.meses;
      const desde = `${d.anio}-${String(m0 + 1).padStart(2, '0')}-01`;
      const hasta = new Date(Date.UTC(d.anio, m1, 0)).toISOString().slice(0, 10);
      const r = await tx.query(`insert into desempeno_periodos (empresa_id, nombre, periodicidad, desde, hasta, plantilla_id, creado_por)
        values ($1,$2,$3,$4,$5,$6,$7) on conflict (empresa_id, nombre) do nothing`, [u.empresa_id, per.nombre(i, d.anio), d.periodicidad, desde, hasta, d.plantilla_id, u.id]);
      nuevos += r.rowCount ?? 0;
    }
    await auditar(tx, c, u, 'generar', 'periodo_desempeno', null, { ...d, nuevos });
    return { nuevos, total: 12 / per.meses };
  }));
});

desempeno.put('/periodos/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, periodoEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    const usada = await una(tx, 'select 1 from desempeno_evaluaciones where periodo_id = $1 limit 1', [c.req.param('id')]);
    const actual = await una<{ plantilla_id: string }>(tx, 'select plantilla_id from desempeno_periodos where id = $1', [c.req.param('id')]);
    if (!actual) throw error(404, 'Período no encontrado.');
    await plantillaPropia(tx, d.plantilla_id);
    if (usada && actual.plantilla_id !== d.plantilla_id) throw error(409, 'El período ya tiene evaluaciones: no se puede cambiar la plantilla.');
    await tx.query('update desempeno_periodos set nombre = $2, periodicidad = $3, desde = $4, hasta = $5, plantilla_id = $6, estado = $7 where id = $1',
      [c.req.param('id'), d.nombre, d.periodicidad, d.desde, d.hasta, d.plantilla_id, d.estado]);
    await auditar(tx, c, u, 'editar', 'periodo_desempeno', c.req.param('id'), d);
  });
  return c.json({ ok: true });
});

// ================================================================== Evaluaciones
/** Trabajadores del período (todos para RRHH; su equipo para el jefe) con el estado de su evaluación. */
desempeno.get('/periodos/:id/trabajadores', evalua, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const pe = await una<{ hasta: string }>(tx, 'select hasta from desempeno_periodos where id = $1', [c.req.param('id')]);
    if (!pe) throw error(404, 'Período no encontrado.');
    const p: unknown[] = [c.req.param('id'), pe.hasta];
    const alcance = puede(u, 'desempeno.gestionar') ? filtroAlcance(u, p) : equipo(u, p);
    return varias(tx, `
      select e.id, e.codigo, e.cedula, e.nombres, e.apellidos, coalesce(ci.nombre, e.cargo) as cargo, un.nombre as unidad, e.unidad_id,
             x.id as evaluacion_id, x.estado, x.puntaje::float as puntaje, x.calificacion, ev.nombre as evaluador, x.actualizado
        from empleados e left join unidades un on un.id = e.unidad_id left join catalogo_items ci on ci.id = e.cargo_id
        left join desempeno_evaluaciones x on x.empleado_id = e.id and x.periodo_id = $1 left join usuarios ev on ev.id = x.evaluador_id
       where (e.estado = 'activo' or x.id is not null) and (e.fecha_ingreso is null or e.fecha_ingreso <= $2) ${alcance}
       order by un.nombre nulls last, e.apellidos, e.nombres`, p);
  }));
});

/** El jefe solo ve a sus subordinados directos. */
function equipo(u: Usuario, p: unknown[]) {
  p.push(u.empleado_id);
  return ` and e.jefe_id = $${p.length}`;
}

async function puedeEvaluar(tx: Tx, u: Usuario, empleadoId: string) {
  if (puede(u, 'desempeno.gestionar')) {
    const p: unknown[] = [empleadoId];
    if (!(await una(tx, `select 1 from empleados e where e.id = $1 ${filtroAlcance(u, p)}`, p))) throw error(404, 'Trabajador no encontrado.');
    return;
  }
  if (!(await una(tx, 'select 1 from empleados where id = $1 and jefe_id = $2', [empleadoId, u.empleado_id]))) throw error(403, 'Solo puedes evaluar a tu equipo.');
  if (empleadoId === u.empleado_id) throw error(403, 'No puedes evaluarte a ti mismo.');
}

/** Asistencia del trabajador en el período (referencia para el criterio de asistencia y puntualidad). */
async function asistencia(tx: Tx, empleadoId: string, desde: string, hasta: string) {
  const a = await una<{ esperados: number; asistidos: number; justificados: number; tardanzas: number }>(tx, `
    with emp as (
      select e.id, e.fecha_ingreso, e.vip, coalesce(j.dias, '{1,2,3,4,5}') as dias, j.entrada as hora, coalesce(j.tolerancia_min, 0) as tol, em.zona_horaria as zona,
             least($3::date, (now() at time zone em.zona_horaria)::date) as fin
        from empleados e join empresas em on em.id = e.empresa_id left join jornadas j on j.id = e.jornada_id where e.id = $1
    ), dias as (
      select g::date as d from emp, generate_series($2::date, emp.fin, interval '1 day') g
    ), x as (
      select d, (extract(isodow from d)::int = any(emp.dias) and d >= coalesce(emp.fecha_ingreso, d) and not exists (select 1 from feriados f where f.fecha = d)) as laborable,
             (select min((m.fecha_hora at time zone emp.zona)::time) from marcaciones m where m.empleado_id = emp.id and m.fecha = d and m.tipo = 'entrada') as entrada,
             exists (select 1 from solicitudes s join procesos p on p.id = s.proceso_id where s.empleado_id = emp.id and s.estado = 'aprobada'
                      and p.categoria = 'incidencia' and p.codigo not in ('tardanza', 'comp_realizado', 'comp_por_realizar')
                      and d between s.fecha_inicio and coalesce(s.fecha_fin, s.fecha_inicio)) as justificado, emp.hora, emp.tol
        from dias, emp
    )
    select count(*) filter (where laborable)::int as esperados, count(*) filter (where laborable and entrada is not null)::int as asistidos,
           count(*) filter (where laborable and entrada is null and justificado)::int as justificados,
           count(*) filter (where laborable and entrada > hora + make_interval(mins => tol))::int as tardanzas
      from x`, [empleadoId, desde, hasta]);
  const vip = (await una<{ vip: boolean }>(tx, 'select vip from empleados where id = $1', [empleadoId]))?.vip;
  if (!a || vip) return { ...(a ?? { esperados: 0, asistidos: 0, justificados: 0, tardanzas: 0 }), porcentaje: null, sugerido: null, vip: !!vip };
  const pct = a.esperados ? Math.round(((a.asistidos + a.justificados) / a.esperados) * 1000) / 10 : null;
  // Sugerencia en escala de 1 a 5: asistencia (con ausencias justificadas) y tardanzas
  const tardanzasPct = a.asistidos ? (a.tardanzas / a.asistidos) * 100 : 0;
  const sugerido = pct === null ? null : pct >= 98 && tardanzasPct <= 2 ? 5 : pct >= 95 && tardanzasPct <= 5 ? 4 : pct >= 90 && tardanzasPct <= 10 ? 3 : pct >= 80 ? 2 : 1;
  return { ...a, porcentaje: pct, sugerido, vip: false };
}

/** Evaluación de un trabajador en un período (o la plantilla vacía si aún no existe). */
desempeno.get('/evaluaciones/:periodo/:empleado', evalua, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    await puedeEvaluar(tx, u, c.req.param('empleado'));
    const pe = await una<{ id: string; nombre: string; desde: string; hasta: string; estado: string; plantilla_id: string }>(tx,
      'select id, nombre, desde, hasta, estado, plantilla_id from desempeno_periodos where id = $1', [c.req.param('periodo')]);
    if (!pe) throw error(404, 'Período no encontrado.');
    const plantilla = (await plantillas(tx)).find((p) => p.id === pe.plantilla_id);
    const emp = await una(tx, `select e.id, e.nombres, e.apellidos, e.cedula, e.codigo, coalesce(ci.nombre, e.cargo) as cargo, un.nombre as unidad, e.fecha_ingreso,
      j.nombres || ' ' || j.apellidos as jefe from empleados e left join unidades un on un.id = e.unidad_id left join catalogo_items ci on ci.id = e.cargo_id
      left join empleados j on j.id = e.jefe_id where e.id = $1`, [c.req.param('empleado')]);
    const ev = await una<{ id: string } & Record<string, unknown>>(tx, `select x.*, x.puntaje::float as puntaje, us.nombre as evaluador from desempeno_evaluaciones x
      left join usuarios us on us.id = x.evaluador_id where x.periodo_id = $1 and x.empleado_id = $2`, [pe.id, c.req.param('empleado')]);
    const respuestas = ev ? await varias(tx, 'select criterio_id, valor::float as valor, comentario from desempeno_respuestas where evaluacion_id = $1', [ev.id]) : [];
    const historial = await varias(tx, `select pe.nombre as periodo, pe.hasta, x.puntaje::float as puntaje, x.calificacion, x.estado from desempeno_evaluaciones x
      join desempeno_periodos pe on pe.id = x.periodo_id where x.empleado_id = $1 and x.periodo_id <> $2 and x.estado <> 'borrador' order by pe.hasta desc limit 6`,
      [c.req.param('empleado'), pe.id]);
    return { periodo: pe, plantilla, empleado: emp, evaluacion: ev, respuestas, historial, asistencia: await asistencia(tx, c.req.param('empleado'), pe.desde, pe.hasta) };
  }));
});

/** Guarda la evaluación (borrador) o la envía al trabajador. Calcula el puntaje (0 a 100) y la calificación. */
desempeno.put('/evaluaciones/:periodo/:empleado', evalua, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    respuestas: z.array(z.object({ criterio_id: z.string().uuid(), valor: z.number().min(0).max(10), comentario: textoOpc(1000) })).max(30),
    fortalezas: textoOpc(3000), mejoras: textoOpc(3000), plan_accion: textoOpc(3000), comentario_evaluador: textoOpc(3000),
    enviar: z.boolean().default(false),
  }));
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    await puedeEvaluar(tx, u, c.req.param('empleado'));
    const pe = await una<{ id: string; nombre: string; estado: string; plantilla_id: string }>(tx,
      'select id, nombre, estado, plantilla_id from desempeno_periodos where id = $1', [c.req.param('periodo')]);
    if (!pe) throw error(404, 'Período no encontrado.');
    if (pe.estado === 'cerrado') throw error(409, 'El período está cerrado.');
    const pl = (await plantillas(tx)).find((p) => p.id === pe.plantilla_id)!;
    const escala = pl.escala as { valor: number; etiqueta: string }[];
    const rangos = [...(pl.rangos as { desde: number; etiqueta: string }[])].sort((a, b) => b.desde - a.desde);
    const max = Math.max(...escala.map((e) => e.valor)), validos = new Set(escala.map((e) => e.valor));
    const criterios = pl.criterios as unknown as { id: string; peso: number }[];
    for (const x of d.respuestas) {
      if (!criterios.some((k) => k.id === x.criterio_id)) throw error(400, 'Hay un criterio que no es de esta plantilla.');
      if (!validos.has(x.valor)) throw error(400, 'Hay un valor fuera de la escala.');
    }
    if (d.enviar && d.respuestas.length < criterios.length) throw error(400, 'Califica todos los criterios antes de enviar la evaluación.');
    const actual = await una<{ id: string; estado: string }>(tx, 'select id, estado from desempeno_evaluaciones where periodo_id = $1 and empleado_id = $2', [pe.id, c.req.param('empleado')]);
    if (actual && actual.estado !== 'borrador') throw error(409, 'La evaluación ya fue enviada. Para cambiarla, RRHH debe reabrirla.');
    // Puntaje ponderado: valor / máximo de la escala × peso
    const pesos = d.respuestas.reduce((s, x) => s + criterios.find((k) => k.id === x.criterio_id)!.peso, 0);
    const puntaje = pesos ? Math.round((d.respuestas.reduce((s, x) => s + (x.valor / max) * criterios.find((k) => k.id === x.criterio_id)!.peso, 0) / pesos) * 10000) / 100 : null;
    const calificacion = puntaje === null ? null : rangos.find((g) => puntaje >= g.desde)?.etiqueta ?? null;
    const ev = await una<{ id: string }>(tx, `
      insert into desempeno_evaluaciones (empresa_id, periodo_id, empleado_id, evaluador_id, estado, puntaje, calificacion, fortalezas, mejoras, plan_accion,
        comentario_evaluador, enviada_en)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, case when $5 = 'enviada' then now() end)
      on conflict (periodo_id, empleado_id) do update set evaluador_id = excluded.evaluador_id, estado = excluded.estado, puntaje = excluded.puntaje,
        calificacion = excluded.calificacion, fortalezas = excluded.fortalezas, mejoras = excluded.mejoras, plan_accion = excluded.plan_accion,
        comentario_evaluador = excluded.comentario_evaluador, enviada_en = excluded.enviada_en, actualizado = now()
      returning id`,
      [u.empresa_id, pe.id, c.req.param('empleado'), u.id, d.enviar ? 'enviada' : 'borrador', puntaje, calificacion, d.fortalezas, d.mejoras, d.plan_accion, d.comentario_evaluador]);
    await tx.query('delete from desempeno_respuestas where evaluacion_id = $1', [ev!.id]);
    for (const x of d.respuestas) {
      await tx.query('insert into desempeno_respuestas (evaluacion_id, criterio_id, empresa_id, valor, comentario) values ($1,$2,$3,$4,$5)', [ev!.id, x.criterio_id, u.empresa_id, x.valor, x.comentario]);
    }
    if (d.enviar) {
      await notificar(tx, await usuariosDeEmpleados(tx, [c.req.param('empleado')]), {
        titulo: 'Tienes una evaluación del desempeño', texto: `${pe.nombre}. Revísala y deja tu comentario en "Mis evaluaciones".`,
        enlace: '/portal/evaluaciones', correo: true,
      });
    }
    await auditar(tx, c, u, d.enviar ? 'enviar_evaluacion' : 'guardar_evaluacion', 'desempeno', ev!.id, { periodo: pe.nombre, empleado: c.req.param('empleado'), puntaje });
    return { id: ev!.id, puntaje, calificacion, estado: d.enviar ? 'enviada' : 'borrador' };
  });
  return c.json(r);
});

/** RRHH reabre una evaluación enviada o acusada para corregirla (vuelve a borrador). */
desempeno.post('/evaluaciones/:id/reabrir', gestiona, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query("update desempeno_evaluaciones set estado = 'borrador', enviada_en = null, acusada_en = null, comentario_empleado = null, actualizado = now() where id = $1 and estado <> 'borrador'", [c.req.param('id')]);
    if (!r.rowCount) throw error(409, 'La evaluación ya está en borrador.');
    await auditar(tx, c, u, 'reabrir_evaluacion', 'desempeno', c.req.param('id'), {});
  });
  return c.json({ ok: true });
});

desempeno.delete('/evaluaciones/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query("delete from desempeno_evaluaciones where id = $1 and estado = 'borrador'", [c.req.param('id')]);
    if (!r.rowCount) throw error(409, 'Solo se eliminan evaluaciones en borrador.');
    await auditar(tx, c, u, 'eliminar_evaluacion', 'desempeno', c.req.param('id'), {});
  });
  return c.json({ ok: true });
});

/** Historial de evaluaciones de un trabajador (ficha del empleado). */
desempeno.get('/empleados/:id', evalua, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    await puedeEvaluar(tx, u, c.req.param('id'));
    return varias(tx, `select x.id, x.periodo_id, pe.nombre as periodo, pe.desde, pe.hasta, x.estado, x.puntaje::float as puntaje, x.calificacion, us.nombre as evaluador
      from desempeno_evaluaciones x join desempeno_periodos pe on pe.id = x.periodo_id left join usuarios us on us.id = x.evaluador_id
      where x.empleado_id = $1 order by pe.hasta desc`, [c.req.param('id')]);
  }));
});

/** Resultados del período en Excel. */
desempeno.get('/periodos/:id/exportar', gestiona, async (c) => {
  const u = c.get('usuario');
  const { pe, filas, criterios } = await conEmpresa(empresaDe(u), async (tx) => {
    const pe = await una<{ nombre: string; plantilla_id: string }>(tx, 'select nombre, plantilla_id from desempeno_periodos where id = $1', [c.req.param('id')]);
    if (!pe) throw error(404, 'Período no encontrado.');
    const criterios = await varias<{ id: string; nombre: string }>(tx, 'select id, nombre from desempeno_criterios where plantilla_id = $1 order by orden', [pe.plantilla_id]);
    const filas = await varias<{ id: string; [k: string]: unknown }>(tx, `
      select x.id, e.codigo, e.cedula, e.nombres || ' ' || e.apellidos as nombre, coalesce(ci.nombre, e.cargo) as cargo, un.nombre as unidad,
             x.estado, x.puntaje::float as puntaje, x.calificacion, us.nombre as evaluador, x.fortalezas, x.mejoras, x.plan_accion, x.comentario_empleado
        from desempeno_evaluaciones x join empleados e on e.id = x.empleado_id left join unidades un on un.id = e.unidad_id
        left join catalogo_items ci on ci.id = e.cargo_id left join usuarios us on us.id = x.evaluador_id
       where x.periodo_id = $1 order by un.nombre, e.apellidos`, [c.req.param('id')]);
    const resp = await varias<{ evaluacion_id: string; criterio_id: string; valor: number }>(tx,
      'select r.evaluacion_id, r.criterio_id, r.valor::float as valor from desempeno_respuestas r join desempeno_evaluaciones x on x.id = r.evaluacion_id where x.periodo_id = $1', [c.req.param('id')]);
    await auditar(tx, c, u, 'exportar', 'periodo_desempeno', c.req.param('id'), { filas: filas.length });
    return { pe, criterios, filas: filas.map((f): Record<string, unknown> => ({ ...f, valores: Object.fromEntries(resp.filter((r) => r.evaluacion_id === f.id).map((r) => [r.criterio_id, r.valor])) })) };
  });
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet('Evaluaciones');
  h.addRow([`Evaluación del desempeño · ${pe.nombre}`]).font = { bold: true, size: 13 };
  h.addRow([]);
  h.addRow(['Código', 'Cédula', 'Nombre', 'Cargo', 'Unidad', ...criterios.map((k) => k.nombre), 'Puntaje', 'Calificación', 'Estado', 'Evaluador',
    'Fortalezas', 'Áreas de mejora', 'Plan de acción', 'Comentario del trabajador']).font = { bold: true };
  const ESTADO: Record<string, string> = { borrador: 'Borrador', enviada: 'Enviada', acusada: 'Acusada' };
  for (const f of filas) {
    const v = f.valores as Record<string, number>;
    h.addRow([f.codigo, f.cedula, f.nombre, f.cargo, f.unidad, ...criterios.map((k) => v[k.id] ?? ''), f.puntaje, f.calificacion, ESTADO[String(f.estado)], f.evaluador,
      f.fortalezas, f.mejoras, f.plan_accion, f.comentario_empleado]);
  }
  h.columns.forEach((col, i) => { col.width = i === 2 ? 30 : i >= 5 + criterios.length + 4 ? 40 : 14; });
  const buf = await libro.xlsx.writeBuffer();
  return c.body(new Uint8Array(buf as ArrayBuffer), 200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="desempeno_${encodeURIComponent(pe.nombre)}.xlsx"`,
  });
});

// ================================================================== Portal: mis evaluaciones
export const misEvaluaciones = new Hono<Vars>();
misEvaluaciones.use('*', requiereSesion, requiereModulo('desempeno'), requierePermiso('portal'));
misEvaluaciones.get('/', async (c) => {
  const u = c.get('usuario');
  if (!u.empleado_id) return c.json([]);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const evs = await varias<{ id: string; plantilla_id: string }>(tx, `
      select x.id, pe.nombre as periodo, pe.desde, pe.hasta, pe.plantilla_id, x.estado, x.puntaje::float as puntaje, x.calificacion, x.fortalezas, x.mejoras,
             x.plan_accion, x.comentario_evaluador, x.comentario_empleado, x.enviada_en, x.acusada_en, us.nombre as evaluador
        from desempeno_evaluaciones x join desempeno_periodos pe on pe.id = x.periodo_id left join usuarios us on us.id = x.evaluador_id
       where x.empleado_id = $1 and x.estado <> 'borrador' order by pe.hasta desc`, [u.empleado_id]);
    const pls = await plantillas(tx);
    const resp = await varias<{ evaluacion_id: string }>(tx, `select r.evaluacion_id, r.criterio_id, r.valor::float as valor, r.comentario from desempeno_respuestas r
      join desempeno_evaluaciones x on x.id = r.evaluacion_id where x.empleado_id = $1`, [u.empleado_id]);
    return evs.map((e) => {
      const pl = pls.find((p) => p.id === e.plantilla_id);
      return { ...e, escala: pl?.escala, criterios: pl?.criterios, respuestas: resp.filter((r) => r.evaluacion_id === e.id) };
    });
  }));
});
misEvaluaciones.post('/:id/acusar', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ comentario: textoOpc(3000) }));
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query(`update desempeno_evaluaciones set estado = 'acusada', acusada_en = now(), comentario_empleado = $3, actualizado = now()
      where id = $1 and empleado_id = $2 and estado = 'enviada'`, [c.req.param('id'), u.empleado_id, d.comentario]);
    if (!r.rowCount) throw error(409, 'Esta evaluación ya fue acusada o no te corresponde.');
    await auditar(tx, c, u, 'acusar_evaluacion', 'desempeno', c.req.param('id'), {});
  });
  return c.json({ ok: true });
});
