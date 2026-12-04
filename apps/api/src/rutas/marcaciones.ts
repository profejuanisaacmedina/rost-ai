// Marcaciones para RRHH y supervisores (R10): lista, agrupación, foto, mapa, Excel y registro manual.
import { Hono } from 'hono';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { auditar, empresaDe, filtroAlcance, requierePermiso, requiereSesion, type Usuario, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { almacen } from '../lib/almacen.js';
import { cuerpo, error, fecha, hora, hora12, textoOpc } from '../lib/http.js';
import { ahoraLocal } from './comun.js';
import { TIPOS, type TipoMarcacion } from './portal.js';

export const marcaciones = new Hono<Vars>();
marcaciones.use('*', requiereSesion, requierePermiso('marcaciones.ver'));

// Agrupaciones disponibles (sobre las columnas de la consulta base, alias x)
const AGRUPACIONES = {
  pais: "coalesce(x.pais, 'Sin país')",
  provincia: "coalesce(x.provincia, 'Sin provincia')",
  distrito: "coalesce(x.distrito, 'Sin distrito')",
  corregimiento: "coalesce(x.corregimiento, 'Sin corregimiento')",
  dependencia: "coalesce(x.dependencia, 'Sin dependencia')",
  direccion: "coalesce(x.direccion, 'Sin dirección')",
  departamento: "coalesce(x.departamento, 'Sin departamento')",
  seccion: "coalesce(x.seccion, 'Sin sección')",
  unidad: "coalesce(x.unidad, 'Sin unidad')",
  empleado: "x.apellidos || ', ' || x.nombres",
} as const;
type Agrupacion = keyof typeof AGRUPACIONES;

const filtrosEsquema = z.object({
  desde: fecha, hasta: fecha,
  dependencia: z.string().uuid().optional(), unidad: z.string().uuid().optional(),
  provincia: z.coerce.number().int().optional(), distrito: z.coerce.number().int().optional(),
  empleado: z.string().uuid().optional(), tipo: z.enum(TIPOS as [TipoMarcacion, ...TipoMarcacion[]]).optional(),
  buscar: z.string().max(100).optional(),
});

/** Consulta base con todas las columnas para listar, agrupar y exportar. */
function consulta(u: Usuario, q: Record<string, string>) {
  const f = filtrosEsquema.safeParse(q);
  if (!f.success) throw error(400, 'Filtros inválidos: indica desde y hasta (AAAA-MM-DD).');
  const p: unknown[] = [f.data.desde, f.data.hasta];
  let w = 'm.fecha between $1 and $2';
  const add = (cond: string, v: unknown) => { p.push(v); w += ` and ${cond.replace('?', `$${p.length}`)}`; };
  if (f.data.dependencia) add('m.dependencia_id = ?', f.data.dependencia);
  if (f.data.unidad) add('e.unidad_id = ?', f.data.unidad);
  if (f.data.provincia) add('d.provincia_id = ?', f.data.provincia);
  if (f.data.distrito) add('d.distrito_id = ?', f.data.distrito);
  if (f.data.empleado) add('m.empleado_id = ?', f.data.empleado);
  if (f.data.tipo) add('m.tipo_efectivo = ?', f.data.tipo);
  if (f.data.buscar) {
    p.push(`%${f.data.buscar}%`);
    w += ` and (e.cedula ilike $${p.length} or e.nombres || ' ' || e.apellidos ilike $${p.length})`;
  }
  w += filtroAlcance(u, p);
  // Ancestros de la unidad por tipo (dirección / departamento / sección)
  const sql = `
    with recursive arbol as (
      select id, id as origen, padre_id, tipo, nombre from unidades
      union all
      select un.id, a.origen, un.padre_id, un.tipo, un.nombre from unidades un join arbol a on un.id = a.padre_id
    ), arb as (
      select origen,
             max(nombre) filter (where tipo = 'direccion') as direccion,
             max(nombre) filter (where tipo = 'departamento') as departamento,
             max(nombre) filter (where tipo = 'seccion') as seccion
        from arbol group by origen
    )
    select m.id, m.tipo_efectivo as tipo, m.tipo as tipo_marcado, m.fecha, to_char(m.fecha_hora at time zone emp.zona_horaria, 'HH24:MI:SS') as hora,
           m.lat, m.lng, m.precision_m, m.similitud, m.metodo, m.observacion, m.foto is not null as tiene_foto,
           e.id as empleado_id, e.codigo, e.cedula, e.nombres, e.apellidos, e.cargo,
           d.nombre as dependencia, un.nombre as unidad, arb.direccion, arb.departamento, arb.seccion,
           pa.nombre as pais, pr.nombre as provincia, di.nombre as distrito, co.nombre as corregimiento,
           case when m.tipo_efectivo = 'entrada' and j.entrada is not null
                 and (m.fecha_hora at time zone emp.zona_horaria)::time > j.entrada + make_interval(mins => j.tolerancia_min)
                then extract(epoch from ((m.fecha_hora at time zone emp.zona_horaria)::time - j.entrada))::int / 60 end as tardanza_min
      from marcaciones_v m
      join empresas emp on emp.id = m.empresa_id
      join empleados e on e.id = m.empleado_id
      left join dependencias d on d.id = m.dependencia_id
      left join paises pa on pa.codigo = d.pais
      left join provincias pr on pr.id = d.provincia_id
      left join distritos di on di.id = d.distrito_id
      left join corregimientos co on co.id = d.corregimiento_id
      left join unidades un on un.id = e.unidad_id
      left join arb on arb.origen = e.unidad_id
      left join jornadas j on j.id = e.jornada_id
     where ${w}`;
  return { sql, p };
}

function agrupacion(q: string | undefined): Agrupacion | null {
  if (!q) return null;
  if (!(q in AGRUPACIONES)) throw error(400, 'Agrupación no válida.');
  return q as Agrupacion;
}

async function resumen(tx: Tx, base: { sql: string; p: unknown[] }, g: Agrupacion) {
  return varias(tx, `select ${AGRUPACIONES[g]} as grupo, count(*)::int as marcaciones, count(distinct x.empleado_id)::int as empleados,
      count(*) filter (where x.tipo = 'entrada')::int as entradas, count(*) filter (where x.tipo = 'salida')::int as salidas,
      count(x.tardanza_min)::int as tardanzas
    from (${base.sql}) x group by 1 order by 1`, base.p);
}

marcaciones.get('/', async (c) => {
  const u = c.get('usuario');
  const base = consulta(u, c.req.query());
  const g = agrupacion(c.req.query('agrupar'));
  return c.json(await conEmpresa(empresaDe(u), async (tx) => ({
    filas: await varias(tx, `${base.sql} order by m.fecha_hora desc limit 5000`, base.p),
    grupos: g ? await resumen(tx, base, g) : null,
  })));
});

marcaciones.get('/excel', async (c) => {
  const u = c.get('usuario');
  const q = c.req.query();
  const base = consulta(u, q);
  const g = agrupacion(q.agrupar);
  const { filas, grupos } = await conEmpresa(empresaDe(u), async (tx) => {
    await auditar(tx, c, u, 'exportar', 'marcaciones', null, { ...q });
    return {
      filas: await varias<Record<string, unknown>>(tx, `${base.sql} order by m.fecha, e.apellidos, m.fecha_hora`, base.p),
      grupos: g ? await resumen(tx, base, g) : null,
    };
  });
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Rost-AI';
  const azul = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } } as const;
  const hoja = libro.addWorksheet('Marcaciones', { views: [{ state: 'frozen', ySplit: 1 }] });
  hoja.columns = [
    { header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Hora', key: 'hora', width: 10 }, { header: 'Tipo', key: 'tipo', width: 16 },
    { header: 'Código', key: 'codigo', width: 10 }, { header: 'Cédula', key: 'cedula', width: 14 }, { header: 'Apellidos', key: 'apellidos', width: 20 },
    { header: 'Nombres', key: 'nombres', width: 20 }, { header: 'Cargo', key: 'cargo', width: 20 }, { header: 'Dependencia', key: 'dependencia', width: 22 },
    { header: 'Dirección', key: 'direccion', width: 22 }, { header: 'Departamento', key: 'departamento', width: 22 }, { header: 'Sección', key: 'seccion', width: 18 },
    { header: 'Provincia', key: 'provincia', width: 14 }, { header: 'Distrito', key: 'distrito', width: 14 }, { header: 'Corregimiento', key: 'corregimiento', width: 16 },
    { header: 'Tardanza (min)', key: 'tardanza_min', width: 14 }, { header: 'Método', key: 'metodo', width: 10 }, { header: 'Similitud', key: 'similitud', width: 10 },
    { header: 'Latitud', key: 'lat', width: 11 }, { header: 'Longitud', key: 'lng', width: 11 }, { header: 'Observación', key: 'observacion', width: 30 },
  ];
  for (const f of filas) hoja.addRow({ ...f, hora: hora12(String(f.hora)), tipo: String(f.tipo).replace('_', ' de '), similitud: f.similitud == null ? null : Math.round(Number(f.similitud) * 100) / 100 });
  hoja.getRow(1).eachCell((cell) => { cell.fill = azul; cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; });
  hoja.autoFilter = { from: 'A1', to: 'U1' };
  if (grupos) {
    const r = libro.addWorksheet('Resumen');
    r.columns = [
      { header: `Agrupado por ${g}`, key: 'grupo', width: 34 }, { header: 'Marcaciones', key: 'marcaciones', width: 13 },
      { header: 'Empleados', key: 'empleados', width: 11 }, { header: 'Entradas', key: 'entradas', width: 10 },
      { header: 'Salidas', key: 'salidas', width: 10 }, { header: 'Tardanzas', key: 'tardanzas', width: 10 },
    ];
    for (const x of grupos) r.addRow(x);
    r.getRow(1).eachCell((cell) => { cell.fill = azul; cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; });
  }
  const buf = await libro.xlsx.writeBuffer();
  return c.body(new Uint8Array(buf as ArrayBuffer), 200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="marcaciones_${q.desde}_${q.hasta}.xlsx"`,
  });
});

marcaciones.get('/intentos', async (c) => {
  const u = c.get('usuario');
  const p: unknown[] = [];
  const alc = filtroAlcance(u, p);
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `
    select i.id, i.proposito, i.motivo, i.detalle, to_char(i.fecha_hora at time zone emp.zona_horaria, 'YYYY-MM-DD HH24:MI:SS') as fecha_hora,
           e.cedula, e.nombres || ' ' || e.apellidos as nombre
      from intentos_marcacion i join empresas emp on emp.id = i.empresa_id
      left join empleados e on e.id = i.empleado_id
     where (i.empleado_id is null or exists (select 1 from empleados e where e.id = i.empleado_id ${alc}))
     order by i.fecha_hora desc limit 300`, p)));
});

marcaciones.get('/:id/foto', async (c) => {
  const u = c.get('usuario');
  const f = await conEmpresa(empresaDe(u), async (tx) => {
    const p: unknown[] = [c.req.param('id')];
    const fila = await una<{ foto: string | null }>(tx, `select m.foto from marcaciones m join empleados e on e.id = m.empleado_id
      where m.id = $1 ${filtroAlcance(u, p)}`, p);
    if (fila?.foto) await auditar(tx, c, u, 'ver_foto', 'marcacion', c.req.param('id'));
    return fila;
  });
  const datos = f?.foto ? await almacen.leer(f.foto) : null;
  if (!datos) throw error(404, 'Foto no disponible.');
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' });
});

// Marcación manual (p. ej. falla del dispositivo), queda identificada y con observación obligatoria
marcaciones.post('/manual', requierePermiso('marcaciones.manual'), async (c) => {
  const u = c.get('usuario');
  const b = await cuerpo(c, z.object({
    empleado_id: z.string().uuid(),
    tipo: z.enum(TIPOS as [TipoMarcacion, ...TipoMarcacion[]]),
    fecha, hora,
    observacion: textoOpc(500).refine((v) => !!v && v.length >= 5, 'Indica el motivo de la marcación manual.'),
  }));
  const id = await conEmpresa(empresaDe(u), async (tx) => {
    const p: unknown[] = [b.empleado_id];
    const e = await una<{ dependencia_id: string | null }>(tx, `select e.dependencia_id from empleados e where e.id = $1 ${filtroAlcance(u, p)}`, p);
    if (!e) throw error(404, 'Empleado no encontrado.');
    const { zona } = await ahoraLocal(tx, u.empresa_id!);
    const r = await una<{ id: string }>(tx, `insert into marcaciones (empresa_id, empleado_id, tipo, fecha_hora, fecha, dependencia_id, metodo, registrado_por, observacion)
      values ($1, $2, $3, ($4::date + $5::time) at time zone $6, $4, $7, 'manual', $8, $9) returning id`,
      [u.empresa_id, b.empleado_id, b.tipo, b.fecha, b.hora, zona, e.dependencia_id, u.id, b.observacion]);
    await auditar(tx, c, u, 'marcacion_manual', 'marcacion', r!.id, b);
    return r!.id;
  });
  return c.json({ id });
});
