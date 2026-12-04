// Catálogos: geografía (global), cargos y nacionalidades (por empresa, con importación desde Excel),
// secuencia del código de empleado y feriados.
import { Hono } from 'hono';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { auditar, empresaDe, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { comoSistema, conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { cuerpo, error, fecha, texto, textoOpc } from '../lib/http.js';
import { cargarFeriados } from '../lib/feriados.js';

export const catalogos = new Hono<Vars>();
catalogos.use('*', requiereSesion);
const gestiona = requierePermiso('estructura.gestionar');

// ================================================================== Geografía (global, solo lectura)
catalogos.get('/paises', async (c) => c.json(await comoSistema((tx) => varias(tx, 'select codigo, nombre from paises order by nombre'))));
catalogos.get('/provincias', async (c) => {
  const pais = (c.req.query('pais') || 'PA').toUpperCase();
  return c.json(await comoSistema((tx) => varias(tx, 'select id, codigo, nombre from provincias where pais = $1 order by codigo', [pais])));
});
catalogos.get('/distritos', async (c) => {
  const p = Number(c.req.query('provincia'));
  return c.json(await comoSistema((tx) => varias(tx, 'select id, codigo, nombre from distritos where provincia_id = $1 order by nombre', [p])));
});
catalogos.get('/corregimientos', async (c) => {
  const d = Number(c.req.query('distrito'));
  return c.json(await comoSistema((tx) => varias(tx, 'select id, codigo, nombre from corregimientos where distrito_id = $1 order by nombre', [d])));
});

// ================================================================== Cargos y nacionalidades
const TIPOS = ['cargo', 'nacionalidad', 'tipo_sangre'] as const;
const tipoValido = (t: string | undefined) => {
  if (!TIPOS.includes(t as (typeof TIPOS)[number])) throw error(400, 'Tipo de catálogo no válido.');
  return t as (typeof TIPOS)[number];
};

catalogos.get('/items', async (c) => {
  const tipo = tipoValido(c.req.query('tipo'));
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, `
    select i.id, i.codigo, i.nombre, i.activo,
           (select count(*) from empleados e where (i.tipo = 'cargo' and e.cargo_id = i.id) or (i.tipo = 'nacionalidad' and e.nacionalidad = i.nombre))::int as en_uso
      from catalogo_items i where i.tipo = $1 order by i.activo desc, i.nombre`, [tipo])));
});

/** Enlaza al cargo del catálogo a los empleados que tienen el nombre del cargo pero no el enlace (p. ej. tras vaciar y volver a cargar el catálogo). */
async function enlazarCargos(tx: Tx): Promise<number> {
  const r = await tx.query(`update empleados e set cargo_id = i.id from catalogo_items i
    where i.tipo = 'cargo' and e.cargo_id is null and e.cargo is not null
      and lower(regexp_replace(btrim(e.cargo), '[[:space:]]+', ' ', 'g')) = lower(regexp_replace(btrim(i.nombre), '[[:space:]]+', ' ', 'g'))`);
  return r.rowCount ?? 0;
}

const itemEsquema = z.object({ codigo: textoOpc(40), nombre: texto(150).min(1, 'El nombre es obligatorio'), activo: z.boolean().default(true) });

catalogos.post('/items', gestiona, async (c) => {
  const u = c.get('usuario');
  const tipo = tipoValido(c.req.query('tipo'));
  const d = await cuerpo(c, itemEsquema);
  const id = await conEmpresa(empresaDe(u), async (tx) => {
    const r = await una<{ id: string }>(tx, 'insert into catalogo_items (empresa_id, tipo, codigo, nombre, activo) values ($1, $2, $3, $4, $5) on conflict do nothing returning id',
      [u.empresa_id, tipo, d.codigo, d.nombre, d.activo]);
    if (!r) throw error(409, `"${d.nombre}" ya existe en el catálogo.`);
    await auditar(tx, c, u, 'crear', `catalogo_${tipo}`, r.id, { nombre: d.nombre });
    if (tipo === 'cargo') await enlazarCargos(tx);
    return r.id;
  });
  return c.json({ id });
});

catalogos.put('/items/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, itemEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await una<{ tipo: string }>(tx, 'update catalogo_items set codigo = $2, nombre = $3, activo = $4 where id = $1 returning tipo',
      [c.req.param('id'), d.codigo, d.nombre, d.activo]).catch((e) => { if (e.code === '23505') throw error(409, 'Ya existe un elemento con ese nombre.'); throw e; });
    if (!r) throw error(404, 'Elemento no encontrado.');
    // El nombre del cargo también se guarda en el empleado (para reportes)
    if (r.tipo === 'cargo') await tx.query('update empleados set cargo = $2 where cargo_id = $1', [c.req.param('id'), d.nombre]);
    await auditar(tx, c, u, 'editar', `catalogo_${r.tipo}`, c.req.param('id'), { nombre: d.nombre });
  });
  return c.json({ ok: true });
});

catalogos.delete('/items/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const usado = await una(tx, `select 1 from catalogo_items i where i.id = $1 and exists (select 1 from empleados e
      where (i.tipo = 'cargo' and e.cargo_id = i.id) or (i.tipo = 'nacionalidad' and e.nacionalidad = i.nombre))`, [c.req.param('id')]);
    if (usado) throw error(409, 'Está en uso por empleados: desactívalo en lugar de eliminarlo.');
    await tx.query('delete from catalogo_items where id = $1', [c.req.param('id')]);
    await auditar(tx, c, u, 'eliminar', 'catalogo', c.req.param('id'));
  });
  return c.json({ ok: true });
});

/**
 * Vacía el catálogo para volver a cargarlo. Los empleados conservan el nombre de su cargo (texto) y quedan sin enlace;
 * al importar o crear de nuevo un cargo con el mismo nombre se vuelven a enlazar solos.
 */
catalogos.post('/items/vaciar', gestiona, async (c) => {
  const u = c.get('usuario');
  const tipo = tipoValido(c.req.query('tipo'));
  const { confirmacion } = await cuerpo(c, z.object({ confirmacion: z.string() }));
  if (confirmacion.trim().toUpperCase() !== 'ELIMINAR') throw error(400, 'Escribe ELIMINAR para confirmar.');
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const desenlazados = tipo === 'cargo'
      ? (await tx.query("update empleados set cargo_id = null where cargo_id in (select id from catalogo_items where tipo = 'cargo')")).rowCount ?? 0 : 0;
    const eliminados = (await tx.query('delete from catalogo_items where tipo = $1', [tipo])).rowCount ?? 0;
    await auditar(tx, c, u, 'vaciar', `catalogo_${tipo}`, null, { eliminados, desenlazados });
    return { eliminados, desenlazados };
  });
  return c.json(r);
});

/** Plantilla de Excel para importar: columna A = nombre, B = código (opcional). */
catalogos.get('/items/plantilla', async (c) => {
  const tipo = tipoValido(c.req.query('tipo'));
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet(tipo === 'cargo' ? 'Cargos' : tipo === 'tipo_sangre' ? 'Tipos de sangre' : 'Nacionalidades');
  h.columns = [{ header: 'Nombre', key: 'nombre', width: 40 }, { header: 'Código (opcional)', key: 'codigo', width: 20 }];
  h.addRow(tipo === 'cargo' ? { nombre: 'Analista de Recursos Humanos', codigo: 'RH-01' } : tipo === 'tipo_sangre' ? { nombre: 'O+', codigo: '' } : { nombre: 'Panameña', codigo: 'PA' });
  h.getRow(1).font = { bold: true };
  const buf = await libro.xlsx.writeBuffer();
  return c.body(new Uint8Array(buf as ArrayBuffer), 200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="plantilla_${tipo}s.xlsx"`,
  });
});

catalogos.post('/items/importar', gestiona, async (c) => {
  const u = c.get('usuario');
  const tipo = tipoValido(c.req.query('tipo'));
  const { archivo } = await cuerpo(c, z.object({ archivo: z.string().max(7_000_000) }));
  const m = /^data:[\w./+-]*;base64,([A-Za-z0-9+/=]+)$/.exec(archivo);
  const datos = m ? Buffer.from(m[1], 'base64') : null;
  if (!datos || datos[0] !== 0x50 || datos[1] !== 0x4b) throw error(400, 'Sube un archivo de Excel (.xlsx).');
  const libro = new ExcelJS.Workbook();
  try { await libro.xlsx.load(datos as unknown as ArrayBuffer); } catch { throw error(400, 'No se pudo leer el archivo de Excel.'); }
  const hoja = libro.worksheets[0];
  const filas: { nombre: string; codigo: string | null }[] = [];
  hoja?.eachRow((row, n) => {
    const nombre = String(row.getCell(1).text ?? '').trim();
    if (!nombre || (n === 1 && /^nombre$/i.test(nombre))) return;
    filas.push({ nombre: nombre.slice(0, 150), codigo: String(row.getCell(2).text ?? '').trim().slice(0, 40) || null });
  });
  if (!filas.length) throw error(400, 'El archivo no tiene filas con nombre en la columna A.');
  if (filas.length > 5000) throw error(400, 'Máximo 5000 filas por archivo.');
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    let nuevos = 0;
    for (const f of filas) {
      const x = await tx.query('insert into catalogo_items (empresa_id, tipo, codigo, nombre) values ($1, $2, $3, $4) on conflict do nothing',
        [u.empresa_id, tipo, f.codigo, f.nombre]);
      nuevos += x.rowCount ?? 0;
    }
    const enlazados = tipo === 'cargo' ? await enlazarCargos(tx) : 0;
    await auditar(tx, c, u, 'importar', `catalogo_${tipo}`, null, { filas: filas.length, nuevos, enlazados });
    return { filas: filas.length, nuevos, repetidos: filas.length - nuevos, enlazados };
  });
  return c.json(r);
});

// ================================================================== Código de empleado
catalogos.get('/secuencia', async (c) => {
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), async (tx) => {
    const s = await una<{ prefijo: string; digitos: number; siguiente: number }>(tx, `
      insert into secuencias (empresa_id, nombre) values (app_empresa(), 'empleado') on conflict (empresa_id, nombre) do update set siguiente = secuencias.siguiente
      returning prefijo, digitos, siguiente`);
    return { ...s, ejemplo: `${s!.prefijo}${String(s!.siguiente).padStart(s!.digitos, '0')}` };
  }));
});

catalogos.put('/secuencia', requierePermiso('empleados.gestionar'), async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    prefijo: z.string().max(20).regex(/^[A-Za-z0-9._/-]*$/, 'El prefijo solo admite letras, números y . _ / -'),
    digitos: z.number().int().min(1).max(12),
    siguiente: z.number().int().min(1).max(999_999_999_999),
  }));
  await conEmpresa(empresaDe(u), async (tx) => {
    await tx.query(`insert into secuencias (empresa_id, nombre, prefijo, digitos, siguiente) values (app_empresa(), 'empleado', $1, $2, $3)
      on conflict (empresa_id, nombre) do update set prefijo = excluded.prefijo, digitos = excluded.digitos, siguiente = excluded.siguiente`,
      [d.prefijo, d.digitos, d.siguiente]);
    await auditar(tx, c, u, 'editar', 'secuencia_empleado', null, d);
  });
  return c.json({ ok: true });
});

// ================================================================== Feriados
catalogos.get('/feriados', async (c) => {
  const desde = c.req.query('desde') ?? `${new Date().getFullYear()}-01-01`;
  const hasta = c.req.query('hasta') ?? `${new Date().getFullYear()}-12-31`;
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx,
    'select id, fecha, nombre, tipo from feriados where fecha between $1 and $2 order by fecha', [fecha.parse(desde), fecha.parse(hasta)])));
});

catalogos.post('/feriados', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ fecha, nombre: texto(150).min(1), tipo: z.enum(['nacional', 'duelo', 'puente', 'empresa']) }));
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query('insert into feriados (empresa_id, fecha, nombre, tipo) values ($1, $2, $3, $4) on conflict do nothing', [u.empresa_id, d.fecha, d.nombre, d.tipo]);
    if (!r.rowCount) throw error(409, 'Ese feriado ya está registrado.');
    await auditar(tx, c, u, 'crear', 'feriado', null, d);
  });
  return c.json({ ok: true });
});

catalogos.delete('/feriados/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    await tx.query('delete from feriados where id = $1', [c.req.param('id')]);
    await auditar(tx, c, u, 'eliminar', 'feriado', c.req.param('id'));
  });
  return c.json({ ok: true });
});

catalogos.post('/feriados/cargar', gestiona, async (c) => {
  const u = c.get('usuario');
  const { anio } = await cuerpo(c, z.object({ anio: z.number().int().min(2000).max(2100) }));
  const n = await conEmpresa(empresaDe(u), async (tx) => {
    const r = await cargarFeriados(tx, u.empresa_id!, anio);
    await auditar(tx, c, u, 'cargar_feriados', 'feriado', null, { anio, nuevos: r });
    return r;
  });
  return c.json({ nuevos: n });
});
