// Carga masiva de empleados desde Excel, con el formato de la planilla pública (MITRADEL / Transparencia de la ANTAI):
//   Posición · Nombre · Apellido · Género · Cédula · Cargo · Código cargo · Salario · Sobresueldo · Fecha de inicio · Objeto de Gasto · Estado
// y columnas opcionales (Correo, Teléfono, Fecha de nacimiento, Dependencia, Código de empleado).
// Las columnas se reconocen por su título, en cualquier orden. Primero se simula (vista previa con errores por fila)
// y luego se confirma: se crean los empleados nuevos y se actualizan los existentes (por cédula) en una sola transacción.
import ExcelJS from 'exceljs';
import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, puede, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { cuerpo, error } from '../lib/http.js';
import { abrirLibro, crudo, leerTabla, normalizar, texto, type Valor } from '../lib/excel.js';
import { siguienteCodigo } from './empleados.js';

export const cargaEmpleados = new Hono<Vars>();
cargaEmpleados.use('*', requiereSesion, requierePermiso('empleados.gestionar'));

const MAX_FILAS = 5000;

// ------------------------------------------------------------------ Columnas
type Clave = 'posicion' | 'nombres' | 'apellidos' | 'sexo' | 'cedula' | 'cargo' | 'codigo_cargo' | 'salario' | 'sobresueldo' | 'fecha_ingreso'
  | 'objeto_gasto' | 'condicion' | 'correo' | 'telefono' | 'fecha_nacimiento' | 'dependencia' | 'codigo';

/** Columnas de la plantilla: título, nombres alternativos que se aceptan, ancho y ayuda (hoja "Instrucciones"). */
const COLUMNAS: { clave: Clave; titulo: string; otros?: string[]; ancho: number; obligatoria?: boolean; ayuda: string; formato?: 'texto' | 'fecha' | 'monto' }[] = [
  { clave: 'posicion', titulo: 'Posición', otros: ['posicion', 'no. posicion', 'numero de posicion'], ancho: 10, formato: 'texto', ayuda: 'Número de posición en la estructura de personal.' },
  { clave: 'nombres', titulo: 'Nombre', otros: ['nombres', 'primer nombre'], ancho: 24, obligatoria: true, ayuda: 'Nombre o nombres.' },
  { clave: 'apellidos', titulo: 'Apellido', otros: ['apellidos'], ancho: 26, obligatoria: true, ayuda: 'Apellido o apellidos (incluye "de" de casada si aplica).' },
  { clave: 'sexo', titulo: 'Género', otros: ['genero', 'sexo'], ancho: 9, ayuda: 'F o M (también acepta Femenino / Masculino).' },
  { clave: 'cedula', titulo: 'Cédula', otros: ['cedula', 'cedula de identidad', 'identificacion', 'documento'], ancho: 14, obligatoria: true, formato: 'texto',
    ayuda: 'Con guiones, p. ej. 8-123-4567. Si ya existe un empleado con esa cédula, se actualiza; si no, se crea.' },
  { clave: 'cargo', titulo: 'Cargo', otros: ['puesto', 'nombre del cargo'], ancho: 28, ayuda: 'Si no existe en Catálogos → Cargos, se crea con su código.' },
  { clave: 'codigo_cargo', titulo: 'Código cargo', otros: ['codigo cargo', 'codigo de cargo', 'cod. cargo', 'cod cargo'], ancho: 13, formato: 'texto',
    ayuda: 'Código del cargo (se conservan los ceros a la izquierda, p. ej. 0011020).' },
  { clave: 'salario', titulo: 'Salario', otros: ['salario mensual', 'sueldo', 'salario base'], ancho: 11, formato: 'monto', ayuda: 'Salario mensual. Requiere permiso de planilla.' },
  { clave: 'sobresueldo', titulo: 'Sobresueldo', otros: ['sobre sueldo', 'sobresueldos'], ancho: 12, formato: 'monto', ayuda: 'Sobresueldo mensual (0 si no tiene). Requiere permiso de planilla.' },
  { clave: 'fecha_ingreso', titulo: 'Fecha de inicio', otros: ['fecha de inicio', 'fecha inicio', 'fecha de ingreso', 'fecha ingreso', 'inicio de labores'], ancho: 14, formato: 'fecha',
    ayuda: 'Día/mes/año, p. ej. 01/07/2024.' },
  { clave: 'objeto_gasto', titulo: 'Objeto de Gasto', otros: ['objeto de gasto', 'objeto gasto', 'objeto del gasto'], ancho: 14, formato: 'texto', ayuda: 'Objeto del gasto presupuestario, p. ej. 001, 002.' },
  { clave: 'condicion', titulo: 'Estado', otros: ['condicion', 'tipo de nombramiento', 'estatus'], ancho: 14,
    ayuda: 'Condición del nombramiento: Permanente, Transitorio, Contingente, Eventual, Interino... No cambia si el empleado está activo.' },
  { clave: 'correo', titulo: 'Correo', otros: ['correo electronico', 'email', 'e-mail'], ancho: 26, ayuda: 'Opcional.' },
  { clave: 'telefono', titulo: 'Teléfono', otros: ['telefono', 'celular'], ancho: 14, formato: 'texto', ayuda: 'Opcional.' },
  { clave: 'fecha_nacimiento', titulo: 'Fecha de nacimiento', otros: ['fecha de nacimiento', 'nacimiento'], ancho: 14, formato: 'fecha', ayuda: 'Opcional. Día/mes/año.' },
  { clave: 'dependencia', titulo: 'Dependencia', otros: ['sede', 'dependencia'], ancho: 22, ayuda: 'Opcional. Nombre de una dependencia ya creada en Rost-AI.' },
  { clave: 'codigo', titulo: 'Código de empleado', otros: ['codigo de empleado', 'codigo empleado', 'numero de empleado'], ancho: 14, formato: 'texto',
    ayuda: 'Opcional. Si se deja vacío, se asigna el siguiente código automáticamente.' },
];

const ALIAS = new Map<string, Clave>();
for (const c of COLUMNAS) for (const n of [c.titulo, ...(c.otros ?? [])]) ALIAS.set(normalizar(n), c.clave);

// ------------------------------------------------------------------ Plantilla
/** Libro de Excel de la plantilla (también lo usa el script que deja una copia en docs/). */
export async function plantillaEmpleados(): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Rost-AI';
  const h = libro.addWorksheet('Empleados', { views: [{ state: 'frozen', ySplit: 1 }] });
  h.columns = COLUMNAS.map((c) => ({ header: c.titulo, key: c.clave, width: c.ancho }));
  COLUMNAS.forEach((c, i) => {
    const col = h.getColumn(i + 1);
    if (c.formato === 'texto') col.numFmt = '@';
    if (c.formato === 'fecha') col.numFmt = 'dd/mm/yyyy';
    if (c.formato === 'monto') col.numFmt = '#,##0.00';
  });
  const encabezado = h.getRow(1);
  encabezado.height = 22;
  encabezado.eachCell((celda, n) => {
    const opcional = n > 12;
    celda.font = { bold: true, color: { argb: opcional ? 'FF1E293B' : 'FFFFFFFF' } };
    celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opcional ? 'FFE2E8F0' : 'FF1E3A8A' } };
    celda.alignment = { vertical: 'middle', horizontal: 'center' };
    celda.note = COLUMNAS[n - 1].ayuda;
  });
  // Ejemplos ficticios (bórralos antes de cargar)
  const ejemplos = [
    ['1', 'MARÍA ISABEL', 'GONZÁLEZ PÉREZ', 'F', '8-123-4567', 'DIRECTORA DE RECURSOS HUMANOS', '0021040', 2500, 0, new Date(Date.UTC(2023, 0, 2)), '001', 'PERMANENTE'],
    ['2', 'CARLOS ALBERTO', 'RODRÍGUEZ', 'M', '4-765-1234', 'ANALISTA DE PLANILLA', '0045011', 1200, 50, new Date(Date.UTC(2024, 6, 1)), '001', 'PERMANENTE'],
    ['3', 'ANA', 'MARTÍNEZ', 'F', '8-987-654', 'SECRETARIA I', '0080011', 750, 0, new Date(Date.UTC(2025, 2, 17)), '002', 'TRANSITORIO'],
  ];
  for (const e of ejemplos) h.addRow(e).font = { color: { argb: 'FF64748B' }, italic: true };
  h.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNAS.length } };
  // Listas de valores
  for (let fila = 2; fila <= 2000; fila++) {
    h.getCell(fila, 4).dataValidation = { type: 'list', allowBlank: true, formulae: ['"F,M"'], showErrorMessage: true, errorTitle: 'Género', error: 'Escribe F o M.' };
    h.getCell(fila, 12).dataValidation = { type: 'list', allowBlank: true, formulae: ['"PERMANENTE,TRANSITORIO,CONTINGENTE,EVENTUAL,INTERINO"'], showErrorMessage: false };
  }

  const ins = libro.addWorksheet('Instrucciones');
  ins.columns = [{ header: 'Columna', key: 'col', width: 22 }, { header: '¿Obligatoria?', key: 'ob', width: 14 }, { header: 'Qué escribir', key: 'ay', width: 90 }];
  ins.getRow(1).font = { bold: true };
  for (const c of COLUMNAS) ins.addRow({ col: c.titulo, ob: c.obligatoria ? 'Sí' : 'No', ay: c.ayuda });
  ins.addRow({});
  for (const t of [
    'Las 12 primeras columnas son las de la planilla publicada en Transparencia (ANTAI): puedes pegar ese archivo tal cual.',
    'Las filas en gris son ejemplos ficticios: bórralas antes de cargar el archivo.',
    'Se reconoce cada columna por su título, en cualquier orden. Las filas sin cédula se ignoran.',
    'Si la cédula ya existe, se actualizan solo las columnas que traen dato; las celdas vacías no borran nada.',
    'Antes de guardar, Rost-AI muestra una vista previa con los errores de cada fila.',
  ]) ins.addRow({ col: '', ob: '', ay: t });
  ins.getColumn(3).alignment = { wrapText: true, vertical: 'top' };
  return Buffer.from(await libro.xlsx.writeBuffer());
}

cargaEmpleados.get('/plantilla', async (c) => c.body(new Uint8Array(await plantillaEmpleados()), 200, {
  'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'Content-Disposition': 'attachment; filename="plantilla_empleados.xlsx"',
}));

// ------------------------------------------------------------------ Lectura del archivo
function monto(v: Valor): number | null | 'error' {
  const x = crudo(v);
  if (x === null || x === undefined || x === '') return null;
  if (typeof x === 'number') return x >= 0 ? Math.round(x * 100) / 100 : 'error';
  let s = String(x).replace(/B\/\.|\$|USD|\s/gi, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 'error';
}
const iso = (a: number, m: number, d: number) => {
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d && a >= 1900 && a <= 2100 ? f.toISOString().slice(0, 10) : null;
};
function fecha(v: Valor): string | null | 'error' {
  const x = crudo(v);
  if (x === null || x === undefined || x === '') return null;
  if (x instanceof Date) return iso(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()) ?? 'error';
  if (typeof x === 'number') { // número de serie de Excel
    const f = new Date(Date.UTC(1899, 11, 30) + Math.round(x) * 86400_000);
    return iso(f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate()) ?? 'error';
  }
  const s = String(x).trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s); // día/mes/año (formato de Panamá)
  if (m) return iso(+m[3], +m[2], +m[1]) ?? 'error';
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]) ?? 'error';
  return 'error';
}
const capital = (s: string) => s.toLowerCase().replace(/(^|\s)\p{L}/gu, (l) => l.toUpperCase());

interface Fila {
  fila: number;
  d: Partial<Record<Exclude<Clave, 'salario' | 'sobresueldo'>, string>> & { salario?: number | null; sobresueldo?: number | null };
  errores: string[];
  avisos: string[];
  accion?: 'crear' | 'actualizar';
  empleado_id?: string;
}

async function leer(archivo: string): Promise<{ filas: Fila[]; columnas: Clave[] }> {
  const { filas: crudas, columnas } = leerTabla(await abrirLibro(archivo), ALIAS, ['cedula', 'nombres'], MAX_FILAS,
    'No encontré el encabezado. La primera fila debe tener al menos las columnas "Nombre" y "Cédula" (descarga la plantilla).');
  const filas = crudas.map(({ fila, celdas }) => {
    const f: Fila = { fila, d: {}, errores: [], avisos: [] };
    for (const [clave, v] of celdas) {
      if (clave === 'salario' || clave === 'sobresueldo') {
        const x = monto(v);
        if (x === 'error') f.errores.push(`${clave === 'salario' ? 'Salario' : 'Sobresueldo'} no es un monto válido.`);
        else f.d[clave] = x;
      } else if (clave === 'fecha_ingreso' || clave === 'fecha_nacimiento') {
        const x = fecha(v);
        if (x === 'error') f.errores.push(`${clave === 'fecha_ingreso' ? 'Fecha de inicio' : 'Fecha de nacimiento'} no es una fecha válida (usa día/mes/año).`);
        else if (x) f.d[clave] = x;
      } else {
        const x = texto(v, clave === 'codigo_cargo' ? 7 : clave === 'objeto_gasto' ? 3 : 0);
        if (x) f.d[clave] = x;
      }
    }
    return f;
  });
  return { filas, columnas };
}

// ------------------------------------------------------------------ Validación y carga
const LARGO: Partial<Record<Clave, number>> = { posicion: 20, nombres: 100, apellidos: 100, cedula: 30, cargo: 120, codigo_cargo: 40, objeto_gasto: 20,
  condicion: 40, correo: 150, telefono: 40, dependencia: 150, codigo: 40 };

/** Valida cada fila y decide si crea o actualiza. Con `guardar`, además escribe (solo las filas sin errores). */
async function procesar(tx: Tx, filas: Fila[], opciones: { guardar: boolean; salarios: boolean }) {
  const deps = await varias<{ id: string; nombre: string }>(tx, 'select id, nombre from dependencias');
  const depPorNombre = new Map(deps.map((x) => [normalizar(x.nombre), x.id]));
  const cargos = await varias<{ id: string; nombre: string; codigo: string | null }>(tx, "select id, nombre, codigo from catalogo_items where tipo = 'cargo'");
  const cargoPorCodigo = new Map(cargos.filter((x) => x.codigo).map((x) => [x.codigo!.trim(), x]));
  const cargoPorNombre = new Map(cargos.map((x) => [normalizar(x.nombre), x]));
  const vistas = new Map<string, number>();
  const res = { crear: 0, actualizar: 0, con_errores: 0, cargos_nuevos: 0 };
  const cargosNuevos = new Set<string>();

  for (const f of filas) {
    const d = f.d;
    for (const [k, max] of Object.entries(LARGO)) if (String(d[k as Clave] ?? '').length > max!) f.errores.push(`${COLUMNAS.find((c) => c.clave === k)!.titulo}: máximo ${max} caracteres.`);
    if (!d.cedula) f.errores.push('Falta la cédula.');
    if (!d.nombres) f.errores.push('Falta el nombre.');
    if (!d.apellidos) f.errores.push('Falta el apellido.');
    if (d.cedula) {
      d.cedula = d.cedula.toUpperCase().replace(/\s*[–—-]\s*/g, '-').replace(/\s+/g, '');
      if (!/^[0-9A-Z][0-9A-Z-]{2,29}$/.test(d.cedula)) f.errores.push('La cédula tiene caracteres no válidos.');
      const clave = (await una<{ n: string }>(tx, "select normalizar_documento('cedula', $1) as n", [d.cedula]))!.n;
      if (vistas.has(clave)) f.errores.push(`Cédula repetida en el archivo (fila ${vistas.get(clave)}).`);
      else vistas.set(clave, f.fila);
    }
    if (d.sexo) {
      const s = normalizar(d.sexo);
      const x = s === 'f' || s.startsWith('fem') || s === 'mujer' ? 'F' : s === 'm' || s.startsWith('mas') || s === 'hombre' ? 'M' : null;
      if (!x) f.errores.push('Género: escribe F o M.'); else d.sexo = x;
    }
    if (d.correo) {
      d.correo = d.correo.toLowerCase();
      if (!z.string().email().safeParse(d.correo).success) f.errores.push('Correo no válido.');
    }
    if (d.condicion) d.condicion = capital(d.condicion);
    if (d.dependencia && !depPorNombre.has(normalizar(d.dependencia))) f.avisos.push(`La dependencia "${d.dependencia}" no existe: se deja sin dependencia.`);
    if (!opciones.salarios && (d.salario != null || d.sobresueldo != null)) f.avisos.push('Salario y sobresueldo se omiten: no tienes permiso de planilla.');
    // ¿Existe? (misma cédula, aunque esté escrita con o sin ceros: 8-0123-00456 = 8-123-456)
    if (d.cedula) {
      const e = await una<{ id: string }>(tx, "select id from empleados where normalizar_documento('cedula', cedula) = normalizar_documento('cedula', $1)", [d.cedula]);
      f.accion = e ? 'actualizar' : 'crear';
      f.empleado_id = e?.id;
    }
    if (d.codigo) {
      const otro = await una<{ id: string }>(tx, 'select id from empleados where codigo = $1', [d.codigo]);
      if (otro && otro.id !== f.empleado_id) f.errores.push(`El código de empleado ${d.codigo} ya lo tiene otra persona.`);
    }
    // Cargo: por código y si no, por nombre; si no existe se crea en el catálogo
    let cargoId: string | null = null;
    if (d.cargo || d.codigo_cargo) {
      const x = (d.codigo_cargo && cargoPorCodigo.get(d.codigo_cargo)) || (d.cargo && cargoPorNombre.get(normalizar(d.cargo)));
      if (x) {
        cargoId = x.id; d.cargo = x.nombre;
        if (d.codigo_cargo && x.codigo && x.codigo !== d.codigo_cargo) f.avisos.push(`El cargo "${x.nombre}" ya tiene el código ${x.codigo}; se conserva.`);
      } else if (!d.cargo) f.errores.push(`No existe un cargo con el código ${d.codigo_cargo}: escribe también el nombre del cargo.`);
      else cargosNuevos.add(normalizar(d.cargo));
    }
    if (f.errores.length) { res.con_errores++; continue; }
    res[f.accion!]++;
    if (!opciones.guardar) continue;

    // ---- Escritura
    if (d.cargo && !cargoId) {
      const x = await una<{ id: string }>(tx, `insert into catalogo_items (empresa_id, tipo, codigo, nombre) values (app_empresa(), 'cargo', $1, $2)
        on conflict (empresa_id, tipo, nombre) do update set codigo = coalesce(catalogo_items.codigo, excluded.codigo) returning id`, [d.codigo_cargo ?? null, d.cargo]);
      cargoId = x!.id;
      const nuevo = { id: cargoId, nombre: d.cargo, codigo: d.codigo_cargo ?? null };
      cargoPorNombre.set(normalizar(d.cargo), nuevo);
      if (d.codigo_cargo) cargoPorCodigo.set(d.codigo_cargo, nuevo);
    }
    const valores: Record<string, unknown> = {
      nombres: d.nombres, apellidos: d.apellidos, sexo: d.sexo, posicion: d.posicion, cargo: d.cargo, cargo_id: cargoId, fecha_ingreso: d.fecha_ingreso,
      objeto_gasto: d.objeto_gasto, condicion: d.condicion, correo: d.correo, telefono: d.telefono, fecha_nacimiento: d.fecha_nacimiento,
      dependencia_id: d.dependencia ? depPorNombre.get(normalizar(d.dependencia)) : undefined, codigo: d.codigo,
    };
    // Solo lo que trae dato: una celda vacía no borra lo que ya está guardado
    const cols = Object.entries(valores).filter(([, v]) => v !== undefined && v !== null && v !== '');
    if (f.accion === 'crear') {
      if (!d.codigo) cols.push(['codigo', await siguienteCodigo(tx)]);
      cols.push(['cedula', d.cedula]);
      const r = await una<{ id: string }>(tx, `insert into empleados (empresa_id, ${cols.map(([k]) => k).join(', ')})
        values (app_empresa(), ${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, cols.map(([, v]) => v));
      f.empleado_id = r!.id;
    } else {
      await tx.query(`update empleados set ${cols.map(([k], i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [f.empleado_id, ...cols.map(([, v]) => v)]);
    }
    if (opciones.salarios && (d.salario != null || d.sobresueldo != null)) {
      await tx.query(`insert into empleado_pago (empleado_id, empresa_id, salario, sobresueldo) values ($1, app_empresa(), $2, $3)
        on conflict (empleado_id) do update set salario = coalesce($4, empleado_pago.salario), sobresueldo = coalesce($5, empleado_pago.sobresueldo), actualizado = now()`,
        [f.empleado_id, d.salario ?? 0, d.sobresueldo ?? 0, d.salario ?? null, d.sobresueldo ?? null]);
    }
  }
  res.cargos_nuevos = cargosNuevos.size;
  return res;
}

cargaEmpleados.post('/importar', async (c) => {
  const u = c.get('usuario');
  const { archivo, confirmar } = await cuerpo(c, z.object({ archivo: z.string().max(14_000_000), confirmar: z.boolean().default(false) }));
  const { filas, columnas } = await leer(archivo);
  if (!filas.length) throw error(400, 'El archivo no tiene empleados debajo del encabezado.');
  const salarios = puede(u, 'planilla.gestionar');
  const resumen = await conEmpresa(empresaDe(u), async (tx) => {
    const r = await procesar(tx, filas, { guardar: confirmar, salarios });
    if (confirmar) {
      if (!r.crear && !r.actualizar) throw error(400, 'No hay filas válidas para cargar.');
      await auditar(tx, c, u, 'importar', 'empleado', null, { creados: r.crear, actualizados: r.actualizar, omitidos: r.con_errores, cargos_nuevos: r.cargos_nuevos });
    }
    return r;
  });
  return c.json({
    guardado: confirmar, resumen, columnas, salarios,
    filas: filas.map((f) => ({
      fila: f.fila, cedula: f.d.cedula ?? '', nombre: [f.d.nombres, f.d.apellidos].filter(Boolean).join(' '), cargo: f.d.cargo ?? '',
      accion: f.errores.length ? 'error' : f.accion, errores: f.errores, avisos: f.avisos,
    })),
  });
});
