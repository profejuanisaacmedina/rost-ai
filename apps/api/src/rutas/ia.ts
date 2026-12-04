// Consulta con IA (R18) y base de conocimiento de RRHH (la usan el chatbot y la consulta).
import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, requiereModulo, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias } from '../lib/db.js';
import { cuerpo, error, texto } from '../lib/http.js';
import { ErrorIA, preguntarIA } from '../lib/ia.js';
import { describirFuentes, ejecutarPlan, PROMPT_PLAN, PROMPT_RESPUESTA, seudonimizar, validarPlan, type Plan } from '../lib/consulta.js';
import { ahoraLocal } from './comun.js';
import { politicasRelevantes, textoPoliticas } from '../lib/conocimiento.js';

export const ia = new Hono<Vars>();
ia.use('*', requiereSesion);

/** Extrae el primer objeto JSON de la respuesta (tolera ```json ... ```). */
export function leerJson<T = Record<string, unknown>>(t: string): T {
  const limpio = t.replace(/```(?:json)?/gi, '').trim();
  const i = limpio.indexOf('{'), j = limpio.lastIndexOf('}');
  if (i < 0 || j < i) throw new Error('Respuesta sin JSON');
  return JSON.parse(limpio.slice(i, j + 1)) as T;
}

export function mensajeErrorIA(e: unknown): string {
  const err = e instanceof ErrorIA ? e : null;
  const t: Record<string, string> = {
    sin_saldo: 'El servicio de IA no tiene saldo disponible. Avisa al administrador de la plataforma.',
    llave_invalida: 'El servicio de IA no está bien configurado. Avisa al administrador.',
    limite: 'El servicio de IA está saturado. Intenta de nuevo en unos minutos.',
    rechazo: 'La IA no pudo procesar esta pregunta. Intenta formularla de otra manera.',
    tiempo: 'La IA tardó demasiado. Intenta con una pregunta más concreta.',
    error: err?.message.includes('No hay ninguna API key') ? err.message : 'No se pudo obtener respuesta de la IA. Intenta de nuevo.',
  };
  return t[err?.tipo ?? 'error'];
}

// ================================================================== Consulta con IA
ia.post('/consulta', requiereModulo('consulta_ia'), requierePermiso('ia.consultar'), async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    pregunta: texto(1000).min(3, 'Escribe tu pregunta.'),
    historial: z.array(z.object({ p: z.string().max(1000), r: z.string().max(3000) })).max(5).default([]),
  }));
  const uso = { empresaId: u.empresa_id, usuarioId: u.id, tipo: 'consulta' as const };
  const emp = empresaDe(u);
  let titulos: string[] = [];
  const contexto = await conEmpresa(emp, async (tx) => {
    const a = await ahoraLocal(tx, emp);
    const dias = new Date(`${a.fecha}T12:00:00`).toLocaleDateString('es', { weekday: 'long' });
    const deps = await varias<{ nombre: string }>(tx, 'select nombre from dependencias where activo order by nombre limit 50');
    const unis = await varias<{ nombre: string }>(tx, 'select nombre from unidades where activo order by nombre limit 80');
    // Base de conocimiento: las políticas más relacionadas con la pregunta (y la anterior, por si es una repregunta)
    const politicas = await politicasRelevantes(tx, `${d.pregunta} ${d.historial.at(-1)?.p ?? ''}`, 20_000);
    titulos = politicas.map((x) => x.titulo);
    return `<contexto>Hoy: ${a.fecha} (${dias}). Dependencias: ${deps.map((x) => x.nombre).join(', ') || 'ninguna'}. Unidades: ${unis.map((x) => x.nombre).join(', ') || 'ninguna'}.</contexto>
${textoPoliticas(politicas)}`;
  });
  /** Títulos de la base de conocimiento que la IA dice haber usado (solo los que existen). */
  const fuentesDe = (x: unknown) => Array.isArray(x) ? [...new Set(x.map(String).filter((t) => titulos.includes(t)))].slice(0, 6) : [];
  const historial = d.historial.map((h) => `Pregunta: ${h.p}\nRespuesta: ${h.r}`).join('\n\n');
  const base = `${contexto}${historial ? `\n<conversacion_previa>\n${historial}\n</conversacion_previa>` : ''}\n<pregunta>${d.pregunta}</pregunta>`;
  try {
    // 1) Plan (un reintento si no es válido)
    let plan: Plan | null = null;
    let errores: string[] = [];
    let fuentesPlan: string[] = [];
    let entrada = base;
    for (let intento = 0; intento < 2 && !plan; intento++) {
      const r = await preguntarIA({ sistema: PROMPT_PLAN.replace('{FUENTES}', describirFuentes()), texto: entrada, maxTokens: 2000, json: true }, uso);
      try {
        const json = leerJson<{ fuentes?: unknown }>(r.texto);
        const v = validarPlan(json);
        if (v.errores.length) errores = v.errores; else { plan = v.plan; fuentesPlan = fuentesDe(json.fuentes); }
      } catch { errores = ['La respuesta no era un JSON válido.']; }
      if (!plan) entrada = `${base}\n\nTu plan anterior tenía estos errores:\n- ${errores.join('\n- ')}\nCorrígelo y responde solo con el JSON.`;
    }
    if (!plan) throw error(422, 'No pude convertir tu pregunta en una consulta. Prueba indicando el periodo, la dependencia o el tipo de dato.');
    if (!plan.consultas.length) {
      await conEmpresa(emp, (tx) => auditar(tx, c, u, 'consulta_ia', 'ia', null, { pregunta: d.pregunta }));
      return c.json({ respuesta: plan.respuesta_directa || 'No encontré datos para responder esa pregunta.', bloques: [], resultados: [], fuentes: fuentesPlan });
    }
    // 2) Ejecución (solo lectura, dentro de la empresa y del alcance del usuario)
    const resultados = await conEmpresa(emp, async (tx) => {
      const r = await ejecutarPlan(tx, u, plan!);
      await auditar(tx, c, u, 'consulta_ia', 'ia', null, { pregunta: d.pregunta, consultas: plan!.consultas.length });
      return r;
    }).catch((e) => { console.error('Consulta IA:', e.message); throw error(422, 'La consulta generada no se pudo ejecutar. Intenta reformular la pregunta.'); });
    // 3) Respuesta redactada (con nombres seudonimizados)
    const { ocultos, revelar } = seudonimizar(resultados);
    const r = await preguntarIA({
      sistema: PROMPT_RESPUESTA,
      texto: `${base}\n<plan>${JSON.stringify(plan.consultas)}</plan>\n<resultados>${JSON.stringify(ocultos)}</resultados>`,
      maxTokens: 3000, json: true,
    }, uso);
    let salida: { respuesta?: string; fuentes?: unknown; bloques?: { tipo: string; consulta: string; titulo?: string; x?: string; y?: string }[] };
    try { salida = leerJson(r.texto); } catch { salida = { respuesta: r.texto, bloques: [] }; }
    const ids = new Set(resultados.map((x) => x.id));
    const bloques = (salida.bloques ?? []).filter((b) => ids.has(b.consulta) && ['cifra', 'tabla', 'barras'].includes(b.tipo)).slice(0, 6);
    if (!bloques.length) for (const x of resultados) if (x.filas.length) bloques.push({ tipo: 'tabla', consulta: x.id, titulo: '' });
    return c.json({ respuesta: revelar(salida.respuesta ?? ''), bloques: bloques.map((b) => ({ ...b, titulo: b.titulo ? revelar(b.titulo) : b.titulo })), resultados,
      fuentes: [...new Set([...fuentesPlan, ...fuentesDe(salida.fuentes)])] });
  } catch (e) {
    if (e instanceof ErrorIA) throw error(503, mensajeErrorIA(e));
    throw e;
  }
});

// ================================================================== Base de conocimiento (políticas y reglamentos)
const gestiona = [requiereModulo('asistente'), requierePermiso('procesos.gestionar')] as const;

ia.get('/conocimiento', ...gestiona, async (c) => c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx,
  'select id, titulo, contenido, activo, actualizado, length(contenido) as caracteres from base_conocimiento order by activo desc, titulo'))));

const articulo = z.object({ titulo: texto(200).min(3, 'Ponle un título'), contenido: z.string().trim().min(20, 'El contenido es muy corto').max(60_000), activo: z.boolean().default(true) });

ia.post('/conocimiento', ...gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, articulo);
  const id = await conEmpresa(empresaDe(u), async (tx) => {
    const r = await una<{ id: string }>(tx, 'insert into base_conocimiento (empresa_id, titulo, contenido, activo) values ($1, $2, $3, $4) returning id', [u.empresa_id, d.titulo, d.contenido, d.activo]);
    await auditar(tx, c, u, 'crear', 'conocimiento', r!.id, { titulo: d.titulo });
    return r!.id;
  });
  return c.json({ id });
});

ia.put('/conocimiento/:id', ...gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, articulo);
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query('update base_conocimiento set titulo = $2, contenido = $3, activo = $4 where id = $1', [c.req.param('id'), d.titulo, d.contenido, d.activo]);
    if (!r.rowCount) throw error(404, 'Artículo no encontrado.');
    await auditar(tx, c, u, 'editar', 'conocimiento', c.req.param('id'), { titulo: d.titulo });
  });
  return c.json({ ok: true });
});

ia.delete('/conocimiento/:id', ...gestiona, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    await tx.query('delete from base_conocimiento where id = $1', [c.req.param('id')]);
    await auditar(tx, c, u, 'eliminar', 'conocimiento', c.req.param('id'));
  });
  return c.json({ ok: true });
});
