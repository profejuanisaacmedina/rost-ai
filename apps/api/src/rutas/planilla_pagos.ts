// Planilla: lo que pasa después de pagar.
//  · Cheques emitidos: entrega, cobro y vencidos (no entregados pasado el plazo).
//  · Rechazos de ACH y cheques vencidos: registro y solución (reenvío por ACH, cheque de reposición o pago manual).
//  · Archivo SIPE (.xlsx) de la Caja de Seguro Social, por mes.
//  · Entidades estatales descentralizadas: archivo para la Contraloría y carga de los pagos que devuelve.
import { Hono } from 'hono';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { auditar, empresaDe, requiereModulo, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias } from '../lib/db.js';
import { cuerpo, error, fecha, textoOpc } from '../lib/http.js';
import { enLetras, paramPlanilla, r2 } from '../lib/planilla.js';
import { armarAch, cargarPlanilla, cuentaTexto, sinAcentos, type FilaAch, type FormatoAch } from './planilla.js';

export const planillaPagos = new Hono<Vars>();
planillaPagos.use('*', requiereSesion, requiereModulo('planilla'));
const CEDULA = /^(?:[1-9]|1[0-3]|PE|E|N)(?:AV|PI)?-\d{1,4}-\d{1,6}$/i;
const ver = requierePermiso('planilla.ver');
const aprueba = requierePermiso('planilla.aprobar');

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ================================================================== Cheques emitidos
planillaPagos.get('/pagos/cheques', ver, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const p = await paramPlanilla(tx, u.empresa_id!);
    const filas = await varias<{ dias: number; cheque_estado: string } & Record<string, unknown>>(tx, `
      select pe.id, pe.planilla_id, x.descripcion as planilla, x.fecha_pago, pe.numero_cheque, pe.cheque_estado, pe.cheque_entregado_en, pe.cheque_entregado_a,
             e.nombres || ' ' || e.apellidos as beneficiario, e.cedula, pe.neto::float as monto, (current_date - x.fecha_pago)::int as dias
        from planilla_empleados pe join planillas x on x.id = pe.planilla_id join empleados e on e.id = pe.empleado_id
       where pe.numero_cheque is not null and x.estado in ('aprobada', 'pagada')
       order by x.fecha_pago desc, pe.numero_cheque`);
    return {
      vigencia_dias: p.cheque_vigencia_dias,
      cheques: filas.map((f) => ({ ...f, vencido: f.cheque_estado === 'emitido' && f.dias > p.cheque_vigencia_dias })),
    };
  }));
});

const renglonCheque = async (tx: Parameters<Parameters<typeof conEmpresa>[1]>[0], id: string) => {
  const r = await una<{ id: string; planilla_id: string; empleado_id: string; neto: number; numero_cheque: string | null; cheque_estado: string | null }>(tx,
    'select id, planilla_id, empleado_id, neto::float as neto, numero_cheque, cheque_estado from planilla_empleados where id = $1', [id]);
  if (!r || !r.numero_cheque) throw error(404, 'Cheque no encontrado.');
  return r;
};

planillaPagos.post('/pagos/cheques/:rid/entregar', aprueba, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ fecha, entregado_a: textoOpc(120) }));
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await renglonCheque(tx, c.req.param('rid'));
    if (r.cheque_estado !== 'emitido') throw error(409, 'Ese cheque ya no está pendiente de entrega.');
    await tx.query("update planilla_empleados set cheque_estado = 'entregado', cheque_entregado_en = $2, cheque_entregado_a = $3 where id = $1", [r.id, d.fecha, d.entregado_a]);
    await auditar(tx, c, u, 'entregar_cheque', 'planilla', r.planilla_id, { cheque: r.numero_cheque });
  });
  return c.json({ ok: true });
});
planillaPagos.post('/pagos/cheques/:rid/cobrado', aprueba, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await renglonCheque(tx, c.req.param('rid'));
    if (r.cheque_estado === 'anulado') throw error(409, 'El cheque está anulado.');
    await tx.query("update planilla_empleados set cheque_estado = 'cobrado' where id = $1", [r.id]);
    await auditar(tx, c, u, 'cheque_cobrado', 'planilla', r.planilla_id, { cheque: r.numero_cheque });
  });
  return c.json({ ok: true });
});
/** Anula un cheque vencido o no entregado y deja el pago pendiente para reponerlo. */
planillaPagos.post('/pagos/cheques/:rid/anular', aprueba, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ motivo: z.string().trim().min(3).max(200) }));
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await renglonCheque(tx, c.req.param('rid'));
    if (r.cheque_estado === 'cobrado' || r.cheque_estado === 'anulado') throw error(409, 'Ese cheque ya fue cobrado o anulado.');
    await tx.query("update planilla_empleados set cheque_estado = 'anulado' where id = $1", [r.id]);
    await tx.query(`insert into pagos_incidencias (empresa_id, planilla_id, renglon_id, empleado_id, tipo, monto, motivo, registrado_por, nota)
      values ($1, $2, $3, $4, 'cheque_vencido', $5, $6, $7, $8)`,
      [u.empresa_id, r.planilla_id, r.id, r.empleado_id, r.neto, d.motivo, u.id, `Cheque anulado n.° ${r.numero_cheque}`]);
    await auditar(tx, c, u, 'anular_cheque', 'planilla', r.planilla_id, { cheque: r.numero_cheque, motivo: d.motivo });
  });
  return c.json({ ok: true });
});

// ================================================================== Rechazos de ACH e incidencias de pago
export const MOTIVOS_RECHAZO = ['Cuenta inexistente', 'Cuenta cerrada', 'Cuenta inactiva o bloqueada', 'Número de cuenta inválido',
  'Tipo de cuenta incorrecto', 'El nombre no coincide con el titular', 'Banco destino no acepta la transacción', 'Otro'] as const;

planillaPagos.get('/pagos/incidencias', ver, async (c) => {
  const u = c.get('usuario');
  const estado = c.req.query('estado');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const filas = await varias<{ monto: number } & Record<string, unknown>>(tx, `
      select i.id, i.tipo, i.monto::float as monto, i.motivo, i.fecha, i.estado, i.numero_cheque, i.resuelto_en, i.nota, i.renglon_id, i.empleado_id,
             x.descripcion as planilla, x.fecha_pago, e.nombres || ' ' || e.apellidos as beneficiario, e.cedula, ep.forma_pago as forma_pago_actual,
             b.nombre as banco_actual, us.nombre as registrado_por
        from pagos_incidencias i join planillas x on x.id = i.planilla_id join empleados e on e.id = i.empleado_id
        left join empleado_pago ep on ep.empleado_id = i.empleado_id left join entidades b on b.id = ep.banco_id
        left join usuarios us on us.id = i.registrado_por
       where ($1::text is null or ($1 = 'pendientes' and i.estado = 'pendiente') or i.estado = $1)
       order by i.estado = 'pendiente' desc, i.fecha desc`, [estado || null]);
    return { motivos: MOTIVOS_RECHAZO, incidencias: filas.map((f) => ({ ...f, en_letras: enLetras(f.monto) })) };
  }));
});

/** Pagos por ACH de una planilla, para marcar los que el banco rechazó. */
planillaPagos.get('/pagos/planillas/:id/ach', ver, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `
    select pe.id, e.nombres || ' ' || e.apellidos as nombre, e.cedula, pe.neto::float as monto, b.nombre as banco,
           exists (select 1 from pagos_incidencias i where i.renglon_id = pe.id and i.tipo = 'rechazo_ach') as rechazado
      from planilla_empleados pe join empleados e on e.id = pe.empleado_id left join entidades b on b.id = pe.banco_id
     where pe.planilla_id = $1 and pe.forma_pago = 'ach' and pe.neto > 0 order by e.apellidos, e.nombres`, [c.req.param('id')])));
});

planillaPagos.post('/pagos/rechazos', aprueba, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ renglones: z.array(z.string().uuid()).min(1).max(500), motivo: z.string().trim().min(3).max(200), fecha, nota: textoOpc(300) }));
  const n = await conEmpresa(empresaDe(u), async (tx) => {
    let n = 0;
    for (const rid of d.renglones) {
      const r = await una<{ planilla_id: string; empleado_id: string; neto: number; forma_pago: string; estado: string }>(tx, `
        select pe.planilla_id, pe.empleado_id, pe.neto::float as neto, pe.forma_pago, x.estado from planilla_empleados pe
          join planillas x on x.id = pe.planilla_id where pe.id = $1`, [rid]);
      if (!r || r.forma_pago !== 'ach') throw error(400, 'Solo se registran rechazos de pagos por ACH.');
      if (r.estado !== 'aprobada' && r.estado !== 'pagada') throw error(409, 'La planilla no está aprobada ni pagada.');
      if (await una(tx, "select 1 from pagos_incidencias where renglon_id = $1 and tipo = 'rechazo_ach'", [rid])) continue;
      await tx.query(`insert into pagos_incidencias (empresa_id, planilla_id, renglon_id, empleado_id, tipo, monto, motivo, fecha, nota, registrado_por)
        values ($1, $2, $3, $4, 'rechazo_ach', $5, $6, $7, $8, $9)`, [u.empresa_id, r.planilla_id, rid, r.empleado_id, r.neto, d.motivo, d.fecha, d.nota, u.id]);
      await auditar(tx, c, u, 'rechazo_ach', 'planilla', r.planilla_id, { renglon: rid, motivo: d.motivo });
      n++;
    }
    return n;
  });
  return c.json({ registrados: n });
});

/** Resolver una incidencia: cheque de reposición, pagado por otro medio o anulada. */
planillaPagos.post('/pagos/incidencias/:id/resolver', aprueba, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    accion: z.enum(['cheque', 'pagado', 'anular']), numero_cheque: z.string().trim().max(30).nullish(), nota: textoOpc(300),
  }).refine((x) => x.accion !== 'cheque' || !!x.numero_cheque, { message: 'Indica el número del cheque de reposición.' }));
  await conEmpresa(empresaDe(u), async (tx) => {
    const i = await una<{ estado: string; planilla_id: string }>(tx, 'select estado, planilla_id from pagos_incidencias where id = $1', [c.req.param('id')]);
    if (!i) throw error(404, 'Incidencia no encontrada.');
    if (i.estado !== 'pendiente' && i.estado !== 'reenviado_ach') throw error(409, 'La incidencia ya está resuelta.');
    const estado = d.accion === 'cheque' ? 'pagado_cheque' : d.accion === 'pagado' ? 'pagado' : 'anulado';
    await tx.query(`update pagos_incidencias set estado = $2, numero_cheque = coalesce($3, numero_cheque), resuelto_en = current_date,
      nota = coalesce($4, nota) where id = $1`, [c.req.param('id'), estado, d.numero_cheque ?? null, d.nota]);
    await auditar(tx, c, u, 'resolver_incidencia_pago', 'planilla', i.planilla_id, { incidencia: c.req.param('id'), accion: d.accion, cheque: d.numero_cheque });
  });
  return c.json({ ok: true });
});

/** Archivo ACH para volver a enviar los pagos pendientes (con la cuenta corregida del empleado). */
planillaPagos.get('/pagos/reenvio-ach', aprueba, async (c) => {
  const u = c.get('usuario');
  const q = c.req.query();
  const ids = (q.ids ?? '').split(',').filter((x) => /^[0-9a-f-]{36}$/.test(x));
  if (!ids.length) throw error(400, 'Elige los pagos a reenviar.');
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const f = await una<FormatoAch>(tx, 'select * from formatos_banco where id = $1 and activo', [q.formato_id]);
    if (!f) throw error(400, 'Elige el formato del banco.');
    const filas = await varias<FilaAch>(tx, `
      select e.cedula, e.nombres || ' ' || e.apellidos as nombre, b.ruta_ach as ruta, ep.cuenta, ep.tipo_cuenta, i.monto::float as monto, e.correo, e.codigo
        from pagos_incidencias i join empleados e on e.id = i.empleado_id
        left join empleado_pago ep on ep.empleado_id = i.empleado_id left join entidades b on b.id = ep.banco_id
       where i.id = any($1::uuid[]) and i.estado = 'pendiente' order by e.apellidos`, [ids]);
    if (!filas.length) throw error(400, 'Esos pagos ya no están pendientes.');
    const hoy = new Date().toISOString().slice(0, 10);
    const { contenido, total } = armarAch(f, filas, sinAcentos(q.referencia || 'REENVIO DE PAGOS DE PLANILLA').toUpperCase().slice(0, 80), hoy);
    // Quedan como reenviados: si el banco vuelve a rechazarlos, se registran otra vez
    await tx.query("update pagos_incidencias set estado = 'reenviado_ach', nota = coalesce(nota || ' · ', '') || 'Reenviado por ACH el ' || $2 where id = any($1::uuid[]) and estado = 'pendiente'", [ids, hoy]);
    await auditar(tx, c, u, 'reenvio_ach', 'pagos_incidencias', null, { pagos: filas.length, total, formato: f.nombre });
    return { contenido, nombre: `ACH_reenvio_${hoy}.${f.extension}`, total, pagos: filas.length };
  });
  return c.body(r.contenido, 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${r.nombre}"`,
    'X-Pagos': String(r.pagos), 'X-Total': r.total.toFixed(2) });
});
planillaPagos.post('/pagos/incidencias/:id/confirmar-reenvio', aprueba, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query("update pagos_incidencias set estado = 'pagado', resuelto_en = current_date where id = $1 and estado = 'reenviado_ach'", [c.req.param('id')]);
    if (!r.rowCount) throw error(409, 'Solo se confirman pagos reenviados por ACH.');
    await auditar(tx, c, u, 'confirmar_reenvio', 'pagos_incidencias', c.req.param('id'), {});
  });
  return c.json({ ok: true });
});

// ================================================================== SIPE (Caja de Seguro Social)
// 25 columnas, de la A a la Y. Cada concepto de la planilla indica a qué columna va (Configuración → Conceptos).
const COLUMNAS_SIPE: [string, string][] = [
  ['tipo_documento', 'Tipo de documento'], ['numero_documento', 'Número de documento'], ['seguro_social', 'Número de Seguro Social'],
  ['nombre', 'Nombre'], ['apellido', 'Apellido'], ['sueldo', 'Sueldo'], ['horas_extras', 'Horas extras'], ['isr', 'Impuesto sobre la renta'],
  ['decimo', 'Décimo tercer mes'], ['vacaciones', 'Vacaciones'], ['comisiones', 'Comisiones'], ['bonificaciones', 'Bonificaciones'],
  ['combustible', 'Combustible'], ['dieta', 'Dieta'], ['especie', 'Salario en especie'], ['viaticos', 'Viáticos'],
  ['gasto_representacion', 'Gasto de representación'], ['isr_gasto_representacion', 'ISR de gasto de representación'],
  ['decimo_gasto_representacion', 'Décimo tercer mes de gasto de representación'], ['primas_produccion', 'Primas de producción'],
  ['dividendo', 'Dividendo'], ['participacion', 'Participación beneficio ingresos'], ['gratificacion', 'Gratificación / aguinaldo'],
  ['preaviso', 'Preaviso'], ['indemnizacion', 'Indemnización'],
];

planillaPagos.get('/sipe', ver, async (c) => {
  const u = c.get('usuario');
  const mes = c.req.query('mes') ?? '';
  if (!/^\d{4}-\d{2}$/.test(mes)) throw error(400, 'Indica el mes (AAAA-MM).');
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    // Planillas aprobadas o pagadas cuya fecha de pago cae en el mes
    const montos = await varias<{ empleado_id: string; columna: string; monto: number }>(tx, `
      select pe.empleado_id,
             coalesce(case when l.codigo = 'D13' then 'decimo' end, k.sipe) as columna,
             sum(case when l.tipo = 'ingreso' then l.monto when k.clase = 'ausencia' then -l.monto else 0 end)::float as monto
        from planilla_lineas l join planilla_empleados pe on pe.id = l.renglon_id join planillas x on x.id = l.planilla_id
        left join conceptos_planilla k on k.id = l.concepto_id
       where x.estado in ('aprobada', 'pagada') and to_char(x.fecha_pago, 'YYYY-MM') = $1
         and (l.tipo = 'ingreso' or k.clase = 'ausencia')
       group by 1, 2 having coalesce(case when l.codigo = 'D13' then 'decimo' end, k.sipe) is not null`, [mes]);
    const personas = await varias<{ empleado_id: string; cedula: string; seguro_social: string | null; nombres: string; apellidos: string; isr: number }>(tx, `
      select pe.empleado_id, e.cedula, e.seguro_social, e.nombres, e.apellidos, sum(pe.isr)::float as isr
        from planilla_empleados pe join planillas x on x.id = pe.planilla_id join empleados e on e.id = pe.empleado_id
       where x.estado in ('aprobada', 'pagada') and to_char(x.fecha_pago, 'YYYY-MM') = $1 and pe.tipo_trabajador = 'planilla'
       group by 1, 2, 3, 4, 5 order by e.apellidos, e.nombres`, [mes]);
    await auditar(tx, c, u, 'exportar_sipe', 'planilla', null, { mes, personas: personas.length });
    return { montos, personas };
  });
  if (!r.personas.length) throw error(400, 'No hay planillas aprobadas o pagadas con fecha de pago en ese mes.');
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet('SIPE');
  h.addRow(COLUMNAS_SIPE.map(([, t]) => t)).font = { bold: true };
  for (const p of r.personas) {
    const valor = (col: string) => r2(r.montos.filter((m) => m.empleado_id === p.empleado_id && m.columna === col).reduce((s, m) => s + m.monto, 0));
    const esCedula = CEDULA.test(p.cedula);
    h.addRow(COLUMNAS_SIPE.map(([k]) => {
      switch (k) {
        case 'tipo_documento': return esCedula ? 'C' : 'P';
        case 'numero_documento': return p.cedula;
        case 'seguro_social': return p.seguro_social ?? '';
        case 'nombre': return p.nombres;
        case 'apellido': return p.apellidos;
        case 'isr': return r2(p.isr);
        case 'isr_gasto_representacion': return 0;
        default: return valor(k);
      }
    }));
  }
  h.columns.forEach((col, i) => { col.width = i < 5 ? 20 : 14; if (i >= 5) col.numFmt = '0.00'; });
  const buf = await libro.xlsx.writeBuffer();
  return c.body(new Uint8Array(buf as ArrayBuffer), 200, { 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="SIPE_${mes}.xlsx"` });
});

// ================================================================== Contraloría (entidades descentralizadas)
planillaPagos.get('/planillas/:id/contraloria', aprueba, async (c) => {
  const u = c.get('usuario');
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    if (pl.estado !== 'aprobada' && pl.estado !== 'pagada') throw error(409, 'Aprueba la planilla antes de generar el archivo para la Contraloría.');
    const filas = await varias<Record<string, unknown> & { cuenta: Buffer | null }>(tx, `
      select e.cedula, e.seguro_social, e.nombres, e.apellidos, coalesce(ci.nombre, e.cargo) as cargo, pe.total_ingresos::float as bruto,
             pe.css::float as css, pe.se::float as se, pe.isr::float as isr, pe.total_descuentos::float as descuentos, pe.neto::float as neto,
             b.nombre as banco, pe.tipo_cuenta, pe.cuenta
        from planilla_empleados pe join empleados e on e.id = pe.empleado_id left join entidades b on b.id = pe.banco_id
        left join catalogo_items ci on ci.id = e.cargo_id
       where pe.planilla_id = $1 order by e.apellidos, e.nombres`, [pl.id]);
    await auditar(tx, c, u, 'archivo_contraloria', 'planilla', pl.id, { personas: filas.length });
    return { pl, filas };
  });
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet('Planilla');
  h.addRow([`${r.pl.descripcion} · del ${r.pl.desde} al ${r.pl.hasta}`]).font = { bold: true };
  h.addRow(['Cédula', 'Seguro Social', 'Nombres', 'Apellidos', 'Cargo', 'Salario bruto', 'Seguro Social (CSS)', 'Seguro Educativo', 'ISR', 'Total descuentos',
    'Neto', 'Banco', 'Tipo de cuenta', 'Cuenta']).font = { bold: true };
  for (const f of r.filas) {
    h.addRow([f.cedula, f.seguro_social, f.nombres, f.apellidos, f.cargo, f.bruto, f.css, f.se, f.isr, f.descuentos, f.neto, f.banco, f.tipo_cuenta, cuentaTexto(f.cuenta)]);
  }
  h.columns.forEach((col, i) => { col.width = i === 4 ? 26 : 15; if (i >= 5 && i <= 10) col.numFmt = '#,##0.00'; });
  const buf = await libro.xlsx.writeBuffer();
  return c.body(new Uint8Array(buf as ArrayBuffer), 200, { 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="Contraloria_${r.pl.fecha_pago}.xlsx"` });
});

/**
 * Carga el archivo de pagos que devuelve la Contraloría (Excel o CSV con encabezados). Se buscan las columnas de cédula,
 * monto y, si están, referencia (cheque o transferencia) y fecha. Cuando todos tienen pago, la planilla queda pagada.
 */
planillaPagos.post('/planillas/:id/contraloria/pagos', aprueba, async (c) => {
  const u = c.get('usuario');
  const { archivo } = await cuerpo(c, z.object({ archivo: z.string().max(14_000_000) }));
  const m = /^data:([\w./+-]*);base64,([A-Za-z0-9+/=]+)$/.exec(archivo);
  if (!m) throw error(400, 'Sube el archivo de la Contraloría (Excel o CSV).');
  const datos = Buffer.from(m[2], 'base64');
  let tabla: string[][] = [];
  if (datos[0] === 0x50 && datos[1] === 0x4b) {
    const libro = new ExcelJS.Workbook();
    try { await libro.xlsx.load(datos as unknown as ArrayBuffer); } catch { throw error(400, 'No se pudo leer el archivo de Excel.'); }
    libro.worksheets[0]?.eachRow((row) => { tabla.push((row.values as unknown[]).slice(1).map((v) => String((v as { text?: string })?.text ?? v ?? '').trim())); });
  } else {
    const texto = datos.toString('utf8').replace(/^﻿/, '');
    const sep = (texto.split('\n')[0].match(/;/g)?.length ?? 0) > (texto.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
    tabla = texto.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(sep).map((x) => x.replace(/^"|"$/g, '').trim()));
  }
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const fila = tabla.findIndex((f) => f.some((x) => /cedula|identificacion|documento/.test(norm(x))));
  if (fila < 0) throw error(400, 'No encontré la columna de cédula en el archivo.');
  const enc = tabla[fila].map(norm);
  const col = (re: RegExp) => enc.findIndex((x) => re.test(x));
  const cCed = col(/cedula|identificacion|documento/), cMonto = col(/neto|monto|pagado|importe|valor/), cRef = col(/cheque|referencia|transferencia|comprobante/), cFecha = col(/fecha/);
  if (cMonto < 0) throw error(400, 'No encontré la columna del monto pagado (neto, monto o pagado).');
  const pagos = tabla.slice(fila + 1).map((f) => ({
    cedula: (f[cCed] ?? '').toUpperCase(), monto: Number(String(f[cMonto] ?? '').replace(/[^0-9.-]/g, '')), ref: cRef >= 0 ? f[cRef] : null,
    fecha: cFecha >= 0 && /^\d{4}-\d{2}-\d{2}/.test(f[cFecha] ?? '') ? f[cFecha].slice(0, 10) : null,
  })).filter((p) => p.cedula && !Number.isNaN(p.monto));
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const pl = await cargarPlanilla(tx, c.req.param('id'));
    if (pl.estado !== 'aprobada' && pl.estado !== 'pagada') throw error(409, 'La planilla no está aprobada.');
    const renglones = await varias<{ id: string; cedula: string; neto: number }>(tx, `select pe.id, upper(e.cedula) as cedula, pe.neto::float as neto
      from planilla_empleados pe join empleados e on e.id = pe.empleado_id where pe.planilla_id = $1`, [pl.id]);
    const noEncontrados: string[] = [], diferencias: { cedula: string; neto: number; pagado: number }[] = [];
    let pagados = 0;
    for (const p of pagos) {
      const rg = renglones.find((x) => x.cedula === p.cedula);
      if (!rg) { noEncontrados.push(p.cedula); continue; }
      if (Math.abs(rg.neto - p.monto) > 0.01) diferencias.push({ cedula: p.cedula, neto: rg.neto, pagado: p.monto });
      await tx.query('update planilla_empleados set pago_referencia = $2, pagado_en = coalesce($3::date, current_date) where id = $1', [rg.id, p.ref, p.fecha]);
      pagados++;
    }
    const faltan = (await una<{ n: number }>(tx, 'select count(*)::int as n from planilla_empleados where planilla_id = $1 and pagado_en is null and neto > 0', [pl.id]))!.n;
    if (!faltan && pl.estado === 'aprobada') await tx.query("update planillas set estado = 'pagada', pagado_en = now() where id = $1", [pl.id]);
    await auditar(tx, c, u, 'pagos_contraloria', 'planilla', pl.id, { pagados, no_encontrados: noEncontrados.length, diferencias: diferencias.length });
    return { pagados, sin_pago: faltan, no_encontrados: noEncontrados, diferencias, planilla_pagada: !faltan };
  });
  return c.json(r);
});
