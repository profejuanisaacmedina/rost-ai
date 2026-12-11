// Conversión de Word (.docx) a PDF con LibreOffice (sin interfaz), y ajuste de un documento a una sola página.
// En producción LibreOffice va dentro de la imagen de la API (ver Dockerfile). Para otra ruta: variable SOFFICE.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import PizZip from 'pizzip';
import { error } from './http.js';

const CANDIDATOS = ['/usr/bin/soffice', '/usr/lib/libreoffice/program/soffice', 'C:\\Program Files\\LibreOffice\\program\\soffice.exe'];
const soffice = () => process.env.SOFFICE || CANDIDATOS.find((r) => existsSync(r));

/** Tamaños de página en vigésimas de punto (twips). */
export const PAGINA = { carta: { w: 8.5 * 1440, h: 11 * 1440 }, legal: { w: 8.5 * 1440, h: 14 * 1440 } } as const;

// LibreOffice no admite dos conversiones a la vez con el mismo perfil: van en fila
let fila: Promise<unknown> = Promise.resolve();
function enFila<T>(tarea: () => Promise<T>): Promise<T> {
  const r = fila.then(tarea, tarea);
  fila = r.catch(() => undefined);
  return r;
}

/** Convierte un .docx a PDF. */
export function aPdf(docx: Buffer): Promise<Buffer> {
  const exe = soffice();
  if (!exe) throw error(503, 'La conversión a PDF no está disponible en este servidor (falta LibreOffice).');
  return enFila(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'rost-pdf-'));
    try {
      const entrada = join(dir, 'documento.docx');
      await writeFile(entrada, docx);
      await new Promise<void>((ok, mal) => {
        execFile(exe, [`-env:UserInstallation=${pathToFileURL(join(dir, 'perfil')).href}`, '--headless', '--norestore', '--nolockcheck',
          '--convert-to', 'pdf:writer_pdf_Export', '--outdir', dir, entrada], { timeout: 90_000, windowsHide: true },
        (e) => (e ? mal(e) : ok()));
      });
      return await readFile(join(dir, 'documento.pdf'));
    } catch (e) {
      console.error('Conversión a PDF fallida:', (e as Error).message);
      throw error(503, 'No se pudo convertir el documento a PDF. Intenta de nuevo.');
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
}

/** Número de páginas de un PDF (los de LibreOffice no comprimen los diccionarios de página). */
export function paginasPdf(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
}

/** Fija el tamaño de página de todas las secciones (respeta la orientación horizontal). */
function fijarPagina(xml: string, p: { w: number; h: number }): string {
  return xml.replace(/<w:pgSz\b[^>]*\/>/g, (t) => {
    const horizontal = /w:orient="landscape"/.test(t);
    return `<w:pgSz w:w="${horizontal ? p.h : p.w}" w:h="${horizontal ? p.w : p.h}"${horizontal ? ' w:orient="landscape"' : ''}/>`;
  });
}

const atributo = (t: string, nombre: string, f: (v: number) => number) =>
  t.replace(new RegExp(`(${nombre}=")(-?\\d+)(")`, 'g'), (_, a, v, b) => `${a}${f(Number(v))}${b}`);

/** Reduce letra, espacios entre párrafos, interlineado, márgenes verticales e imágenes en el factor k. */
function compactar(xml: string, k: number): string {
  return xml
    .replace(/<w:(sz|szCs)\b[^>]*\/>/g, (t) => atributo(t, 'w:val', (v) => Math.max(14, Math.round(v * k))))
    .replace(/<w:spacing\b[^>]*\/>/g, (t) => {
      let r = atributo(atributo(t, 'w:before', (v) => Math.round(v * k)), 'w:after', (v) => Math.round(v * k));
      // Interlineado proporcional (240 = sencillo): no baja de sencillo
      if (!/w:lineRule="(exact|atLeast)"/.test(t)) r = atributo(r, 'w:line', (v) => Math.max(240, Math.round(v * k)));
      else r = atributo(r, 'w:line', (v) => Math.round(v * k));
      return r;
    })
    .replace(/<w:pgMar\b[^>]*\/>/g, (t) => atributo(atributo(t, 'w:top', (v) => Math.max(567, Math.round(v * k))), 'w:bottom', (v) => Math.max(567, Math.round(v * k))))
    .replace(/<(wp:extent|a:ext)\b[^>]*\/>/g, (t) => atributo(atributo(t, 'cx', (v) => Math.round(v * k)), 'cy', (v) => Math.round(v * k)));
}

/** Ajusta el .docx al tamaño de página indicado (sin compactar si k = 1). */
function ajustarDocx(docx: Buffer, pagina: { w: number; h: number }, k: number): Buffer {
  const zip = new PizZip(docx);
  for (const nombre of Object.keys(zip.files)) {
    if (!/^word\/(document|styles|header\d*|footer\d*)\.xml$/.test(nombre)) continue;
    let xml = zip.file(nombre)!.asText();
    if (nombre === 'word/document.xml') xml = fijarPagina(xml, pagina);
    if (k < 1) xml = compactar(xml, k);
    zip.file(nombre, xml);
  }
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
}

/**
 * PDF de una sola página del tamaño indicado: si el contenido no cabe, se compacta poco a poco
 * (letra, espacios e interlineado) hasta que quepa. Devuelve también el .docx ya ajustado.
 */
export async function pdfUnaPagina(docx: Buffer, pagina: { w: number; h: number } = PAGINA.legal): Promise<{ pdf: Buffer; docx: Buffer; factor: number }> {
  let ultimo: { pdf: Buffer; docx: Buffer; factor: number } | null = null;
  for (const k of [1, 0.92, 0.85, 0.78, 0.72, 0.66, 0.6]) {
    const ajustado = ajustarDocx(docx, pagina, k);
    const pdf = await aPdf(ajustado);
    ultimo = { pdf, docx: ajustado, factor: k };
    if (paginasPdf(pdf) <= 1) return ultimo;
  }
  throw error(400, 'La resolución no cabe en una página tamaño legal ni reduciendo la letra: acorta los textos (fundamento, periodo o copias) o revisa el modelo.');
}
