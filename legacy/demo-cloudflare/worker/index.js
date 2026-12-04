// Rost-AI API - Cloudflare Worker + D1
// La hora de cada marcación la pone SIEMPRE el servidor (nunca el teléfono).
//
// Reconocimiento facial (v2):
//  - Solo se comparan rostros DE FRENTE. Las muestras de perfil del modelo se parecen mucho entre
//    personas distintas, así que se usan solo para la prueba de vida (continuidad), nunca para identificar.
//  - Similitud coseno contra la plantilla del empleado (promedio de sus muestras frontales).
//  - El rostro se valida al INICIO y al FINAL de la secuencia: ambos deben coincidir.
//  - Verificación 1:N: si el rostro se parece igual o más a OTRO empleado, se rechaza.
//  - En el registro, se rechaza un rostro que ya pertenece a otro empleado activo.

const PASOS_POSIBLES = ['izquierda', 'derecha', 'arriba', 'abajo'];
const RETO_TTL_MS = 2 * 60 * 1000;
const MIN_MUESTRAS_REGISTRO = 4;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    try {
      return await router(request, env, url);
    } catch (err) {
      console.error(err);
      return json({ error: 'Error interno del servidor' }, 500);
    }
  },
};

async function router(req, env, url) {
  const p = url.pathname;
  const m = req.method;

  if (p === '/api/health') return json({ ok: true, app: 'Rost-AI' });
  if (p === '/api/reto' && m === 'POST') return crearReto(req, env);
  if (p === '/api/marcar' && m === 'POST') return marcar(req, env);

  if (p.startsWith('/api/admin/')) {
    if (!env.ADMIN_PIN || req.headers.get('X-Admin-Pin') !== env.ADMIN_PIN) return json({ error: 'PIN inválido' }, 401);
    if (p === '/api/admin/login') return json({ ok: true });
    if (p === '/api/admin/empleados' && m === 'GET') return listarEmpleados(env);
    if (p === '/api/admin/empleados' && m === 'POST') return crearEmpleado(req, env);
    const porId = p.match(/^\/api\/admin\/empleados\/(\d+)$/);
    if (porId && m === 'PUT') return editarEmpleado(req, env, Number(porId[1]));
    if (porId && m === 'DELETE') return desactivarEmpleado(env, Number(porId[1]));
    if (p === '/api/admin/marcaciones' && m === 'GET') return listarMarcaciones(env, url);
    const foto = p.match(/^\/api\/admin\/marcaciones\/(\d+)\/foto$/);
    if (foto && m === 'GET') return verFoto(env, Number(foto[1]));
    if (p === '/api/admin/intentos' && m === 'GET') return listarIntentos(env);
  }
  return json({ error: 'Ruta no encontrada' }, 404);
}

function umbrales(env) {
  return {
    coincidencia: num(env.MATCH_THRESHOLD, 0.72),   // coseno mínimo rostro vs. plantilla del empleado
    margen: num(env.MATCH_MARGIN, 0.06),            // ventaja mínima sobre el parecido con cualquier otro empleado
    continuidad: num(env.CONTINUITY_MIN, 0.5),      // coseno mínimo de cada posición vs. el rostro frontal de la sesión
    mismaSesion: num(env.SESSION_MIN, 0.8),          // coseno mínimo entre el frente inicial y el final
    antispoof: num(env.ANTISPOOF_MIN, 0.4),
    vivo: num(env.LIVENESS_MIN, 0.4),
  };
}

// ---------- Marcación ----------

async function crearReto(req, env) {
  const { cedula } = await req.json();
  const emp = await env.DB.prepare('SELECT id, nombre FROM empleados WHERE cedula = ? AND activo = 1')
    .bind(String(cedula || '').trim()).first();
  if (!emp) return json({ error: 'Cédula no registrada. Consulta con Recursos Humanos.' }, 404);

  const pasos = barajar([...PASOS_POSIBLES]).slice(0, 3);
  const nonce = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM retos WHERE expira < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO retos (nonce, empleado_id, pasos, expira) VALUES (?, ?, ?, ?)')
      .bind(nonce, emp.id, JSON.stringify(pasos), Date.now() + RETO_TTL_MS),
  ]);
  const siguiente = await siguienteTipo(env, emp.id);
  return json({ nonce, pasos, nombre: emp.nombre.split(' ')[0], siguiente });
}

async function marcar(req, env) {
  const body = await req.json();
  const { nonce, frontal, frontalFinal, pasos = [], real, vivo, lat, lng, foto } = body;
  const agente = (req.headers.get('User-Agent') || '').slice(0, 200);

  const reto = await env.DB.prepare('SELECT * FROM retos WHERE nonce = ?').bind(String(nonce || '')).first();
  if (!reto) return json({ error: 'Sesión de marcación no válida. Intenta de nuevo.' }, 400);
  // El reto se consume aunque falle: no se puede reutilizar
  await env.DB.prepare('UPDATE retos SET usado = 1 WHERE nonce = ?').bind(reto.nonce).run();
  if (reto.usado) return json({ error: 'Esta sesión ya fue usada. Intenta de nuevo.' }, 400);
  if (reto.expira < Date.now()) return json({ error: 'Se agotó el tiempo. Intenta de nuevo.' }, 400);

  const emp = await env.DB.prepare('SELECT * FROM empleados WHERE id = ? AND activo = 1').bind(reto.empleado_id).first();
  if (!emp) return json({ error: 'Empleado no activo. Consulta con Recursos Humanos.' }, 400);
  const fallo = async (motivo, sim = null, detalle = null) => {
    await env.DB.prepare('INSERT INTO intentos_fallidos (empleado_id, cedula, motivo, fecha_hora, similitud, agente, detalle) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(emp.id, emp.cedula, motivo, horaPanama().fechaHora, sim, agente, detalle).run();
    return json({ error: motivo }, 401);
  };

  const jpeg = decodificarFoto(foto);
  if (!jpeg) return fallo('No se pudo tomar la foto de la marcación. Intenta de nuevo.');

  const pasosEsperados = JSON.parse(reto.pasos);
  if (!esVector(frontal) || !esVector(frontalFinal) || !Array.isArray(pasos)
      || pasos.length !== pasosEsperados.length || !pasos.every(esVector)) {
    return fallo('No se completaron todas las posiciones.');
  }

  const u = umbrales(env);
  const plantilla = plantillaDe(emp);
  if (!plantilla) return fallo('Tu rostro no está registrado. Consulta con Recursos Humanos.');

  // 1) El rostro de frente, al inicio y al final, debe coincidir con el registrado
  const simInicio = coseno(frontal, plantilla);
  const simFinal = coseno(frontalFinal, plantilla);
  const sim = Math.min(simInicio, simFinal);
  if (sim < u.coincidencia) {
    return fallo('El rostro no coincide con el registrado.', sim, `inicio ${r2(simInicio)} · final ${r2(simFinal)} · mínimo ${u.coincidencia}`);
  }

  // 2) Misma persona durante toda la secuencia
  const simSesion = coseno(frontal, frontalFinal);
  const simPasos = pasos.map((v) => coseno(frontal, v));
  if (simSesion < u.mismaSesion || Math.min(...simPasos) < u.continuidad) {
    return fallo('Se detectó un cambio de rostro durante la validación.', sim,
      `frente inicio/final ${r2(simSesion)} · posiciones ${simPasos.map(r2).join(', ')}`);
  }

  // 3) 1:N — no debe parecerse igual o más a otro empleado
  const sonda = normalizar(promedio([normalizar(frontal), normalizar(frontalFinal)]));
  const simPropia = coseno(sonda, plantilla);
  const rival = await masParecido(env, sonda, emp.id);
  if (rival && rival.sim >= simPropia - u.margen) {
    return fallo('El rostro no coincide con el registrado.', sim,
      `se parece más a ${rival.nombre} (${rival.cedula}): ${r2(rival.sim)} vs ${r2(simPropia)}`);
  }

  // 4) Anti-foto y prueba de vida (calculados en el dispositivo)
  if (num(real, 0) < u.antispoof) return fallo('Parece una foto o pantalla. Usa tu rostro real.', sim);
  if (num(vivo, 0) < u.vivo) return fallo('No se pudo confirmar que eres una persona presente.', sim);

  // 5) Geocerca opcional
  if (env.SEDE_LAT && env.SEDE_LNG) {
    if (typeof lat !== 'number' || typeof lng !== 'number') return fallo('Activa la ubicación para marcar.', sim);
    const d = distanciaM(lat, lng, Number(env.SEDE_LAT), Number(env.SEDE_LNG));
    if (d > num(env.SEDE_RADIO_M, 300)) return fallo(`Estás fuera de la sede (${Math.round(d)} m).`, sim);
  }

  const tipo = await siguienteTipo(env, emp.id);
  const { fechaHora, fecha } = horaPanama();
  // La foto se guarda primero: no existe marcación sin su foto
  const claveFoto = `marcaciones/${fecha}/${emp.id}-${crypto.randomUUID()}.jpg`;
  await env.FOTOS.put(claveFoto, jpeg, { httpMetadata: { contentType: 'image/jpeg' } });
  await env.DB.prepare(`INSERT INTO marcaciones (empleado_id, tipo, fecha_hora, fecha, similitud, real, vivo, lat, lng, agente, foto)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(emp.id, tipo, fechaHora, fecha, sim, num(real, null), num(vivo, null),
      typeof lat === 'number' ? lat : null, typeof lng === 'number' ? lng : null, agente, claveFoto).run();

  return json({ ok: true, tipo, fechaHora, nombre: emp.nombre, similitud: r2(sim) });
}

async function siguienteTipo(env, empleadoId) {
  const ultima = await env.DB.prepare('SELECT tipo FROM marcaciones WHERE empleado_id = ? AND fecha = ? ORDER BY id DESC LIMIT 1')
    .bind(empleadoId, horaPanama().fecha).first();
  return ultima?.tipo === 'entrada' ? 'salida' : 'entrada';
}

/** Empleado activo (distinto de `excluirId`) cuyo rostro se parece más a `vector`. */
async function masParecido(env, vector, excluirId = null) {
  const { results } = await env.DB.prepare(
    "SELECT id, cedula, nombre, embeddings, plantilla, rostro_v FROM empleados WHERE activo = 1 AND embeddings <> '[]'"
  ).all();
  let mejor = null;
  for (const e of results) {
    if (e.id === excluirId) continue;
    const p = plantillaDe(e);
    if (!p) continue;
    const s = coseno(vector, p);
    if (!mejor || s > mejor.sim) mejor = { id: e.id, cedula: e.cedula, nombre: e.nombre, sim: s };
  }
  return mejor;
}

/** Plantilla facial del empleado. Registros antiguos (v1): solo su primera muestra, que es la frontal. */
function plantillaDe(emp) {
  if (emp.plantilla) { const p = JSON.parse(emp.plantilla); if (esVector(p)) return p; }
  const muestras = JSON.parse(emp.embeddings || '[]');
  if (!Array.isArray(muestras) || !muestras.length) return null;
  const frontales = emp.rostro_v === 2 ? muestras : [muestras[0]];
  return frontales.every(esVector) ? normalizar(promedio(frontales.map(normalizar))) : null;
}

// ---------- Administración (RRHH) ----------

async function listarEmpleados(env) {
  const { results } = await env.DB.prepare(
    `SELECT id, cedula, nombre, departamento, activo, creado, actualizado, rostro_v,
       json_array_length(embeddings) AS muestras FROM empleados ORDER BY nombre`
  ).all();
  return json(results);
}

/** Valida y prepara las muestras faciales; devuelve { muestras, plantilla } o { error }. */
async function prepararRostro(env, embeddings, excluirId) {
  if (!Array.isArray(embeddings) || embeddings.length < MIN_MUESTRAS_REGISTRO || !embeddings.every(esVector)) {
    return { error: 'La captura facial está incompleta. Repítela.' };
  }
  const plantilla = normalizar(promedio(embeddings.map(normalizar)));
  const peor = Math.min(...embeddings.map((v) => coseno(v, plantilla)));
  if (peor < num(env.SESSION_MIN, 0.8)) {
    return { error: 'Las muestras no son consistentes (¿se movió o cambió de persona?). Repite la captura con buena luz.' };
  }
  const rival = await masParecido(env, plantilla, excluirId);
  if (rival && rival.sim >= umbrales(env).coincidencia) {
    return { error: `Este rostro ya está registrado como ${rival.nombre} (${rival.cedula}).` };
  }
  return { muestras: embeddings, plantilla };
}

function limpiarDatos({ cedula, nombre, departamento }) {
  return {
    cedula: String(cedula || '').trim(),
    nombre: String(nombre || '').trim(),
    departamento: String(departamento || '').trim() || null,
  };
}

async function crearEmpleado(req, env) {
  const body = await req.json();
  const d = limpiarDatos(body);
  if (!d.cedula || !d.nombre) return json({ error: 'Cédula y nombre son obligatorios' }, 400);

  const existe = await env.DB.prepare('SELECT id, nombre, activo FROM empleados WHERE cedula = ?').bind(d.cedula).first();
  if (existe) {
    return json({ error: existe.activo
      ? `La cédula ${d.cedula} ya pertenece a ${existe.nombre}. Usa "Editar" en la lista de empleados.`
      : `La cédula ${d.cedula} pertenece a ${existe.nombre} (inactivo). Usa "Editar" para reactivarlo.` }, 409);
  }

  const rostro = await prepararRostro(env, body.embeddings, null);
  if (rostro.error) return json({ error: rostro.error }, 400);

  await env.DB.prepare(`INSERT INTO empleados (cedula, nombre, departamento, embeddings, plantilla, rostro_v, actualizado)
    VALUES (?, ?, ?, ?, ?, 2, ?)`)
    .bind(d.cedula, d.nombre, d.departamento, JSON.stringify(rostro.muestras), JSON.stringify(rostro.plantilla), horaPanama().fechaHora).run();
  return json({ ok: true });
}

async function editarEmpleado(req, env, id) {
  const actual = await env.DB.prepare('SELECT * FROM empleados WHERE id = ?').bind(id).first();
  if (!actual) return json({ error: 'Empleado no encontrado' }, 404);

  const body = await req.json();
  const d = limpiarDatos(body);
  if (!d.cedula || !d.nombre) return json({ error: 'Cédula y nombre son obligatorios' }, 400);
  if (d.cedula !== actual.cedula) {
    const otro = await env.DB.prepare('SELECT nombre FROM empleados WHERE cedula = ? AND id <> ?').bind(d.cedula, id).first();
    if (otro) return json({ error: `La cédula ${d.cedula} ya pertenece a ${otro.nombre}.` }, 409);
  }

  let { embeddings, plantilla, rostro_v: rostroV } = actual;
  if (body.embeddings !== undefined) {
    const rostro = await prepararRostro(env, body.embeddings, id);
    if (rostro.error) return json({ error: rostro.error }, 400);
    embeddings = JSON.stringify(rostro.muestras);
    plantilla = JSON.stringify(rostro.plantilla);
    rostroV = 2;
  }

  const activo = body.activo === undefined ? actual.activo : (body.activo ? 1 : 0);
  if (activo && JSON.parse(embeddings || '[]').length === 0) {
    return json({ error: 'Para reactivar al empleado primero debes recapturar su rostro.' }, 400);
  }

  await env.DB.prepare(`UPDATE empleados SET cedula = ?, nombre = ?, departamento = ?, embeddings = ?, plantilla = ?,
      rostro_v = ?, activo = ?, actualizado = ? WHERE id = ?`)
    .bind(d.cedula, d.nombre, d.departamento, embeddings, plantilla, rostroV, activo, horaPanama().fechaHora, id).run();
  return json({ ok: true });
}

async function desactivarEmpleado(env, id) {
  await env.DB.prepare("UPDATE empleados SET activo = 0, embeddings = '[]', plantilla = NULL, actualizado = ? WHERE id = ?")
    .bind(horaPanama().fechaHora, id).run();
  return json({ ok: true });
}

async function listarMarcaciones(env, url) {
  const desde = url.searchParams.get('desde') || horaPanama().fecha;
  const hasta = url.searchParams.get('hasta') || desde;
  const { results } = await env.DB.prepare(`SELECT m.id, e.cedula, e.nombre, e.departamento, m.tipo, m.fecha_hora,
      m.similitud, m.real, m.vivo, m.lat, m.lng, m.foto IS NOT NULL AS tiene_foto
    FROM marcaciones m JOIN empleados e ON e.id = m.empleado_id
    WHERE m.fecha BETWEEN ? AND ? ORDER BY m.fecha_hora DESC LIMIT 2000`).bind(desde, hasta).all();
  return json(results);
}

async function verFoto(env, id) {
  const fila = await env.DB.prepare('SELECT foto FROM marcaciones WHERE id = ?').bind(id).first();
  const obj = fila?.foto ? await env.FOTOS.get(fila.foto) : null;
  if (!obj) return json({ error: 'Foto no disponible' }, 404);
  return new Response(obj.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } });
}

async function listarIntentos(env) {
  const { results } = await env.DB.prepare(`SELECT i.*, e.nombre FROM intentos_fallidos i
    LEFT JOIN empleados e ON e.id = i.empleado_id ORDER BY i.id DESC LIMIT 200`).all();
  return json(results);
}

// ---------- Utilidades ----------

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
/** data:image/jpeg;base64,... -> bytes (máx. 400 KB, debe ser JPEG real). */
function decodificarFoto(dataUrl) {
  const pref = 'data:image/jpeg;base64,';
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(pref) || dataUrl.length > 560000) return null;
  try {
    const bin = atob(dataUrl.slice(pref.length));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return bytes.length > 1000 && bytes[0] === 0xff && bytes[1] === 0xd8 ? bytes : null;
  } catch { return null; }
}
function num(v, def) { const n = Number(v); return v === '' || v === null || v === undefined || Number.isNaN(n) ? def : n; }
function r2(x) { return Math.round(x * 100) / 100; }
function esVector(v) { return Array.isArray(v) && v.length >= 64 && v.length <= 4096 && v.every((x) => typeof x === 'number' && Number.isFinite(x)); }
function barajar(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function normalizar(v) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}
function promedio(vs) {
  const r = new Array(vs[0].length).fill(0);
  for (const v of vs) for (let i = 0; i < r.length; i++) r[i] += v[i] / vs.length;
  return r;
}
// Similitud coseno (-1..1; con este modelo, la misma persona de frente suele dar > 0.8)
function coseno(a, b) {
  if (!esVector(a) || !esVector(b) || a.length !== b.length) return 0;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
// Panamá no tiene horario de verano: UTC-5 fijo
function horaPanama() {
  const d = new Date(Date.now() - 5 * 3600 * 1000).toISOString();
  return { fechaHora: `${d.slice(0, 10)} ${d.slice(11, 19)}`, fecha: d.slice(0, 10) };
}
function distanciaM(lat1, lon1, lat2, lon2) {
  const R = 6371000, toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
