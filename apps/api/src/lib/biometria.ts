import { HTTPException } from 'hono/http-exception';
import { config } from './config.js';
import { descifrarVector } from './cifrado.js';
import { varias, type Tx } from './db.js';

// ------------------------------------------------------------------ Cliente del servicio Python
export interface Analisis {
  estado: 'ok' | 'sin_rostro' | 'varios_rostros' | 'imagen_invalida';
  giro?: number;
  inclinacion?: number;
  tamano?: number;
  nitidez?: number;
  brillo?: number;
  vector?: number[];
}

export async function analizar(imagenes: string[]): Promise<{ modelo: string; resultados: Analisis[] }> {
  let r: Response;
  try {
    r = await fetch(`${config.biometria.url}/analizar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Token': config.biometria.token },
      body: JSON.stringify({ imagenes }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new HTTPException(503, { message: 'El servicio biométrico no está disponible. Avisa a soporte.' });
  }
  if (!r.ok) throw new HTTPException(503, { message: `El servicio biométrico respondió con error (${r.status}).` });
  return r.json() as Promise<{ modelo: string; resultados: Analisis[] }>;
}

// ------------------------------------------------------------------ Vectores
export const normalizar = (v: number[]) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
};
export function promedio(vs: number[][]): number[] {
  const r = new Array(vs[0].length).fill(0);
  for (const v of vs.map(normalizar)) for (let i = 0; i < r.length; i++) r[i] += v[i];
  return normalizar(r);
}
export function coseno(a: number[], b: number[]): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
export const r2 = (x: number) => Math.round(x * 100) / 100;

// ------------------------------------------------------------------ Secuencia de validación
export type Paso = 'izquierda' | 'derecha' | 'arriba' | 'abajo';
export const PASOS: Paso[] = ['izquierda', 'derecha', 'arriba', 'abajo'];

export interface Capturas {
  inicio: string[];   // cuadros de frente al empezar
  pasos: string[];    // un cuadro por movimiento, en el orden pedido
  final: string[];    // cuadros de frente al terminar
}

export interface ResultadoSecuencia {
  ok: boolean;
  motivo?: string;                 // mensaje para la persona
  detalle?: Record<string, unknown>; // datos para RRHH
  modelo?: string;
  inicio?: number[];               // vector promedio del frente inicial
  final?: number[];                // vector promedio del frente final
  frontales?: number[][];          // todos los vectores de frente (para registrar)
}

const MENSAJE_ESTADO: Record<string, string> = {
  sin_rostro: 'No se vio tu rostro en una de las imágenes. Busca buena luz y mira a la cámara.',
  varios_rostros: 'Se detectó más de una persona. Solo debe haber una persona frente a la cámara.',
  imagen_invalida: 'Una de las imágenes no es válida. Intenta de nuevo.',
};

/**
 * Valida en el servidor la secuencia completa: un solo rostro en cada imagen, que cada
 * movimiento pedido realmente ocurrió (comparado con la postura de frente) y que la
 * persona es la misma de principio a fin. Devuelve los vectores para comparar o registrar.
 */
export async function evaluarSecuencia(cap: Capturas, pasosPedidos: Paso[]): Promise<ResultadoSecuencia> {
  const b = config.biometria;
  if (!Array.isArray(cap.inicio) || !Array.isArray(cap.pasos) || !Array.isArray(cap.final)
    || cap.inicio.length < 1 || cap.final.length < 1 || cap.pasos.length !== pasosPedidos.length
    || cap.inicio.length + cap.pasos.length + cap.final.length > 12) {
    return { ok: false, motivo: 'No se completaron todas las posiciones.' };
  }
  const { modelo, resultados } = await analizar([...cap.inicio, ...cap.pasos, ...cap.final]);
  const malo = resultados.find((r) => r.estado !== 'ok');
  if (malo) return { ok: false, motivo: MENSAJE_ESTADO[malo.estado] ?? 'No se pudo analizar tu rostro.', detalle: { estado: malo.estado } };

  const ini = resultados.slice(0, cap.inicio.length);
  const mov = resultados.slice(cap.inicio.length, cap.inicio.length + cap.pasos.length);
  const fin = resultados.slice(cap.inicio.length + cap.pasos.length);
  const prom = (xs: Analisis[], k: 'giro' | 'inclinacion') => xs.reduce((s, x) => s + (x[k] ?? 0), 0) / xs.length;
  const base = { giro: prom(ini, 'giro'), inclinacion: prom(ini, 'inclinacion') };

  // 1) Cada movimiento ocurrió de verdad (verificado aquí, no en el teléfono)
  for (let i = 0; i < pasosPedidos.length; i++) {
    const dG = (mov[i].giro ?? 0) - base.giro;
    const dI = (mov[i].inclinacion ?? 0) - base.inclinacion;
    const cumple = { izquierda: dG > b.giroMin, derecha: dG < -b.giroMin, arriba: dI < -b.inclinacionMin, abajo: dI > b.inclinacionMin }[pasosPedidos[i]];
    if (!cumple) {
      return { ok: false, motivo: 'No se confirmó uno de los movimientos de cabeza. Intenta de nuevo con movimientos claros.',
        detalle: { paso: pasosPedidos[i], giro: r2(dG), inclinacion: r2(dI) } };
    }
  }

  // 2) Misma persona de principio a fin
  const vIni = promedio(ini.map((x) => x.vector!));
  const vFin = promedio(fin.map((x) => x.vector!));
  const sesion = coseno(vIni, vFin);
  const continuidad = mov.map((x) => coseno(vIni, x.vector!));
  if (sesion < b.sesion || Math.min(...continuidad) < b.continuidad) {
    return { ok: false, motivo: 'Se detectó un cambio de rostro durante la validación.',
      detalle: { sesion: r2(sesion), continuidad: continuidad.map(r2) } };
  }
  return { ok: true, modelo, inicio: vIni, final: vFin, frontales: [...ini, ...fin].map((x) => x.vector!) };
}

/** Empleado activo con rostro registrado cuyo rostro se parece más a `vector` (opcionalmente excluyendo uno). */
export async function masParecido(tx: Tx, vector: number[], excluir: string | null = null) {
  const filas = await varias<{ empleado_id: string; plantilla: Buffer; cedula: string; nombre: string }>(tx, `
    select r.empleado_id, r.plantilla, e.cedula, e.nombres || ' ' || e.apellidos as nombre
      from rostros r join empleados e on e.id = r.empleado_id
     where e.estado <> 'inactivo' and ($1::uuid is null or r.empleado_id <> $1)`, [excluir]);
  let mejor: { empleado_id: string; cedula: string; nombre: string; sim: number } | null = null;
  for (const f of filas) {
    const s = coseno(vector, descifrarVector(f.plantilla));
    if (!mejor || s > mejor.sim) mejor = { empleado_id: f.empleado_id, cedula: f.cedula, nombre: f.nombre, sim: s };
  }
  return mejor;
}

export function pasosAleatorios(n: number): Paso[] {
  const a = [...PASOS];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

/**
 * Verifica que la secuencia pertenece a `empleadoId`: frente inicial y final contra su plantilla
 * y que no se parezca igual o más a otro empleado (1:N).
 */
export async function verificarIdentidad(tx: Tx, empleadoId: string, plantilla: number[], sec: ResultadoSecuencia) {
  const b = config.biometria;
  const simIni = coseno(sec.inicio!, plantilla);
  const simFin = coseno(sec.final!, plantilla);
  const sim = Math.min(simIni, simFin);
  if (sim < b.coincidencia) {
    return { ok: false as const, sim, motivo: 'El rostro no coincide con el registrado.',
      detalle: { inicio: r2(simIni), final: r2(simFin), minimo: b.coincidencia } };
  }
  const sonda = promedio([sec.inicio!, sec.final!]);
  const propia = coseno(sonda, plantilla);
  const rival = await masParecido(tx, sonda, empleadoId);
  if (rival && rival.sim >= propia - b.margen) {
    return { ok: false as const, sim, motivo: 'El rostro no coincide con el registrado.',
      detalle: { parecido_a: `${rival.nombre} (${rival.cedula})`, rival: r2(rival.sim), propia: r2(propia), margen: b.margen } };
  }
  return { ok: true as const, sim };
}

/**
 * Identificación 1:N (kiosco en modo "solo rostro"): busca a quién pertenece el rostro entre todos los
 * empleados activos con rostro registrado. Exige que el frente inicial y el final coincidan con la
 * plantilla y que el mejor candidato supere al segundo por el margen configurado (evita confusiones).
 */
export async function identificar(tx: Tx, sec: ResultadoSecuencia) {
  const b = config.biometria;
  const filas = await varias<{ empleado_id: string; plantilla: Buffer; nombre: string }>(tx, `
    select r.empleado_id, r.plantilla, e.nombres || ' ' || e.apellidos as nombre
      from rostros r join empleados e on e.id = r.empleado_id where e.estado = 'activo'`);
  const sonda = promedio([sec.inicio!, sec.final!]);
  const candidatos = filas.map((f) => {
    const p = descifrarVector(f.plantilla);
    return { empleado_id: f.empleado_id, nombre: f.nombre, sim: coseno(sonda, p), ini: coseno(sec.inicio!, p), fin: coseno(sec.final!, p) };
  }).sort((x, y) => y.sim - x.sim);
  const [mejor, segundo] = candidatos;
  if (!mejor || Math.min(mejor.ini, mejor.fin) < b.coincidencia) {
    return { ok: false as const, motivo: 'No se reconoció tu rostro. Verifica que tu rostro esté registrado.', detalle: { mejor: mejor ? r2(mejor.sim) : null } };
  }
  if (segundo && mejor.sim - segundo.sim < b.margen) {
    return { ok: false as const, motivo: 'No se pudo distinguir tu rostro con seguridad. Intenta de nuevo o usa tu cédula.',
      detalle: { mejor: r2(mejor.sim), segundo: r2(segundo.sim), margen: b.margen } };
  }
  return { ok: true as const, empleado_id: mejor.empleado_id, nombre: mejor.nombre, sim: Math.min(mejor.ini, mejor.fin) };
}
