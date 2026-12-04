// Doble factor por correo para administradores (superadmin y admin).
// Tras la contraseña se envía un código de 6 dígitos: vale 10 minutos, admite 5 intentos y se usa una sola vez.
// El código se guarda como HMAC con APP_LLAVE (no se puede adivinar leyendo la base). "Recordar este equipo"
// deja una cookie aleatoria de 30 días; cambiar la contraseña la invalida (disparador en la base).
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { ipDe } from './auth.js';
import { sha256, tokenAleatorio } from './cifrado.js';
import { config } from './config.js';
import { enviarCorreo } from './correo.js';
import { una, type Tx } from './db.js';
import { error } from './http.js';

export const ROLES_DOBLE_FACTOR = ['superadmin', 'admin'];
export const CODIGO_MINUTOS = 10;
export const CODIGO_INTENTOS = 5;
export const CODIGO_REENVIOS = 3;
const DESAFIOS_POR_HORA = 6;
const EQUIPO_DIAS = 30;
const LLAVE = Buffer.from(config.llave, 'hex');

export const hmacCodigo = (id: string, codigo: string) => createHmac('sha256', LLAVE).update(`${id}:${codigo}`).digest();
export const codigoIgual = (guardado: Buffer, id: string, codigo: string) => {
  const h = hmacCodigo(id, codigo);
  return guardado.length === h.length && timingSafeEqual(guardado, h);
};
const nuevoCodigo = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/** "ad•••@empresa.com": se muestra en pantalla para que sepa a qué correo llegó, sin exponerlo completo. */
export function correoOculto(email: string) {
  const [u, d] = email.split('@');
  return `${u.slice(0, 2)}${'•'.repeat(Math.max(3, u.length - 2))}@${d}`;
}

/** ¿Este usuario debe dar el código? (rol administrador y doble factor encendido con correo activo) */
export async function exigeCodigo(tx: Tx, rol: string): Promise<boolean> {
  if (!ROLES_DOBLE_FACTOR.includes(rol)) return false;
  const f = await una<{ si: boolean }>(tx, 'select doble_factor and activo as si from config_correo where id = 1');
  return !!f?.si;
}

async function enviarCodigo(email: string, nombre: string, codigo: string) {
  try {
    await enviarCorreo({
      para: email, asunto: `${codigo} es tu código de acceso a Rost-AI`, titulo: `Hola, ${nombre}`,
      parrafos: [`Usa este código para terminar de entrar a Rost-AI. Vence en ${CODIGO_MINUTOS} minutos y sirve una sola vez.`,
        'Si no intentaste entrar, alguien conoce tu contraseña: cámbiala cuanto antes.'],
      destacado: codigo,
    });
  } catch (e) {
    console.error('Código de acceso no enviado:', (e as Error).message);
    throw error(503, 'No se pudo enviar el código a tu correo. Intenta de nuevo en unos minutos o avisa al administrador de la plataforma.');
  }
}

/** Crea el desafío, envía el código y devuelve el identificador que el navegador presenta junto al código. */
export async function iniciarDesafio(c: Context, tx: Tx, u: { id: string; email: string; nombre: string }) {
  const n = await una<{ n: number }>(tx, "select count(*)::int as n from codigos_acceso where usuario_id = $1 and creado > now() - interval '1 hour'", [u.id]);
  if ((n?.n ?? 0) >= DESAFIOS_POR_HORA) throw error(429, 'Pediste demasiados códigos. Espera un rato antes de volver a intentarlo.');
  const desafio = tokenAleatorio();
  const codigo = nuevoCodigo();
  const id = randomUUID();
  await tx.query(`insert into codigos_acceso (id, usuario_id, desafio_hash, codigo_hmac, expira, ip)
    values ($1, $2, $3, $4, now() + make_interval(mins => $5), $6)`, [id, u.id, sha256(desafio), hmacCodigo(id, codigo), CODIGO_MINUTOS, ipDe(c)]);
  await enviarCodigo(u.email, u.nombre, codigo);
  return { doble_factor: true, desafio, correo: correoOculto(u.email), minutos: CODIGO_MINUTOS };
}

/** Reenvía un código nuevo para el mismo desafío (no reinicia los intentos). */
export async function reenviarCodigo(tx: Tx, desafio: string) {
  const f = await una<{ id: string; email: string; nombre: string; reenvios: number }>(tx, `
    select ca.id, u.email, u.nombre, ca.reenvios from codigos_acceso ca join usuarios u on u.id = ca.usuario_id
     where ca.desafio_hash = $1 and not ca.usado and ca.expira > now() and u.activo for update of ca`, [sha256(desafio)]);
  if (!f) throw error(400, 'El código venció. Vuelve a escribir tu contraseña.');
  if (f.reenvios >= CODIGO_REENVIOS) throw error(429, 'Ya se reenvió el código varias veces. Vuelve a escribir tu contraseña.');
  const codigo = nuevoCodigo();
  await tx.query(`update codigos_acceso set codigo_hmac = $2, reenvios = reenvios + 1, expira = now() + make_interval(mins => $3) where id = $1`,
    [f.id, hmacCodigo(f.id, codigo), CODIGO_MINUTOS]);
  await enviarCodigo(f.email, f.nombre, codigo);
}

/** Una cookie por usuario: varios administradores pueden recordar el mismo navegador sin pisarse. */
const cookieEquipo = (usuarioId: string) => `rostai_eq_${sha256(usuarioId).toString('hex').slice(0, 12)}`;

async function equipoActual(c: Context, tx: Tx, usuarioId: string) {
  const token = getCookie(c, cookieEquipo(usuarioId));
  if (!token) return null;
  return una<{ token_hash: Buffer; expira: Date; ip: string | null; agente: string | null }>(tx,
    'select token_hash, expira, ip, agente from equipos_confiables where token_hash = $1 and usuario_id = $2 and expira > now()', [sha256(token), usuarioId]);
}

/** ¿El navegador trae una cookie de "equipo recordado" válida para este usuario? */
export async function equipoConfiable(c: Context, tx: Tx, usuarioId: string): Promise<boolean> {
  return !!(await equipoActual(c, tx, usuarioId));
}

/**
 * Cambio de la propia contraseña: la base olvida todos los equipos del usuario (disparador), pero el equipo desde el
 * que la cambia sigue recordado, igual que su sesión. Se llama antes del cambio y devuelve cómo restaurarlo después.
 */
export async function conservarEquipo(c: Context, tx: Tx, usuarioId: string) {
  const eq = await equipoActual(c, tx, usuarioId);
  return async () => {
    if (eq) await tx.query('insert into equipos_confiables (token_hash, usuario_id, expira, ip, agente) values ($1, $2, $3, $4, $5) on conflict do nothing',
      [eq.token_hash, usuarioId, eq.expira, eq.ip, eq.agente]);
  };
}

export async function recordarEquipo(c: Context, tx: Tx, usuarioId: string) {
  const token = tokenAleatorio();
  const expira = new Date(Date.now() + EQUIPO_DIAS * 86400_000);
  await tx.query('insert into equipos_confiables (token_hash, usuario_id, expira, ip, agente) values ($1, $2, $3, $4, $5)',
    [sha256(token), usuarioId, expira, ipDe(c), (c.req.header('user-agent') || '').slice(0, 300)]);
  // Ruta /api: la necesitan /api/auth (entrar) y /api/cuenta (cambiar la contraseña sin perder el equipo)
  setCookie(c, cookieEquipo(usuarioId), token, { httpOnly: true, sameSite: 'Strict', secure: config.produccion, path: '/api', expires: expira });
}
