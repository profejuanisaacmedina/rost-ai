// Correo saliente. Se configura en Plataforma → Correo; la clave se guarda cifrada. Dos opciones:
//  · Resend (API HTTPS): API key y un remitente de un dominio verificado en Resend.
//  · Gmail: la cuenta de Gmail y una "contraseña de aplicación" de Google (SMTP smtp.gmail.com:465).
import { appendFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { config } from './config.js';
import { comoSistema, una } from './db.js';
import { descifrarTexto } from './cifrado.js';

interface Config { proveedor: 'resend' | 'gmail'; usuario: string | null; clave_cifrada: Buffer | null; remitente: string; activo: boolean }

interface Envio { from: string; to: string; subject: string; text: string; html: string }

export const URL_APP = (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, '');

async function transporte(): Promise<{ remitente: string; enviar: (m: Envio) => Promise<void> } | null> {
  const c = await comoSistema((tx) => una<Config>(tx, 'select proveedor, usuario, clave_cifrada, remitente, activo from config_correo where id = 1'));
  if (!c || !c.activo || !c.clave_cifrada) return null;
  // Desarrollo y pruebas: con CORREO_ARCHIVO los correos se escriben en ese archivo en vez de enviarse (nunca en producción)
  const archivo = process.env.CORREO_ARCHIVO;
  if (archivo && !config.produccion) {
    return { remitente: c.remitente, enviar: async (m) => appendFileSync(archivo, JSON.stringify({ para: m.to, asunto: m.subject, texto: m.text }) + '\n') };
  }
  const clave = descifrarTexto(c.clave_cifrada);
  if (c.proveedor === 'resend') {
    return {
      remitente: c.remitente,
      enviar: async (m) => {
        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST', headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: m.from, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!r.ok) {
          const j = await r.json().catch(() => ({})) as { message?: string };
          throw new Error(`Resend respondió ${r.status}: ${j.message ?? 'error al enviar'}`);
        }
      },
    };
  }
  // Gmail con contraseña de aplicación (Google la muestra en grupos de 4 letras: se quitan los espacios)
  const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: c.usuario ?? '', pass: clave.replace(/\s/g, '') }, connectionTimeout: 15_000 });
  return { remitente: c.remitente || c.usuario || '', enviar: async (m) => { await t.sendMail(m); } };
}

export async function correoConfigurado(): Promise<boolean> {
  return !!(await comoSistema((tx) => una(tx, 'select 1 from config_correo where id = 1 and activo')));
}

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));

/** Plantilla HTML sencilla con los colores de Rost-AI. `parrafos` se escapan; `boton` es opcional. */
function html(titulo: string, parrafos: string[], boton?: { texto: string; url: string }, destacado?: string) {
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#1e293b">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
  <table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden">
    <tr><td style="background:#1e3a8a;color:#fff;padding:20px 28px;font-size:20px;font-weight:700">Rost-AI</td></tr>
    <tr><td style="padding:28px">
      <h1 style="margin:0 0 16px;font-size:20px">${esc(titulo)}</h1>
      ${parrafos.map((p) => `<p style="margin:0 0 12px;line-height:1.5">${esc(p)}</p>`).join('')}
      ${destacado ? `<p style="margin:16px 0;padding:12px 16px;background:#eff6ff;border-radius:8px;font-family:Consolas,monospace;font-size:18px">${esc(destacado)}</p>` : ''}
      ${boton ? `<p style="margin:24px 0 8px"><a href="${esc(boton.url)}" style="background:#1d4ed8;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${esc(boton.texto)}</a></p>` : ''}
    </td></tr>
    <tr><td style="padding:16px 28px;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0">Mensaje automático de Rost-AI. No respondas a este correo.</td></tr>
  </table></td></tr></table></body></html>`;
}

export interface Mensaje { para: string; asunto: string; titulo: string; parrafos: string[]; boton?: { texto: string; url: string }; destacado?: string }

/** Envía un correo. Lanza un error con mensaje claro si no está configurado o falla. */
export async function enviarCorreo(m: Mensaje) {
  const tr = await transporte();
  if (!tr) throw new Error('El correo saliente no está configurado. Configúralo en Plataforma → Correo.');
  const texto = [m.titulo, '', ...m.parrafos, ...(m.destacado ? ['', m.destacado] : []), ...(m.boton ? ['', `${m.boton.texto}: ${m.boton.url}`] : [])].join('\n');
  await tr.enviar({ from: tr.remitente, to: m.para, subject: m.asunto, text: texto, html: html(m.titulo, m.parrafos, m.boton, m.destacado) });
}

/** Envío que no interrumpe el flujo (avisos): si falla, solo se registra en la consola. */
export function avisar(m: Mensaje) {
  enviarCorreo(m).catch((e) => console.warn(`Aviso por correo no enviado a ${m.para}: ${(e as Error).message}`));
}

export function correoClaveTemporal(para: string, nombre: string, empresa: string, clave: string): Mensaje {
  return {
    para, asunto: 'Tu acceso a Rost-AI', titulo: `Hola, ${nombre}`,
    parrafos: [`${empresa} te dio acceso a Rost-AI, la plataforma de Recursos Humanos.`, `Tu usuario es: ${para}`,
      'Tu contraseña temporal es la siguiente. Al entrar, el sistema te pedirá crear tu propia contraseña.'],
    destacado: clave, boton: { texto: 'Entrar a Rost-AI', url: URL_APP },
  };
}
