// ==============================================================================
// Enrutador de IA con varias API keys y conmutación automática (mismo diseño que
// personal-clinic). Las llaves se administran en Plataforma → IA, se guardan
// cifradas (AES-256-GCM) y se prueban en orden de prioridad: si una falla por falta
// de saldo, llave inválida o límite, se pausa y se usa la siguiente.
// ==============================================================================
import { comoSistema, varias, type Tx } from './db.js';
import { descifrarTexto } from './cifrado.js';

export type Proveedor = 'gemini' | 'anthropic' | 'openai' | 'openai_compatible';
export type Falla = 'sin_saldo' | 'llave_invalida' | 'limite' | 'error' | 'rechazo' | 'tiempo';

export class ErrorIA extends Error {
  constructor(public tipo: Falla, mensaje: string, public status?: number) { super(mensaje); }
}

export interface SolicitudIA {
  sistema: string;
  texto: string;
  maxTokens: number;
  json?: boolean;           // pedir respuesta JSON (Gemini: responseMimeType)
  plazoMs?: number;
}
export interface RespuestaIA {
  texto: string;
  truncado: boolean;
  tokensEntrada: number;
  tokensSalida: number;
  modelo: string;
  proveedorId: string | null;
}

interface FilaProveedor {
  id: string; etiqueta: string; proveedor: Proveedor; modelo: string; base_url: string | null;
  llave_cifrada: Buffer | null; prioridad: number; tope_tokens_mes: number | null; pausado_hasta: Date | null;
}

const PAUSA_MIN: Record<Falla, number> = { sin_saldo: 360, llave_invalida: 7 * 24 * 60, limite: 2, error: 30, rechazo: 0, tiempo: 0 };

const senal = (s: SolicitudIA) => AbortSignal.timeout(s.plazoMs ?? 60_000);
const esAborto = (e: unknown) => ['AbortError', 'TimeoutError'].includes((e as { name?: string })?.name ?? '');

// ------------------------------------------------------------------ Proveedores
async function llamarGemini(llave: string, modelo: string, s: SolicitudIA): Promise<Omit<RespuestaIA, 'proveedorId'>> {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
    signal: senal(s),
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': llave },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: s.sistema }] },
      contents: [{ role: 'user', parts: [{ text: s.texto }] }],
      generationConfig: { maxOutputTokens: s.maxTokens, ...(s.json ? { responseMimeType: 'application/json' } : {}) },
    }),
  });
  const d = await r.json().catch(() => ({})) as Record<string, any>;
  if (!r.ok) {
    const msg = String(d?.error?.message ?? `HTTP ${r.status}`);
    if (/API_KEY_INVALID|API key not valid/i.test(msg) || r.status === 401 || r.status === 403) throw new ErrorIA('llave_invalida', msg, r.status);
    if (d?.error?.status === 'RESOURCE_EXHAUSTED' || r.status === 429) throw new ErrorIA(/quota|billing|exceeded your current/i.test(msg) ? 'sin_saldo' : 'limite', msg, r.status);
    if (r.status >= 500) throw new ErrorIA('limite', msg, r.status);
    throw new ErrorIA('error', msg, r.status);
  }
  const cand = d.candidates?.[0];
  if (!cand || cand.finishReason === 'SAFETY' || d.promptFeedback?.blockReason) throw new ErrorIA('rechazo', 'Contenido bloqueado por el proveedor.');
  return {
    texto: (cand.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join(''),
    truncado: cand.finishReason === 'MAX_TOKENS',
    tokensEntrada: d.usageMetadata?.promptTokenCount ?? 0,
    tokensSalida: (d.usageMetadata?.candidatesTokenCount ?? 0) + (d.usageMetadata?.thoughtsTokenCount ?? 0),
    modelo: d.modelVersion ?? modelo,
  };
}

async function llamarAnthropic(llave: string, modelo: string, s: SolicitudIA): Promise<Omit<RespuestaIA, 'proveedorId'>> {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    signal: senal(s),
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': llave, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: modelo, max_tokens: s.maxTokens, system: s.sistema, messages: [{ role: 'user', content: s.texto }] }),
  });
  const d = await r.json().catch(() => ({})) as Record<string, any>;
  if (!r.ok) {
    const msg = String(d?.error?.message ?? `HTTP ${r.status}`);
    if (/credit balance|usage limit|spend limit/i.test(msg)) throw new ErrorIA('sin_saldo', msg, r.status);
    if (r.status === 401 || r.status === 403) throw new ErrorIA('llave_invalida', msg, r.status);
    if (r.status === 429 || r.status === 529 || r.status >= 500) throw new ErrorIA('limite', msg, r.status);
    throw new ErrorIA('error', msg, r.status);
  }
  if (d.stop_reason === 'refusal') throw new ErrorIA('rechazo', 'La IA rechazó procesar el contenido.');
  return {
    texto: (d.content ?? []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join(''),
    truncado: d.stop_reason === 'max_tokens',
    tokensEntrada: d.usage?.input_tokens ?? 0,
    tokensSalida: d.usage?.output_tokens ?? 0,
    modelo: d.model ?? modelo,
  };
}

async function llamarOpenAi(base: string, llave: string, modelo: string, s: SolicitudIA, oficial: boolean): Promise<Omit<RespuestaIA, 'proveedorId'>> {
  const r = await fetch(`${base.replace(/\/+$/, '')}/chat/completions`, {
    signal: senal(s),
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${llave}` },
    body: JSON.stringify({
      model: modelo,
      ...(oficial ? { max_completion_tokens: s.maxTokens } : { max_tokens: s.maxTokens }),
      messages: [{ role: 'system', content: s.sistema }, { role: 'user', content: s.texto }],
    }),
  });
  const d = await r.json().catch(() => ({})) as Record<string, any>;
  if (!r.ok) {
    const msg = String(d?.error?.message ?? d?.message ?? `HTTP ${r.status}`);
    if (r.status === 402 || /insufficient|credit|balance|billing|quota/i.test(msg)) throw new ErrorIA('sin_saldo', msg, r.status);
    if (r.status === 401 || r.status === 403) throw new ErrorIA('llave_invalida', msg, r.status);
    if (r.status === 429 || r.status >= 500) throw new ErrorIA('limite', msg, r.status);
    throw new ErrorIA('error', msg, r.status);
  }
  const ch = d.choices?.[0];
  if (ch?.finish_reason === 'content_filter') throw new ErrorIA('rechazo', 'Contenido filtrado por el proveedor.');
  return {
    texto: typeof ch?.message?.content === 'string' ? ch.message.content : '',
    truncado: ch?.finish_reason === 'length',
    tokensEntrada: d.usage?.prompt_tokens ?? 0,
    tokensSalida: d.usage?.completion_tokens ?? 0,
    modelo: d.model ?? modelo,
  };
}

export async function llamarProveedor(p: { proveedor: Proveedor; modelo: string; base_url: string | null }, llave: string, s: SolicitudIA) {
  try {
    switch (p.proveedor) {
      case 'gemini': return await llamarGemini(llave, p.modelo, s);
      case 'anthropic': return await llamarAnthropic(llave, p.modelo, s);
      case 'openai': return await llamarOpenAi('https://api.openai.com/v1', llave, p.modelo, s, true);
      case 'openai_compatible':
        if (!p.base_url) throw new ErrorIA('error', 'Falta la URL base del proveedor compatible.');
        return await llamarOpenAi(p.base_url, llave, p.modelo, s, false);
    }
  } catch (e) {
    if (e instanceof ErrorIA) throw e;
    if (esAborto(e)) throw new ErrorIA('tiempo', 'La IA no terminó a tiempo.');
    throw new ErrorIA('error', String((e as Error)?.message ?? e));
  }
}

// ------------------------------------------------------------------ Estado de las llaves
export async function marcarProveedor(tx: Tx, id: string, r: Falla | 'ok', mensaje?: string) {
  if (r === 'rechazo' || r === 'tiempo') return; // dependen del contenido, no de la llave
  if (r === 'ok') {
    await tx.query("update ia_proveedores set estado = 'ok', ultimo_error = null, pausado_hasta = null, ultimo_uso = now() where id = $1", [id]);
  } else {
    await tx.query('update ia_proveedores set estado = $2, ultimo_error = $3, pausado_hasta = now() + make_interval(mins => $4) where id = $1',
      [id, r, (mensaje ?? '').slice(0, 500), PAUSA_MIN[r]]);
  }
}

/** Ejecuta con la primera llave disponible y conmuta a la siguiente si falla. Registra el consumo. */
export async function preguntarIA(s: SolicitudIA, uso: { empresaId: string | null; usuarioId: string | null; tipo: 'consulta' | 'chat' | 'prueba' }): Promise<RespuestaIA> {
  const filas = await comoSistema((tx) => varias<FilaProveedor & { usados: number }>(tx, `
    select p.*, coalesce((select sum(tokens_entrada + tokens_salida) from ia_uso u
                           where u.proveedor_id = p.id and u.fecha >= date_trunc('month', now())), 0) as usados
      from ia_proveedores p
     where p.activo and p.llave_cifrada is not null
     order by p.prioridad, p.creado`));
  if (!filas.length) throw new ErrorIA('error', 'No hay ninguna API key de IA configurada. Agrégala en Plataforma → IA.');
  const disponibles = filas.filter((p) => (!p.pausado_hasta || p.pausado_hasta.getTime() <= Date.now())
    && (!p.tope_tokens_mes || p.usados < p.tope_tokens_mes));
  if (!disponibles.length) throw new ErrorIA('sin_saldo', 'Todas las API keys están pausadas o llegaron a su tope.');

  let ultimo = new ErrorIA('error', 'Sin proveedores disponibles.');
  for (const p of disponibles) {
    try {
      const r = await llamarProveedor(p, descifrarTexto(p.llave_cifrada!), s);
      await comoSistema(async (tx) => {
        await marcarProveedor(tx, p.id, 'ok');
        await tx.query('insert into ia_uso (empresa_id, usuario_id, proveedor_id, modelo, tipo, tokens_entrada, tokens_salida) values ($1, $2, $3, $4, $5, $6, $7)',
          [uso.empresaId, uso.usuarioId, p.id, r.modelo, uso.tipo, r.tokensEntrada, r.tokensSalida]);
      });
      return { ...r, proveedorId: p.id };
    } catch (e) {
      ultimo = e instanceof ErrorIA ? e : new ErrorIA('error', String(e));
      console.error(`IA "${p.etiqueta}" (${p.proveedor}/${p.modelo}) falló: ${ultimo.tipo} ${ultimo.message}`);
      await comoSistema((tx) => marcarProveedor(tx, p.id, ultimo.tipo, ultimo.message));
      if (ultimo.tipo === 'tiempo') throw ultimo;
    }
  }
  throw ultimo;
}
