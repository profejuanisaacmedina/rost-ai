import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { config } from './config.js';

// AES-256-GCM. Formato: [versión 1 byte][iv 12][tag 16][datos]
const LLAVE = Buffer.from(config.llave, 'hex');
const VERSION = 1;

export function cifrar(datos: Buffer | string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', LLAVE, iv);
  const enc = Buffer.concat([c.update(typeof datos === 'string' ? Buffer.from(datos, 'utf8') : datos), c.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, c.getAuthTag(), enc]);
}

export function descifrar(b: Buffer): Buffer {
  if (b[0] !== VERSION) throw new Error('Formato de cifrado desconocido');
  const d = createDecipheriv('aes-256-gcm', LLAVE, b.subarray(1, 13));
  d.setAuthTag(b.subarray(13, 29));
  return Buffer.concat([d.update(b.subarray(29)), d.final()]);
}

export const descifrarTexto = (b: Buffer) => descifrar(b).toString('utf8');

/** Vector de números <-> bytes cifrados (Float32). */
export function cifrarVector(v: number[]): Buffer {
  return cifrar(Buffer.from(new Float32Array(v).buffer));
}
export function descifrarVector(b: Buffer): number[] {
  const raw = descifrar(b);
  return Array.from(new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4));
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest();
export const tokenAleatorio = (bytes = 32) => randomBytes(bytes).toString('base64url');
