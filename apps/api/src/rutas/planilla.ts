// Planilla (nómina de Panamá): parámetros, entidades (bancos, financieras, pensiones), conceptos, datos de pago
// del empleado, descuentos automáticos, cálculo y aprobación de planillas, archivo ACH, cheques y comprobantes.
import { Hono } from 'hono';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { auditar, empresaDe, requiereModulo, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { cifrar, descifrarTexto } from '../lib/cifrado.js';
import { almacen, decodificarImagen } from '../lib/almacen.js';
import { cuerpo, error, fecha, fechaOpc, texto, textoOpc, uuidOpc } from '../lib/http.js';
import {
  enLetras, horasDeMas, PARAM_PLANILLA, paramPlanilla, poblarPlanilla, r2, refrescarRenglon, type Frecuencia, type ParamPlanilla,
} from '../lib/planilla.js';

export const planilla = new Hono<Vars>();
planilla.use('*', requiereSesion, requiereModulo('planilla'));
const ver = requierePermiso('planilla.ver');
const gestiona = requierePermiso('planilla.gestionar');
const aprueba = requierePermiso('planilla.aprobar');

export const cuentaTexto = (b: Buffer | null) => { try { return b ? descifrarTexto(b) : null; } catch { return null; } };
const mascara = (s: string | null) => (s ? `•••• ${s.slice(-4)}` : null);
const soloDigitos = z.string().trim().max(30).regex(/^[0-9-]*$/, 'La cuenta solo lleva números y guiones').nullish().transform((v) => (v ? v.replace(/-/g, '') : null));

// ================================================================== Parámetros
const tramo = z.object({ desde: z.number().min(0), hasta: z.number().min(0).nullable(), tasa: z.number().min(0).max(100), fijo: z.number().min(0) });
const paramEsquema = z.object({
  css_empleado: z.number().min(0).max(50), css_patronal: z.number().min(0).max(50),
  se_empleado: z.number().min(0).max(20), se_patronal: z.number().min(0).max(20),
  riesgo_profesional: z.number().min(0).max(20),
  css_decimo_empleado: z.number().min(0).max(50), css_decimo_patronal: z.number().min(0).max(50),
  isr_tramos: z.array(tramo).max(10), isr_meses: z.number().min(12).max(14), alerta_neto_pct: z.number().min(0).max(100),
  cheque_vigencia_dias: z.number().int().min(30).max(730).default(180),
});

planilla.get('/parametros', ver, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => ({ ...(await paramPlanilla(tx, u.empresa_id!)), predeterminados: PARAM_PLANILLA })));
});
planilla.put('/parametros', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, paramEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    await tx.query("select set_config('app.bypass', 'on', true)");
    await tx.query("update empresas set config = jsonb_set(config, '{planilla}', $2::jsonb) where id = $1", [u.empresa_id, JSON.stringify(d)]);
    await tx.query("select set_config('app.bypass', 'off', true)");
    await auditar(tx, c, u, 'editar', 'parametros_planilla', u.empresa_id, d);
  });
  return c.json({ ok: true });
});

// ================================================================== Entidades
const TIPOS_ENTIDAD = ['banco', 'financiera', 'cooperativa', 'pension_alimenticia', 'juzgado', 'aseguradora', 'sindicato', 'gobierno', 'otro'] as const;
const entidadEsquema = z.object({
  tipo: z.enum(TIPOS_ENTIDAD), nombre: texto(150).min(2), ruc: textoOpc(40),
  ruta_ach: z.string().trim().max(15).regex(/^\d*$/, 'La ruta ACH solo lleva números').nullish().transform((v) => v || null),
  banco_id: uuidOpc, tipo_cuenta: z.enum(['ahorro', 'corriente']).nullish().transform((v) => v ?? null), cuenta: soloDigitos,
  contacto: textoOpc(200), nota: textoOpc(500), activo: z.boolean().default(true),
  clave_descuento: textoOpc(8), subclave_descuento: textoOpc(8),   // claves del acreedor en la Contraloría
});

planilla.get('/entidades', ver, async (c) => {
  const u = c.get('usuario');
  const filas = await conEmpresa(empresaDe(u), (tx) => varias<{ cuenta: Buffer | null } & Record<string, unknown>>(tx, `
    select en.id, en.tipo, en.nombre, en.ruc, en.ruta_ach, en.banco_id, b.nombre as banco, en.tipo_cuenta, en.cuenta, en.contacto, en.nota, en.activo,
           en.clave_descuento, en.subclave_descuento,
           (select count(*) from descuentos_recurrentes d where d.entidad_id = en.id and d.activo)::int as descuentos_activos,
           (select count(*) from empleado_pago p where p.banco_id = en.id)::int as empleados
      from entidades en left join entidades b on b.id = en.banco_id order by en.tipo, en.nombre`));
  return c.json(filas.map(({ cuenta, ...f }) => ({ ...f, cuenta: cuentaTexto(cuenta) })));
});
planilla.post('/entidades', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, entidadEsquema);
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const x = await una<{ id: string }>(tx, `insert into entidades (empresa_id, tipo, nombre, ruc, ruta_ach, banco_id, tipo_cuenta, cuenta, contacto, nota, activo,
        clave_descuento, subclave_descuento)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (empresa_id, tipo, nombre) do nothing returning id`,
      [u.empresa_id, d.tipo, d.nombre, d.ruc, d.ruta_ach, d.banco_id, d.tipo_cuenta, d.cuenta ? cifrar(d.cuenta) : null, d.contacto, d.nota, d.activo,
        d.clave_descuento, d.subclave_descuento]);
    if (!x) throw error(409, 'Ya existe una entidad de ese tipo con ese nombre.');
    await auditar(tx, c, u, 'crear', 'entidad', x.id, { tipo: d.tipo, nombre: d.nombre });
    return x;
  });
  return c.json(r);
});
planilla.put('/entidades/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, entidadEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query(`update entidades set tipo = $2, nombre = $3, ruc = $4, ruta_ach = $5, banco_id = $6, tipo_cuenta = $7, cuenta = $8,
      contacto = $9, nota = $10, activo = $11, clave_descuento = $12, subclave_descuento = $13 where id = $1`,
      [c.req.param('id'), d.tipo, d.nombre, d.ruc, d.ruta_ach, d.banco_id, d.tipo_cuenta, d.cuenta ? cifrar(d.cuenta) : null, d.contacto, d.nota, d.activo,
        d.clave_descuento, d.subclave_descuento]);
    if (!r.rowCount) throw error(404, 'Entidad no encontrada.');
    await auditar(tx, c, u, 'editar', 'entidad', c.req.param('id'), { tipo: d.tipo, nombre: d.nombre });
  });
  return c.json({ ok: true });
});

// ================================================================== Conceptos
const CLASES = ['salario', 'horas', 'extra', 'bono', 'comision', 'vale', 'viatico', 'otro_ingreso', 'ausencia', 'adelanto', 'prestamo', 'pension', 'otro_descuento',
  'vacaciones', 'combustible', 'dieta', 'especie', 'gasto_representacion', 'prima', 'gratificacion', 'preaviso', 'indemnizacion', 'dividendo', 'participacion'] as const;
const COLUMNAS_SIPE = ['sueldo', 'horas_extras', 'decimo', 'vacaciones', 'comisiones', 'bonificaciones', 'combustible', 'dieta', 'especie', 'viaticos',
  'gasto_representacion', 'decimo_gasto_representacion', 'primas_produccion', 'dividendo', 'participacion', 'gratificacion', 'preaviso', 'indemnizacion'] as const;
const conceptoEsquema = z.object({
  codigo: z.string().trim().min(1).max(10).regex(/^[A-Z0-9_]+$/i, 'Código: letras y números').transform((v) => v.toUpperCase()),
  nombre: texto(100).min(2), tipo: z.enum(['ingreso', 'descuento']), clase: z.enum(CLASES),
  factor: z.number().min(0).max(10).nullish().transform((v) => v ?? null),
  afecta_css: z.boolean(), afecta_se: z.boolean(), afecta_isr: z.boolean(), activo: z.boolean().default(true),
  orden: z.number().int().min(0).max(999).default(100), nota: textoOpc(300),
  sipe: z.enum(COLUMNAS_SIPE).nullish().transform((v) => v ?? null),
});
planilla.get('/conceptos', ver, async (c) =>
  c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, 'select * from conceptos_planilla order by orden, nombre'))));
planilla.post('/conceptos', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, conceptoEsquema);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const x = await una<{ id: string }>(tx, `insert into conceptos_planilla (empresa_id, codigo, nombre, tipo, clase, factor, afecta_css, afecta_se, afecta_isr, activo, orden, nota, sipe)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (empresa_id, codigo) do nothing returning id`,
      [u.empresa_id, d.codigo, d.nombre, d.tipo, d.clase, d.factor, d.afecta_css, d.afecta_se, d.afecta_isr, d.activo, d.orden, d.nota, d.tipo === 'ingreso' ? d.sipe : null]);
    if (!x) throw error(409, 'Ya existe un concepto con ese código.');
    await auditar(tx, c, u, 'crear', 'concepto_planilla', x.id, d);
    return x;
  }));
});
planilla.put('/conceptos/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, conceptoEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    const actual = await una<{ sistema: boolean; codigo: string }>(tx, 'select sistema, codigo from conceptos_planilla where id = $1', [c.req.param('id')]);
    if (!actual) throw error(404, 'Concepto no encontrado.');
    // Los conceptos del sistema (salario, horas ordinarias) conservan su código, tipo y clase
    const fijo = actual.sistema ? { codigo: actual.codigo } : {};
    await tx.query(`update conceptos_planilla set codigo = $2, nombre = $3, tipo = case when sistema then tipo else $4 end, clase = case when sistema then clase else $5 end,
      factor = $6, afecta_css = $7, afecta_se = $8, afecta_isr = $9, activo = $10 or sistema, orden = $11, nota = $12, sipe = $13 where id = $1`,
      [c.req.param('id'), fijo.codigo ?? d.codigo, d.nombre, d.tipo, d.clase, d.factor, d.afecta_css, d.afecta_se, d.afecta_isr, d.activo, d.orden, d.nota, d.tipo === 'ingreso' ? d.sipe : null]);
    await auditar(tx, c, u, 'editar', 'concepto_planilla', c.req.param('id'), d);
  });
  return c.json({ ok: true });
});

// ================================================================== Datos de pago del empleado
const pagoEsquema = z.object({
  tipo_trabajador: z.enum(['planilla', 'servicios_profesionales']), tipo_salario: z.enum(['fijo', 'por_hora']),
  salario: z.number().min(0).max(1_000_000), sobresueldo: z.number().min(0).max(1_000_000).default(0), horas_mes: z.number().min(1).max(400).default(208),
  frecuencia: z.enum(['semanal', 'quincenal', 'mensual']), forma_pago: z.enum(['ach', 'cheque', 'efectivo']),
  banco_id: uuidOpc, tipo_cuenta: z.enum(['ahorro', 'corriente']).nullish().transform((v) => v ?? null), cuenta: soloDigitos,
  exento_isr: z.boolean().default(false), retencion_pct: z.number().min(0).max(100).default(0),
  // Contraloría (sector público)
  unidad_planilla: z.string().trim().regex(/^\d{0,5}$/, 'Unidad (planilla): hasta 5 dígitos').nullish().transform((v) => v || null),
  partida: z.string().trim().max(30).regex(/^[\d .-]*$/, 'Partida: solo números (puede llevar puntos o guiones)').nullish().transform((v) => v || null),
  clave_renta: z.string().trim().toUpperCase().regex(/^[A-Z]$/, 'Clave de renta: una letra').default('A'),
  dependientes: z.number().int().min(0).max(99).default(0),
}).refine((x) => x.forma_pago !== 'ach' || (x.banco_id && x.tipo_cuenta && x.cuenta), { message: 'Para pagar por ACH indica el banco, el tipo y el número de cuenta.' });

planilla.get('/empleados/:id/pago', ver, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const p = await una<{ cuenta: Buffer | null } & Record<string, unknown>>(tx, `select ep.*, b.nombre as banco from empleado_pago ep
      left join entidades b on b.id = ep.banco_id where ep.empleado_id = $1`, [c.req.param('id')]);
    const descuentos = await varias(tx, `
      select d.id, d.concepto_id, c.nombre as concepto, c.codigo, d.entidad_id, en.nombre as entidad, d.referencia, d.modo, d.valor, d.aplicar,
             d.monto_total, d.saldo, d.desde, d.hasta, d.prioridad, d.activo
        from descuentos_recurrentes d join conceptos_planilla c on c.id = d.concepto_id left join entidades en on en.id = d.entidad_id
       where d.empleado_id = $1 order by d.activo desc, d.prioridad, d.creado`, [c.req.param('id')]);
    const pagos = await varias(tx, `
      select pe.id, x.id as planilla_id, x.descripcion, x.fecha_pago, x.estado, pe.total_ingresos, pe.total_descuentos, pe.neto
        from planilla_empleados pe join planillas x on x.id = pe.planilla_id
       where pe.empleado_id = $1 and x.estado <> 'anulada' order by x.fecha_pago desc limit 24`, [c.req.param('id')]);
    if (!p) return { pago: null, descuentos, pagos };
    const { cuenta, ...resto } = p;
    return { pago: { ...resto, cuenta: cuentaTexto(cuenta) }, descuentos, pagos };
  }));
});
planilla.put('/empleados/:id/pago', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, pagoEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    if (!(await una(tx, 'select 1 from empleados where id = $1', [c.req.param('id')]))) throw error(404, 'Empleado no encontrado.');
    await tx.query(`insert into empleado_pago (empleado_id, empresa_id, tipo_trabajador, tipo_salario, salario, horas_mes, frecuencia, forma_pago,
        banco_id, tipo_cuenta, cuenta, exento_isr, retencion_pct, sobresueldo, unidad_planilla, partida, clave_renta, dependientes)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
      on conflict (empleado_id) do update set tipo_trabajador = excluded.tipo_trabajador, tipo_salario = excluded.tipo_salario, salario = excluded.salario,
        horas_mes = excluded.horas_mes, frecuencia = excluded.frecuencia, forma_pago = excluded.forma_pago, banco_id = excluded.banco_id,
        tipo_cuenta = excluded.tipo_cuenta, cuenta = excluded.cuenta, exento_isr = excluded.exento_isr, retencion_pct = excluded.retencion_pct,
        sobresueldo = excluded.sobresueldo, unidad_planilla = excluded.unidad_planilla, partida = excluded.partida,
        clave_renta = excluded.clave_renta, dependientes = excluded.dependientes, actualizado = now()`,
      [c.req.param('id'), u.empresa_id, d.tipo_trabajador, d.tipo_salario, d.salario, d.horas_mes, d.frecuencia, d.forma_pago,
        d.forma_pago === 'ach' ? d.banco_id : d.banco_id ?? null, d.tipo_cuenta, d.cuenta ? cifrar(d.cuenta) : null, d.exento_isr, d.retencion_pct, d.sobresueldo,
        d.unidad_planilla, d.partida, d.clave_renta, d.dependientes]);
    // Sin el número de cuenta en la auditoría
    await auditar(tx, c, u, 'editar', 'empleado_pago', c.req.param('id'), { ...d, cuenta: mascara(d.cuenta) });
  });
  return c.json({ ok: true });
});

// ================================================================== Descuentos automáticos
const descuentoEsquema = z.object({
  concepto_id: z.string().uuid(), entidad_id: uuidOpc, referencia: textoOpc(80),
  modo: z.enum(['monto', 'porcentaje']), valor: z.number().positive().max(1_000_000),
  aplicar: z.enum(['cada_pago', 'primera_quincena', 'segunda_quincena']).default('cada_pago'),
  monto_total: z.number().positive().nullish().transform((v) => v ?? null),
  desde: fecha, hasta: fechaOpc, prioridad: z.number().int().min(0).max(999).optional(), activo: z.boolean().default(true),
}).refine((x) => x.modo !== 'porcentaje' || x.valor <= 100, { message: 'El porcentaje no puede pasar de 100.' });

planilla.get('/descuentos', ver, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `
    select d.id, d.empleado_id, e.nombres || ' ' || e.apellidos as empleado, e.cedula, c.nombre as concepto, c.codigo, en.nombre as entidad, en.tipo as entidad_tipo,
           d.referencia, d.modo, d.valor, d.aplicar, d.monto_total, d.saldo, d.desde, d.hasta, d.activo
      from descuentos_recurrentes d join empleados e on e.id = d.empleado_id join conceptos_planilla c on c.id = d.concepto_id
      left join entidades en on en.id = d.entidad_id
     order by d.activo desc, e.apellidos, e.nombres`)));
});
async function prioridadDe(tx: Tx, conceptoId: string) {
  const k = await una<{ clase: string }>(tx, 'select clase from conceptos_planilla where id = $1 and tipo = $2', [conceptoId, 'descuento']);
  if (!k) throw error(400, 'Elige un concepto de descuento.');
  return k.clase === 'pension' ? 10 : k.clase === 'prestamo' ? 30 : 50;
}
planilla.post('/empleados/:id/descuentos', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, descuentoEsquema);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const prioridad = d.prioridad ?? (await prioridadDe(tx, d.concepto_id));
    const x = await una<{ id: string }>(tx, `insert into descuentos_recurrentes (empresa_id, empleado_id, concepto_id, entidad_id, referencia, modo, valor, aplicar,
        monto_total, saldo, desde, hasta, prioridad, activo) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11,$12,$13) returning id`,
      [u.empresa_id, c.req.param('id'), d.concepto_id, d.entidad_id, d.referencia, d.modo, d.valor, d.aplicar, d.monto_total, d.desde, d.hasta, prioridad, d.activo]);
    await auditar(tx, c, u, 'crear', 'descuento_recurrente', x!.id, { ...d, empleado_id: c.req.param('id') });
    return x;
  }));
});
planilla.put('/descuentos/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, descuentoEsquema.and(z.object({ saldo: z.number().min(0).nullish() })));
  await conEmpresa(empresaDe(u), async (tx) => {
    const prioridad = d.prioridad ?? (await prioridadDe(tx, d.concepto_id));
    const r = await tx.query(`update descuentos_recurrentes set concepto_id = $2, entidad_id = $3, referencia = $4, modo = $5, valor = $6, aplicar = $7,
      monto_total = $8, saldo = case when $8::numeric is null then null else coalesce($9, saldo, $8) end, desde = $10, hasta = $11, prioridad = $12, activo = $13 where id = $1`,
      [c.req.param('id'), d.concepto_id, d.entidad_id, d.referencia, d.modo, d.valor, d.aplicar, d.monto_total, d.saldo ?? null, d.desde, d.hasta, prioridad, d.activo]);
    if (!r.rowCount) throw error(404, 'Descuento no encontrado.');
    await auditar(tx, c, u, 'editar', 'descuento_recurrente', c.req.param('id'), d);
  });
  return c.json({ ok: true });
});

// ================================================================== Planillas
type Pl = { id: string; empresa_id: string; tipo: 'regular' | 'decimo' | 'especial'; frecuencia: Frecuencia; desde: string; hasta: string; estado: string; fecha_pago: string; descripcion: string };
export async function cargarPlanilla(tx: Tx, id: string): Promise<Pl> {
  const p = await una<Pl>(tx, 'select id, empresa_id, tipo, frecuencia, desde, hasta, estado, fecha_pago, descripcion from planillas where id = $1', [id]);
  if (!p) throw error(404, 'Planilla no encontrada.');
  return p;
}
const editable = (p: Pl) => { if (p.estado !== 'borrador') throw error(409, 'La planilla ya fue aprobada: reábrela para cambiarla.'); };

planilla.get('/planillas', ver, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `
    select x.id, x.tipo, x.frecuencia, x.desde, x.hasta, x.fecha_pago, x.descripcion, x.estado, x.aprobado_en, x.pagado_en,
           count(pe.id)::int as empleados, coalesce(sum(pe.total_ingresos), 0)::float as ingresos, coalesce(sum(pe.neto), 0)::float as neto,
           coalesce(sum((pe.patronal->>'total')::numeric), 0)::float as patronal, us.nombre as creado_por
      from planillas x left join planilla_empleados pe on pe.planilla_id = x.id left join usuarios us on us.id = x.creado_por
     group by x.id, us.nombre order by x.fecha_pago desc, x.creado desc limit 200`)));
});

planilla.post('/planillas', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    tipo: z.enum(['regular', 'decimo', 'especial']), frecuencia: z.enum(['semanal', 'quincenal', 'mensual']),
    desde: fecha, hasta: fecha, fecha_pago: fecha, descripcion: texto(150).min(3),
  }).refine((x) => x.hasta >= x.desde, { message: 'La fecha final debe ser posterior a la inicial.' }));
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const choque = await una(tx, `select 1 from planillas where tipo = $1 and frecuencia = $2 and estado <> 'anulada' and daterange(desde, hasta, '[]') && daterange($3, $4, '[]')`,
      [d.tipo, d.frecuencia, d.desde, d.hasta]);
    if (choque && d.tipo !== 'especial') throw error(409, 'Ya hay una planilla de ese tipo y frecuencia que cubre esas fechas.');
    const pl = await una<Pl>(tx, `insert into planillas (empresa_id, tipo, frecuencia, desde, hasta, fecha_pago, descripcion, creado_por)
      values ($1,$2,$3,$4,$5,$6,$7,$8) returning id, empresa_id, tipo, frecuencia, desde, hasta, estado, fecha_pago, descripcion`,
      [u.empresa_id, d.tipo, d.frecuencia, d.desde, d.hasta, d.fecha_pago, d.descripcion, u.id]);
    const n = d.tipo === 'especial' ? 0 : await poblarPlanilla(tx, pl!, await paramPlanilla(tx, u.empresa_id!));
    await auditar(tx, c, u, 'crear', 'planilla', pl!.id, { ...d, empleados: n });
    return { id: pl!.id, empleados: n };
  }));
});

planilla.get('/planillas/:id', ver, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await una(tx, `select x.*, a.nombre as aprobado_por_nombre, cr.nombre as creado_por_nombre from planillas x
      left join usuarios a on a.id = x.aprobado_por left join usuarios cr on cr.id = x.creado_por where x.id = $1`, [c.req.param('id')]);
    if (!pl) throw error(404, 'Planilla no encontrada.');
    const renglones = await varias(tx, `
      select pe.id, pe.empleado_id, e.codigo, e.cedula, e.nombres, e.apellidos, e.cargo, pe.tipo_trabajador, pe.salario_base, pe.forma_pago,
             b.nombre as banco, pe.total_ingresos, pe.css, pe.se, pe.isr, pe.total_descuentos, pe.neto, pe.patronal, pe.alertas, pe.numero_cheque,
             (pe.total_descuentos - pe.css - pe.se - pe.isr) as otros_descuentos
        from planilla_empleados pe join empleados e on e.id = pe.empleado_id left join entidades b on b.id = pe.banco_id
       where pe.planilla_id = $1 order by e.apellidos, e.nombres`, [c.req.param('id')]);
    const s = (k: string) => r2(renglones.reduce((t, r) => t + Number((r as Record<string, unknown>)[k] ?? 0), 0));
    const sp = (k: string) => r2(renglones.reduce((t, r) => t + Number(((r as { patronal: Record<string, number> }).patronal ?? {})[k] ?? 0), 0));
    const porEntidad = await varias(tx, `select en.id, en.nombre, en.tipo, sum(l.monto)::float as monto, count(*)::int as descuentos
      from planilla_lineas l join entidades en on en.id = l.entidad_id where l.planilla_id = $1 group by en.id order by en.nombre`, [c.req.param('id')]);
    return {
      planilla: pl, renglones, por_entidad: porEntidad,
      totales: { ingresos: s('total_ingresos'), css: s('css'), se: s('se'), isr: s('isr'), otros_descuentos: s('otros_descuentos'),
        descuentos: s('total_descuentos'), neto: s('neto'), patronal_css: sp('css'), patronal_se: sp('se'), patronal_rp: sp('rp'), patronal: sp('total'),
        costo_total: r2(s('total_ingresos') + sp('total')) },
    };
  }));
});

planilla.get('/planillas/:id/renglones/:rid', ver, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    const r = await una<{ empleado_id: string } & Record<string, unknown>>(tx, `select pe.id, pe.empleado_id, e.nombres, e.apellidos, e.cedula, e.cargo, e.codigo, e.seguro_social,
        pe.tipo_trabajador, pe.salario_base, pe.sobresueldo, pe.tarifa_hora, pe.forma_pago, b.nombre as banco, pe.total_ingresos, pe.base_css, pe.base_se, pe.base_isr,
        pe.css, pe.se, pe.isr, pe.total_descuentos, pe.neto, pe.patronal, pe.alertas, pe.numero_cheque
      from planilla_empleados pe join empleados e on e.id = pe.empleado_id left join entidades b on b.id = pe.banco_id
      where pe.id = $1 and pe.planilla_id = $2`, [c.req.param('rid'), pl.id]);
    if (!r) throw error(404, 'Empleado no encontrado en la planilla.');
    const lineas = await varias(tx, `select l.id, l.concepto_id, l.codigo, l.nombre, l.tipo, l.cantidad, l.monto, l.origen, l.nota, en.nombre as entidad
      from planilla_lineas l left join entidades en on en.id = l.entidad_id where l.renglon_id = $1
      order by case l.tipo when 'ingreso' then 0 when 'legal' then 1 else 2 end, l.origen <> 'sistema', l.id`, [r.id]);
    const sugerencia = pl.tipo === 'regular' ? await horasDeMas(tx, r.empleado_id, pl.desde, pl.hasta) : null;
    return { renglon: r, lineas, horas_de_mas: sugerencia };
  }));
});

/** Agrega una línea manual (horas extra, bono, vale, ausencia...) y recalcula. */
planilla.post('/planillas/:id/renglones/:rid/lineas', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    concepto_id: z.string().uuid(), cantidad: z.number().positive().max(10000).nullish(), monto: z.number().positive().max(1_000_000).nullish(),
    entidad_id: uuidOpc, nota: textoOpc(200),
  }));
  await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id')); editable(pl);
    const k = await una<{ codigo: string; nombre: string; tipo: string; factor: number | null; afecta_css: boolean; afecta_se: boolean; afecta_isr: boolean; clase: string }>(tx,
      'select codigo, nombre, tipo, factor, afecta_css, afecta_se, afecta_isr, clase from conceptos_planilla where id = $1 and activo', [d.concepto_id]);
    if (!k) throw error(400, 'Concepto no válido.');
    if (k.clase === 'salario') throw error(400, 'El salario lo calcula el sistema.');
    if (k.tipo === 'descuento' && k.clase !== 'ausencia' && (await paramPlanilla(tx, u.empresa_id!)).contraloria) {
      throw error(400, 'Entidad descentralizada: la planilla solo lleva los descuentos de ley (CSS, SE, ISR). Los demás descuentos los aplica la Contraloría.');
    }
    const porHoras = !!k.factor;
    if (porHoras && !d.cantidad) throw error(400, 'Indica la cantidad de horas.');
    if (!porHoras && !d.monto) throw error(400, 'Indica el monto.');
    const rg = await una(tx, 'select 1 from planilla_empleados where id = $1 and planilla_id = $2', [c.req.param('rid'), pl.id]);
    if (!rg) throw error(404, 'Empleado no encontrado en la planilla.');
    await tx.query(`insert into planilla_lineas (empresa_id, planilla_id, renglon_id, concepto_id, codigo, nombre, tipo, cantidad, monto, afecta_css, afecta_se, afecta_isr, entidad_id, origen, nota)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'manual',$14)`,
      [u.empresa_id, pl.id, c.req.param('rid'), d.concepto_id, k.codigo, k.nombre, k.tipo, porHoras ? d.cantidad : null, porHoras ? 0 : d.monto,
        k.afecta_css, k.afecta_se, k.afecta_isr, d.entidad_id, d.nota]);
    await refrescarRenglon(tx, pl, c.req.param('rid'), await paramPlanilla(tx, u.empresa_id!));
    await auditar(tx, c, u, 'agregar_linea', 'planilla', pl.id, { renglon: c.req.param('rid'), concepto: k.codigo, cantidad: d.cantidad, monto: d.monto });
  });
  return c.json({ ok: true });
});
planilla.delete('/planillas/:id/renglones/:rid/lineas/:lid', gestiona, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id')); editable(pl);
    const r = await tx.query("delete from planilla_lineas where id = $1 and renglon_id = $2 and origen = 'manual'", [c.req.param('lid'), c.req.param('rid')]);
    if (!r.rowCount) throw error(404, 'Solo se pueden quitar las líneas agregadas a mano.');
    await refrescarRenglon(tx, pl, c.req.param('rid'), await paramPlanilla(tx, u.empresa_id!));
    await auditar(tx, c, u, 'quitar_linea', 'planilla', pl.id, { renglon: c.req.param('rid'), linea: c.req.param('lid') });
  });
  return c.json({ ok: true });
});

planilla.post('/planillas/:id/recalcular', gestiona, async (c) => {
  const u = c.get('usuario');
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id')); editable(pl);
    const p = await paramPlanilla(tx, u.empresa_id!);
    const nuevos = pl.tipo === 'especial' ? 0 : await poblarPlanilla(tx, pl, p);
    const filas = await varias<{ id: string }>(tx, 'select id from planilla_empleados where planilla_id = $1', [pl.id]);
    for (const f of filas) await refrescarRenglon(tx, pl, f.id, p);
    await auditar(tx, c, u, 'recalcular', 'planilla', pl.id, { empleados: filas.length });
    return { empleados: filas.length, nuevos };
  });
  return c.json(r);
});

planilla.post('/planillas/:id/empleados', gestiona, async (c) => {
  const u = c.get('usuario');
  const { empleado_id } = await cuerpo(c, z.object({ empleado_id: z.string().uuid() }));
  await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id')); editable(pl);
    if (!(await una(tx, 'select 1 from empleado_pago where empleado_id = $1 and salario > 0', [empleado_id]))) throw error(400, 'El empleado no tiene datos de pago (salario).');
    const filas = await varias<{ id: string }>(tx, `insert into planilla_empleados (empresa_id, planilla_id, empleado_id, tipo_trabajador, salario_base, tarifa_hora, forma_pago)
      values ($1, $2, $3, 'planilla', 0, 0, 'ach') on conflict (planilla_id, empleado_id) do nothing returning id`, [u.empresa_id, pl.id, empleado_id]);
    if (!filas.length) throw error(409, 'El empleado ya está en la planilla.');
    await refrescarRenglon(tx, pl, filas[0].id, await paramPlanilla(tx, u.empresa_id!));
    await auditar(tx, c, u, 'agregar_empleado', 'planilla', pl.id, { empleado_id });
  });
  return c.json({ ok: true });
});
planilla.delete('/planillas/:id/renglones/:rid', gestiona, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id')); editable(pl);
    const r = await tx.query('delete from planilla_empleados where id = $1 and planilla_id = $2', [c.req.param('rid'), pl.id]);
    if (!r.rowCount) throw error(404, 'Empleado no encontrado en la planilla.');
    await auditar(tx, c, u, 'quitar_empleado', 'planilla', pl.id, { renglon: c.req.param('rid') });
  });
  return c.json({ ok: true });
});

/** Mueve los saldos de los descuentos con deuda total (al aprobar se descuentan; al reabrir o anular se devuelven). */
async function moverSaldos(tx: Tx, planillaId: string, signo: 1 | -1) {
  await tx.query(`update descuentos_recurrentes d set saldo = greatest(0, d.saldo - $2 * x.monto)
    from (select descuento_id, sum(monto) as monto from planilla_lineas where planilla_id = $1 and descuento_id is not null group by descuento_id) x
    where d.id = x.descuento_id and d.saldo is not null`, [planillaId, signo]);
}

planilla.post('/planillas/:id/aprobar', aprueba, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id')); editable(pl);
    const neg = await una<{ n: number }>(tx, 'select count(*)::int as n from planilla_empleados where planilla_id = $1 and neto < 0', [pl.id]);
    if (neg!.n) throw error(400, `Hay ${neg!.n} empleado(s) con neto negativo: corrige sus descuentos antes de aprobar.`);
    const n = await una<{ n: number }>(tx, 'select count(*)::int as n from planilla_empleados where planilla_id = $1', [pl.id]);
    if (!n!.n) throw error(400, 'La planilla no tiene empleados.');
    await moverSaldos(tx, pl.id, 1);
    await tx.query("update planillas set estado = 'aprobada', aprobado_por = $2, aprobado_en = now(), parametros = $3 where id = $1",
      [pl.id, u.id, JSON.stringify(await paramPlanilla(tx, u.empresa_id!))]);
    await auditar(tx, c, u, 'aprobar', 'planilla', pl.id, { descripcion: pl.descripcion });
  });
  return c.json({ ok: true });
});
planilla.post('/planillas/:id/reabrir', aprueba, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    if (pl.estado !== 'aprobada') throw error(409, 'Solo se reabren planillas aprobadas (no pagadas).');
    await moverSaldos(tx, pl.id, -1);
    await tx.query("update planillas set estado = 'borrador', aprobado_por = null, aprobado_en = null where id = $1", [pl.id]);
    await auditar(tx, c, u, 'reabrir', 'planilla', pl.id, {});
  });
  return c.json({ ok: true });
});
planilla.post('/planillas/:id/pagar', aprueba, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    if (pl.estado !== 'aprobada') throw error(409, 'Primero aprueba la planilla.');
    await tx.query("update planillas set estado = 'pagada', pagado_en = now() where id = $1", [pl.id]);
    await auditar(tx, c, u, 'pagar', 'planilla', pl.id, {});
  });
  return c.json({ ok: true });
});
planilla.post('/planillas/:id/anular', aprueba, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    if (pl.estado === 'pagada') throw error(409, 'Una planilla pagada no se anula: haz una planilla especial de ajuste.');
    if (pl.estado === 'anulada') throw error(409, 'La planilla ya está anulada.');
    if (pl.estado === 'aprobada') await moverSaldos(tx, pl.id, -1);
    await tx.query("update planillas set estado = 'anulada' where id = $1", [pl.id]);
    await auditar(tx, c, u, 'anular', 'planilla', pl.id, {});
  });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Archivo ACH
type Columna = { campo: string; titulo?: string; ancho?: number; relleno?: string; alinear?: 'izq' | 'der' };
const CAMPOS_ACH = ['cedula', 'nombre', 'ruta', 'cuenta', 'tipo_cuenta', 'monto', 'referencia', 'fecha_pago', 'secuencia', 'tipo_transaccion', 'correo', 'codigo_empleado'] as const;
export const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '');

planilla.get('/formatos', ver, async (c) =>
  c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, 'select * from formatos_banco order by nombre'))));
const formatoEsquema = z.object({
  nombre: texto(80).min(2), separador: z.enum([',', ';', '|', 'tab', 'fijo']), encabezado: z.boolean(),
  columnas: z.array(z.object({ campo: z.enum(CAMPOS_ACH), titulo: textoOpc(40).transform((v) => v ?? undefined),
    ancho: z.number().int().min(1).max(200).nullish().transform((v) => v ?? undefined), relleno: z.string().max(1).nullish().transform((v) => v || undefined),
    alinear: z.enum(['izq', 'der']).nullish().transform((v) => v ?? undefined) })).min(1).max(20),
  formato_monto: z.enum(['decimal', 'centavos']), codigo_ahorro: texto(5), codigo_corriente: texto(5),
  extension: z.enum(['txt', 'csv']), nota: textoOpc(300), activo: z.boolean().default(true),
}).refine((x) => x.separador !== 'fijo' || x.columnas.every((k) => k.ancho), { message: 'En el formato de ancho fijo cada columna necesita su ancho.' });
planilla.post('/formatos', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, formatoEsquema);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const x = await una<{ id: string }>(tx, `insert into formatos_banco (empresa_id, nombre, separador, encabezado, columnas, formato_monto, codigo_ahorro, codigo_corriente, extension, nota, activo)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (empresa_id, nombre) do nothing returning id`,
      [u.empresa_id, d.nombre, d.separador, d.encabezado, JSON.stringify(d.columnas), d.formato_monto, d.codigo_ahorro, d.codigo_corriente, d.extension, d.nota, d.activo]);
    if (!x) throw error(409, 'Ya existe un formato con ese nombre.');
    await auditar(tx, c, u, 'crear', 'formato_banco', x.id, { nombre: d.nombre });
    return x;
  }));
});
planilla.put('/formatos/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, formatoEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query(`update formatos_banco set nombre = $2, separador = $3, encabezado = $4, columnas = $5, formato_monto = $6, codigo_ahorro = $7,
      codigo_corriente = $8, extension = $9, nota = $10, activo = $11 where id = $1`,
      [c.req.param('id'), d.nombre, d.separador, d.encabezado, JSON.stringify(d.columnas), d.formato_monto, d.codigo_ahorro, d.codigo_corriente, d.extension, d.nota, d.activo]);
    if (!r.rowCount) throw error(404, 'Formato no encontrado.');
    await auditar(tx, c, u, 'editar', 'formato_banco', c.req.param('id'), { nombre: d.nombre });
  });
  return c.json({ ok: true });
});

export type FormatoAch = { nombre: string; separador: string; encabezado: boolean; columnas: Columna[]; formato_monto: string; codigo_ahorro: string; codigo_corriente: string; extension: string };
export type FilaAch = { cedula: string; nombre: string; ruta: string | null; cuenta: Buffer | null; tipo_cuenta: string | null; monto: number; correo: string | null; codigo: string | null };

/** Arma el contenido del archivo ACH con el formato del banco. Si a alguien le falta un dato bancario, no genera nada. */
export function armarAch(f: FormatoAch, filas: FilaAch[], ref: string, fechaPago: string): { contenido: string; total: number } {
  const faltan = filas.filter((x) => !x.ruta || !x.cuenta || !x.tipo_cuenta).map((x) => x.nombre);
  if (faltan.length) throw error(400, `Faltan datos bancarios (ruta ACH del banco, cuenta o tipo) de: ${faltan.slice(0, 8).join(', ')}${faltan.length > 8 ? '…' : ''}. Complétalos en Entidades o en el pago del empleado.`);
  const valor = (x: FilaAch, campo: string, i: number): string => {
    switch (campo) {
      case 'cedula': return sinAcentos(x.cedula);
      case 'nombre': return sinAcentos(x.nombre).toUpperCase();
      case 'ruta': return x.ruta!;
      case 'cuenta': return cuentaTexto(x.cuenta) ?? '';
      case 'tipo_cuenta': return x.tipo_cuenta === 'corriente' ? f.codigo_corriente : f.codigo_ahorro;
      case 'monto': return f.formato_monto === 'centavos' ? String(Math.round(x.monto * 100)) : x.monto.toFixed(2);
      case 'referencia': return ref;
      case 'fecha_pago': return fechaPago.replace(/-/g, '');
      case 'secuencia': return String(i + 1);
      case 'tipo_transaccion': return 'C';
      case 'correo': return x.correo ?? '';
      case 'codigo_empleado': return x.codigo ?? '';
      default: return '';
    }
  };
  const sep = f.separador === 'tab' ? '\t' : f.separador;
  const celda = (k: Columna, v: string) => {
    if (f.separador !== 'fijo') return v.includes(sep) || v.includes('"') ? `"${v.replace(/"/g, '""')}"` : v;
    const s = v.slice(0, k.ancho!);
    const r = k.relleno ?? ' ';
    return k.alinear === 'der' ? s.padStart(k.ancho!, r) : s.padEnd(k.ancho!, r);
  };
  const lineas = filas.map((x, i) => f.columnas.map((k) => celda(k, valor(x, k.campo, i))).join(f.separador === 'fijo' ? '' : sep));
  if (f.encabezado && f.separador !== 'fijo') lineas.unshift(f.columnas.map((k) => k.titulo ?? k.campo).join(sep));
  return { contenido: lineas.join('\r\n') + '\r\n', total: r2(filas.reduce((t, x) => t + x.monto, 0)) };
}

/**
 * Genera el archivo para el pago masivo por ACH en la banca en línea. Incluye a los empleados que cobran por ACH y,
 * si se pide, el pago a las entidades (financieras, pensiones) con cuenta registrada. Si falta un dato, no genera nada.
 */
planilla.get('/planillas/:id/ach', aprueba, async (c) => {
  const u = c.get('usuario');
  const q = c.req.query();
  const res = await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    if (pl.estado !== 'aprobada' && pl.estado !== 'pagada') throw error(409, 'Aprueba la planilla antes de generar el archivo del banco.');
    const f = await una<FormatoAch>(tx, 'select * from formatos_banco where id = $1 and activo', [q.formato_id]);
    if (!f) throw error(400, 'Elige el formato del banco.');
    const ref = sinAcentos(q.referencia || pl.descripcion).toUpperCase().slice(0, 80);
    const filas = await varias<FilaAch>(tx, `
      select e.cedula, e.nombres || ' ' || e.apellidos as nombre, b.ruta_ach as ruta, pe.cuenta, pe.tipo_cuenta, pe.neto::float as monto, e.correo, e.codigo
        from planilla_empleados pe join empleados e on e.id = pe.empleado_id left join entidades b on b.id = pe.banco_id
       where pe.planilla_id = $1 and pe.forma_pago = 'ach' and pe.neto > 0 order by e.apellidos, e.nombres`, [pl.id]);
    if (q.entidades === '1') {
      filas.push(...await varias<FilaAch>(tx, `
        select coalesce(en.ruc, '') as cedula, en.nombre, b.ruta_ach as ruta, en.cuenta, en.tipo_cuenta, sum(l.monto)::float as monto, null as correo, null as codigo
          from planilla_lineas l join entidades en on en.id = l.entidad_id left join entidades b on b.id = en.banco_id
         where l.planilla_id = $1 and en.cuenta is not null group by en.id, b.ruta_ach order by en.nombre`, [pl.id]));
    }
    if (!filas.length) throw error(400, 'No hay pagos por ACH en esta planilla.');
    const { contenido, total } = armarAch(f, filas, ref, pl.fecha_pago);
    await auditar(tx, c, u, 'generar_ach', 'planilla', pl.id, { formato: f.nombre, pagos: filas.length, total });
    return { contenido, nombre: `ACH_${pl.fecha_pago}_${sinAcentos(pl.descripcion).replace(/\W+/g, '_').slice(0, 40)}.${f.extension}`, pagos: filas.length, total };
  });
  return c.body(res.contenido, 200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Disposition': `attachment; filename="${res.nombre}"`,
    'X-Pagos': String(res.pagos), 'X-Total': res.total.toFixed(2),
  });
});

// ------------------------------------------------------------------ Cheques
planilla.post('/planillas/:id/cheques', aprueba, async (c) => {
  const u = c.get('usuario');
  const { inicial } = await cuerpo(c, z.object({ inicial: z.number().int().min(1).max(999_999_999) }));
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    if (pl.estado !== 'aprobada' && pl.estado !== 'pagada') throw error(409, 'Aprueba la planilla antes de numerar los cheques.');
    const filas = await varias<{ id: string }>(tx, `select pe.id from planilla_empleados pe join empleados e on e.id = pe.empleado_id
      where pe.planilla_id = $1 and pe.forma_pago = 'cheque' and pe.neto > 0 order by e.apellidos, e.nombres`, [pl.id]);
    for (const [i, f] of filas.entries()) await tx.query("update planilla_empleados set numero_cheque = $2, cheque_estado = 'emitido' where id = $1", [f.id, String(inicial + i)]);
    await auditar(tx, c, u, 'numerar_cheques', 'planilla', pl.id, { inicial, cantidad: filas.length });
    return { cheques: filas.length };
  });
  return c.json(r);
});
planilla.get('/planillas/:id/cheques', aprueba, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    const filas = await varias<{ neto: number } & Record<string, unknown>>(tx, `select pe.id, pe.numero_cheque, e.nombres || ' ' || e.apellidos as beneficiario, e.cedula, pe.neto::float as neto
      from planilla_empleados pe join empleados e on e.id = pe.empleado_id
      where pe.planilla_id = $1 and pe.forma_pago = 'cheque' and pe.neto > 0 order by pe.numero_cheque nulls last, e.apellidos`, [pl.id]);
    const emp = await una<{ nombre: string; razon_social: string | null }>(tx, 'select nombre, razon_social from empresas where id = $1', [u.empresa_id]);
    return { planilla: pl, empresa: emp?.razon_social || emp?.nombre, cheques: filas.map((f) => ({ ...f, en_letras: enLetras(f.neto) })) };
  }));
});

/** Listado de cheques en texto (CSV): número, beneficiario, cédula, monto y monto en letras. */
planilla.get('/planillas/:id/cheques/listado', aprueba, async (c) => {
  const u = c.get('usuario');
  const r = await conEmpresa(empresaDe(c.get('usuario')), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    const filas = await varias<{ numero_cheque: string | null; beneficiario: string; cedula: string; neto: number }>(tx, `
      select pe.numero_cheque, e.nombres || ' ' || e.apellidos as beneficiario, e.cedula, pe.neto::float as neto
        from planilla_empleados pe join empleados e on e.id = pe.empleado_id
       where pe.planilla_id = $1 and pe.forma_pago = 'cheque' and pe.neto > 0 order by pe.numero_cheque nulls last, e.apellidos`, [pl.id]);
    await auditar(tx, c, u, 'listado_cheques', 'planilla', pl.id, { cheques: filas.length });
    const campo = (v: string) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lineas = ['Cheque,Beneficiario,Cedula,Monto,Monto en letras,Fecha,Concepto',
      ...filas.map((f) => [f.numero_cheque ?? '', f.beneficiario, f.cedula, f.neto.toFixed(2), enLetras(f.neto), pl.fecha_pago, pl.descripcion].map(campo).join(','))];
    return { texto: '﻿' + lineas.join('\r\n') + '\r\n', nombre: `cheques_${pl.fecha_pago}.txt` };
  });
  return c.body(r.texto, 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${r.nombre}"` });
});

// ------------------------------------------------------------------ Modelos de cheque (posición de cada dato sobre el cheque del banco)
const CAMPOS_CHEQUE = ['numero', 'fecha', 'beneficiario', 'monto', 'letras', 'concepto', 'cedula'] as const;
const posicion = z.object({ x: z.number().min(0).max(300), y: z.number().min(0).max(300), ancho: z.number().min(5).max(300), tam: z.number().min(6).max(24), visible: z.boolean() });
const formatoChequeEsquema = z.object({
  nombre: texto(80).min(2), ancho_mm: z.number().min(80).max(300), alto_mm: z.number().min(40).max(300),
  campos: z.object(Object.fromEntries(CAMPOS_CHEQUE.map((k) => [k, posicion])) as Record<(typeof CAMPOS_CHEQUE)[number], typeof posicion>),
  activo: z.boolean().default(true),
});
planilla.get('/formatos-cheque', ver, async (c) =>
  c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, `select id, nombre, ancho_mm::float as ancho_mm, alto_mm::float as alto_mm, campos, activo,
    fondo is not null as tiene_fondo from formatos_cheque order by activo desc, nombre`))));
planilla.post('/formatos-cheque', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, formatoChequeEsquema);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const x = await una<{ id: string }>(tx, `insert into formatos_cheque (empresa_id, nombre, ancho_mm, alto_mm, campos, activo) values ($1,$2,$3,$4,$5,$6)
      on conflict (empresa_id, nombre) do nothing returning id`, [u.empresa_id, d.nombre, d.ancho_mm, d.alto_mm, JSON.stringify(d.campos), d.activo]);
    if (!x) throw error(409, 'Ya existe un modelo de cheque con ese nombre.');
    await auditar(tx, c, u, 'crear', 'formato_cheque', x.id, { nombre: d.nombre });
    return x;
  }));
});
planilla.put('/formatos-cheque/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, formatoChequeEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query('update formatos_cheque set nombre = $2, ancho_mm = $3, alto_mm = $4, campos = $5, activo = $6 where id = $1',
      [c.req.param('id'), d.nombre, d.ancho_mm, d.alto_mm, JSON.stringify(d.campos), d.activo]);
    if (!r.rowCount) throw error(404, 'Modelo de cheque no encontrado.');
    await auditar(tx, c, u, 'editar', 'formato_cheque', c.req.param('id'), { nombre: d.nombre });
  });
  return c.json({ ok: true });
});
/** Imagen del cheque del banco (escaneo), para ver cómo quedará antes de imprimir. */
planilla.post('/formatos-cheque/:id/fondo', gestiona, async (c) => {
  const u = c.get('usuario');
  const { imagen } = await cuerpo(c, z.object({ imagen: z.string().max(6_000_000) }));
  const img = decodificarImagen(imagen, 4 * 1024 * 1024);
  if (!img) throw error(400, 'Sube una imagen JPG o PNG del cheque (máximo 4 MB).');
  const clave = await almacen.guardar(`${u.empresa_id}/cheques`, img.datos, img.tipo);
  const anterior = await conEmpresa(empresaDe(u), async (tx) => {
    const f = await una<{ fondo: string | null }>(tx, 'select fondo from formatos_cheque where id = $1', [c.req.param('id')]);
    if (!f) throw error(404, 'Modelo de cheque no encontrado.');
    await tx.query('update formatos_cheque set fondo = $2, fondo_tipo = $3 where id = $1', [c.req.param('id'), clave, img.tipo === 'png' ? 'image/png' : 'image/jpeg']);
    await auditar(tx, c, u, 'fondo', 'formato_cheque', c.req.param('id'), {});
    return f.fondo;
  });
  if (anterior) await almacen.borrar(anterior);
  return c.json({ ok: true });
});
planilla.delete('/formatos-cheque/:id/fondo', gestiona, async (c) => {
  const u = c.get('usuario');
  const anterior = await conEmpresa(empresaDe(u), async (tx) => {
    const f = await una<{ fondo: string | null }>(tx, 'select fondo from formatos_cheque where id = $1', [c.req.param('id')]);
    await tx.query('update formatos_cheque set fondo = null, fondo_tipo = null where id = $1', [c.req.param('id')]);
    return f?.fondo;
  });
  if (anterior) await almacen.borrar(anterior);
  return c.json({ ok: true });
});
planilla.get('/formatos-cheque/:id/fondo', ver, async (c) => {
  const f = await conEmpresa(empresaDe(c.get('usuario')), (tx) => una<{ fondo: string | null; fondo_tipo: string | null }>(tx,
    'select fondo, fondo_tipo from formatos_cheque where id = $1', [c.req.param('id')]));
  const datos = f?.fondo ? await almacen.leer(f.fondo) : null;
  if (!datos) return c.json({ error: 'Sin imagen' }, 404);
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': f!.fondo_tipo ?? 'image/jpeg', 'Cache-Control': 'private, max-age=60' });
});

// ------------------------------------------------------------------ Comprobantes y Excel
async function comprobantes(tx: Tx, planillaId: string, empleadoId?: string) {
  const renglones = await varias<{ id: string } & Record<string, unknown>>(tx, `
    select pe.id, e.codigo, e.cedula, e.nombres || ' ' || e.apellidos as nombre, e.cargo, e.seguro_social, pe.tipo_trabajador, pe.salario_base,
           pe.total_ingresos, pe.total_descuentos, pe.neto, pe.forma_pago, b.nombre as banco, pe.numero_cheque
      from planilla_empleados pe join empleados e on e.id = pe.empleado_id left join entidades b on b.id = pe.banco_id
     where pe.planilla_id = $1 and ($2::uuid is null or pe.empleado_id = $2) order by e.apellidos, e.nombres`, [planillaId, empleadoId ?? null]);
  const lineas = await varias<{ renglon_id: string }>(tx, `select renglon_id, codigo, nombre, tipo, cantidad, monto, nota from planilla_lineas
    where planilla_id = $1 order by case tipo when 'ingreso' then 0 when 'legal' then 1 else 2 end, origen <> 'sistema', id`, [planillaId]);
  return renglones.map((r) => ({ ...r, lineas: lineas.filter((l) => l.renglon_id === r.id) }));
}
planilla.get('/planillas/:id/comprobantes', ver, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    const emp = await una<{ nombre: string; razon_social: string | null; ruc: string | null; dv: string | null }>(tx, 'select nombre, razon_social, ruc, dv from empresas where id = $1', [u.empresa_id]);
    return { planilla: pl, empresa: emp, comprobantes: await comprobantes(tx, pl.id, c.req.query('empleado_id') || undefined) };
  }));
});

planilla.get('/planillas/:id/excel', ver, async (c) => {
  const u = c.get('usuario');
  const { pl, filas, conceptos } = await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    const filas = await comprobantes(tx, pl.id);
    const conceptos = await varias<{ codigo: string; nombre: string; tipo: string }>(tx, `select distinct on (codigo) codigo, nombre, tipo from planilla_lineas
      where planilla_id = $1 order by codigo, id`, [pl.id]);
    await auditar(tx, c, u, 'exportar', 'planilla', pl.id, {});
    return { pl, filas, conceptos };
  });
  const orden = [...conceptos].sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'ingreso' ? -1 : b.tipo === 'ingreso' ? 1 : a.tipo === 'legal' ? -1 : 1));
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet('Planilla');
  h.addRow([`${pl.descripcion} · del ${pl.desde} al ${pl.hasta} · pago ${pl.fecha_pago} · ${pl.estado}`]).font = { bold: true, size: 13 };
  h.addRow([]);
  const cab = ['Código', 'Cédula', 'Nombre', 'Cargo', 'Salario base', ...orden.map((k) => k.nombre), 'Total ingresos', 'Total descuentos', 'Neto', 'Forma de pago', 'Banco', 'Cheque'];
  const fc = h.addRow(cab); fc.font = { bold: true }; fc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
  for (const f of filas as unknown as Array<Record<string, unknown> & { lineas: Array<{ codigo: string; monto: number }> }>) {
    const monto = (cod: string) => r2(f.lineas.filter((l) => l.codigo === cod).reduce((s, l) => s + Number(l.monto), 0)) || null;
    h.addRow([f.codigo, f.cedula, f.nombre, f.cargo, Number(f.salario_base), ...orden.map((k) => monto(k.codigo)), Number(f.total_ingresos),
      Number(f.total_descuentos), Number(f.neto), f.forma_pago, f.banco, f.numero_cheque]);
  }
  const ultima = h.lastRow!.number;
  const tot = h.addRow(['', '', 'TOTALES', '', ...Array(cab.length - 7).fill(null), null, null, null]);
  for (let col = 5; col <= cab.length - 3; col++) {
    const letra = h.getColumn(col).letter;
    tot.getCell(col).value = { formula: `SUM(${letra}4:${letra}${ultima})` };
  }
  tot.font = { bold: true };
  h.columns.forEach((col, i) => { col.width = i === 2 ? 32 : i === 3 ? 24 : 14; if (i >= 4 && i <= cab.length - 4) col.numFmt = '#,##0.00'; });
  h.views = [{ state: 'frozen', ySplit: 3, xSplit: 3 }];
  const buf = await libro.xlsx.writeBuffer();
  return c.body(new Uint8Array(buf as ArrayBuffer), 200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="planilla_${pl.fecha_pago}.xlsx"`,
  });
});

// ================================================================== Portal: mis comprobantes de pago
export const misPagos = new Hono<Vars>();
misPagos.use('*', requiereSesion, requiereModulo('planilla'), requierePermiso('portal'));
misPagos.get('/', async (c) => {
  const u = c.get('usuario');
  if (!u.empleado_id) return c.json([]);
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `
    select x.id as planilla_id, x.descripcion, x.desde, x.hasta, x.fecha_pago, x.tipo, pe.total_ingresos, pe.total_descuentos, pe.neto
      from planilla_empleados pe join planillas x on x.id = pe.planilla_id
     where pe.empleado_id = $1 and x.estado in ('aprobada', 'pagada') order by x.fecha_pago desc limit 60`, [u.empleado_id])));
});
misPagos.get('/:planillaId', async (c) => {
  const u = c.get('usuario');
  if (!u.empleado_id) throw error(404, 'No encontrado.');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await una<Pl>(tx, "select id, empresa_id, tipo, frecuencia, desde, hasta, estado, fecha_pago, descripcion from planillas where id = $1 and estado in ('aprobada', 'pagada')", [c.req.param('planillaId')]);
    if (!pl) throw error(404, 'Comprobante no encontrado.');
    const [comp] = await comprobantes(tx, pl.id, u.empleado_id!);
    if (!comp) throw error(404, 'Comprobante no encontrado.');
    const emp = await una(tx, 'select nombre, razon_social, ruc, dv from empresas where id = $1', [u.empresa_id]);
    return { planilla: pl, empresa: emp, comprobantes: [comp] };
  }));
});

export type { ParamPlanilla };
