// Asistente Rost-AI (R6): primero responde un bot con los datos del propio empleado y la base de
// conocimiento de la empresa; si no puede resolver (o el empleado lo pide), pasa a un agente de RRHH.
import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, filtroAlcance, puede, requiereModulo, requierePermiso, requiereSesion, type Usuario, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { cuerpo, error, texto } from '../lib/http.js';
import { ErrorIA, preguntarIA } from '../lib/ia.js';
import { calcularSaldos } from '../lib/saldos.js';
import { ahoraLocal } from './comun.js';
import { leerJson, mensajeErrorIA } from './ia.js';

export const chat = new Hono<Vars>();
chat.use('*', requiereSesion, requiereModulo('asistente'));

interface Conversacion { id: string; empleado_id: string; estado: 'bot' | 'escalada' | 'atendida' | 'cerrada'; agente_id: string | null; asunto: string | null }

const MAX_CONOCIMIENTO = 25_000;

const SISTEMA = `Eres "Rost-AI", el asistente virtual de Recursos Humanos de {EMPRESA} en la plataforma Rost-AI.
Atiendes a un empleado. Responde en español, con calidez y brevedad (máximo 6 líneas salvo que pidan detalle).

Usa SOLO la información de <empleado>, <procesos>, <feriados> y <politicas>. Nunca inventes políticas, montos, fechas ni plazos.
- Saldos, marcaciones y solicitudes: respóndelos con los datos de <empleado>.
- Para iniciar un trámite (tardanza, permiso, vacaciones, incapacidad, certificación, etc.), sugiere la acción "nueva_solicitud"
  con el código del proceso; el empleado la revisa y la envía. Tú no creas solicitudes.
- Si la respuesta no está en la información, dilo con honestidad y ofrece pasar con una persona de RRHH.
- Escala a una persona (escalar = true) cuando: el empleado lo pida; sea una queja, reclamo de pago o descuento, conflicto laboral,
  acoso, discriminación, accidente, salud mental o algo urgente o sensible; o no puedas resolver tras intentarlo.
- No pidas ni repitas contraseñas ni datos de salud. No opines sobre otros empleados.

Devuelve solo JSON:
{"respuesta": "texto para el empleado",
 "accion": null | {"tipo": "nueva_solicitud", "proceso": "codigo del proceso", "fecha": "AAAA-MM-DD o null"},
 "escalar": false,
 "asunto": "resumen de 3 a 6 palabras del tema"}`;

/** Contexto del empleado para el bot: sus datos, saldos, solicitudes y marcaciones recientes. Sin datos de salud. */
async function contextoEmpleado(tx: Tx, empresaId: string, empleadoId: string, ultimoMensaje: string) {
  const a = await ahoraLocal(tx, empresaId);
  const e = await una<Record<string, unknown>>(tx, `
    select e.nombres, e.apellidos, e.codigo, e.cargo, e.fecha_ingreso, e.estado, d.nombre as dependencia, un.nombre as unidad,
           j.nombre as jornada, to_char(j.entrada, 'HH24:MI') as hora_entrada, to_char(j.salida, 'HH24:MI') as hora_salida, j.tolerancia_min,
           jf.nombres || ' ' || jf.apellidos as jefe, emp.nombre as empresa
      from empleados e join empresas emp on emp.id = e.empresa_id left join dependencias d on d.id = e.dependencia_id
      left join unidades un on un.id = e.unidad_id left join jornadas j on j.id = e.jornada_id left join empleados jf on jf.id = e.jefe_id
     where e.id = $1`, [empleadoId]);
  const saldos = await calcularSaldos(tx, empresaId, empleadoId);
  const solicitudes = await varias(tx, `select s.numero, p.nombre as proceso, s.estado, s.resultado, s.fecha_inicio, s.fecha_fin, s.cantidad,
      s.creado::date as creada, case when s.estado = 'pendiente' then p.flujo->s.paso_actual->>'nombre' end as pendiente_de
    from solicitudes s join procesos p on p.id = s.proceso_id where s.empleado_id = $1 order by s.creado desc limit 10`, [empleadoId]);
  const marcaciones = await varias(tx, `select m.fecha, m.tipo, to_char(m.fecha_hora at time zone $2, 'HH24:MI') as hora
    from marcaciones m where m.empleado_id = $1 and m.fecha >= $3::date - 14 order by m.fecha_hora`, [empleadoId, a.zona, a.fecha]);
  const procesos = await varias(tx, `select codigo, nombre, descripcion, unidad, requiere_evidencia, flujo from procesos where activo order by orden`);
  const feriados = await varias(tx, `select fecha, nombre from feriados where fecha between $1::date and $1::date + 90 order by fecha`, [a.fecha]);
  // Políticas: todas si caben; si no, las más relacionadas con el mensaje
  const articulos = await varias<{ titulo: string; contenido: string }>(tx, 'select titulo, contenido from base_conocimiento where activo order by titulo');
  const palabras = new Set(ultimoMensaje.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\W+/).filter((w) => w.length > 3));
  const puntaje = (t: string) => { const x = t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); let n = 0; for (const w of palabras) if (x.includes(w)) n++; return n; };
  let total = 0;
  const politicas = articulos.reduce((s, x) => s + x.contenido.length, 0) <= MAX_CONOCIMIENTO ? articulos
    : [...articulos].sort((x, y) => puntaje(y.titulo + y.contenido) - puntaje(x.titulo + x.contenido)).filter((x) => (total += x.contenido.length) <= MAX_CONOCIMIENTO);
  return {
    empresa: String(e?.empresa ?? 'la empresa'),
    texto: `<hoy>${a.fecha} ${a.hora.slice(0, 5)}</hoy>
<empleado>${JSON.stringify({ ...e, saldos: { vacaciones: saldos.vacaciones, compensatorio: saldos.compensatorio, incapacidad: saldos.incapacidad }, solicitudes_recientes: solicitudes, marcaciones_14_dias: marcaciones })}</empleado>
<procesos>${JSON.stringify(procesos)}</procesos>
<feriados>${JSON.stringify(feriados)}</feriados>
<politicas>${politicas.length ? politicas.map((p) => `## ${p.titulo}\n${p.contenido}`).join('\n\n') : 'La empresa aún no cargó políticas en la base de conocimiento.'}</politicas>`,
  };
}

/** Genera y guarda la respuesta del bot. Si la IA falla, ofrece hablar con una persona. */
async function responderBot(u: Usuario, conv: Conversacion) {
  const emp = u.empresa_id!;
  const { ctx, historial } = await conEmpresa(emp, async (tx) => {
    const msgs = await varias<{ autor: string; texto: string }>(tx, 'select autor, texto from chat_mensajes where conversacion_id = $1 order by id desc limit 12', [conv.id]);
    const ultimo = msgs.find((m) => m.autor === 'empleado')?.texto ?? '';
    return { ctx: await contextoEmpleado(tx, emp, conv.empleado_id, ultimo), historial: msgs.reverse() };
  });
  let salida: { respuesta?: string; accion?: { tipo: string; proceso?: string; fecha?: string | null } | null; escalar?: boolean; asunto?: string };
  try {
    const r = await preguntarIA({
      sistema: SISTEMA.replace('{EMPRESA}', ctx.empresa),
      texto: `${ctx.texto}\n<conversacion>\n${historial.map((m) => `${m.autor === 'empleado' ? 'Empleado' : m.autor === 'bot' ? 'Rost-AI' : 'RRHH'}: ${m.texto}`).join('\n')}\n</conversacion>`,
      maxTokens: 1500, json: true,
    }, { empresaId: emp, usuarioId: u.id, tipo: 'chat' });
    try { salida = leerJson(r.texto); } catch { salida = { respuesta: r.texto.trim() }; }
  } catch (e) {
    salida = { respuesta: `${e instanceof ErrorIA ? mensajeErrorIA(e) : 'No pude responder en este momento.'} Si quieres, te comunico con una persona de RRHH.` };
  }
  const accion = salida.accion?.tipo === 'nueva_solicitud' && salida.accion.proceso ? { tipo: 'nueva_solicitud', proceso: salida.accion.proceso, fecha: salida.accion.fecha ?? null } : null;
  await conEmpresa(emp, async (tx) => {
    await tx.query("insert into chat_mensajes (empresa_id, conversacion_id, autor, texto, datos) values ($1, $2, 'bot', $3, $4)",
      [emp, conv.id, (salida.respuesta || 'No entendí tu mensaje. ¿Puedes explicarlo de otra forma?').slice(0, 4000), accion ? JSON.stringify(accion) : null]);
    if (!conv.asunto && salida.asunto) await tx.query('update chat_conversaciones set asunto = $2 where id = $1', [conv.id, String(salida.asunto).slice(0, 120)]);
    if (salida.escalar) await escalar(tx, conv.id, emp, 'El asistente transfirió la conversación a Recursos Humanos.');
    else await tx.query('update chat_conversaciones set actualizado = now() where id = $1', [conv.id]);
  });
}

async function escalar(tx: Tx, id: string, emp: string, texto: string) {
  const r = await tx.query("update chat_conversaciones set estado = 'escalada', escalada_en = now() where id = $1 and estado = 'bot'", [id]);
  if (r.rowCount) {
    await tx.query("insert into chat_mensajes (empresa_id, conversacion_id, autor, texto) values ($1, $2, 'sistema', $3)",
      [emp, id, `${texto} Una persona del equipo te responderá aquí mismo.`]);
  }
}

/** La conversación es del empleado, o el usuario puede atenderla (con alcance sobre el empleado). */
async function acceso(tx: Tx, u: Usuario, id: string): Promise<Conversacion & { soy_agente: boolean }> {
  const conv = await una<Conversacion>(tx, 'select * from chat_conversaciones where id = $1', [id]);
  if (!conv) throw error(404, 'Conversación no encontrada.');
  if (conv.empleado_id === u.empleado_id) return { ...conv, soy_agente: false };
  if (puede(u, 'chat.atender')) {
    const p: unknown[] = [conv.empleado_id];
    if (await una(tx, `select 1 from empleados e where e.id = $1 ${filtroAlcance(u, p)}`, p)) return { ...conv, soy_agente: true };
  }
  throw error(404, 'Conversación no encontrada.');
}

// ------------------------------------------------------------------ Empleado
chat.get('/mias', requierePermiso('portal'), async (c) => {
  const u = c.get('usuario');
  if (!u.empleado_id) return c.json([]);
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `select c.id, c.estado, c.asunto, c.creado, c.actualizado,
      (select texto from chat_mensajes m where m.conversacion_id = c.id order by id desc limit 1) as ultimo
    from chat_conversaciones c where c.empleado_id = $1 order by c.actualizado desc limit 50`, [u.empleado_id])));
});

chat.post('/', requierePermiso('portal'), async (c) => {
  const u = c.get('usuario');
  if (!u.empleado_id) throw error(400, 'Tu cuenta no está vinculada a un empleado.');
  const { texto: t } = await cuerpo(c, z.object({ texto: texto(2000).min(1) }));
  const conv = await conEmpresa(empresaDe(u), async (tx) => {
    const r = await una<Conversacion>(tx, 'insert into chat_conversaciones (empresa_id, empleado_id) values ($1, $2) returning *', [u.empresa_id, u.empleado_id]);
    await tx.query("insert into chat_mensajes (empresa_id, conversacion_id, autor, usuario_id, texto) values ($1, $2, 'empleado', $3, $4)", [u.empresa_id, r!.id, u.id, t]);
    return r!;
  });
  await responderBot(u, conv);
  return c.json({ id: conv.id });
});

chat.get('/:id', async (c) => {
  const u = c.get('usuario');
  const desde = Number(c.req.query('desde') || 0);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const conv = await acceso(tx, u, c.req.param('id'));
    const mensajes = await varias(tx, `select m.id, m.autor, m.texto, m.datos, m.fecha, us.nombre as usuario
      from chat_mensajes m left join usuarios us on us.id = m.usuario_id where m.conversacion_id = $1 and m.id > $2 order by m.id`, [conv.id, desde]);
    const empleado = conv.soy_agente ? await una(tx, `select e.id, e.nombres, e.apellidos, e.cedula, e.cargo, d.nombre as dependencia
      from empleados e left join dependencias d on d.id = e.dependencia_id where e.id = $1`, [conv.empleado_id]) : null;
    const agente = conv.agente_id ? await una<{ nombre: string }>(tx, 'select nombre from usuarios where id = $1', [conv.agente_id]) : null;
    return { conversacion: { id: conv.id, estado: conv.estado, asunto: conv.asunto, agente: agente?.nombre ?? null, soy_agente: conv.soy_agente }, mensajes, empleado };
  }));
});

chat.post('/:id/mensajes', async (c) => {
  const u = c.get('usuario');
  const { texto: t } = await cuerpo(c, z.object({ texto: texto(2000).min(1) }));
  const conv = await conEmpresa(empresaDe(u), async (tx) => {
    const cv = await acceso(tx, u, c.req.param('id'));
    if (cv.estado === 'cerrada') throw error(400, 'La conversación está cerrada. Inicia una nueva.');
    if (cv.soy_agente) {
      if (cv.estado === 'bot') throw error(400, 'Esta conversación la está atendiendo el asistente.');
      await tx.query("update chat_conversaciones set estado = 'atendida', agente_id = coalesce(agente_id, $2) where id = $1", [cv.id, u.id]);
      await auditar(tx, c, u, 'responder_chat', 'chat', cv.id);
    }
    await tx.query('insert into chat_mensajes (empresa_id, conversacion_id, autor, usuario_id, texto) values ($1, $2, $3, $4, $5)',
      [u.empresa_id, cv.id, cv.soy_agente ? 'agente' : 'empleado', u.id, t]);
    await tx.query('update chat_conversaciones set actualizado = now() where id = $1', [cv.id]);
    return cv;
  });
  // El bot solo responde mientras la conversación no está en manos de una persona
  if (!conv.soy_agente && conv.estado === 'bot') await responderBot(u, conv);
  return c.json({ ok: true });
});

chat.post('/:id/escalar', async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const cv = await acceso(tx, u, c.req.param('id'));
    if (cv.soy_agente) throw error(400, 'Solo el empleado puede pedir hablar con una persona.');
    await escalar(tx, cv.id, u.empresa_id!, 'Pediste hablar con una persona de Recursos Humanos.');
  });
  return c.json({ ok: true });
});

chat.post('/:id/cerrar', async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const cv = await acceso(tx, u, c.req.param('id'));
    await tx.query("update chat_conversaciones set estado = 'cerrada' where id = $1", [cv.id]);
    await tx.query("insert into chat_mensajes (empresa_id, conversacion_id, autor, texto) values ($1, $2, 'sistema', $3)",
      [u.empresa_id, cv.id, `Conversación cerrada por ${cv.soy_agente ? 'Recursos Humanos' : 'el empleado'}.`]);
  });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Atención (agentes de RRHH)
chat.get('/atencion/lista', requierePermiso('chat.atender'), async (c) => {
  const u = c.get('usuario');
  const estado = c.req.query('estado') || 'abiertas';
  const p: unknown[] = [];
  const filtro = estado === 'abiertas' ? "c.estado in ('escalada', 'atendida')" : estado === 'bot' ? "c.estado = 'bot'" : "c.estado = 'cerrada'";
  const alc = filtroAlcance(u, p);
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `
    select c.id, c.estado, c.asunto, c.escalada_en, c.actualizado, us.nombre as agente,
           e.nombres || ' ' || e.apellidos as empleado, e.cedula, d.nombre as dependencia,
           (select texto from chat_mensajes m where m.conversacion_id = c.id order by id desc limit 1) as ultimo,
           (select autor from chat_mensajes m where m.conversacion_id = c.id order by id desc limit 1) as ultimo_autor
      from chat_conversaciones c join empleados e on e.id = c.empleado_id left join dependencias d on d.id = e.dependencia_id
      left join usuarios us on us.id = c.agente_id
     where ${filtro} ${alc} order by c.estado = 'escalada' desc, c.actualizado desc limit 200`, p)));
});

chat.get('/atencion/cuenta', requierePermiso('chat.atender'), async (c) => {
  const u = c.get('usuario');
  const p: unknown[] = [];
  const alc = filtroAlcance(u, p);
  return c.json(await conEmpresa(empresaDe(u), (tx) => una(tx, `select count(*)::int as sin_atender from chat_conversaciones c
    join empleados e on e.id = c.empleado_id where c.estado = 'escalada' ${alc}`, p)));
});
