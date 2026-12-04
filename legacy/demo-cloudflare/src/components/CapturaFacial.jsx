import { useEffect, useRef, useState } from 'react';
import { analizar, brillo, cumplePaso, coseno, promedioNormalizado, TEXTO_PASO, FLECHA_PASO } from '../lib/face';

const CUADROS_FRENTE = 5;      // cuadros de frente que se promedian al inicio y al final
const CONSISTENCIA = 0.75;     // coseno mínimo de cada cuadro de frente vs. los anteriores
const MAX_PERDIDOS = 25;       // cuadros seguidos sin rostro antes de reiniciar la secuencia

/**
 * Cámara + secuencia de validación facial:
 *   1) De frente (se promedian varios cuadros)  2) Cada movimiento de `pasos`  3) De frente otra vez.
 * Si el rostro desaparece o aparece otra persona a mitad de la secuencia, se reinicia desde el principio.
 * Devuelve { frontal, frontalFinal, muestrasFrontales, pasos: [vector por movimiento], real, vivo, foto }.
 */
/** Foto JPEG pequeña (máx. 480 px de ancho) del cuadro actual, como data URL. */
function fotoJpeg(video) {
  if (!video?.videoWidth) return null;
  const ancho = Math.min(480, video.videoWidth);
  const c = document.createElement('canvas');
  c.width = ancho; c.height = Math.round(video.videoHeight * (ancho / video.videoWidth));
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}

export default function CapturaFacial({ human, pasos, factor = 1, tiempoMax = 60, onCompleto, onError }) {
  const videoRef = useRef(null);
  const [instruccion, setInstruccion] = useState('frente');
  const [final, setFinal] = useState(false);
  const [aviso, setAviso] = useState('Iniciando cámara…');
  const [progreso, setProgreso] = useState(0);
  const [restante, setRestante] = useState(tiempoMax);

  useEffect(() => {
    let detenido = false;
    let stream = null;
    const inicio = Date.now();
    const s = { luz: 128, cuadro: 0 };
    const reiniciar = (msg) => {
      Object.assign(s, { fase: -1, base: null, frente: [], frontal: null, inicial: [], sostener: 0, capturas: [], reales: [], vivos: [], perdidos: 0 });
      setInstruccion('frente'); setFinal(false); setProgreso(0);
      if (msg) { setAviso(msg); s.pausa = Date.now() + 1500; } // deja leer el aviso antes de seguir
    };
    reiniciar();

    const terminar = () => { detenido = true; stream?.getTracks().forEach((t) => t.stop()); };

    async function iniciar() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        });
      } catch (e) {
        onError?.(e?.name === 'NotAllowedError'
          ? 'Debes permitir el acceso a la cámara.'
          : 'No se pudo abrir la cámara. Verifica que la página esté en HTTPS.');
        return;
      }
      if (detenido) { terminar(); return; }
      const v = videoRef.current;
      v.srcObject = stream;
      await v.play().catch(() => {});
      bucle();
    }

    async function bucle() {
      if (detenido) return;
      const v = videoRef.current;
      const seg = Math.max(0, tiempoMax - Math.floor((Date.now() - inicio) / 1000));
      setRestante(seg);
      if (seg === 0) { terminar(); onError?.('Se agotó el tiempo. Intenta de nuevo.'); return; }

      if (v && v.readyState >= 2) {
        if (s.cuadro++ % 10 === 0) s.luz = brillo(v);
        const r = await analizar(human, v).catch(() => ({ estado: 'error' }));
        if (detenido) return;
        procesar(r);
      }
      requestAnimationFrame(bucle);
    }

    /** Junta cuadros de frente estables y consistentes. Devuelve los cuadros cuando hay suficientes. */
    function juntarFrente(r) {
      if (s.frente.length && coseno(r.embedding, promedioNormalizado(s.frente.map((x) => x.embedding))) < CONSISTENCIA) {
        s.frente = [];
        setAviso('Quédate quieto…');
        return null;
      }
      s.frente.push(r);
      setAviso('Quédate quieto…');
      if (s.frente.length < CUADROS_FRENTE) return null;
      const cuadros = s.frente;
      s.frente = [];
      return cuadros;
    }

    function procesar(r) {
      if (s.pausa && Date.now() < s.pausa) return;
      const empezado = s.fase >= 0;
      if (r.estado === 'varios-rostros') {
        if (empezado) return reiniciar('Se detectó otra persona. Empecemos de nuevo.');
        s.frente = [];
        return setAviso('Solo debe haber una persona frente a la cámara');
      }
      if (r.estado === 'sin-rostro') {
        s.sostener = 0; s.frente = [];
        if (empezado && ++s.perdidos > MAX_PERDIDOS) return reiniciar('Se perdió tu rostro. Empecemos de nuevo.');
        return setAviso(s.luz < 55 ? 'Busca un lugar con más luz' : 'Coloca tu rostro dentro del óvalo');
      }
      if (r.estado !== 'ok') return;
      s.perdidos = 0;
      if (s.luz < 55) return setAviso('Busca un lugar con más luz');
      if (r.tamano < 0.22) return setAviso('Acércate un poco más');
      if (r.tamano > 0.85) return setAviso('Aléjate un poco');

      if (typeof r.real === 'number') s.reales.push(r.real);
      if (typeof r.vivo === 'number') s.vivos.push(r.vivo);

      // 1) Frente inicial: define la postura base y el rostro de la sesión
      if (s.fase === -1) {
        const centrado = r.giro > 0.38 && r.giro < 0.62;
        if (!centrado || !r.embedding) { s.frente = []; return setAviso('Mira de frente a la cámara'); }
        const cuadros = juntarFrente(r);
        if (!cuadros) return;
        const prom = (k) => cuadros.reduce((a, x) => a + x[k], 0) / cuadros.length;
        s.base = { giro: prom('giro'), inclinacion: prom('inclinacion') };
        s.inicial = cuadros.map((x) => x.embedding);
        s.frontal = promedioNormalizado(s.inicial);
        s.fase = 0;
        setInstruccion(pasos[0]); setAviso(''); setProgreso(1);
        return;
      }

      // 2) Movimientos (aleatorios al marcar)
      if (s.fase < pasos.length) {
        const paso = pasos[s.fase];
        if (cumplePaso(paso, s.base, r, factor) && r.embedding) {
          s.sostener++;
          setAviso('¡Bien! Mantén la posición');
          if (s.sostener >= 3) {
            s.capturas.push(r.embedding);
            s.sostener = 0;
            s.fase++;
            setProgreso(s.fase + 1);
            setAviso('');
            if (s.fase < pasos.length) setInstruccion(pasos[s.fase]);
            else { setInstruccion('frente'); setFinal(true); }
          }
        } else {
          s.sostener = 0;
          setAviso('');
        }
        return;
      }

      // 3) Frente final: el mismo rostro debe volver a verse de frente
      if (!cumplePaso('frente', s.base, r) || !r.embedding) { s.frente = []; return setAviso(''); }
      const cuadros = juntarFrente(r);
      if (!cuadros) return;
      const fin = cuadros.map((x) => x.embedding);
      const foto = fotoJpeg(videoRef.current);
      terminar();
      setProgreso(pasos.length + 2);
      const prom = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
      onCompleto?.({
        frontal: s.frontal,
        frontalFinal: promedioNormalizado(fin),
        muestrasFrontales: [...s.inicial, ...fin].filter((_, i) => i % 2 === 0), // inicio y final, sin cuadros casi idénticos
        pasos: s.capturas,
        real: prom(s.reales),
        vivo: prom(s.vivos),
        foto,
      });
    }

    iniciar();
    return terminar;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const total = pasos.length + 2;
  return (
    <div className="captura">
      <div className="visor">
        <video ref={videoRef} playsInline muted autoPlay />
        <div className="ovalo" />
        <div className="flecha">{FLECHA_PASO[instruccion]}</div>
        <div className="tiempo">{restante}s</div>
      </div>
      <p className="instruccion">{final ? 'Vuelve a mirar de frente' : TEXTO_PASO[instruccion]}</p>
      <p className="aviso">{aviso || ' '}</p>
      <div className="puntos">
        {Array.from({ length: total }, (_, i) => <span key={i} className={i < progreso ? 'hecho' : ''} />)}
      </div>
    </div>
  );
}
