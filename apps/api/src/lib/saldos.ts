// Saldos del empleado: vacaciones, tiempo compensatorio, incapacidad y permisos (con las tardanzas justificadas).
// Los parámetros legales son configurables por empresa (empresas.config) y DEBEN validarse
// con un abogado laboral: valores iniciales según el Código de Trabajo de Panamá.
import { una, type Tx } from './db.js';

export interface Parametros {
  vacaciones_dias: number;          // días de vacaciones...
  vacaciones_meses: number;         // ...por cada N meses trabajados (Panamá: 30 por cada 11; otros países: p. ej. 15 por cada 12)
  incapacidad_dias_anuales: number; // licencia por enfermedad: días por año calendario; se reinician cada año (Panamá: 18)
  permisos_horas_anuales: number;   // permisos y tardanzas justificadas: horas por año calendario; se reinician cada año (144 = 18 días de 8 h)
  gravidez_prenatal_semanas: number;   // incapacidad por gravidez antes del parto
  gravidez_posnatal_semanas: number;   // y después del parto (Panamá: 6 + 8 = 14 semanas)
  paternidad_dias: number;             // licencia o incapacidad por paternidad
  paternidad_base_legal: string;
  fuero_maternidad_meses: number;   // duración del fuero de maternidad tras el reintegro
  fuero_paternidad_meses: number;   // 0 = sin fuero
  fuero_sindical_meses: number;
}
export const PREDETERMINADOS: Parametros = {
  vacaciones_dias: 30, vacaciones_meses: 11, incapacidad_dias_anuales: 18, permisos_horas_anuales: 144,
  gravidez_prenatal_semanas: 6, gravidez_posnatal_semanas: 8, paternidad_dias: 3, paternidad_base_legal: 'Ley 27 de 2017 (validar si hay una ley más reciente)',
  fuero_maternidad_meses: 12, fuero_paternidad_meses: 0, fuero_sindical_meses: 12,
};

export async function parametros(tx: Tx, empresaId: string): Promise<Parametros> {
  const e = await una<{ config: Partial<Parametros> }>(tx, 'select config from empresas where id = $1', [empresaId]);
  return { ...PREDETERMINADOS, ...(e?.config ?? {}) };
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export async function calcularSaldos(tx: Tx, empresaId: string, empleadoId: string) {
  const p = await parametros(tx, empresaId);
  const s = await una<Record<string, number | string | null>>(tx, `
    select e.fecha_ingreso,
      case when e.fecha_ingreso is null then 0
           else extract(year from age(current_date, e.fecha_ingreso))::int * 12 + extract(month from age(current_date, e.fecha_ingreso))::int end as meses,
      coalesce((select sum(cantidad) from saldo_movimientos m where m.empleado_id = e.id and concepto = 'vacaciones' and origen = 'solicitud'), 0) as vac_usadas,
      coalesce((select sum(cantidad) from saldo_movimientos m where m.empleado_id = e.id and concepto = 'vacaciones' and origen = 'ajuste'), 0) as vac_ajustes,
      coalesce((select sum(cantidad) from saldo_movimientos m where m.empleado_id = e.id and concepto = 'compensatorio' and origen = 'solicitud' and cantidad > 0), 0) as comp_realizado,
      coalesce((select sum(cantidad) from saldo_movimientos m where m.empleado_id = e.id and concepto = 'compensatorio' and origen = 'solicitud' and cantidad < 0), 0) as comp_utilizado,
      coalesce((select sum(cantidad) from saldo_movimientos m where m.empleado_id = e.id and concepto = 'compensatorio' and origen = 'ajuste'), 0) as comp_ajustes,
      coalesce((select sum(s.cantidad) from solicitudes s join procesos p on p.id = s.proceso_id
                 where s.empleado_id = e.id and p.codigo = 'comp_por_realizar' and s.estado = 'aprobada'
                   and coalesce(s.fecha_fin, s.fecha_inicio) >= current_date), 0) as comp_por_realizar,
      coalesce((select sum(cantidad) from saldo_movimientos m where m.empleado_id = e.id and concepto = 'incapacidad' and origen = 'solicitud'
                 and date_trunc('year', m.fecha) = date_trunc('year', current_date)), 0) as inc_usados,
      coalesce((select sum(cantidad) from saldo_movimientos m where m.empleado_id = e.id and concepto = 'incapacidad' and origen = 'ajuste'
                 and date_trunc('year', m.fecha) = date_trunc('year', current_date)), 0) as inc_ajustes,
      coalesce((select sum(m.cantidad) from saldo_movimientos m join solicitudes so on so.id = m.solicitud_id join procesos pr on pr.id = so.proceso_id
                 where m.empleado_id = e.id and m.concepto = 'permisos' and m.origen = 'solicitud' and pr.codigo = 'tardanza'
                 and date_trunc('year', m.fecha) = date_trunc('year', current_date)), 0) as per_tardanzas,
      coalesce((select sum(m.cantidad) from saldo_movimientos m where m.empleado_id = e.id and m.concepto = 'permisos' and m.origen = 'solicitud'
                 and date_trunc('year', m.fecha) = date_trunc('year', current_date)), 0) as per_solicitudes,
      coalesce((select sum(cantidad) from saldo_movimientos m where m.empleado_id = e.id and concepto = 'permisos' and origen = 'ajuste'
                 and date_trunc('year', m.fecha) = date_trunc('year', current_date)), 0) as per_ajustes,
      (select count(*) from solicitudes so join procesos pr on pr.id = so.proceso_id where so.empleado_id = e.id and pr.codigo = 'tardanza'
                 and so.estado = 'aprobada' and date_trunc('year', coalesce(so.fecha_inicio, so.creado::date)) = date_trunc('year', current_date)) as tardanzas_justificadas,
      (select count(*) from solicitudes so join procesos pr on pr.id = so.proceso_id where so.empleado_id = e.id and pr.codigo = 'tardanza'
                 and so.estado = 'aprobada' and so.resultado = 'descontada' and date_trunc('year', coalesce(so.fecha_inicio, so.creado::date)) = date_trunc('year', current_date)) as tardanzas_descontadas
    from empleados e where e.id = $1`, [empleadoId]);
  const n = (k: string) => Number(s?.[k] ?? 0);
  const acumuladas = r2((n('meses') * p.vacaciones_dias) / p.vacaciones_meses);
  // Los ajustes manuales de RRHH (sumar, restar o fijar un valor) se guardan como movimientos con signo y se muestran aparte.
  // Licencia por enfermedad: días del año calendario en curso; no se acumulan (se reinician el 1 de enero).
  return {
    parametros: p,
    fecha_ingreso: s?.fecha_ingreso ?? null,
    vacaciones: {
      unidad: 'días', meses_trabajados: n('meses'), acumuladas, ajustes: n('vac_ajustes'), usadas: -n('vac_usadas'),
      disponibles: r2(acumuladas + n('vac_ajustes') + n('vac_usadas')),
    },
    compensatorio: {
      unidad: 'horas', por_realizar: n('comp_por_realizar'), realizado: n('comp_realizado'), utilizado: -n('comp_utilizado'), ajustes: n('comp_ajustes'),
      disponible: r2(n('comp_realizado') + n('comp_utilizado') + n('comp_ajustes')),
    },
    incapacidad: {
      unidad: 'días', anual: p.incapacidad_dias_anuales, anio: new Date().getFullYear(),
      usados: -n('inc_usados'), ajustes: n('inc_ajustes'), movimientos_anio: r2(n('inc_usados') + n('inc_ajustes')),
      disponibles: r2(p.incapacidad_dias_anuales + n('inc_usados') + n('inc_ajustes')),
    },
    // Permisos: horas del año calendario; las tardanzas justificadas aplicadas al saldo también descuentan.
    // Las tardanzas que RRHH cierra como "descontadas" (del salario) no tocan el saldo: solo se cuentan.
    permisos: {
      unidad: 'horas', anual: p.permisos_horas_anuales, anio: new Date().getFullYear(),
      usados_permisos: r2(-(n('per_solicitudes') - n('per_tardanzas'))), usados_tardanzas: r2(-n('per_tardanzas')), ajustes: n('per_ajustes'),
      tardanzas_justificadas: n('tardanzas_justificadas'), tardanzas_descontadas: n('tardanzas_descontadas'),
      disponibles: r2(p.permisos_horas_anuales + n('per_solicitudes') + n('per_ajustes')),
    },
  };
}

export type Saldos = Awaited<ReturnType<typeof calcularSaldos>>;

/** Saldo disponible de un concepto (para validar solicitudes que restan). */
export type ConceptoSaldo = 'vacaciones' | 'compensatorio' | 'incapacidad' | 'permisos';
export function disponible(s: Saldos, concepto: ConceptoSaldo): number {
  return concepto === 'vacaciones' ? s.vacaciones.disponibles : concepto === 'compensatorio' ? s.compensatorio.disponible
    : concepto === 'permisos' ? s.permisos.disponibles : s.incapacidad.disponibles;
}
