// Firma de documentos Word: imagen de la firma manuscrita del firmante y/o firma digital con código QR verificable.
//
// Los modelos pueden traer {{firma}} (imagen de la firma), {{firma_qr}} (código QR) y {{firma_verificacion}} (texto con el
// código y la dirección para verificar). Si el modelo no las trae, la firma se pone justo antes del párrafo con el nombre
// de quien firma y el QR con su texto al final del documento.
import { createHash, randomInt } from 'node:crypto';
import PizZip from 'pizzip';
import QRCode from 'qrcode';
import { z } from 'zod';
import { almacen } from './almacen.js';
import { URL_APP } from './correo.js';
import { una, type Tx } from './db.js';
import { fechaTexto } from './letras.js';
import { error } from './http.js';
import { puede, type Usuario } from './auth.js';

export const modoFirma = z.enum(['ninguna', 'imagen', 'digital']).default('ninguna');
export type ModoFirma = z.infer<typeof modoFirma>;

const MARCA_FIRMA = '⟦FIRMA⟧';
const MARCA_QR = '⟦QR⟧';
const EMU_CM = 360000;

/** Código de verificación: 12 caracteres sin letras confundibles, en grupos de 4 (p. ej. K7QM-2HXA-9PRD). */
export function nuevoCodigo(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const s = Array.from({ length: 12 }, () => abc[randomInt(abc.length)]).join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}
export const urlVerificacion = (codigo: string) => `${URL_APP}/v/${codigo}`;
export const huella = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Imagen (PNG) de la firma manuscrita del usuario, o null si no la ha subido. */
export async function firmaDeUsuario(tx: Tx, usuarioId: string): Promise<Buffer | null> {
  const f = await una<{ archivo: string }>(tx, 'select archivo from firmas_usuario where usuario_id = $1', [usuarioId]);
  return f ? almacen.leer(f.archivo) : null;
}

export function textoVerificacion(o: { firmante: string; cargo?: string | null; fecha: string; codigo: string }) {
  return `Documento firmado digitalmente por ${o.firmante}${o.cargo ? `, ${o.cargo}` : ''}, el ${fechaTexto(o.fecha)}. `
    + `Código de verificación: ${o.codigo}. Verifique su autenticidad en ${urlVerificacion(o.codigo)}`;
}

/** Valores para llenar el modelo: marcas donde luego van las imágenes. */
export function valoresFirma(modo: ModoFirma | undefined, texto: string, codigo: string): Record<string, string> {
  if (!modo || modo === 'ninguna') return { firma: '', firma_qr: '', firma_verificacion: '', firma_codigo: '' };
  return { firma: MARCA_FIRMA, firma_qr: modo === 'digital' ? MARCA_QR : '', firma_verificacion: modo === 'digital' ? texto : '', firma_codigo: modo === 'digital' ? codigo : '' };
}

// ------------------------------------------------------------------ Word (OOXML)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function medidasPng(b: Buffer): { w: number; h: number } {
  if (b.length < 24 || b.readUInt32BE(12) !== 0x49484452) throw new Error('La firma no es una imagen PNG válida.');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

function runImagen(rid: string, id: number, cx: number, cy: number, nombre: string) {
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${nombre}"/>`
    + `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>`
    + `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`
    + `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${nombre}.png"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`
    + `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}
const parrafo = (contenido: string, extra = '') => `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="0"/>${extra}</w:pPr>${contenido}</w:p>`;
const runTexto = (t: string, tam = 14) => `<w:r><w:rPr><w:color w:val="555555"/><w:sz w:val="${tam}"/><w:szCs w:val="${tam}"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;

/** Reemplaza el texto `marca` (dentro de un <w:t>) por `nuevo` (uno o más <w:r>), conservando el texto de alrededor. */
function reemplazarMarca(xml: string, marca: string, nuevo: string): string {
  let i = xml.indexOf(marca);
  while (i >= 0) {
    // Inicio del <w:r> que contiene la marca (no <w:rPr>)
    let ini = i;
    for (;;) {
      ini = xml.lastIndexOf('<w:r', ini - 1);
      if (ini < 0) return xml;
      const sig = xml[ini + 4];
      if (sig === '>' || sig === ' ') break;
    }
    const fin = xml.indexOf('</w:r>', i) + '</w:r>'.length;
    const run = xml.slice(ini, fin);
    const rPr = run.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
    const t = run.match(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)?.map((x) => x.replace(/<[^>]+>/g, '')).join('') ?? '';
    const [antes, despues] = [t.slice(0, t.indexOf(marca)), t.slice(t.indexOf(marca) + marca.length)];
    const conTexto = (s: string) => (s ? `<w:r>${rPr}<w:t xml:space="preserve">${s}</w:t></w:r>` : '');
    xml = xml.slice(0, ini) + conTexto(antes) + nuevo + conTexto(despues) + xml.slice(fin);
    i = xml.indexOf(marca);
  }
  return xml;
}

const textoParrafo = (p: string) => (p.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) ?? []).map((x) => x.replace(/<[^>]+>/g, '')).join('');

/** Inserta `nuevo` antes del último párrafo cuyo texto contiene `ancla`; si no lo hay, al final del documento. */
function insertarAntesDe(xml: string, ancla: string | null, nuevo: string): string {
  if (ancla?.trim()) {
    const buscado = esc(ancla.trim()).toLowerCase();
    type P = { inicio: number; texto: string } | null;
    let pos = -1, anterior: P = null as P, previo: P = null as P;
    for (const m of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
      const t = textoParrafo(m[0]);
      if (t.toLowerCase().includes(buscado)) { pos = m.index!; previo = anterior; }
      if (t.trim()) anterior = { inicio: m.index!, texto: t };
    }
    // Si justo antes del nombre está la línea de firma (_____), la firma va encima de la línea
    if (pos >= 0 && previo && /^[\s_.\-]{5,}$/.test(previo.texto) && previo.texto.includes('_')) pos = previo.inicio;
    if (pos >= 0) return xml.slice(0, pos) + nuevo + xml.slice(pos);
  }
  return alFinal(xml, nuevo);
}
function alFinal(xml: string, nuevo: string): string {
  const s = xml.lastIndexOf('<w:sectPr');
  const pos = s >= 0 && s > xml.lastIndexOf('</w:p>') ? s : xml.lastIndexOf('</w:body>');
  return xml.slice(0, pos) + nuevo + xml.slice(pos);
}

/**
 * Pone la firma en el Word ya llenado (con las marcas de valoresFirma).
 * `ancla`: texto del párrafo antes del cual va la imagen de la firma si el modelo no tiene {{firma}} (el nombre de quien firma).
 */
export async function aplicarFirma(docx: Buffer, o: {
  modo: Exclude<ModoFirma, 'ninguna'>; imagen: Buffer | null; codigo: string; texto: string; ancla: string | null;
}): Promise<Buffer> {
  const zip = new PizZip(docx);
  let xml = zip.file('word/document.xml')!.asText();
  let rels = zip.file('word/_rels/document.xml.rels')?.asText()
    ?? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  let n = 0;
  const agregar = (png: Buffer, anchoMaxCm: number, altoMaxCm: number, nombre: string) => {
    const { w, h } = medidasPng(png);
    const k = Math.min((anchoMaxCm * EMU_CM) / w, (altoMaxCm * EMU_CM) / h);
    n++;
    const rid = `rIdFirmaRost${n}`;
    zip.file(`word/media/rost_${nombre}_${n}.png`, png);
    rels = rels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/rost_${nombre}_${n}.png"/></Relationships>`);
    return runImagen(rid, 90000 + n, Math.round(w * k), Math.round(h * k), `Rost ${nombre} ${n}`);
  };

  // Firma manuscrita (imagen del firmante)
  const runFirma = o.imagen ? agregar(o.imagen, 5, 2, 'firma') : '';
  if (xml.includes(MARCA_FIRMA)) xml = reemplazarMarca(xml, MARCA_FIRMA, runFirma);
  else if (runFirma) xml = insertarAntesDe(xml, o.ancla, parrafo(runFirma, '<w:keepNext/>'));

  // Firma digital: QR + texto de verificación
  if (o.modo === 'digital') {
    const qr = await QRCode.toBuffer(urlVerificacion(o.codigo), { type: 'png', margin: 1, width: 300, errorCorrectionLevel: 'M' });
    const runQr = agregar(qr, 2.4, 2.4, 'qr');
    if (xml.includes(MARCA_QR)) xml = reemplazarMarca(xml, MARCA_QR, runQr);
    else xml = alFinal(xml, parrafo(runQr, '<w:keepNext/>') + parrafo(runTexto(o.texto)));
  } else xml = reemplazarMarca(xml, MARCA_QR, '');

  // Espacios de nombres que usan las imágenes
  xml = xml.replace(/<w:document\b[^>]*>/, (raiz) => {
    let r = raiz;
    if (!/xmlns:wp=/.test(r)) r = r.replace('<w:document', '<w:document xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"');
    if (!/xmlns:r=/.test(r)) r = r.replace('<w:document', '<w:document xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
    return r;
  });
  zip.file('word/document.xml', xml);
  zip.file('word/_rels/document.xml.rels', rels);
  const tipos = zip.file('[Content_Types].xml')!.asText();
  if (!/Extension="png"/i.test(tipos)) zip.file('[Content_Types].xml', tipos.replace(/(<Types[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>'));
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
}

/** Registra el documento firmado (para la verificación pública por el código QR). */
export async function registrarFirma(tx: Tx, d: {
  codigo: string; modo: Exclude<ModoFirma, 'ninguna'>; documentoId: string | null; solicitudId?: string | null; empleadoId: string | null;
  titulo: string; firmanteId: string; firmanteNombre: string; firmanteCargo: string | null; archivo: Buffer;
}) {
  await tx.query(`insert into firmas_documento (empresa_id, codigo, tipo, documento_id, solicitud_id, empleado_id, titulo, firmante_id, firmante_nombre, firmante_cargo, huella)
    values (app_empresa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [d.codigo, d.modo, d.documentoId, d.solicitudId ?? null, d.empleadoId, d.titulo.slice(0, 200), d.firmanteId, d.firmanteNombre, d.firmanteCargo, huella(d.archivo)]);
}

/** Marca como anuladas las firmas de un documento (corrección o eliminación). */
export async function anularFirmas(tx: Tx, documentoId: string, motivo: string) {
  await tx.query('update firmas_documento set anulado = now(), motivo_anulacion = $2 where documento_id = $1 and anulado is null', [documentoId, motivo]);
}

/**
 * Prepara la firma para un documento: valida el modo y trae la imagen del firmante.
 * En "imagen" la firma manuscrita es obligatoria; en "digital" se incluye si el usuario la tiene.
 */
export async function prepararFirma(tx: Tx, u: Usuario, modo: ModoFirma | undefined): Promise<{ imagen: Buffer | null; codigo: string } | null> {
  if (!modo || modo === 'ninguna') return null;
  if (!puede(u, 'documentos.firmar')) throw error(403, 'Solo el Jefe de Recursos Humanos (o un administrador) puede firmar documentos.');
  const imagen = await firmaDeUsuario(tx, u.id);
  if (modo === 'imagen' && !imagen) throw error(400, 'Para firmar con tu firma manuscrita, primero súbela en Mi perfil → Mi firma.');
  return { imagen, codigo: nuevoCodigo() };
}
