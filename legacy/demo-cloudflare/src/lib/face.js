// Motor facial de Rost-AI (se ejecuta en el navegador).
// Usa Human (TensorFlow.js) solo con los modelos necesarios (~10 MB, se cargan al entrar a marcar).

let humanPromise = null;

export function cargarMotor(onProgreso) {
  if (!humanPromise) {
    humanPromise = (async () => {
      onProgreso?.('Cargando motor de IA…');
      const { Human } = await import('@vladmandic/human');
      const human = new Human({
        modelBasePath: '/models/',
        backend: 'humangl',
        debug: false,
        cacheSensitivity: 0,
        filter: { enabled: true, equalization: false },
        face: {
          enabled: true,
          detector: { rotation: false, maxDetected: 2, minConfidence: 0.5, return: false },
          mesh: { enabled: true },
          iris: { enabled: false },
          attention: { enabled: false },
          emotion: { enabled: false },
          description: { enabled: true },
          antispoof: { enabled: true },
          liveness: { enabled: true },
        },
        body: { enabled: false },
        hand: { enabled: false },
        object: { enabled: false },
        segmentation: { enabled: false },
        gesture: { enabled: false },
      });
      onProgreso?.('Descargando modelos faciales…');
      await human.load();
      onProgreso?.('Preparando la cámara…');
      await human.warmup();
      return human;
    })();
    humanPromise.catch(() => { humanPromise = null; });
  }
  return humanPromise;
}

// Índices de la malla facial (MediaPipe FaceMesh, 468 puntos)
const NARIZ = 1, MEJILLA_A = 234, MEJILLA_B = 454, OJO_A = 33, OJO_B = 263, MENTON = 152;

/**
 * Analiza un cuadro de video. Devuelve métricas geométricas propias, independientes
 * del signo de los ángulos de la librería, sobre la imagen SIN espejo:
 *  - giro: 0.5 = de frente; sube cuando la persona gira a SU izquierda, baja a SU derecha
 *  - inclinacion: sube cuando mira hacia abajo, baja cuando mira hacia arriba
 */
export async function analizar(human, video) {
  const res = await human.detect(video);
  const caras = res.face || [];
  if (caras.length === 0) return { estado: 'sin-rostro' };
  if (caras.length > 1) return { estado: 'varios-rostros' };
  const f = caras[0];
  if (!f.mesh || f.mesh.length < 468) return { estado: 'sin-rostro' };

  const m = f.mesh;
  const xIzq = Math.min(m[MEJILLA_A][0], m[MEJILLA_B][0]);
  const xDer = Math.max(m[MEJILLA_A][0], m[MEJILLA_B][0]);
  const ancho = xDer - xIzq;
  const giro = (m[NARIZ][0] - xIzq) / ancho;

  const yOjos = (m[OJO_A][1] + m[OJO_B][1]) / 2;
  const inclinacion = (m[NARIZ][1] - yOjos) / (m[MENTON][1] - yOjos);

  const anchoVideo = video.videoWidth || 640;
  const tamano = f.box ? f.box[2] / anchoVideo : ancho / anchoVideo;

  return {
    estado: 'ok',
    giro,
    inclinacion,
    tamano,
    embedding: f.embedding ? Array.from(f.embedding) : null,
    real: typeof f.real === 'number' ? f.real : null,
    vivo: typeof f.live === 'number' ? f.live : null,
  };
}

// Brillo promedio (0-255) para avisar si falta luz
const lienzo = typeof document !== 'undefined' ? document.createElement('canvas') : null;
export function brillo(video) {
  if (!lienzo || !video.videoWidth) return 128;
  lienzo.width = 32; lienzo.height = 24;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, 32, 24);
  const d = ctx.getImageData(0, 0, 32, 24).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return s / (d.length / 4);
}

/** ¿La métrica actual cumple el paso pedido, respecto a la base frontal? */
export function cumplePaso(paso, base, actual, factor = 1) {
  const dGiro = actual.giro - base.giro;
  const dIncl = actual.inclinacion - base.inclinacion;
  const UG = 0.13 * factor, UI = 0.08 * factor;
  switch (paso) {
    case 'izquierda': return dGiro > UG;
    case 'derecha': return dGiro < -UG;
    case 'arriba': return dIncl < -UI;
    case 'abajo': return dIncl > UI;
    case 'frente': return Math.abs(dGiro) < 0.07 && Math.abs(dIncl) < 0.06;
    default: return false;
  }
}

export const TEXTO_PASO = {
  frente: 'Mira de frente a la cámara',
  izquierda: 'Gira la cabeza a tu IZQUIERDA',
  derecha: 'Gira la cabeza a tu DERECHA',
  arriba: 'Mira hacia ARRIBA',
  abajo: 'Mira hacia ABAJO',
};
export const FLECHA_PASO = { frente: '◉', izquierda: '⬅', derecha: '➡', arriba: '⬆', abajo: '⬇' };

// ---- Vectores faciales ----
export function normalizar(v) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}
/** Promedio normalizado de varios vectores (más estable que un solo cuadro). */
export function promedioNormalizado(vs) {
  const r = new Array(vs[0].length).fill(0);
  for (const v of vs.map(normalizar)) for (let i = 0; i < r.length; i++) r[i] += v[i];
  return normalizar(r);
}
export function coseno(a, b) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
