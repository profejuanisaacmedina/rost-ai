// Pago de planilla adicional para la Contraloría General de la República (entidades del Estado).
// Cuatro archivos de texto de ancho fijo, según el formato de la Dirección Nacional de Informática:
//   AUDITO.TXT   cabecera (99 posiciones)        PLANILLA.TXT  un registro por empleado (118)
//   DESCUENT.TXT descuentos voluntarios (108)     PARTIDA.TXT   partidas presupuestarias (35)
// Reglas del formato: números rellenos con ceros a la izquierda; montos con 2 decimales y el punto incluido;
// letras en mayúscula; la cédula en 4 partes (provincia, sigla, tomo y asiento).
import { Hono } from 'hono';
import PizZip from 'pizzip';
import { z } from 'zod';
import { auditar, empresaDe, requiereModulo, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { cuerpo, error, textoOpc } from '../lib/http.js';
import { r2 } from '../lib/planilla.js';
import { cargarPlanilla } from './planilla.js';

export const contraloria = new Hono<Vars>();
contraloria.use('*', requiereSesion, requiereModulo('planilla'));
const ver = requierePermiso('planilla.ver');
const gestiona = requierePermiso('planilla.gestionar');
const aprueba = requierePermiso('planilla.aprobar');

// ------------------------------------------------------------------ Formato de campos
/** Texto: mayúsculas, sin tildes (se conserva la Ñ), recortado o rellenado con espacios a la derecha. */
export function alfa(v: string | null | undefined, largo: number): string {
  const t = String(v ?? '').toUpperCase().replace(/Ñ/g, '\u0000').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\u0000/g, 'Ñ')
    .replace(/[^A-Z0-9Ñ .,\-/#()&]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.slice(0, largo).padEnd(largo, ' ');
}
/** Entero con ceros a la izquierda. */
export const entero = (v: number | string | null | undefined, largo: number) => String(v ?? '').replace(/\D/g, '').slice(-largo).padStart(largo, '0');
/** Monto con 2 decimales y punto, ceros a la izquierda: monto(600, 11) → "00000600.00". */
export const monto = (v: number, largo: number) => Math.max(0, r2(v)).toFixed(2).padStart(largo, '0');

/** Cédula panameña en provincia(2) + sigla(2) + tomo(4) + asiento(5): "8-833-328" → "8   083300328". */
export function cedulaCampos(cedula: string): { texto: string; error?: string } {
  const c = cedula.toUpperCase().replace(/\s+/g, '');
  const m = /^(\d{1,2})?-?(AV|PI|PE|E|N)?-?(\d{1,4})-(\d{1,6})$/.exec(c.replace(/^(\d{1,2})(AV|PI)-/, '$1-$2-'));
  if (!m || (!m[1] && !m[2])) return { texto: alfa(c, 13), error: `cédula «${cedula}» con formato no reconocido` };
  const [, prov = '', sigla = '', tomo, asiento] = m;
  return {
    texto: prov.padEnd(2, ' ') + sigla.padEnd(2, ' ') + tomo.padStart(4, '0') + asiento.slice(-5).padStart(5, '0'),
    error: asiento.length > 5 ? `cédula «${cedula}»: el asiento tiene más de 5 dígitos` : undefined,
  };
}

// ------------------------------------------------------------------ Configuración (códigos de la institución)
const configEsquema = z.object({
  area: z.string().trim().regex(/^\d$/, 'El área es 1 dígito'),
  entidad: z.string().trim().regex(/^\d{1,2}$/, 'La entidad es de 1 o 2 dígitos'),
  area_partida: z.string().trim().regex(/^\d?$/).nullish().transform((v) => v || null),
  entidad_partida: z.string().trim().regex(/^\d{0,2}$/).nullish().transform((v) => v || null),
  provincia: z.string().trim().regex(/^\d{1,2}$/, 'Provincia: 1 o 2 dígitos').nullish().transform((v) => v || null),
  unidad: z.string().trim().regex(/^\d{0,5}$/, 'Unidad: hasta 5 dígitos').nullish().transform((v) => v || null),
});
type Config = z.infer<typeof configEsquema>;

async function leerConfig(tx: Tx, empresaId: string): Promise<Partial<Config>> {
  const r = await una<{ c: Partial<Config> | null }>(tx, "select config->'contraloria' as c from empresas where id = $1", [empresaId]);
  return r?.c ?? {};
}

contraloria.get('/pago-adicional/config', ver, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), (tx) => leerConfig(tx, u.empresa_id!)));
});
contraloria.put('/pago-adicional/config', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, configEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    await tx.query("select set_config('app.bypass', 'on', true)");
    await tx.query("update empresas set config = jsonb_set(coalesce(config, '{}'), '{contraloria}', $2::jsonb) where id = $1", [u.empresa_id, JSON.stringify(d)]);
    await tx.query("select set_config('app.bypass', 'off', true)");
    await auditar(tx, c, u, 'editar', 'config_contraloria', u.empresa_id, d);
  });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Generación
const opcionesEsquema = z.object({
  leyenda: textoOpc(80),
  tipo_pago: z.enum(['A', 'D']).default('A'),          // A = adicional, D = diferencia
  tipo_planilla: z.enum(['N', 'C']).default('N'),      // N = normal, C = contrato
  grupo: z.enum(['X', 'R', 'J', 'G']).optional(),      // X décimo, R regular, J jubilado, G gasto de representación
  dias: z.coerce.number().int().min(0).max(999).optional(),
  codigo_dias: z.enum(['D', 'M']).default('D'),
});
type Opciones = z.infer<typeof opcionesEsquema>;

interface Renglon {
  id: string; empleado_id: string; cedula: string; nombres: string; apellidos: string; seguro_social: string | null; posicion: string | null;
  objeto_gasto: string | null; unidad_planilla: string | null; partida: string | null; clave_renta: string | null; dependientes: number | null;
  exento_isr: boolean | null; provincia: string | null; tipo_trabajador: string;
  bruto: number; ausencias: number; isr: number; css: number; se: number; neto: number; nota_dias: number | null;
}

async function armar(tx: Tx, empresaId: string, planillaId: string, o: Opciones) {
  const pl = await cargarPlanilla(tx, planillaId);
  const cfg = await leerConfig(tx, empresaId);
  const avisos: string[] = [];
  if (!cfg.area || !cfg.entidad) avisos.push('Falta configurar el área y la entidad de la institución (Planilla → Configuración → Contraloría).');
  const area = entero(cfg.area ?? '', 1), entidad = entero(cfg.entidad ?? '', 2);
  const areaP = entero(cfg.area_partida ?? cfg.area ?? '', 1), entidadP = entero(cfg.entidad_partida ?? cfg.entidad ?? '', 2);
  const grupo = o.grupo ?? (pl.tipo === 'decimo' ? 'X' : 'R');

  const rs = await varias<Renglon>(tx, `
    select pe.id, pe.empleado_id, e.cedula, e.nombres, e.apellidos, e.seguro_social, e.posicion, e.objeto_gasto,
           ep.unidad_planilla, ep.partida, ep.clave_renta, ep.dependientes, ep.exento_isr, pe.tipo_trabajador,
           coalesce(pd.codigo, pr.codigo) as provincia,
           pe.total_ingresos::float as bruto, pe.isr::float as isr, pe.css::float as css, pe.se::float as se, pe.neto::float as neto,
           coalesce((select sum(l.monto) from planilla_lineas l join conceptos_planilla k on k.id = l.concepto_id
                      where l.renglon_id = pe.id and k.clase = 'ausencia'), 0)::float as ausencias,
           (select (regexp_match(l.nota, 'Proporcional: (\\d+) días'))[1]::int from planilla_lineas l where l.renglon_id = pe.id and l.codigo = 'SAL') as nota_dias
      from planilla_empleados pe join empleados e on e.id = pe.empleado_id left join empleado_pago ep on ep.empleado_id = e.id
      left join dependencias d on d.id = e.dependencia_id left join provincias pd on pd.id = d.provincia_id
      left join provincias pr on pr.id = e.res_provincia_id
     where pe.planilla_id = $1 and pe.total_ingresos > 0 order by e.apellidos, e.nombres`, [pl.id]);
  if (!rs.length) throw error(400, 'La planilla no tiene empleados con monto a pagar.');

  // Días del periodo (base 30): mensual 30, quincenal 15, o los días proporcionales de quien ingresó dentro del periodo
  const diasPeriodo = Math.min(30, Math.round((Date.parse(pl.hasta) - Date.parse(pl.desde)) / 86400000) + 1);
  const codigoLegal = (v: number, exento = false) => (exento || v <= 0 ? 'E' : 'M');

  const lineasPlanilla: string[] = [];
  const porPartida = new Map<string, number>();
  let total = 0;
  for (const r of rs) {
    const quien = `${r.apellidos}, ${r.nombres}`;
    const ced = cedulaCampos(r.cedula);
    if (ced.error) avisos.push(`${quien}: ${ced.error}.`);
    if (!r.posicion) avisos.push(`${quien}: falta la posición.`);
    if (!r.unidad_planilla && !cfg.unidad) avisos.push(`${quien}: falta la unidad (planilla) en sus datos de pago.`);
    const ss = String(r.seguro_social ?? '').replace(/\D/g, '');
    if (!ss) avisos.push(`${quien}: falta el número de Seguro Social.`);
    else if (ss.length > 7) avisos.push(`${quien}: el Seguro Social «${r.seguro_social}» tiene más de 7 dígitos.`);
    const provincia = r.provincia ?? cfg.provincia;
    if (!provincia) avisos.push(`${quien}: falta la provincia (de su dependencia, de su residencia o la predeterminada).`);
    const bruto = r2(r.bruto - r.ausencias);
    total = r2(total + bruto);
    const dias = o.dias ?? r.nota_dias ?? diasPeriodo;
    const linea = ced.texto + area + entidad + entero(r.unidad_planilla ?? cfg.unidad ?? '', 5) + entero(r.posicion ?? '', 5)
      + alfa(r.nombres, 20) + alfa(r.apellidos, 15) + entero(ss, 7) + entero(provincia ?? '', 2)
      + monto(bruto, 11)
      + monto(r.isr, 9) + codigoLegal(r.isr, !!r.exento_isr)
      + monto(r.css, 9) + codigoLegal(r.css)
      + monto(r.se, 9) + codigoLegal(r.se)
      + alfa(r.clave_renta ?? 'A', 1) + entero(r.dependientes ?? 0, 2)
      + entero(dias, 3) + o.codigo_dias;
    lineasPlanilla.push(linea);
    // Partida: 12 dígitos (tipo, programa, fuente, subprograma, actividad, objeto); si tiene 9, se completa con el objeto de gasto
    let partida = String(r.partida ?? '').replace(/\D/g, '');
    if (partida.length === 9 && r.objeto_gasto) partida += entero(r.objeto_gasto, 3);
    if (partida.length !== 12) {
      if (o.tipo_planilla === 'N') avisos.push(`${quien}: ${partida ? `la partida «${r.partida}» no tiene 12 dígitos` : 'falta la partida presupuestaria'} (obligatoria en planilla normal).`);
    } else porPartida.set(partida, r2((porPartida.get(partida) ?? 0) + bruto));
  }

  // Descuentos voluntarios: los de la planilla; si la entidad es descentralizada (la planilla no los lleva), los recurrentes activos
  const desc = await varias<{ cedula: string; posicion: string | null; clave: string | null; subclave: string | null; beneficiario: string; codigo: string; monto: number; nombre: string }>(tx, `
    select e.cedula, e.posicion, en.clave_descuento as clave, en.subclave_descuento as subclave, coalesce(en.nombre, l.nombre) as beneficiario,
           l.codigo, l.monto::float as monto, e.apellidos || ', ' || e.nombres as nombre
      from planilla_lineas l join planilla_empleados pe on pe.id = l.renglon_id join empleados e on e.id = pe.empleado_id
      left join conceptos_planilla k on k.id = l.concepto_id left join entidades en on en.id = l.entidad_id
     where l.planilla_id = $1 and l.tipo = 'descuento' and coalesce(k.clase, '') <> 'ausencia' and l.monto > 0
     order by e.apellidos, e.nombres, l.id`, [pl.id]);
  if (!desc.length) {
    for (const r of rs) {
      const base = r2(r.bruto - r.ausencias - r.isr - r.css - r.se);
      const rec = await varias<{ clave: string | null; subclave: string | null; beneficiario: string; codigo: string; modo: string; valor: number; saldo: number | null; aplicar: string }>(tx, `
        select en.clave_descuento as clave, en.subclave_descuento as subclave, coalesce(en.nombre, k.nombre) as beneficiario, k.codigo, d.modo, d.valor::float as valor,
               d.saldo::float as saldo, d.aplicar
          from descuentos_recurrentes d join conceptos_planilla k on k.id = d.concepto_id left join entidades en on en.id = d.entidad_id
         where d.empleado_id = $1 and d.activo and d.desde <= $3 and (d.hasta is null or d.hasta >= $2) and (d.saldo is null or d.saldo > 0)
         order by d.prioridad, d.creado`, [r.empleado_id, pl.desde, pl.hasta]);
      for (const d of rec) {
        if (pl.tipo === 'decimo' && d.codigo !== 'PEN') continue;
        let m = d.modo === 'porcentaje' ? r2(base * d.valor / 100) : d.valor;
        if (d.saldo !== null) m = Math.min(m, d.saldo);
        if (m > 0) desc.push({ cedula: r.cedula, posicion: r.posicion, clave: d.clave, subclave: d.subclave, beneficiario: d.beneficiario, codigo: d.codigo, monto: m, nombre: `${r.apellidos}, ${r.nombres}` });
      }
    }
  }
  const lineasDesc = desc.map((d) => {
    if (!d.clave) avisos.push(`${d.nombre}: el descuento «${d.beneficiario}» no tiene clave de descuento de la Contraloría (Configuración → Entidades).`);
    return cedulaCampos(d.cedula).texto + area + entidad + entero(d.posicion ?? '', 5)
      + alfa(d.clave ?? d.codigo, 8) + alfa(d.subclave ?? '', 8) + alfa(d.beneficiario, 60) + monto(d.monto, 11);
  });

  const anio = pl.fecha_pago.slice(0, 4);
  const lineasPartida = [...porPartida].map(([p, m]) => anio + areaP + entidadP + p + area + entidad + monto(m, 13));
  const leyenda = o.leyenda || pl.descripcion;
  const cabecera = area + entidad + alfa(leyenda, 80) + monto(total, 13) + o.tipo_pago + o.tipo_planilla + grupo;

  // Control: cada registro debe tener exactamente el largo del formato
  const LARGO: Record<string, number> = { 'AUDITO.TXT': 99, 'PLANILLA.TXT': 118, 'DESCUENT.TXT': 108, 'PARTIDA.TXT': 35 };
  const archivos = { 'AUDITO.TXT': [cabecera], 'PLANILLA.TXT': lineasPlanilla, 'DESCUENT.TXT': lineasDesc, 'PARTIDA.TXT': lineasPartida };
  for (const [nombre, lineas] of Object.entries(archivos)) {
    const mal = lineas.find((l) => l.length !== LARGO[nombre]);
    if (mal !== undefined) throw error(422, `${nombre}: un registro quedó de ${mal.length} posiciones (deben ser ${LARGO[nombre]}).`);
  }

  // Prefijo del paquete: ANR regular, ANX décimo, ANG gasto de representación, ANJ jubilados, ACE contrato / servicio especial
  const prefijo = o.tipo_planilla === 'C' ? 'ACE' : `AN${grupo}`;
  return {
    pl, prefijo, avisos: [...new Set(avisos)],
    resumen: { empleados: rs.length, total_bruto: total, descuentos: lineasDesc.length, partidas: lineasPartida.length, grupo, prefijo },
    archivos,
  };
}

/** Revisión antes de descargar: avisos de datos faltantes y totales. */
contraloria.post('/planillas/:id/pago-adicional/revision', ver, async (c) => {
  const u = c.get('usuario');
  const o = await cuerpo(c, opcionesEsquema);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const r = await armar(tx, u.empresa_id!, c.req.param('id'), o);
    return { avisos: r.avisos, resumen: r.resumen, muestra: Object.fromEntries(Object.entries(r.archivos).map(([k, v]) => [k, v.slice(0, 3)])) };
  }));
});

/** Paquete .zip con los cuatro archivos (texto con fin de línea de Windows y codificación Latin-1, para conservar la Ñ). */
contraloria.post('/planillas/:id/pago-adicional', aprueba, async (c) => {
  const u = c.get('usuario');
  const o = await cuerpo(c, opcionesEsquema);
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const x = await armar(tx, u.empresa_id!, c.req.param('id'), o);
    if (x.pl.estado !== 'aprobada' && x.pl.estado !== 'pagada') throw error(409, 'Aprueba la planilla antes de generar los archivos para la Contraloría.');
    await auditar(tx, c, u, 'archivo_pago_adicional', 'planilla', x.pl.id, { ...x.resumen, avisos: x.avisos.length });
    return x;
  });
  const zip = new PizZip();
  for (const [nombre, lineas] of Object.entries(r.archivos)) {
    zip.file(nombre, Buffer.from(lineas.map((l) => `${l}\r\n`).join(''), 'latin1'));
  }
  const salida = zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
  return c.body(new Uint8Array(salida), 200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${r.prefijo}_${r.pl.fecha_pago}.zip"`,
  });
});
