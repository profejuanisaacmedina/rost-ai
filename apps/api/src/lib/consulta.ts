// ==============================================================================
// Consulta con IA (R18), mismo diseño que personal-clinic:
//  1. La IA convierte la pregunta en un PLAN JSON sobre fuentes de datos conocidas (no escribe SQL).
//  2. El plan se valida contra listas blancas y se ejecuta en PostgreSQL con parámetros,
//     dentro de la empresa (RLS), con el alcance del usuario y con tiempo límite.
//  3. La IA redacta la respuesta y elige cómo mostrarla (cifras, tablas, barras).
// Privacidad: los nombres y cédulas viajan a la IA como códigos [E1], [E2]...; los reales vuelven solo al navegador.
// ==============================================================================
import { filtroAlcance, type Usuario } from './auth.js';
import { varias, type Tx } from './db.js';

type TipoCampo = 'texto' | 'numero' | 'fecha';
interface Fuente { descripcion: string; sql: (alc: string) => string; campos: Record<string, [TipoCampo, string]> }

// Cada fuente expone columnas con alias seguros. `alc` es el filtro de alcance sobre empleados (alias e).
const FUENTES: Record<string, Fuente> = {
  empleados: {
    descripcion: 'Un registro por empleado.',
    sql: (alc) => `select e.id as empleado_id, e.nombres || ' ' || e.apellidos as empleado, e.cedula, e.codigo, e.cargo,
        e.estado, e.sexo, e.nacionalidad, d.nombre as dependencia, pr.nombre as provincia, un.nombre as unidad, j.nombre as jornada,
        e.fecha_ingreso, extract(year from age(current_date, e.fecha_nacimiento))::int as edad,
        extract(year from age(current_date, e.fecha_ingreso))::int as antiguedad_anios,
        exists(select 1 from rostros r where r.empleado_id = e.id) as tiene_rostro_registrado, e.discapacidad
      from empleados e left join dependencias d on d.id = e.dependencia_id left join provincias pr on pr.id = d.provincia_id
      left join unidades un on un.id = e.unidad_id left join jornadas j on j.id = e.jornada_id where true ${alc}`,
    campos: {
      empleado: ['texto', 'Nombre del empleado'], cedula: ['texto', 'Cédula'], codigo: ['texto', 'Código'], cargo: ['texto', 'Cargo'],
      estado: ['texto', 'activo | inactivo | suspendido | licencia'], sexo: ['texto', 'F | M | X'], nacionalidad: ['texto', 'Nacionalidad'],
      dependencia: ['texto', 'Sede o sucursal'], provincia: ['texto', 'Provincia de la dependencia'], unidad: ['texto', 'Departamento o sección'],
      jornada: ['texto', 'Jornada'], fecha_ingreso: ['fecha', 'Fecha de ingreso'], edad: ['numero', 'Edad en años'],
      antiguedad_anios: ['numero', 'Años en la empresa'], tiene_rostro_registrado: ['texto', 'true | false'], discapacidad: ['texto', 'true | false'],
    },
  },
  marcaciones: {
    descripcion: 'Un registro por marcación (entrada, inicio_almuerzo, fin_almuerzo, salida).',
    sql: (alc) => `select m.fecha, m.tipo_efectivo as tipo, to_char(m.fecha_hora at time zone emp.zona_horaria, 'HH24:MI') as hora,
        e.id as empleado_id, e.nombres || ' ' || e.apellidos as empleado, e.cedula, e.cargo, d.nombre as dependencia, pr.nombre as provincia,
        un.nombre as unidad, m.metodo, extract(isodow from m.fecha)::int as dia_semana, to_char(m.fecha, 'YYYY-MM') as mes,
        case when m.tipo_efectivo = 'entrada' and j.entrada is not null and (m.fecha_hora at time zone emp.zona_horaria)::time > j.entrada + make_interval(mins => j.tolerancia_min)
             then (extract(epoch from ((m.fecha_hora at time zone emp.zona_horaria)::time - j.entrada)) / 60)::int end as tardanza_min
      from marcaciones_v m join empresas emp on emp.id = m.empresa_id join empleados e on e.id = m.empleado_id
      left join dependencias d on d.id = m.dependencia_id left join provincias pr on pr.id = d.provincia_id
      left join unidades un on un.id = e.unidad_id left join jornadas j on j.id = e.jornada_id where true ${alc}`,
    campos: {
      fecha: ['fecha', 'Fecha de la marcación'], tipo: ['texto', 'entrada | inicio_almuerzo | fin_almuerzo | salida'], hora: ['texto', 'HH:MM'],
      empleado: ['texto', 'Nombre'], cedula: ['texto', 'Cédula'], cargo: ['texto', 'Cargo'], dependencia: ['texto', 'Sede donde marcó'],
      provincia: ['texto', 'Provincia'], unidad: ['texto', 'Departamento o sección'], metodo: ['texto', 'rostro | manual'],
      dia_semana: ['numero', '1 = lunes ... 7 = domingo'], mes: ['texto', 'AAAA-MM'],
      tardanza_min: ['numero', 'Minutos tarde en las entradas (vacío si llegó a tiempo); contar este campo = número de tardanzas'],
    },
  },
  solicitudes: {
    descripcion: 'Un registro por solicitud (tardanza, permiso, vacaciones, incapacidad, licencia, certificación...).',
    sql: (alc) => `select s.numero, p.nombre as proceso, p.codigo as proceso_codigo, s.estado, s.resultado,
        e.id as empleado_id, e.nombres || ' ' || e.apellidos as empleado, e.cedula, d.nombre as dependencia, un.nombre as unidad,
        s.fecha_inicio, s.fecha_fin, s.cantidad, s.creado::date as fecha_creacion, to_char(s.creado, 'YYYY-MM') as mes,
        round((extract(epoch from (coalesce(s.cerrado, now()) - s.creado)) / 3600)::numeric, 1)::float as horas_transcurridas,
        (s.estado = 'pendiente' and s.vence < now()) as vencida
      from solicitudes s join procesos p on p.id = s.proceso_id join empleados e on e.id = s.empleado_id
      left join dependencias d on d.id = e.dependencia_id left join unidades un on un.id = e.unidad_id where true ${alc}`,
    campos: {
      numero: ['numero', 'Número'], proceso: ['texto', 'Tipo de solicitud'], proceso_codigo: ['texto', 'tardanza | permiso | ausencia | vacaciones | incapacidad | licencia | mision | comp_por_realizar | comp_realizado | comp_utilizado | cert_trabajo | cert_horario | otra'],
      estado: ['texto', 'pendiente | aprobada | rechazada | anulada'], resultado: ['texto', 'aplicada | descontada | archivada'],
      empleado: ['texto', 'Nombre'], cedula: ['texto', 'Cédula'], dependencia: ['texto', 'Sede'], unidad: ['texto', 'Departamento'],
      fecha_inicio: ['fecha', 'Inicio del periodo solicitado'], fecha_fin: ['fecha', 'Fin del periodo'], cantidad: ['numero', 'Días u horas'],
      fecha_creacion: ['fecha', 'Fecha en que se creó'], mes: ['texto', 'AAAA-MM de creación'],
      horas_transcurridas: ['numero', 'Horas desde que se creó hasta que se cerró (o hasta ahora)'], vencida: ['texto', 'true | false'],
    },
  },
};

const OPS = ['=', '!=', '>', '>=', '<', '<=', 'contiene', 'en', 'es_nulo', 'no_nulo'] as const;
const FUNCIONES = ['contar', 'contar_distintos', 'suma', 'promedio', 'minimo', 'maximo'] as const;

export interface Consulta {
  id: string; fuente: string;
  filtros?: { campo: string; op: (typeof OPS)[number]; valor?: unknown }[];
  agrupar?: string[];
  medidas?: { fn: (typeof FUNCIONES)[number]; campo?: string; nombre?: string }[];
  campos?: string[];
  orden?: { campo: string; dir?: 'asc' | 'desc' }[];
  limite?: number;
}
export interface Plan { consultas: Consulta[]; respuesta_directa?: string | null }
export interface Resultado { id: string; columnas: string[]; filas: Record<string, unknown>[]; total: number }

export function describirFuentes(): string {
  return Object.entries(FUENTES).map(([n, f]) =>
    `### ${n}\n${f.descripcion}\nCampos:\n${Object.entries(f.campos).map(([c, [t, d]]) => `- ${c} (${t}): ${d}`).join('\n')}`).join('\n\n');
}

/** Valida el plan contra las listas blancas. Devuelve errores legibles para que la IA lo corrija. */
export function validarPlan(x: unknown): { plan: Plan; errores: string[] } {
  const errores: string[] = [];
  const p = x as Plan;
  if (!p || !Array.isArray(p.consultas)) return { plan: { consultas: [] }, errores: ['Falta "consultas" (arreglo).'] };
  if (p.consultas.length > 4) errores.push('Máximo 4 consultas.');
  for (const q of p.consultas) {
    const f = FUENTES[q?.fuente];
    if (!f) { errores.push(`Fuente desconocida: ${q?.fuente}`); continue; }
    const existe = (c: string) => c in f.campos;
    const nombresMedidas = (q.medidas ?? []).map((m, i) => m.nombre || `medida_${i + 1}`);
    for (const fl of q.filtros ?? []) {
      if (!existe(fl.campo)) errores.push(`${q.id}: campo de filtro inválido "${fl.campo}"`);
      if (!OPS.includes(fl.op)) errores.push(`${q.id}: operador inválido "${fl.op}"`);
    }
    for (const g of q.agrupar ?? []) if (!existe(g)) errores.push(`${q.id}: no se puede agrupar por "${g}"`);
    for (const m of q.medidas ?? []) {
      if (!FUNCIONES.includes(m.fn)) errores.push(`${q.id}: función inválida "${m.fn}"`);
      if (m.fn !== 'contar' && !existe(m.campo ?? '')) errores.push(`${q.id}: la medida ${m.fn} necesita un campo válido`);
      if (['suma', 'promedio'].includes(m.fn) && m.campo && f.campos[m.campo]?.[0] !== 'numero') errores.push(`${q.id}: ${m.fn} solo aplica a campos numéricos`);
      if (m.nombre && !/^[a-z_][a-z0-9_]{0,40}$/.test(m.nombre)) errores.push(`${q.id}: nombre de medida inválido "${m.nombre}" (usa minúsculas y _)`);
    }
    for (const c of q.campos ?? []) if (!existe(c)) errores.push(`${q.id}: campo inválido "${c}"`);
    for (const o of q.orden ?? []) if (!existe(o.campo) && !nombresMedidas.includes(o.campo)) errores.push(`${q.id}: no se puede ordenar por "${o.campo}"`);
  }
  return { plan: p, errores };
}

/** Ejecuta una consulta validada. Solo lectura, con parámetros y tiempo límite. */
async function ejecutar(tx: Tx, u: Usuario, q: Consulta): Promise<Resultado> {
  const f = FUENTES[q.fuente];
  const p: unknown[] = [];
  const alc = filtroAlcance(u, p);
  const ph = (v: unknown) => { p.push(v); return `$${p.length}`; };
  const col = (c: string) => `"${c}"`; // ya validado contra la lista blanca
  const cast = (c: string) => (f.campos[c][0] === 'fecha' ? '::date' : f.campos[c][0] === 'numero' ? '::numeric' : '::text');
  const where = (q.filtros ?? []).map((fl) => {
    const c = col(fl.campo);
    switch (fl.op) {
      case 'es_nulo': return `${c} is null`;
      case 'no_nulo': return `${c} is not null`;
      case 'contiene': return `${c}::text ilike ${ph(`%${String(fl.valor ?? '')}%`)}`;
      case 'en': return `${c}::text = any(${ph((Array.isArray(fl.valor) ? fl.valor : [fl.valor]).map(String))}::text[])`;
      default: return `${c}${f.campos[fl.campo][0] === 'texto' ? '::text' : ''} ${fl.op} ${ph(String(fl.valor))}${cast(fl.campo)}`;
    }
  });
  const agr = (q.agrupar ?? []).map(col);
  const medidas = (q.medidas ?? []).map((m, i) => {
    const n = m.nombre || `medida_${i + 1}`;
    const expr = { contar: 'count(*)', contar_distintos: `count(distinct ${col(m.campo!)})`, suma: `sum(${col(m.campo!)})`,
      promedio: `round(avg(${col(m.campo!)})::numeric, 2)`, minimo: `min(${col(m.campo!)})`, maximo: `max(${col(m.campo!)})` }[m.fn];
    // contar un campo concreto = filas donde no es nulo
    return `${m.fn === 'contar' && m.campo ? `count(${col(m.campo)})` : expr} as "${n}"`;
  });
  const agregada = agr.length > 0 || medidas.length > 0;
  const select = agregada ? [...agr, ...medidas].join(', ') : (q.campos?.length ? q.campos : Object.keys(f.campos).slice(0, 8)).map(col).join(', ');
  const orden = (q.orden ?? []).map((o) => `"${o.campo}" ${o.dir === 'asc' ? 'asc' : 'desc'} nulls last`).join(', ');
  const limite = Math.min(Math.max(1, Number(q.limite) || (agregada ? 100 : 50)), agregada ? 500 : 200);
  const sql = `with base as (${f.sql(alc)}) select ${select} from base${where.length ? ` where ${where.join(' and ')}` : ''}`
    + `${agr.length ? ` group by ${agr.join(', ')}` : ''}${orden ? ` order by ${orden}` : ''} limit ${limite}`;
  await tx.query("set local statement_timeout = '8s'");
  const filas = await varias<Record<string, unknown>>(tx, sql, p);
  return { id: q.id, columnas: filas[0] ? Object.keys(filas[0]) : [], filas, total: filas.length };
}

export async function ejecutarPlan(tx: Tx, u: Usuario, plan: Plan): Promise<Resultado[]> {
  const r: Resultado[] = [];
  for (const q of plan.consultas) r.push(await ejecutar(tx, u, q));
  return r;
}

/** Reemplaza nombres y cédulas por códigos antes de enviar resultados a la IA. */
export function seudonimizar(resultados: Resultado[]) {
  const codigos = new Map<string, string>();
  const codigo = (v: string) => { if (!codigos.has(v)) codigos.set(v, `[E${codigos.size + 1}]`); return codigos.get(v)!; };
  const ocultos = resultados.map((r) => ({
    ...r,
    filas: r.filas.slice(0, 60).map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) =>
      [k, (k === 'empleado' || k === 'cedula') && v != null ? codigo(String(v)) : v]))),
  }));
  const revelar = (texto: string) => {
    let t = texto;
    for (const [real, cod] of codigos) t = t.split(cod).join(real);
    return t;
  };
  return { ocultos, revelar };
}

export const PROMPT_PLAN = `Eres el analista de datos de Rost-AI, una plataforma de Recursos Humanos.
Convierte la pregunta del usuario en un PLAN de consultas en JSON sobre estas fuentes de datos
(y usa la base de conocimiento de la empresa, en <politicas>, para las preguntas sobre normas y procedimientos):

{FUENTES}

Formato (solo JSON, sin texto adicional):
{"consultas": [{"id": "q1", "fuente": "marcaciones",
  "filtros": [{"campo": "fecha", "op": ">=", "valor": "2026-11-01"}],
  "agrupar": ["dependencia"],
  "medidas": [{"fn": "contar", "nombre": "entradas"}, {"fn": "contar", "campo": "tardanza_min", "nombre": "tardanzas"}, {"fn": "promedio", "campo": "tardanza_min", "nombre": "minutos_promedio"}],
  "orden": [{"campo": "tardanzas", "dir": "desc"}], "limite": 20}],
 "respuesta_directa": null, "fuentes": []}

Reglas:
- Operadores: = != > >= < <= contiene en es_nulo no_nulo. Funciones: contar contar_distintos suma promedio minimo maximo.
- Sin "agrupar" ni "medidas" se listan filas: indica "campos" (máximo 8) y "limite" (máximo 200).
- Para contar empleados distintos usa {"fn": "contar_distintos", "campo": "cedula"}.
- Las fechas van en formato AAAA-MM-DD. Usa la fecha de hoy del contexto para "este mes", "la semana pasada", etc.
- Si la pregunta no necesita datos (saludo, ayuda), deja "consultas" vacío y responde en "respuesta_directa".
- Si la pregunta es sobre políticas, reglamentos, beneficios o procedimientos de la empresa (p. ej. "¿cuántos días de vacaciones corresponden?",
  "¿cómo se justifica una tardanza?"), deja "consultas" vacío y respóndela en "respuesta_directa" SOLO con lo que diga <politicas>;
  pon en "fuentes" los títulos exactos de los artículos que usaste. Si <politicas> no lo dice, dilo: no inventes normas.
- Si la pregunta combina datos y normas (p. ej. "¿quiénes superan el máximo de tardanzas que permite el reglamento?"), lee el criterio en <politicas>,
  úsalo en los filtros de las consultas y pon el título del artículo en "fuentes".
- Si la pregunta pide algo que no está en las fuentes de datos ni en <politicas> (salarios, evaluaciones, datos de salud), deja "consultas" vacío y explícalo en "respuesta_directa".`;

export const PROMPT_RESPUESTA = `Eres el analista de datos de Rost-AI. Con los resultados de las consultas, responde la pregunta en español, claro y breve.
Los empleados aparecen como códigos [E1], [E2]...: úsalos tal cual (el sistema los cambia por los nombres reales).
Devuelve solo JSON:
{"respuesta": "texto con la conclusión principal y cifras clave (puedes usar **negritas** y listas con -)",
 "fuentes": ["títulos exactos de los artículos de <politicas> que usaste (vacío si ninguno)"],
 "bloques": [{"tipo": "cifra" | "tabla" | "barras", "consulta": "q1", "titulo": "...", "x": "campo de etiquetas (barras)", "y": "campo numérico (barras o cifra)"}]}
- "cifra": un número destacado (consulta con una sola fila). "barras": comparación entre grupos (máximo 20 barras). "tabla": detalle.
- No inventes datos: si los resultados están vacíos, dilo y sugiere cómo reformular.
- Si alguna norma de <politicas> ayuda a interpretar los resultados (límites, plazos, sanciones), menciónala brevemente y cita su título en "fuentes".`;
