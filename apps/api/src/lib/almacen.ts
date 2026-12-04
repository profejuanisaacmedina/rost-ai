import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AwsClient } from 'aws4fetch';
import { config } from './config.js';
import { cifrar, descifrar } from './cifrado.js';

// Almacén de archivos (fotos de marcación, de empleados y visitantes, documentos). Todo se guarda CIFRADO con
// APP_LLAVE antes de salir de la API: en producción va a Cloudflare R2, que solo ve archivos ilegibles;
// sin R2 configurado, va al disco (ALMACEN_DIR), como en el equipo local.

/** Las claves las genera la API ('<empresa>/<carpeta>/<uuid>.<ext>.enc'): se rechaza cualquier otra forma. */
function validar(clave: string) {
  if (!/^[\w.-]+(\/[\w.-]+)*$/.test(clave) || clave.split('/').some((p) => p === '.' || p === '..')) throw new Error('Clave de archivo inválida');
}

interface Motor { poner(clave: string, datos: Buffer): Promise<void>; traer(clave: string): Promise<Buffer | null>; quitar(clave: string): Promise<void> }

function disco(): Motor {
  const ruta = (clave: string) => {
    const p = normalize(join(config.almacenDir, clave));
    if (!p.startsWith(config.almacenDir + sep)) throw new Error('Clave de archivo inválida');
    return p;
  };
  return {
    async poner(clave, datos) { const p = ruta(clave); await mkdir(dirname(p), { recursive: true }); await writeFile(p, datos); },
    async traer(clave) { try { return await readFile(ruta(clave)); } catch { return null; } },
    async quitar(clave) { await unlink(ruta(clave)).catch(() => {}); },
  };
}

function r2(): Motor {
  const { bucket, accountId, accessKeyId, secretAccessKey, endpoint } = config.r2;
  if (!accessKeyId || !secretAccessKey || (!accountId && !endpoint)) throw new Error('Faltan R2_ACCOUNT_ID, R2_ACCESS_KEY_ID o R2_SECRET_ACCESS_KEY.');
  const cliente = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
  const base = `${(endpoint || `https://${accountId}.r2.cloudflarestorage.com`).replace(/\/+$/, '')}/${bucket}/`;
  const url = (clave: string) => base + clave.split('/').map(encodeURIComponent).join('/');
  const pedir = async (metodo: string, clave: string, cuerpo?: Buffer) => {
    // Reintento simple ante errores de red o 5xx (R2 los devuelve de vez en cuando)
    for (let intento = 1; ; intento++) {
      try {
        const r = await cliente.fetch(url(clave), { method: metodo, body: cuerpo ? new Uint8Array(cuerpo) : undefined });
        if (r.status < 500 || intento === 3) return r;
      } catch (e) { if (intento === 3) throw e; }
      await new Promise((ok) => setTimeout(ok, 300 * intento));
    }
  };
  return {
    async poner(clave, datos) {
      const r = await pedir('PUT', clave, datos);
      if (!r.ok) throw new Error(`R2: no se pudo guardar el archivo (${r.status}).`);
    },
    async traer(clave) {
      const r = await pedir('GET', clave);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`R2: no se pudo leer el archivo (${r.status}).`);
      return Buffer.from(await r.arrayBuffer());
    },
    async quitar(clave) {
      const r = await pedir('DELETE', clave);
      if (!r.ok && r.status !== 404) console.error(`R2: no se pudo borrar ${clave} (${r.status}).`);
    },
  };
}

const motor: Motor = config.r2.bucket ? r2() : disco();
export const destinoAlmacen = config.r2.bucket ? `R2 (${config.r2.bucket})` : `disco (${config.almacenDir})`;

export const almacen = {
  /** Guarda y devuelve la clave. `carpeta` ej.: `${empresaId}/marcaciones/2026-11-22` */
  async guardar(carpeta: string, datos: Buffer, extension: string): Promise<string> {
    const clave = `${carpeta}/${randomUUID()}.${extension}.enc`;
    validar(clave);
    await motor.poner(clave, cifrar(datos));
    return clave;
  },
  async leer(clave: string): Promise<Buffer | null> {
    validar(clave);
    const datos = await motor.traer(clave);
    if (!datos) return null;
    try { return descifrar(datos); } catch { return null; }
  },
  async borrar(clave: string): Promise<void> {
    validar(clave);
    await motor.quitar(clave);
  },
};

// Documentos permitidos: tipo MIME -> [extensión, comprobación de los primeros bytes]
const DOCUMENTOS: Record<string, [string, (b: Buffer) => boolean]> = {
  'application/pdf': ['pdf', (b) => b.subarray(0, 4).toString() === '%PDF'],
  'image/jpeg': ['jpg', (b) => b[0] === 0xff && b[1] === 0xd8],
  'image/png': ['png', (b) => b[0] === 0x89 && b[1] === 0x50],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx', (b) => b[0] === 0x50 && b[1] === 0x4b],
};
export const TIPOS_DOCUMENTO = Object.keys(DOCUMENTOS);

/** data:<mime>;base64,... -> archivo validado (PDF, JPG, PNG o DOCX; máx. 10 MB). */
export function decodificarDocumento(dataUrl: unknown, maxBytes = 10 * 1024 * 1024): { datos: Buffer; mime: string; extension: string } | null {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:([\w./+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m || !DOCUMENTOS[m[1]]) return null;
  const datos = Buffer.from(m[2], 'base64');
  const [extension, valido] = DOCUMENTOS[m[1]];
  if (datos.length < 100 || datos.length > maxBytes || !valido(datos)) return null;
  return { datos, mime: m[1], extension };
}

/** data:image/jpeg;base64,... -> Buffer validado (JPEG o PNG, tamaño máximo). */
export function decodificarImagen(dataUrl: unknown, maxBytes = 600_000): { datos: Buffer; tipo: 'jpg' | 'png' } | null {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  const datos = Buffer.from(m[2], 'base64');
  if (datos.length < 500 || datos.length > maxBytes) return null;
  const esJpeg = datos[0] === 0xff && datos[1] === 0xd8;
  const esPng = datos[0] === 0x89 && datos[1] === 0x50;
  if (m[1] === 'jpeg' ? !esJpeg : !esPng) return null;
  return { datos, tipo: m[1] === 'jpeg' ? 'jpg' : 'png' };
}
