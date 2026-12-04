// Guía facial en el navegador (Human / TensorFlow.js). Solo detecta el rostro y su postura
// para indicar a la persona qué hacer y en qué momento tomar cada foto.
// La IDENTIDAD y los movimientos se verifican en el servidor con esas fotos.
import type { Human } from '@vladmandic/human';

let motor: Promise<Human> | null = null;

export function cargarMotor(onProgreso?: (m: string) => void): Promise<Human> {
  if (!motor) {
    motor = (async () => {
      onProgreso?.('Cargando guía facial…');
      const { Human } = await import('@vladmandic/human');
      const human = new Human({
        modelBasePath: '/models/',
        backend: 'humangl',
        debug: false,
        cacheSensitivity: 0,
        filter: { enabled: true, equalization: false },
        face: {
          enabled: true,
          detector: { rotation: false, maxDetected: 3, minConfidence: 0.5, return: false },
          mesh: { enabled: true },
          iris: { enabled: false }, attention: { enabled: false }, emotion: { enabled: false },
          description: { enabled: false }, antispoof: { enabled: false }, liveness: { enabled: false },
        },
        body: { enabled: false }, hand: { enabled: false }, object: { enabled: false },
        segmentation: { enabled: false }, gesture: { enabled: false },
      });
      await human.load();
      onProgreso?.('Preparando la cámara…');
      await human.warmup();
      return human;
    })();
    motor.catch(() => { motor = null; });
  }
  return motor;
}

const NARIZ = 1, MEJILLA_A = 234, MEJILLA_B = 454, OJO_A = 33, OJO_B = 263, MENTON = 152;

export type Lectura =
  | { estado: 'sin-rostro' | 'varios-rostros' | 'error' }
  | { estado: 'ok'; giro: number; inclinacion: number; tamano: number };

/** giro: 0.5 = de frente, sube al girar a SU izquierda (imagen sin espejo). inclinacion: sube al mirar abajo. */
export async function leer(human: Human, video: HTMLVideoElement): Promise<Lectura> {
  const res = await human.detect(video);
  const caras = (res.face || []).filter((f) => (f.boxScore ?? f.score ?? 1) > 0.5);
  if (caras.length === 0) return { estado: 'sin-rostro' };
  // Un segundo rostro cuenta si es de tamaño comparable
  const principal = caras.reduce((a, b) => (a.box[2] > b.box[2] ? a : b));
  if (caras.some((f) => f !== principal && f.box[2] > principal.box[2] * 0.45)) return { estado: 'varios-rostros' };
  const m = principal.mesh;
  if (!m || m.length < 468) return { estado: 'sin-rostro' };
  const xIzq = Math.min(m[MEJILLA_A][0], m[MEJILLA_B][0]);
  const xDer = Math.max(m[MEJILLA_A][0], m[MEJILLA_B][0]);
  const yOjos = (m[OJO_A][1] + m[OJO_B][1]) / 2;
  return {
    estado: 'ok',
    giro: (m[NARIZ][0] - xIzq) / (xDer - xIzq),
    inclinacion: (m[NARIZ][1] - yOjos) / (m[MENTON][1] - yOjos),
    tamano: principal.box[2] / (video.videoWidth || 640),
  };
}

export type Paso = 'izquierda' | 'derecha' | 'arriba' | 'abajo';

export function cumple(paso: Paso | 'frente', base: { giro: number; inclinacion: number }, a: { giro: number; inclinacion: number }) {
  const dG = a.giro - base.giro, dI = a.inclinacion - base.inclinacion;
  switch (paso) {
    case 'izquierda': return dG > 0.16;
    case 'derecha': return dG < -0.16;
    case 'arriba': return dI < -0.12;
    case 'abajo': return dI > 0.12;
    case 'frente': return Math.abs(dG) < 0.07 && Math.abs(dI) < 0.06;
  }
}

const lienzo = typeof document !== 'undefined' ? document.createElement('canvas') : null;

/** Brillo promedio 0-255 (para avisar si falta luz). */
export function brillo(video: HTMLVideoElement) {
  if (!lienzo || !video.videoWidth) return 128;
  lienzo.width = 32; lienzo.height = 24;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(video, 0, 0, 32, 24);
  const d = ctx.getImageData(0, 0, 32, 24).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return s / (d.length / 4);
}

/** Foto JPEG del cuadro actual (máx. 640 px de ancho), sin espejo. */
export function foto(video: HTMLVideoElement): string {
  const ancho = Math.min(640, video.videoWidth);
  const c = document.createElement('canvas');
  c.width = ancho; c.height = Math.round(video.videoHeight * (ancho / video.videoWidth));
  c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

export const TEXTO_PASO: Record<Paso | 'frente', string> = {
  frente: 'Mira de frente a la cámara',
  izquierda: 'Gira la cabeza a tu IZQUIERDA',
  derecha: 'Gira la cabeza a tu DERECHA',
  arriba: 'Levanta la cara hacia ARRIBA',
  abajo: 'Baja la cara hacia ABAJO',
};
