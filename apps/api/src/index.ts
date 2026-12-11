// Rost-AI · API
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import { existsSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { join, relative } from 'node:path';
import { ZodError } from 'zod';
import { config } from './lib/config.js';
import { comoSistema, pool } from './lib/db.js';
import { destinoAlmacen } from './lib/almacen.js';
import { auth } from './rutas/auth.js';
import { olvidarSesiones } from './lib/auth.js';
import { cuenta } from './rutas/cuenta.js';
import { catalogos } from './rutas/catalogos.js';
import { estructura } from './rutas/estructura.js';
import { cargaEmpleados } from './rutas/cargaEmpleados.js';
import { cargaEstructura } from './rutas/cargaEstructura.js';
import { empleados } from './rutas/empleados.js';
import { portal } from './rutas/portal.js';
import { marcaciones } from './rutas/marcaciones.js';
import { usuarios } from './rutas/usuarios.js';
import { plataforma } from './rutas/plataforma.js';
import { panel } from './rutas/panel.js';
import { expediente } from './rutas/expediente.js';
import { solicitudes } from './rutas/solicitudes.js';
import { resoluciones } from './rutas/resoluciones.js';
import { ia } from './rutas/ia.js';
import { chat } from './rutas/chat.js';
import { empresa } from './rutas/empresa.js';
import { kiosco } from './rutas/kiosco.js';
import { asistencia } from './rutas/asistencia.js';
import { misPagos, planilla } from './rutas/planilla.js';
import { planillaPagos } from './rutas/planilla_pagos.js';
import { contraloria } from './rutas/contraloria.js';
import { desempeno, misEvaluaciones } from './rutas/desempeno.js';
import { documentos } from './rutas/documentos.js';
import { notificaciones } from './rutas/notificaciones.js';
import { carnet, publico } from './rutas/carnet.js';
import { salidaAutomaticaVisitas, visitas } from './rutas/visitas.js';

const app = new Hono();

// Producción: la API solo responde a lo que llega por el Worker de Cloudflare (lleva PROXY_SECRETO).
// Así nadie entra directo a rost-api.fly.dev ni falsifica la IP o el host.
if (config.proxySecreto) {
  const esperado = Buffer.from(config.proxySecreto);
  app.use('*', async (c, next) => {
    if (c.req.path === '/api/salud') return next(); // chequeo de salud de Fly
    const dado = Buffer.from(c.req.header('x-rostai-proxy') || '');
    if (dado.length !== esperado.length || !timingSafeEqual(dado, esperado)) return c.json({ error: 'Acceso no permitido.' }, 403);
    await next();
  });
}
app.use('*', secureHeaders({ crossOriginResourcePolicy: 'same-origin' }));
// Toda petición que modifica datos vacía la memoria de sesiones verificadas (ver lib/auth.ts)
app.use('/api/*', async (c, next) => { await next(); if (c.req.method !== 'GET' && c.req.method !== 'HEAD') olvidarSesiones(); });
// El fondo del kiosco (video) se sube como archivo y admite hasta 32 MB; lo demás, 16 MB
const RUTA_FONDO = '/api/kiosco/dispositivos/fondo';
app.use('/api/*', async (c, next) => bodyLimit({
  maxSize: (c.req.path === RUTA_FONDO ? 32 : 16) * 1024 * 1024,
  onError: (x) => x.json({ error: 'La solicitud es demasiado grande.' }, 413),
})(c, next));

// Protección CSRF: las solicitudes que modifican datos deben venir del mismo origen y en JSON
app.use('/api/*', async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origen = c.req.header('origin');
    const host = c.req.header('x-forwarded-host') || c.req.header('host');
    if (origen && host && new URL(origen).host !== host) return c.json({ error: 'Origen no permitido.' }, 403);
    const tipo = c.req.header('content-type') || '';
    const archivo = c.req.path === RUTA_FONDO && c.req.method === 'POST' && /^(video|image)\//.test(tipo) && !!origen;
    if (!tipo.includes('application/json') && !archivo) return c.json({ error: 'Se esperaba JSON.' }, 415);
  }
  await next();
});

app.get('/api/salud', async (c) => {
  await comoSistema((tx) => tx.query('select 1'));
  return c.json({ ok: true, app: 'Rost-AI' });
});
app.route('/api/auth', auth);
app.route('/api/cuenta', cuenta);
app.route('/api/catalogos', catalogos);
app.route('/api/estructura', estructura);
app.route('/api/carga-empleados', cargaEmpleados);
app.route('/api/carga-estructura', cargaEstructura);
app.route('/api/empleados', empleados);
app.route('/api/portal', portal);
app.route('/api/marcaciones', marcaciones);
app.route('/api/usuarios', usuarios);
app.route('/api/plataforma', plataforma);
app.route('/api/panel', panel);
app.route('/api/expediente', expediente);
app.route('/api/solicitudes', solicitudes);
app.route('/api/resoluciones', resoluciones);
app.route('/api/ia', ia);
app.route('/api/chat', chat);
app.route('/api/empresa', empresa);
app.route('/api/kiosco', kiosco);
app.route('/api/asistencia', asistencia);
app.route('/api/desempeno', desempeno);
app.route('/api/mis-evaluaciones', misEvaluaciones);
app.route('/api/planilla', planillaPagos);
app.route('/api/planilla', contraloria);
app.route('/api/planilla', planilla);
app.route('/api/mis-pagos', misPagos);
app.route('/api/documentos', documentos);
app.route('/api/notificaciones', notificaciones);
app.route('/api/carnet', carnet);
app.route('/api/publico', publico);
app.route('/api/visitas', visitas);
app.all('/api/*', (c) => c.json({ error: 'Ruta no encontrada' }, 404));

// En producción la API también sirve la interfaz compilada (apps/web/dist)
const web = join(config.raiz, 'apps', 'web', 'dist');
if (existsSync(web)) {
  const root = relative(process.cwd(), web);
  app.use('/*', serveStatic({ root }));
  app.get('*', serveStatic({ root, path: 'index.html' }));
}

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  if (err instanceof ZodError) return c.json({ error: err.issues[0]?.message ?? 'Datos inválidos' }, 400);
  console.error(err);
  return c.json({ error: 'Error interno del servidor' }, 500);
});

// Salida automática de las visitas que quedaron abiertas (revisa cada 5 minutos la hora de corte de cada empresa)
const revisarVisitas = () => salidaAutomaticaVisitas()
  .then((n) => { if (n) console.log(`Visitas: salida automática de ${n} visita(s).`); })
  .catch((e) => console.error('Salida automática de visitas:', e.message));
setInterval(revisarVisitas, 5 * 60 * 1000).unref();
setTimeout(revisarVisitas, 15_000).unref();

// Limpieza periódica de sesiones y retos vencidos
setInterval(() => {
  comoSistema(async (tx) => {
    await tx.query('delete from sesiones where expira < now()');
    await tx.query("delete from retos where expira < now() - interval '1 day'");
    await tx.query("delete from codigos_acceso where expira < now() - interval '1 day'");
    await tx.query('delete from equipos_confiables where expira < now()');
  }).catch((e) => console.error('Limpieza:', e.message));
}, 60 * 60 * 1000).unref();

const server = serve({ fetch: app.fetch, port: config.puerto, hostname: config.host }, (i) => {
  console.log(`API de Rost-AI en http://${config.host === '127.0.0.1' ? 'localhost' : config.host}:${i.port} · archivos en ${destinoAlmacen}`);
});

process.on('unhandledRejection', (e) => console.error('Error no controlado:', e));
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `El puerto ${config.puerto} ya está en uso: cierra la otra ventana de la API.` : e.message);
  process.exit(1);
});

const cerrar = () => server.close(() => pool.end().then(() => process.exit(0)));
process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
