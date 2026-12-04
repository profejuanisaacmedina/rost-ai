import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ScanFace } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Human } from '@vladmandic/human';
import { brillo, cumple, foto, leer, TEXTO_PASO, type Paso } from '../lib/rostro';
import { cn } from './ui';
import SelectorCamara, { videoConCamara } from './SelectorCamara';

export interface Capturas { inicio: string[]; pasos: string[]; final: string[] }

const ICONO = { frente: ScanFace, izquierda: ArrowLeft, derecha: ArrowRight, arriba: ArrowUp, abajo: ArrowDown };
const MAX_PERDIDOS = 25;

/**
 * Secuencia guiada: frente → movimientos pedidos por el servidor → frente.
 * Toma `cuadrosFrente` fotos de frente al inicio y al final y una por movimiento.
 * Si el rostro se pierde o aparece otra persona, empieza de nuevo.
 */
function CapturaFacialInterna({ human, pasos, cuadrosFrente = 2, tiempoMax = 60, onCompleto, onError }: {
  human: Human; pasos: Paso[]; cuadrosFrente?: number; tiempoMax?: number;
  onCompleto: (c: Capturas) => void; onError: (m: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  // Al abrir la cámara, centra la secuencia en la pantalla para que se vean el visor y las indicaciones
  useEffect(() => { raiz.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, []);
  const [instr, setInstr] = useState<Paso | 'frente'>('frente');
  const [final, setFinal] = useState(false);
  const [aviso, setAviso] = useState('Iniciando cámara…');
  const [progreso, setProgreso] = useState(0);
  const [restante, setRestante] = useState(tiempoMax);

  useEffect(() => {
    let parado = false;
    let stream: MediaStream | null = null;
    const inicio = Date.now();
    const s = {
      luz: 128, cuadro: 0, fase: -1, base: null as null | { giro: number; inclinacion: number }, estables: [] as { giro: number; inclinacion: number }[],
      fotosIni: [] as string[], fotosPasos: [] as string[], fotosFin: [] as string[], sostener: 0, perdidos: 0, pausa: 0,
    };
    const reiniciar = (msg?: string) => {
      Object.assign(s, { fase: -1, base: null, estables: [], fotosIni: [], fotosPasos: [], fotosFin: [], sostener: 0, perdidos: 0 });
      setInstr('frente'); setFinal(false); setProgreso(0);
      if (msg) { setAviso(msg); s.pausa = Date.now() + 1500; }
    };
    const terminar = () => { parado = true; stream?.getTracks().forEach((t) => t.stop()); };

    async function arrancar() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: videoConCamara({ width: { ideal: 640 }, height: { ideal: 480 } }) });
      } catch (e) {
        onError((e as Error)?.name === 'NotAllowedError' ? 'Debes permitir el acceso a la cámara.' : 'No se pudo abrir la cámara. La página debe abrirse por HTTPS o en localhost.');
        return;
      }
      if (parado) { terminar(); return; }
      video.current!.srcObject = stream;
      await video.current!.play().catch(() => {});
      bucle();
    }

    async function bucle() {
      if (parado) return;
      const v = video.current;
      const seg = Math.max(0, tiempoMax - Math.floor((Date.now() - inicio) / 1000));
      setRestante(seg);
      if (seg === 0) { terminar(); onError('Se agotó el tiempo. Intenta de nuevo.'); return; }
      if (v && v.readyState >= 2 && Date.now() >= s.pausa) {
        if (s.cuadro++ % 10 === 0) s.luz = brillo(v);
        const r = await leer(human, v).catch(() => ({ estado: 'error' as const }));
        if (parado) return;
        procesar(r, v);
      }
      requestAnimationFrame(bucle);
    }

    function procesar(r: Awaited<ReturnType<typeof leer>>, v: HTMLVideoElement) {
      const empezado = s.fase >= 0;
      if (r.estado === 'varios-rostros') {
        if (empezado) return reiniciar('Se detectó otra persona. Empecemos de nuevo.');
        s.estables = [];
        return setAviso('Solo debe haber una persona frente a la cámara');
      }
      if (r.estado === 'sin-rostro') {
        s.sostener = 0; s.estables = [];
        if (empezado && ++s.perdidos > MAX_PERDIDOS) return reiniciar('Se perdió tu rostro. Empecemos de nuevo.');
        return setAviso(s.luz < 55 ? 'Busca un lugar con más luz' : 'Coloca tu rostro dentro del óvalo');
      }
      if (r.estado !== 'ok') return;
      s.perdidos = 0;
      if (s.luz < 55) return setAviso('Busca un lugar con más luz');
      if (r.tamano < 0.22) return setAviso('Acércate un poco más');
      if (r.tamano > 0.85) return setAviso('Aléjate un poco');

      // 1) Frente inicial: postura base + fotos
      if (s.fase === -1) {
        if (r.giro < 0.38 || r.giro > 0.62) { s.estables = []; s.fotosIni = []; return setAviso('Mira de frente a la cámara'); }
        s.estables.push(r);
        setAviso('Quédate quieto…');
        if (s.estables.length % 2 === 0 && s.fotosIni.length < cuadrosFrente) s.fotosIni.push(foto(v));
        if (s.estables.length >= Math.max(5, cuadrosFrente * 2)) {
          const prom = (k: 'giro' | 'inclinacion') => s.estables.reduce((a, x) => a + x[k], 0) / s.estables.length;
          s.base = { giro: prom('giro'), inclinacion: prom('inclinacion') };
          s.fase = 0;
          setInstr(pasos[0] ?? 'frente'); setAviso(''); setProgreso(1);
          if (!pasos.length) { s.fase = 0; setFinal(true); }
        }
        return;
      }

      // 2) Movimientos
      if (s.fase < pasos.length) {
        if (cumple(pasos[s.fase], s.base!, r)) {
          setAviso('¡Bien! Mantén la posición');
          if (++s.sostener >= 3) {
            s.fotosPasos.push(foto(v));
            s.sostener = 0;
            s.fase++;
            setProgreso(s.fase + 1); setAviso('');
            if (s.fase < pasos.length) setInstr(pasos[s.fase]);
            else { setInstr('frente'); setFinal(true); }
          }
        } else { s.sostener = 0; setAviso(''); }
        return;
      }

      // 3) Frente final
      if (!cumple('frente', s.base!, r)) { s.sostener = 0; return setAviso(''); }
      setAviso('Quédate quieto…');
      if (++s.sostener % 2 === 0) s.fotosFin.push(foto(v));
      if (s.fotosFin.length >= cuadrosFrente) {
        terminar();
        setProgreso(pasos.length + 2);
        onCompleto({ inicio: s.fotosIni, pasos: s.fotosPasos, final: s.fotosFin });
      }
    }

    arrancar();
    return terminar;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const Icono = ICONO[instr];
  const total = pasos.length + 2;
  return (
    <div ref={raiz} className="flex flex-col items-center gap-2 scroll-my-4">
      {/* El visor se ajusta al alto disponible: siempre quedan visibles la instrucción y el progreso */}
      <div className="relative aspect-[3/4] h-[min(52dvh,30rem)] max-w-full overflow-hidden rounded-2xl bg-slate-900">
        <video ref={video} playsInline muted autoPlay className="h-full w-full -scale-x-100 object-cover" />
        <div className="pointer-events-none absolute left-1/2 top-[47%] h-[66%] w-[62%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-[3px] border-dashed border-white/80 shadow-[0_0_0_999px_rgba(15,23,42,0.45)]" />
        <div className="absolute bottom-3 left-1/2 grid size-14 -translate-x-1/2 place-items-center rounded-full bg-blue-600 text-white shadow-lg">
          <Icono className="size-7" />
        </div>
        <div className="absolute right-3 top-3 rounded-full bg-black/60 px-2.5 py-0.5 text-sm text-white">{restante}s</div>
      </div>
      <p className="text-center text-base font-semibold text-blue-900 sm:text-lg">{final ? 'Vuelve a mirar de frente' : TEXTO_PASO[instr]}</p>
      <p className="min-h-5 text-center text-sm text-rose-600">{aviso}</p>
      <div className="flex gap-2">
        {Array.from({ length: total }, (_, i) => <span key={i} className={cn('size-3 rounded-full', i < progreso ? 'bg-blue-600' : 'bg-slate-200')} />)}
      </div>
    </div>
  );
}

/** Captura facial con selector de cámara (si el equipo tiene más de una). Cambiar de cámara reinicia la secuencia. */
export default function CapturaFacial(props: Parameters<typeof CapturaFacialInterna>[0]) {
  const [camara, setCamara] = useState(camaraGuardadaSegura());
  return (
    <div className="space-y-2">
      <SelectorCamara onCambio={setCamara} className="mx-auto max-w-sm" />
      <CapturaFacialInterna key={camara} {...props} />
    </div>
  );
}
function camaraGuardadaSegura() { try { return localStorage.getItem('rostai.camara') || ''; } catch { return ''; } }
