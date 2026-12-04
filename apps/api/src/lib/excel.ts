// Utilidades para leer archivos de Excel subidos como data URL (cargas masivas con vista previa).
import ExcelJS from 'exceljs';
import { error } from './http.js';

export type Valor = ExcelJS.CellValue;

/** Minúsculas, sin tildes ni signos: para comparar títulos de columna y nombres. */
export const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9. ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Valor "crudo" de una celda: resultado de fórmulas, texto enriquecido e hipervínculos. */
export function crudo(v: Valor): Valor {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return crudo(v.result as Valor);
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    if ('text' in v) return String(v.text);
  }
  return v;
}

/** Texto de una celda; con `ceros`, los códigos numéricos se completan con ceros a la izquierda. */
export function texto(v: Valor, ceros = 0): string {
  const x = crudo(v);
  if (x === null || x === undefined) return '';
  if (typeof x === 'number') return Number.isInteger(x) && ceros ? String(x).padStart(ceros, '0') : String(x);
  if (x instanceof Date) return x.toISOString().slice(0, 10);
  return String(x).replace(/\s+/g, ' ').trim();
}

/** Número de una celda (acepta coma decimal). null si está vacía; 'error' si no es número. */
export function numeroCelda(v: Valor): number | null | 'error' {
  const x = crudo(v);
  if (x === null || x === undefined || x === '') return null;
  if (typeof x === 'number') return x;
  const s = String(x).trim().replace(/\s/g, '');
  if (!s) return null;
  const n = Number(/^-?\d+,\d+$/.test(s) ? s.replace(',', '.') : s);
  return Number.isFinite(n) ? n : 'error';
}

/** Sí / No (también acepta X, 1, true, activo). null si está vacía; 'error' si no se entiende. */
export function siNo(v: Valor): boolean | null | 'error' {
  const s = normalizar(texto(v));
  if (!s) return null;
  if (['si', 's', 'x', '1', 'true', 'verdadero', 'activo', 'activa', 'yes'].includes(s)) return true;
  if (['no', 'n', '0', 'false', 'falso', 'inactivo', 'inactiva'].includes(s)) return false;
  return 'error';
}

/** Libro de Excel desde un data URL (.xlsx). */
export async function abrirLibro(archivo: string): Promise<ExcelJS.Workbook> {
  const m = /^data:[\w./+-]*;base64,([A-Za-z0-9+/=]+)$/.exec(archivo);
  const datos = m ? Buffer.from(m[1], 'base64') : null;
  if (!datos || datos[0] !== 0x50 || datos[1] !== 0x4b) throw error(400, 'Sube un archivo de Excel (.xlsx). Si tienes un .xls o .csv, ábrelo en Excel y guárdalo como .xlsx.');
  const libro = new ExcelJS.Workbook();
  try { await libro.xlsx.load(datos as unknown as ArrayBuffer); } catch { throw error(400, 'No se pudo leer el archivo de Excel.'); }
  return libro;
}

/**
 * Busca, en las primeras 15 filas de cada hoja, un encabezado que tenga las columnas `requeridas`
 * (reconocidas por su título con `alias`) y devuelve las filas de datos no vacías.
 */
export function leerTabla<C extends string>(libro: ExcelJS.Workbook, alias: Map<string, C>, requeridas: C[], max: number, sinEncabezado: string) {
  for (const hoja of libro.worksheets) {
    for (let r = 1; r <= Math.min(15, hoja.rowCount); r++) {
      const mapa = new Map<number, C>();
      hoja.getRow(r).eachCell((celda, col) => {
        const clave = alias.get(normalizar(texto(celda.value)));
        if (clave && ![...mapa.values()].includes(clave)) mapa.set(col, clave);
      });
      const columnas = [...mapa.values()];
      if (!requeridas.every((x) => columnas.includes(x))) continue;
      const filas: { fila: number; celdas: Map<C, Valor> }[] = [];
      for (let n = r + 1; n <= hoja.rowCount; n++) {
        const row = hoja.getRow(n);
        const celdas = new Map<C, Valor>();
        for (const [col, clave] of mapa) celdas.set(clave, row.getCell(col).value);
        if ([...celdas.values()].every((v) => texto(v) === '')) continue; // filas vacías
        filas.push({ fila: n, celdas });
        if (filas.length > max) throw error(400, `Máximo ${max} filas por archivo.`);
      }
      return { filas, columnas };
    }
  }
  throw error(400, sinEncabezado);
}

/** Formato común del encabezado de las plantillas: obligatorias en azul, opcionales en gris, con la ayuda como nota. */
export function darFormatoEncabezado(h: ExcelJS.Worksheet, columnas: { ayuda: string; obligatoria?: boolean }[]) {
  const fila = h.getRow(1);
  fila.height = 22;
  fila.eachCell((celda, n) => {
    const ob = columnas[n - 1]?.obligatoria;
    celda.font = { bold: true, color: { argb: ob ? 'FFFFFFFF' : 'FF1E293B' } };
    celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ob ? 'FF1E3A8A' : 'FFE2E8F0' } };
    celda.alignment = { vertical: 'middle', horizontal: 'center' };
    celda.note = columnas[n - 1]?.ayuda ?? '';
  });
}

export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
