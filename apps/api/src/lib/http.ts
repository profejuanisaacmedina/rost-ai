import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

/** Lee y valida el cuerpo JSON. Responde 400 con un mensaje claro si no cumple. */
export async function cuerpo<T extends z.ZodType>(c: Context, esquema: T): Promise<z.infer<T>> {
  let datos: unknown;
  try {
    datos = await c.req.json();
  } catch {
    throw new HTTPException(400, { message: 'Solicitud inválida.' });
  }
  const r = esquema.safeParse(datos);
  if (!r.success) {
    const p = r.error.issues[0];
    const campo = p.path.length ? `${p.path.join('.')}: ` : '';
    throw new HTTPException(400, { message: `${campo}${p.message}` });
  }
  return r.data;
}

export const error = (status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503, message: string) => new HTTPException(status, { message });

// Campos comunes
export const texto = (max = 200) => z.string().trim().max(max);
export const textoOpc = (max = 200) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
export const uuidOpc = z.string().uuid().nullish().transform((v) => v ?? null);
export const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');
export const fechaOpc = fecha.nullish().or(z.literal('')).transform((v) => (v ? v : null));
export const hora = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Hora inválida (HH:MM)');
export const horaOpc = hora.nullish().or(z.literal('')).transform((v) => (v ? v : null));

/** Distancia en metros entre dos coordenadas. */
export function distanciaM(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371000, rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** "14:05" -> "2:05 p. m." */
export function hora12(h?: string | null): string {
  if (!h) return '';
  const [hh, mm] = h.split(':').map(Number);
  return `${hh % 12 === 0 ? 12 : hh % 12}:${String(mm ?? 0).padStart(2, '0')} ${hh < 12 ? 'a. m.' : 'p. m.'}`;
}
