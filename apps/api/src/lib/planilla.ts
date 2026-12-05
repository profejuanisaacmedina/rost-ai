// Motor de cálculo de planilla (Panamá). Las tasas son PARÁMETROS por empresa (empresas.config.planilla)
// y deben validarse con un contador. Valores iniciales, noviembre de 2026:
//   CSS trabajador 9.75 % · CSS patronal 13.25 % (Ley 462 de 2025, hasta feb. 2027) · Seguro Educativo 1.25 % / 1.5 %
//   Décimo tercer mes: CSS 7.25 % trabajador y 10.75 % patronal, sin Seguro Educativo
//   ISR (DGI): 0 % hasta B/.11,000; 15 % del excedente hasta B/.50,000; B/.5,850 + 25 % del excedente de B/.50,000.
//   Retención del ISR: el ingreso del período se proyecta al año con 13 meses (incluye el décimo) y el impuesto
//   anual se reparte en 13 pagos mensuales (26 quincenales).
import { una, varias, type Tx } from './db.js';

export type Frecuencia = 'semanal' | 'quincenal' | 'mensual';
export const PERIODOS_ANIO: Record<Frecuencia, number> = { semanal: 52, quincenal: 24, mensual: 12 };

export interface Tramo { desde: number; hasta: number | null; tasa: number; fijo: number }
export interface ParamPlanilla {
  css_empleado: number; css_patronal: number;
  se_empleado: number; se_patronal: number;
  riesgo_profesional: number;
  css_decimo_empleado: number; css_decimo_patronal: number;
  isr_tramos: Tramo[];
  isr_meses: number;            // meses con que se proyecta el ingreso anual (13 = incluye el décimo)
  alerta_neto_pct: number;      // avisa si el neto queda por debajo de este % de los ingresos
  cheque_vigencia_dias: number; // un cheque emitido y no entregado ni cobrado después de estos días se marca como vencido
  /** Entidad estatal descentralizada: la planilla llega hasta CSS, SE e ISR (sin descuentos automáticos) y paga la Contraloría. */
  contraloria?: boolean;
}
export const PARAM_PLANILLA: ParamPlanilla = {
  css_empleado: 9.75, css_patronal: 13.25, se_empleado: 1.25, se_patronal: 1.5, riesgo_profesional: 0.98,
  css_decimo_empleado: 7.25, css_decimo_patronal: 10.75,
  isr_tramos: [{ desde: 11000, hasta: 50000, tasa: 15, fijo: 0 }, { desde: 50000, hasta: null, tasa: 25, fijo: 5850 }],
  isr_meses: 13, alerta_neto_pct: 50, cheque_vigencia_dias: 180,
};

export async function paramPlanilla(tx: Tx, empresaId: string): Promise<ParamPlanilla> {
  const e = await una<{ p: Partial<ParamPlanilla> | null; tipo_estatal: string | null }>(tx,
    "select config->'planilla' as p, tipo_estatal from empresas where id = $1", [empresaId]);
  return { ...PARAM_PLANILLA, ...(e?.p ?? {}), contraloria: e?.tipo_estatal === 'descentralizada' };
}

export const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

/** Impuesto anual según los tramos. */
export function impuestoAnual(renta: number, tramos: Tramo[]): number {
  const t = [...tramos].sort((a, b) => b.desde - a.desde).find((x) => renta > x.desde);
  return t ? t.fijo + (renta - t.desde) * t.tasa / 100 : 0;
}

/** Retención de ISR de un período: proyecta al año (con el décimo) y reparte entre los pagos del año. */
export function isrPeriodo(base: number, f: Frecuencia, p: ParamPlanilla): number {
  if (base <= 0) return 0;
  const n = PERIODOS_ANIO[f];
  const mensual = base * n / 12;
  const anual = mensual * p.isr_meses;
  const pagos = p.isr_meses * n / 12;      // mensual 13, quincenal 26, semanal ~56.3
  return r2(impuestoAnual(anual, p.isr_tramos) / pagos);
}

/** Salario del período para salario fijo mensual, proporcional si ingresó o salió dentro del período (base 30 días). */
export function salarioPeriodo(mensual: number, f: Frecuencia, desde: string, hasta: string, ingreso: string | null): { monto: number; dias: number | null } {
  const completo = f === 'mensual' ? mensual : f === 'quincenal' ? mensual / 2 : mensual * 12 / 52;
  if (!ingreso || ingreso <= desde) return { monto: r2(completo), dias: null };
  if (ingreso > hasta) return { monto: 0, dias: 0 };
  const dias = Math.round((Date.parse(hasta) - Date.parse(ingreso)) / 86400000) + 1;
  const total = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86400000) + 1;
  return { monto: r2(completo * Math.min(dias, total) / total), dias };
}

export interface Linea {
  concepto_id: string | null; codigo: string; nombre: string; tipo: 'ingreso' | 'descuento' | 'legal';
  cantidad: number | null; monto: number; afecta_css: boolean; afecta_se: boolean; afecta_isr: boolean;
  entidad_id: string | null; descuento_id: string | null; origen: 'sistema' | 'manual' | 'recurrente'; nota: string | null;
}

interface Renglon {
  id: string; empleado_id: string; tipo_trabajador: string; salario_base: number; sobresueldo: number; tarifa_hora: number;
  exento_isr: boolean; retencion_pct: number; tipo_salario: string; fecha_ingreso: string | null;
}
interface Planilla { id: string; empresa_id: string; tipo: 'regular' | 'decimo' | 'especial'; frecuencia: Frecuencia; desde: string; hasta: string }

const linea = (x: Partial<Linea> & Pick<Linea, 'codigo' | 'nombre' | 'tipo' | 'monto'>): Linea => ({
  concepto_id: null, cantidad: null, afecta_css: false, afecta_se: false, afecta_isr: false,
  entidad_id: null, descuento_id: null, origen: 'sistema', nota: null, ...x,
});

/**
 * Recalcula un renglón: conserva las líneas manuales, rehace las de sistema (salario, deducciones legales)
 * y las de descuentos automáticos, y guarda totales, aportes patronales y alertas.
 */
export async function calcularRenglon(tx: Tx, pl: Planilla, r: Renglon, p: ParamPlanilla): Promise<void> {
  const manuales = await varias<Linea & { id: number }>(tx, "select * from planilla_lineas where renglon_id = $1 and origen = 'manual' order by id", [r.id]);
  await tx.query("delete from planilla_lineas where renglon_id = $1 and origen <> 'manual'", [r.id]);
  const lineas: Linea[] = [];
  const conceptos = await varias<{ id: string; codigo: string; nombre: string }>(tx, "select id, codigo, nombre from conceptos_planilla where codigo in ('SAL', 'HOR', 'SSU')");
  const SAL = conceptos.find((c) => c.codigo === 'SAL');
  const SSU = conceptos.find((c) => c.codigo === 'SSU');
  const profesional = r.tipo_trabajador === 'servicios_profesionales';

  // 1) Ingreso principal
  if (pl.tipo === 'regular' && r.tipo_salario === 'fijo') {
    const s = salarioPeriodo(r.salario_base, pl.frecuencia, pl.desde, pl.hasta, r.fecha_ingreso);
    lineas.push(linea({ concepto_id: SAL?.id ?? null, codigo: 'SAL', nombre: profesional ? 'Honorarios' : 'Salario', tipo: 'ingreso', monto: s.monto,
      afecta_css: !profesional, afecta_se: !profesional, afecta_isr: !profesional, nota: s.dias !== null ? `Proporcional: ${s.dias} días (ingresó el ${r.fecha_ingreso})` : null }));
    // Sobresueldo (sector público): mismo período y proporción que el salario; paga CSS, SE e ISR
    const sobresueldo = Number(r.sobresueldo) || 0;
    if (!profesional && sobresueldo > 0) {
      const ss = salarioPeriodo(sobresueldo, pl.frecuencia, pl.desde, pl.hasta, r.fecha_ingreso);
      if (ss.monto > 0) lineas.push(linea({ concepto_id: SSU?.id ?? null, codigo: 'SSU', nombre: 'Sobresueldo', tipo: 'ingreso', monto: ss.monto,
        afecta_css: true, afecta_se: true, afecta_isr: true, nota: ss.dias !== null ? `Proporcional: ${ss.dias} días` : null }));
    }
  } else if (pl.tipo === 'decimo') {
    // Décimo tercer mes: 1/12 de lo devengado (base de CSS) en las planillas regulares del período
    const b = await una<{ base: number; n: number }>(tx, `
      select coalesce(sum(pe.base_css), 0)::float as base, count(*)::int as n
        from planilla_empleados pe join planillas x on x.id = pe.planilla_id
       where pe.empleado_id = $1 and x.tipo = 'regular' and x.estado in ('aprobada', 'pagada') and x.hasta between $2 and $3`,
      [r.empleado_id, pl.desde, pl.hasta]);
    lineas.push(linea({ codigo: 'D13', nombre: 'Décimo tercer mes', tipo: 'ingreso', monto: r2((b?.base ?? 0) / 12),
      afecta_css: true, afecta_isr: true, nota: `1/12 de B/. ${r2(b?.base ?? 0).toFixed(2)} devengados en ${b?.n ?? 0} planilla(s) del período` }));
  }

  // 2) Líneas manuales (horas extra, bonos, vales, ausencias...): las de horas se valorizan con la tarifa
  for (const m of manuales) {
    if (m.cantidad !== null && m.concepto_id) {
      const c = await una<{ factor: number | null }>(tx, 'select factor from conceptos_planilla where id = $1', [m.concepto_id]);
      if (c?.factor) m.monto = r2(m.cantidad * r.tarifa_hora * c.factor);
    }
    lineas.push(m);
  }

  // 3) Bases y deducciones legales
  const suma = (f: (l: Linea) => boolean) => r2(lineas.filter(f).reduce((s, l) => s + (l.tipo === 'ingreso' ? l.monto : -l.monto), 0));
  const ingresos = r2(lineas.filter((l) => l.tipo === 'ingreso').reduce((s, l) => s + l.monto, 0));
  const baseCss = profesional ? 0 : Math.max(0, suma((l) => l.afecta_css));
  const baseSe = profesional || pl.tipo === 'decimo' ? 0 : Math.max(0, suma((l) => l.afecta_se));
  const baseIsr = profesional ? 0 : Math.max(0, suma((l) => l.afecta_isr));
  const tasaCss = pl.tipo === 'decimo' ? p.css_decimo_empleado : p.css_empleado;
  const css = r2(baseCss * tasaCss / 100);
  const se = r2(baseSe * p.se_empleado / 100);
  let isr = 0;
  if (!profesional && !r.exento_isr) {
    if (pl.tipo === 'decimo') {
      // Tasa efectiva anual del trabajador aplicada al décimo
      const mensual = Number(r.salario_base) + (Number(r.sobresueldo) || 0);
      const anual = mensual * p.isr_meses;
      isr = anual > 0 ? r2(baseIsr * impuestoAnual(anual, p.isr_tramos) / anual) : 0;
    } else isr = isrPeriodo(baseIsr, pl.frecuencia, p);
  }
  if (css) lineas.push(linea({ codigo: 'CSS', nombre: `Seguro Social (${tasaCss} %)`, tipo: 'legal', monto: css }));
  if (se) lineas.push(linea({ codigo: 'SE', nombre: `Seguro Educativo (${p.se_empleado} %)`, tipo: 'legal', monto: se }));
  if (isr) lineas.push(linea({ codigo: 'ISR', nombre: 'Impuesto sobre la renta', tipo: 'legal', monto: isr }));
  if (profesional && r.retencion_pct > 0) {
    lineas.push(linea({ codigo: 'RET', nombre: `Retención sobre honorarios (${r.retencion_pct} %)`, tipo: 'legal', monto: r2(ingresos * r.retencion_pct / 100) }));
  }

  // 4) Descuentos automáticos (pensiones primero), sin dejar el neto negativo.
  //    En las entidades descentralizadas la planilla llega solo hasta los descuentos de ley.
  if (!p.contraloria) {
    const legales = r2(lineas.filter((l) => l.tipo === 'legal').reduce((s, l) => s + l.monto, 0));
    const manualesDesc = r2(lineas.filter((l) => l.tipo === 'descuento').reduce((s, l) => s + l.monto, 0));
    let disponible = r2(ingresos - legales - manualesDesc);
    const segunda = pl.frecuencia === 'quincenal' && Number(pl.hasta.slice(8, 10)) > 15;
    const recurrentes = await varias<{ id: string; concepto_id: string; codigo: string; nombre: string; entidad_id: string | null; entidad: string | null;
      referencia: string | null; modo: string; valor: number; aplicar: string; saldo: number | null }>(tx, `
      select d.id, d.concepto_id, c.codigo, c.nombre, d.entidad_id, en.nombre as entidad, d.referencia, d.modo, d.valor, d.aplicar, d.saldo
        from descuentos_recurrentes d join conceptos_planilla c on c.id = d.concepto_id left join entidades en on en.id = d.entidad_id
       where d.empleado_id = $1 and d.activo and d.desde <= $3 and (d.hasta is null or d.hasta >= $2) and (d.saldo is null or d.saldo > 0)
       order by d.prioridad, d.creado`, [r.empleado_id, pl.desde, pl.hasta]);
    const baseNeta = r2(ingresos - legales);
    for (const d of recurrentes) {
      if (pl.tipo === 'decimo' && d.codigo !== 'PEN') continue; // del décimo solo se descuentan pensiones alimenticias
      if (pl.frecuencia === 'quincenal' && ((d.aplicar === 'primera_quincena' && segunda) || (d.aplicar === 'segunda_quincena' && !segunda))) continue;
      let monto = d.modo === 'porcentaje' ? r2(baseNeta * d.valor / 100) : d.valor;
      if (d.saldo !== null) monto = Math.min(monto, d.saldo);
      const nota: string[] = [];
      if (d.referencia) nota.push(`Ref. ${d.referencia}`);
      if (monto > disponible) { nota.push(`reducido: el neto no alcanzaba (B/. ${monto.toFixed(2)})`); monto = Math.max(0, disponible); }
      if (monto <= 0) continue;
      disponible = r2(disponible - monto);
      lineas.push(linea({ concepto_id: d.concepto_id, codigo: d.codigo, nombre: d.entidad ? `${d.nombre} · ${d.entidad}` : d.nombre, tipo: 'descuento',
        monto: r2(monto), entidad_id: d.entidad_id, descuento_id: d.id, origen: 'recurrente', nota: nota.join(' · ') || null }));
    }
  }

  // 5) Totales, aportes del empleador y alertas
  const descuentos = r2(lineas.filter((l) => l.tipo !== 'ingreso').reduce((s, l) => s + l.monto, 0));
  const neto = r2(ingresos - descuentos);
  const patronal = profesional ? { css: 0, se: 0, rp: 0, total: 0 } : (() => {
    const c = r2(baseCss * (pl.tipo === 'decimo' ? p.css_decimo_patronal : p.css_patronal) / 100);
    const s = r2(baseSe * p.se_patronal / 100);
    const rp = pl.tipo === 'decimo' ? 0 : r2(baseCss * p.riesgo_profesional / 100);
    return { css: c, se: s, rp, total: r2(c + s + rp) };
  })();
  const alertas: string[] = [];
  if (neto < 0) alertas.push('El neto es negativo: revisa los descuentos.');
  else if (ingresos > 0 && neto < ingresos * p.alerta_neto_pct / 100) alertas.push(`El neto es menor al ${p.alerta_neto_pct} % de los ingresos.`);
  if (ingresos === 0) alertas.push('Sin ingresos en este período.');

  for (const l of lineas.filter((x) => x.origen !== 'manual')) {
    await tx.query(`insert into planilla_lineas (empresa_id, planilla_id, renglon_id, concepto_id, codigo, nombre, tipo, cantidad, monto,
      afecta_css, afecta_se, afecta_isr, entidad_id, descuento_id, origen, nota) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [pl.empresa_id, pl.id, r.id, l.concepto_id, l.codigo, l.nombre, l.tipo, l.cantidad, l.monto, l.afecta_css, l.afecta_se, l.afecta_isr,
        l.entidad_id, l.descuento_id, l.origen, l.nota]);
  }
  for (const m of manuales) await tx.query('update planilla_lineas set monto = $2 where id = $1', [m.id, m.monto]);
  await tx.query(`update planilla_empleados set total_ingresos = $2, base_css = $3, base_se = $4, base_isr = $5, css = $6, se = $7, isr = $8,
    total_descuentos = $9, neto = $10, patronal = $11, alertas = $12 where id = $1`,
    [r.id, ingresos, baseCss, baseSe, baseIsr, css, se, isr, descuentos, neto, JSON.stringify(patronal), alertas]);
}

/** Copia al renglón los datos de pago vigentes del empleado (salario, banco, cuenta) y recalcula. */
export async function refrescarRenglon(tx: Tx, pl: Planilla, renglonId: string, p: ParamPlanilla) {
  const r = await una<Renglon & { forma_pago: string }>(tx, `
    update planilla_empleados pe set tipo_trabajador = ep.tipo_trabajador, salario_base = ep.salario,
           sobresueldo = case when ep.tipo_salario = 'fijo' and ep.tipo_trabajador <> 'servicios_profesionales' then ep.sobresueldo else 0 end,
           tarifa_hora = case when ep.tipo_salario = 'por_hora' then ep.salario else round(ep.salario / ep.horas_mes, 4) end,
           forma_pago = ep.forma_pago, banco_id = ep.banco_id, tipo_cuenta = ep.tipo_cuenta, cuenta = ep.cuenta
      from empleado_pago ep join empleados e on e.id = ep.empleado_id
     where pe.id = $1 and ep.empleado_id = pe.empleado_id
     returning pe.id, pe.empleado_id, pe.tipo_trabajador, pe.salario_base, pe.sobresueldo, pe.tarifa_hora, ep.exento_isr, ep.retencion_pct, ep.tipo_salario,
               e.fecha_ingreso, pe.forma_pago`, [renglonId]);
  if (r) await calcularRenglon(tx, pl, r, p);
}

/** Agrega a la planilla a los empleados activos con datos de pago (de la misma frecuencia en las regulares). */
export async function poblarPlanilla(tx: Tx, pl: Planilla, p: ParamPlanilla, empleadoIds?: string[]) {
  const filas = await varias<{ id: string }>(tx, `
    insert into planilla_empleados (empresa_id, planilla_id, empleado_id, tipo_trabajador, salario_base, tarifa_hora, forma_pago)
    select $1, $2, e.id, ep.tipo_trabajador, ep.salario, 0, ep.forma_pago
      from empleados e join empleado_pago ep on ep.empleado_id = e.id
     where e.estado <> 'inactivo' and ep.salario > 0
       and ($3::text = 'decimo' or ep.frecuencia = $4)
       and ($3::text <> 'decimo' or ep.tipo_trabajador = 'planilla')
       and (e.fecha_ingreso is null or e.fecha_ingreso <= $5)
       and ($6::uuid[] is null or e.id = any($6))
    on conflict (planilla_id, empleado_id) do nothing
    returning id`, [pl.empresa_id, pl.id, pl.tipo, pl.frecuencia, pl.hasta, empleadoIds ?? null]);
  for (const f of filas) await refrescarRenglon(tx, pl, f.id, p);
  return filas.length;
}

/** Horas trabajadas de más según las marcaciones (sugerencia para las horas extra; RRHH decide). */
export async function horasDeMas(tx: Tx, empleadoId: string, desde: string, hasta: string) {
  const dias = await varias<{ fecha: string; trabajadas: number; jornada: number; dia_semana: number }>(tx, `
    with d as (
      select m.fecha,
             extract(epoch from (max(m.fecha_hora) filter (where m.tipo_efectivo = 'salida') - min(m.fecha_hora) filter (where m.tipo = 'entrada'))) / 3600 as bruto,
             coalesce(extract(epoch from (min(m.fecha_hora) filter (where m.tipo = 'fin_almuerzo') - min(m.fecha_hora) filter (where m.tipo = 'inicio_almuerzo'))) / 3600, 0) as almuerzo
        from marcaciones_v m where m.empleado_id = $1 and m.fecha between $2 and $3 group by m.fecha)
    select d.fecha, round((d.bruto - d.almuerzo)::numeric, 2)::float as trabajadas, extract(isodow from d.fecha)::int as dia_semana,
           round((extract(epoch from (j.salida - j.entrada)) / 3600 - coalesce(j.almuerzo_minutos, 0) / 60.0)::numeric, 2)::float as jornada
      from d join empleados e on e.id = $1 left join jornadas j on j.id = e.jornada_id
     where d.bruto is not null order by d.fecha`, [empleadoId, desde, hasta]);
  const detalle = dias.map((x) => ({ ...x, de_mas: r2(Math.max(0, x.trabajadas - (x.jornada ?? 8))) })).filter((x) => x.de_mas >= 0.25);
  return { total: r2(detalle.reduce((s, x) => s + x.de_mas, 0)), dias: detalle };
}

// ----------------------------------------------------------------- Montos en letras (cheques)
const UNIDADES = ['', 'UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE',
  'QUINCE', 'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE', 'VEINTE', 'VEINTIUNO', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO',
  'VEINTICINCO', 'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
const DECENAS = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
const CENTENAS = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];
function menorMil(n: number): string {
  if (n === 100) return 'CIEN';
  const c = Math.floor(n / 100), r = n % 100;
  const resto = r < 30 ? UNIDADES[r] : DECENAS[Math.floor(r / 10)] + (r % 10 ? ` Y ${UNIDADES[r % 10]}` : '');
  return [CENTENAS[c], resto].filter(Boolean).join(' ');
}
export function enLetras(monto: number): string {
  const entero = Math.floor(r2(monto)), cent = Math.round((r2(monto) - entero) * 100);
  const partes: string[] = [];
  const millones = Math.floor(entero / 1_000_000), miles = Math.floor((entero % 1_000_000) / 1000), resto = entero % 1000;
  if (millones) partes.push(millones === 1 ? 'UN MILLÓN' : `${menorMil(millones).replace(/UNO$/, 'UN')} MILLONES`);
  if (miles) partes.push(miles === 1 ? 'MIL' : `${menorMil(miles).replace(/UNO$/, 'UN')} MIL`);
  if (resto) partes.push(menorMil(resto));
  const texto = partes.length ? partes.join(' ') : 'CERO';
  return `${texto} BALBOAS CON ${String(cent).padStart(2, '0')}/100`;
}
