// Recepción de visitas (con lo nuevo de Visitas-QR):
//  · Ficha única por visitante (por documento normalizado): al escribir o escanear el documento se traen sus datos,
//    su última visita (para repetirla) y si sigue adentro (no puede tener dos visitas abiertas).
//  · Motivo de catálogo, área (unidad del organigrama) y persona que atiende (a quien se avisa, con la secretaría del área).
//  · Etiqueta con QR "RV:<id>" para dar salida escaneándola; salida automática al final del día.
//  · Panel con indicadores, exportación a Excel y eliminación definitiva (auditada).
import { Hono } from 'hono';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { auditar, empresaDe, requiereModulo, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { comoSistema, conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { almacen, decodificarImagen } from '../lib/almacen.js';
import { cuerpo, error, fecha, texto, textoOpc, uuidOpc } from '../lib/http.js';
import { normalizarDocumento, variantesDocumento } from '../lib/documento.js';
import { notificar, usuariosDeEmpleados } from '../lib/notificaciones.js';
import { ahoraLocal } from './comun.js';

export const visitas = new Hono<Vars>();
visitas.use('*', requiereSesion, requiereModulo('visitas'));
const recepcion = requierePermiso('visitas.registrar');
const administra = requierePermiso('visitas.administrar');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Columnas del listado: fechas en texto local ('AAAA-MM-DD HH:MM:SS') para mostrarlas igual en todas partes. */
const SELECT = (zona: string) => `
  select v.id, v.visitante_id, v.tipo_documento, v.numero_documento, v.nombres, v.apellidos, vi.sexo, vi.nacionalidad,
         to_char(vi.fecha_nacimiento, 'YYYY-MM-DD') as fecha_nacimiento, v.procedencia, v.telefono, v.motivo, v.motivo_id, v.observacion as detalle,
         to_char(v.entrada at time zone ${zona}, 'YYYY-MM-DD HH24:MI:SS') as entrada, to_char(v.salida at time zone ${zona}, 'YYYY-MM-DD HH24:MI:SS') as salida,
         v.salida_automatica, v.observacion_salida, v.foto is not null as tiene_foto,
         v.unidad_id, un.nombre as area, v.empleado_id, e.nombres || ' ' || e.apellidos as visita_a, d.nombre as sede,
         us.nombre as registrado_por, case when v.salida_automatica then 'Sistema (automática)' else sp.nombre end as salida_por,
         case when v.salida is not null and not v.salida_automatica then round(extract(epoch from (v.salida - v.entrada)) / 60)::int end as minutos
    from visitas v left join visitantes vi on vi.id = v.visitante_id left join unidades un on un.id = v.unidad_id
    left join empleados e on e.id = v.empleado_id left join dependencias d on d.id = v.dependencia_id
    left join usuarios us on us.id = v.registrado_por left join usuarios sp on sp.id = v.salida_por`;

/** Filtros comunes del listado, el panel y la exportación (fechas locales de la empresa). */
function filtros(q: Record<string, string>, hoy: string, p: unknown[]): { where: string; desde: string; hasta: string } {
  const desde = q.desde ? fecha.parse(q.desde) : hoy;
  const hasta = q.hasta ? fecha.parse(q.hasta) : desde;
  if (desde > hasta) throw error(400, 'La fecha inicial es posterior a la final.');
  p.push(desde, hasta);
  const c = [`(v.entrada at time zone $1)::date between $${p.length - 1} and $${p.length}`];
  const igual = (col: string, val?: string) => { if (val && UUID.test(val)) { p.push(val); c.push(`${col} = $${p.length}`); } };
  igual('v.unidad_id', q.unidad_id); igual('v.motivo_id', q.motivo_id); igual('v.registrado_por', q.registrado_por); igual('v.empleado_id', q.empleado_id);
  if (['cedula', 'pasaporte', 'otro'].includes(q.tipo_documento)) { p.push(q.tipo_documento); c.push(`v.tipo_documento = $${p.length}`); }
  if (q.sexo === 'M' || q.sexo === 'F') { p.push(q.sexo); c.push(`vi.sexo = $${p.length}`); }
  if (q.estado === 'dentro') c.push('v.salida is null');
  if (q.estado === 'salio') c.push('v.salida is not null');
  if (q.buscar?.trim()) {
    p.push(`%${q.buscar.trim().slice(0, 80)}%`);
    const b = `$${p.length}`;
    c.push(`(v.numero_documento ilike ${b} or (v.nombres || ' ' || coalesce(v.apellidos, '')) ilike ${b} or v.procedencia ilike ${b}
      or (e.nombres || ' ' || e.apellidos) ilike ${b})`);
  }
  return { where: c.join(' and '), desde, hasta };
}

/** Áreas, personas y motivos a los que se puede dirigir una visita. */
visitas.get('/destinos', recepcion, async (c) => {
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), async (tx) => ({
    unidades: await varias(tx, `select un.id, un.nombre, un.tipo, s.nombres || ' ' || s.apellidos as secretaria
      from unidades un left join empleados s on s.id = un.secretaria_id where un.activo order by un.nombre`),
    empleados: await varias(tx, `select e.id, e.nombres, e.apellidos, coalesce(ci.nombre, e.cargo) as cargo, e.unidad_id, un.nombre as unidad
      from empleados e left join unidades un on un.id = e.unidad_id left join catalogo_items ci on ci.id = e.cargo_id
      where e.estado = 'activo' order by e.apellidos, e.nombres`),
    motivos: await varias(tx, "select id, nombre from catalogo_items where tipo = 'motivo_visita' and activo order by nombre = 'Otro', nombre"),
  })));
});

visitas.get('/', recepcion, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const { fecha: hoy, zona } = await ahoraLocal(tx, u.empresa_id!);
    const p: unknown[] = [zona];
    const f = filtros(c.req.query(), hoy, p);
    const limite = Math.min(Number(c.req.query('limite')) || 500, 2000);
    return varias(tx, `${SELECT('$1')} where ${f.where} order by v.entrada desc limit ${limite}`, p);
  }));
});

/** Una visita por su id (para el QR de la etiqueta). */
visitas.get('/:id{[0-9a-f-]{36}}', recepcion, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const { zona } = await ahoraLocal(tx, u.empresa_id!);
    const v = await una(tx, `${SELECT('$1')} where v.id = $2`, [zona, c.req.param('id')]);
    if (!v) throw error(404, 'La visita no existe.');
    return v;
  }));
});

const visitaAbierta = (tx: Tx, visitanteId: string, zona: string) => una<{ id: string; entrada: string }>(tx, `
  select id, to_char(entrada at time zone $2, 'YYYY-MM-DD HH24:MI:SS') as entrada from visitas
   where visitante_id = $1 and salida is null and (entrada at time zone $2)::date = (now() at time zone $2)::date order by entrada desc limit 1`, [visitanteId, zona]);

/**
 * Busca al visitante por su documento (o por la cédula que trae su pasaporte, en `otro`) para autocompletar:
 * sus datos, su última visita (para repetirla), cuántas visitas tiene y si sigue adentro.
 */
visitas.get('/documento/:numero', recepcion, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const { zona } = await ahoraLocal(tx, u.empresa_id!);
    const buscar = (n?: string) => (n?.trim() ? una<{ id: string } & Record<string, unknown>>(tx, `
      select id, tipo_documento, numero_documento, nombres, apellidos, sexo, nacionalidad, to_char(fecha_nacimiento, 'YYYY-MM-DD') as fecha_nacimiento, telefono
        from visitantes where numero_documento = any($1) order by actualizado desc limit 1`, [variantesDocumento(n.slice(0, 40))]) : Promise.resolve(null));
    const p = (await buscar(c.req.param('numero'))) ?? (await buscar(c.req.query('otro')));
    if (!p) return null;
    const n = (await una<{ n: number }>(tx, 'select count(*)::int as n from visitas where visitante_id = $1', [p.id]))!.n;
    const ultima = await una(tx, `
      select (select f.procedencia from visitas f where f.visitante_id = v.visitante_id and f.procedencia is not null order by f.entrada desc limit 1) as procedencia,
             v.unidad_id, un.nombre as area, v.motivo_id, v.motivo, v.empleado_id, e.nombres || ' ' || e.apellidos as visita_a,
             to_char(v.entrada at time zone $2, 'YYYY-MM-DD HH24:MI:SS') as entrada,
             (select f.id from visitas f where f.visitante_id = v.visitante_id and f.foto is not null order by f.entrada desc limit 1) as foto_id
        from visitas v left join unidades un on un.id = v.unidad_id left join empleados e on e.id = v.empleado_id
       where v.visitante_id = $1 order by v.entrada desc limit 1`, [p.id, zona]);
    return { ...p, visitas_previas: n, ultima, abierta: await visitaAbierta(tx, p.id, zona) };
  }));
});

const fechaOpc = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal('')).transform((v) => v || null);

visitas.post('/', recepcion, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    visitante_id: uuidOpc,
    tipo_documento: z.enum(['cedula', 'pasaporte', 'otro']),
    numero_documento: texto(40).min(2, 'Indica el número de documento'),
    nombres: texto(100).min(1, 'Indica el nombre del visitante'),
    apellidos: textoOpc(100), procedencia: textoOpc(150), telefono: textoOpc(40),
    sexo: z.enum(['M', 'F']).nullish().or(z.literal('')).transform((v) => v || null),
    nacionalidad: textoOpc(60), fecha_nacimiento: fechaOpc,
    motivo_id: uuidOpc, motivo: textoOpc(500),
    unidad_id: uuidOpc, empleado_id: uuidOpc,
    foto: z.string().max(4_000_000).nullish(),
    datos_escaneados: textoOpc(2000), observacion: textoOpc(500),
  }).refine((x) => x.unidad_id || x.empleado_id, { message: 'Indica el área o la persona que visita.' })
    .refine((x) => x.motivo_id || (x.motivo && x.motivo.length >= 3), { message: 'Indica el motivo de la visita.' }));
  const emp = empresaDe(u);
  const numero = normalizarDocumento(d.tipo_documento, d.numero_documento);
  const r = await conEmpresa(emp, async (tx) => {
    const { zona } = await ahoraLocal(tx, emp);
    const motivo = d.motivo_id ? await una<{ nombre: string }>(tx, "select nombre from catalogo_items where id = $1 and tipo = 'motivo_visita' and activo", [d.motivo_id]) : null;
    if (d.motivo_id && !motivo) throw error(400, 'El motivo indicado no está disponible.');
    // El visitante: el que eligió la recepción (p. ej. encontrado por la cédula de su pasaporte) o el de su documento
    const elegido = d.visitante_id ? await una<{ id: string }>(tx, 'select id from visitantes where id = $1', [d.visitante_id]) : null;
    const existente = elegido ?? (await una<{ id: string }>(tx, 'select id from visitantes where tipo_documento = $1 and numero_documento = $2', [d.tipo_documento, numero]));
    if (existente) {
      const abierta = await visitaAbierta(tx, existente.id, zona);
      if (abierta) throw error(409, `${d.nombres} ya tiene una visita de hoy sin salida (entrada ${abierta.entrada.slice(11, 16)}). Marca su salida antes de registrar otra.`);
    }
    let visitanteId: string, nuevo = false;
    if (existente) {
      visitanteId = existente.id;
      await tx.query(`update visitantes set nombres = $2, apellidos = coalesce($3, apellidos), sexo = coalesce($4, sexo), nacionalidad = coalesce($5, nacionalidad),
        fecha_nacimiento = coalesce($6::date, fecha_nacimiento), telefono = coalesce($7, telefono), actualizado = now() where id = $1`,
      [visitanteId, d.nombres, d.apellidos, d.sexo, d.nacionalidad, d.fecha_nacimiento, d.telefono]);
    } else {
      nuevo = true;
      const x = await una<{ id: string }>(tx, `insert into visitantes (empresa_id, tipo_documento, numero_documento, nombres, apellidos, sexo, nacionalidad, fecha_nacimiento, telefono)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`, [emp, d.tipo_documento, numero, d.nombres, d.apellidos, d.sexo, d.nacionalidad, d.fecha_nacimiento, d.telefono]);
      visitanteId = x!.id;
    }
    let foto: string | null = null;
    if (d.foto) {
      const img = decodificarImagen(d.foto, 3_000_000);
      if (!img) throw error(400, 'La foto debe ser JPG o PNG.');
      foto = await almacen.guardar(`${emp}/visitas`, img.datos, img.tipo);
    }
    // Si solo indicó la persona, el área es la de esa persona
    const persona = d.empleado_id ? await una<{ unidad_id: string | null; nombre: string }>(tx,
      "select unidad_id, nombres || ' ' || apellidos as nombre from empleados where id = $1 and estado = 'activo'", [d.empleado_id]) : null;
    if (d.empleado_id && !persona) throw error(400, 'La persona indicada no está activa.');
    const unidadId = d.unidad_id ?? persona?.unidad_id ?? null;
    const area = unidadId ? await una<{ nombre: string; secretaria_id: string | null; responsable_id: string | null }>(tx,
      'select nombre, secretaria_id, responsable_id from unidades where id = $1', [unidadId]) : null;
    if (unidadId && !area) throw error(400, 'El área indicada no existe.');
    const yo = await una<{ dependencia_id: string | null }>(tx, 'select dependencia_id from empleados where id = $1', [u.empleado_id]);
    const textoMotivo = motivo?.nombre ?? d.motivo!;
    const v = await una<{ id: string; entrada: string }>(tx, `insert into visitas (empresa_id, visitante_id, tipo_documento, numero_documento, nombres, apellidos,
        procedencia, telefono, motivo, motivo_id, unidad_id, empleado_id, dependencia_id, foto, datos_escaneados, observacion, registrado_por)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      returning id, to_char(entrada at time zone $18, 'YYYY-MM-DD HH24:MI:SS') as entrada`,
      [emp, visitanteId, d.tipo_documento, numero, d.nombres, d.apellidos, d.procedencia, d.telefono, textoMotivo, d.motivo_id, unidadId, d.empleado_id,
        yo?.dependencia_id ?? null, foto, d.datos_escaneados, d.observacion, u.id, zona]);
    // Avisos: la persona visitada y la secretaría (o, si no hay, el responsable) del área
    const destinatarios = await usuariosDeEmpleados(tx, [d.empleado_id, area?.secretaria_id ?? area?.responsable_id]);
    const quien = `${d.nombres}${d.apellidos ? ` ${d.apellidos}` : ''}${d.procedencia ? ` (${d.procedencia})` : ''}`;
    const notificados = await notificar(tx, destinatarios.filter((x) => x !== u.id), {
      titulo: `Llegó una visita: ${quien}`,
      texto: `${persona ? `Para ${persona.nombre}` : `Para el área ${area?.nombre}`}. Motivo: ${textoMotivo}`,
      enlace: '/notificaciones', correo: true,
    });
    await auditar(tx, c, u, 'registrar_visita', 'visita', v!.id, { documento: numero, notificados });
    return { id: v!.id, entrada: v!.entrada, visitante_id: visitanteId, nuevo, notificados, area: area?.nombre ?? null, visita_a: persona?.nombre ?? null };
  });
  return c.json(r);
});

visitas.post('/:id/salida', recepcion, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ observacion: textoOpc(500) }));
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query('update visitas set salida = now(), salida_por = $2, observacion_salida = $3 where id = $1 and salida is null', [c.req.param('id'), u.id, d.observacion ?? null]);
    if (!r.rowCount) throw error(400, 'La visita no existe o ya tiene salida.');
    await auditar(tx, c, u, 'salida_visita', 'visita', c.req.param('id'));
  });
  return c.json({ ok: true });
});

visitas.get('/:id/foto', recepcion, async (c) => {
  const f = await conEmpresa(empresaDe(c.get('usuario')), (tx) => una<{ foto: string | null }>(tx, 'select foto from visitas where id = $1', [c.req.param('id')]));
  const datos = f?.foto ? await almacen.leer(f.foto) : null;
  if (!datos) throw error(404, 'Sin foto.');
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' });
});

/** Elimina definitivamente una visita, su foto y, si queda sin visitas, al visitante. Irreversible y auditado. */
visitas.delete('/:id', administra, async (c) => {
  const u = c.get('usuario');
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const v = await una<{ visitante_id: string | null; foto: string | null; numero_documento: string }>(tx,
      'select visitante_id, foto, numero_documento from visitas where id = $1', [c.req.param('id')]);
    if (!v) throw error(404, 'La visita no existe o ya fue eliminada.');
    await tx.query('delete from visitas where id = $1', [c.req.param('id')]);
    const borrado = v.visitante_id
      ? (await tx.query('delete from visitantes where id = $1 and not exists (select 1 from visitas where visitante_id = $1)', [v.visitante_id])).rowCount === 1 : false;
    await auditar(tx, c, u, 'eliminar_visita', 'visita', c.req.param('id'), { documento: v.numero_documento, visitante_eliminado: borrado });
    return { foto: v.foto, visitante_eliminado: borrado };
  });
  if (r.foto) await almacen.borrar(r.foto);
  return c.json({ ok: true, visitante_eliminado: r.visitante_eliminado });
});

/** Exporta a Excel las visitas que cumplen los filtros. */
visitas.get('/exportar', administra, async (c) => {
  const u = c.get('usuario');
  const { filas, f } = await conEmpresa(empresaDe(u), async (tx) => {
    const { fecha: hoy, zona } = await ahoraLocal(tx, u.empresa_id!);
    const p: unknown[] = [zona];
    const f = filtros(c.req.query(), hoy, p);
    const filas = await varias<Record<string, unknown>>(tx, `${SELECT('$1')} where ${f.where} order by v.entrada limit 50000`, p);
    await auditar(tx, c, u, 'exportar_visitas', 'visita', null, { desde: f.desde, hasta: f.hasta, filas: filas.length });
    return { filas, f };
  });
  const DOC: Record<string, string> = { cedula: 'Cédula', pasaporte: 'Pasaporte', otro: 'Otro' };
  const col: [string, (v: Record<string, unknown>) => unknown, number][] = [
    ['Sede', (v) => v.sede, 18], ['Fecha', (v) => String(v.entrada).slice(0, 10), 12], ['Entrada', (v) => String(v.entrada).slice(11, 16), 9],
    ['Salida', (v) => (v.salida ? String(v.salida).slice(11, 16) : ''), 9], ['Minutos', (v) => v.minutos ?? '', 9],
    ['Tipo de documento', (v) => DOC[String(v.tipo_documento)], 12], ['Documento', (v) => v.numero_documento, 16],
    ['Nombres', (v) => v.nombres, 20], ['Apellidos', (v) => v.apellidos, 20], ['Sexo', (v) => v.sexo, 6], ['Nacionalidad', (v) => v.nacionalidad, 14],
    ['Empresa o institución', (v) => v.procedencia, 24], ['Área', (v) => v.area, 24], ['Persona visitada', (v) => v.visita_a, 24],
    ['Motivo', (v) => v.motivo, 22], ['Detalle', (v) => v.detalle, 30], ['Registrado por', (v) => v.registrado_por, 20],
    ['Salida marcada por', (v) => v.salida_por, 20], ['Observación de salida', (v) => v.observacion_salida, 30],
  ];
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet('Visitas');
  h.columns = col.map(([t, , w]) => ({ header: t, width: w }));
  h.getRow(1).font = { bold: true };
  for (const v of filas) h.addRow(col.map(([, fn]) => fn(v) ?? ''));
  h.views = [{ state: 'frozen', ySplit: 1 }];
  const buf = await libro.xlsx.writeBuffer();
  return c.body(new Uint8Array(buf as ArrayBuffer), 200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="visitas_${f.desde}_${f.hasta}.xlsx"`,
  });
});

/** Panel: indicadores y totales de las visitas según los filtros. */
visitas.get('/panel', administra, async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const { fecha: hoy, zona } = await ahoraLocal(tx, u.empresa_id!);
    const q = c.req.query();
    const p: unknown[] = [zona];
    const f = filtros(q, hoy, p);
    const W = `from visitas v left join visitantes vi on vi.id = v.visitante_id left join empleados e on e.id = v.empleado_id where ${f.where}`;
    const dias = Math.round((Date.parse(f.desde.length ? f.hasta : hoy) - Date.parse(f.desde)) / 86_400_000) + 1;
    // Mismo filtro en el período anterior de igual duración
    const pa: unknown[] = [zona];
    const ant = new Date(Date.parse(f.desde) - dias * 86_400_000).toISOString().slice(0, 10);
    const antHasta = new Date(Date.parse(f.desde) - 86_400_000).toISOString().slice(0, 10);
    const fa = filtros({ ...q, desde: ant, hasta: antHasta }, hoy, pa);
    const [k, anterior, dentro, porDia, porHora, porSemana, porArea, porMotivo, porNacionalidad, porUsuario, porPersona, frecuentes] = await Promise.all([
      una<Record<string, number | null>>(tx, `select count(*)::int as total, count(distinct v.visitante_id)::int as unicos,
          count(*) filter (where v.salida is null)::int as sin_salida, count(*) filter (where v.salida_automatica)::int as salidas_automaticas,
          avg(extract(epoch from (v.salida - v.entrada)) / 60) filter (where v.salida is not null and not v.salida_automatica)::float as promedio_min,
          count(*) filter (where v.tipo_documento = 'cedula')::int as cedula, count(*) filter (where v.tipo_documento = 'pasaporte')::int as pasaporte,
          count(*) filter (where v.tipo_documento = 'otro')::int as otro, count(*) filter (where vi.sexo = 'M')::int as hombres,
          count(*) filter (where vi.sexo = 'F')::int as mujeres, count(*) filter (where v.foto is not null)::int as con_foto ${W}`, p),
      una<{ n: number }>(tx, `select count(*)::int as n from visitas v left join visitantes vi on vi.id = v.visitante_id left join empleados e on e.id = v.empleado_id where ${fa.where}`, pa),
      una<{ n: number }>(tx, "select count(*)::int as n from visitas where salida is null and (entrada at time zone $1)::date = (now() at time zone $1)::date", [zona]),
      varias<{ fecha: string; n: number }>(tx, `select to_char((v.entrada at time zone $1)::date, 'YYYY-MM-DD') as fecha, count(*)::int as n ${W} group by 1`, p),
      varias<{ hora: number; n: number }>(tx, `select extract(hour from v.entrada at time zone $1)::int as hora, count(*)::int as n ${W} group by 1`, p),
      varias<{ d: number; n: number }>(tx, `select extract(dow from v.entrada at time zone $1)::int as d, count(*)::int as n ${W} group by 1`, p),
      varias(tx, `select coalesce(un.nombre, 'Sin área') as nombre, count(*)::int as n ${W.replace('where', 'left join unidades un on un.id = v.unidad_id where')} group by 1 order by 2 desc`, p),
      varias(tx, `select coalesce(v.motivo, 'Sin motivo') as nombre, count(*)::int as n ${W} group by 1 order by 2 desc`, p),
      varias(tx, `select coalesce(nullif(vi.nacionalidad, ''), 'No indicada') as nombre, count(*)::int as n ${W} group by 1 order by 2 desc limit 8`, p),
      varias(tx, `select coalesce(us.nombre, '—') as nombre, count(*)::int as n ${W.replace('where', 'left join usuarios us on us.id = v.registrado_por where')} group by 1 order by 2 desc`, p),
      varias(tx, `select e.nombres || ' ' || e.apellidos as nombre, count(*)::int as n ${W} and v.empleado_id is not null group by 1 order by 2 desc limit 10`, p),
      varias(tx, `select max(v.numero_documento) as numero_documento, max(v.nombres || ' ' || coalesce(v.apellidos, '')) as nombre, max(v.procedencia) as procedencia,
          count(*)::int as n, to_char(max(v.entrada) at time zone $1, 'YYYY-MM-DD HH24:MI:SS') as ultima ${W} group by v.visitante_id having count(*) > 1 order by n desc, ultima desc limit 10`, p),
    ]);
    const mapa = new Map(porDia.map((x) => [x.fecha, x.n]));
    const serie = dias <= 400 ? Array.from({ length: dias }, (_, i) => {
      const d = new Date(Date.parse(f.desde) + i * 86_400_000).toISOString().slice(0, 10);
      return { fecha: d, n: mapa.get(d) ?? 0 };
    }) : porDia;
    const horas = porHora.map((x) => x.hora);
    const hMin = Math.min(7, ...horas), hMax = Math.max(17, ...horas);
    const total = k?.total ?? 0;
    return {
      rango: { desde: f.desde, hasta: f.hasta, dias },
      kpis: { ...k, total_anterior: anterior?.n ?? 0, dentro_ahora: dentro?.n ?? 0, promedio_diario: total ? total / dias : 0 },
      por_dia: serie,
      por_hora: Array.from({ length: hMax - hMin + 1 }, (_, i) => ({ hora: hMin + i, n: porHora.find((x) => x.hora === hMin + i)?.n ?? 0 })),
      por_dia_semana: [1, 2, 3, 4, 5, 6, 0].map((d) => ({ dia: d, n: porSemana.find((x) => x.d === d)?.n ?? 0 })),
      por_area: porArea, por_motivo: porMotivo, por_nacionalidad: porNacionalidad, por_usuario: porUsuario, por_persona: porPersona, frecuentes,
    };
  }));
});

// ------------------------------------------------------------------ Configuración: salida automática
const HORA_CORTE = '23:55';
visitas.get('/config', administra, async (c) => {
  const u = c.get('usuario');
  const r = await conEmpresa(empresaDe(u), (tx) => una<{ v: { salida_automatica?: string; activa?: boolean } | null }>(tx,
    "select config->'visitas' as v from empresas where id = $1", [u.empresa_id]));
  return c.json({ salida_automatica: r?.v?.salida_automatica ?? HORA_CORTE, activa: r?.v?.activa ?? true });
});
visitas.put('/config', administra, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ salida_automatica: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida (HH:MM)'), activa: z.boolean() }));
  await conEmpresa(empresaDe(u), async (tx) => {
    await tx.query("select set_config('app.bypass', 'on', true)");
    await tx.query("update empresas set config = jsonb_set(config, '{visitas}', $2::jsonb) where id = $1", [u.empresa_id, JSON.stringify(d)]);
    await tx.query("select set_config('app.bypass', 'off', true)");
    await auditar(tx, c, u, 'editar', 'config_visitas', u.empresa_id, d);
  });
  return c.json({ ok: true });
});

const OBSERVACION_AUTOMATICA = 'Salida automática realizada por el sistema al finalizar el día: no se registró la salida del visitante.';

/**
 * Salida automática: ninguna visita queda abierta de un día para otro. Las de hoy salen a la hora de corte de la empresa
 * (23:55 por omisión); las de días anteriores, a las 23:59:59 de su día. No cuentan en la permanencia promedio.
 */
export async function salidaAutomaticaVisitas(): Promise<number> {
  return comoSistema(async (tx) => {
    const r = await tx.query(`
      update visitas v set salida = case when (v.entrada at time zone e.zona_horaria)::date < (now() at time zone e.zona_horaria)::date
               then ((v.entrada at time zone e.zona_horaria)::date + time '23:59:59') at time zone e.zona_horaria else now() end,
             salida_automatica = true, observacion_salida = $1
        from empresas e
       where e.id = v.empresa_id and v.salida is null and 'visitas' = any(e.modulos) and coalesce((e.config->'visitas'->>'activa')::boolean, true)
         and ((v.entrada at time zone e.zona_horaria)::date < (now() at time zone e.zona_horaria)::date
              or to_char(now() at time zone e.zona_horaria, 'HH24:MI') >= coalesce(e.config->'visitas'->>'salida_automatica', $2))`,
    [OBSERVACION_AUTOMATICA, HORA_CORTE]);
    return r.rowCount ?? 0;
  });
}
