import { useEffect, useRef, useState } from 'react';
import { interpretarDocumento, interpretarMrz, type DatosDocumento } from '../lib/documentos';
import { camaraGuardada } from './SelectorCamara';
import SelectorCamara from './SelectorCamara';
import { Aviso, Boton, Modal } from './ui';

export { interpretarDocumento, type DatosDocumento };

// Franja inferior del cuadro donde el OCR busca las dos líneas de la MRZ del pasaporte.
const FRANJA_MRZ = 0.5;

/**
 * Escáner de documentos a cuadro completo: una línea de escaneo recorre la imagen y, en cuanto detecta el
 * código QR o de barras (en cualquier parte del cuadro), trae los datos. No hay que encuadrar el documento.
 * Lee QR y PDF417 con zxing-wasm (rápido, y detecta los dos QR de la cédula a la vez); si el motor no carga,
 * usa zxing-js. El pasaporte (sin código) se lee por OCR de su zona de lectura mecánica (MRZ).
 *
 * `alSalida`: modo para escanear la etiqueta de una visita (QR "RV:<id>") y registrar su salida.
 */
export default function EscanerDocumento({ alLeer, alCerrar, alSalida, titulo = 'Escanear cédula, licencia o pasaporte' }:
  { alLeer: (d: DatosDocumento) => void; alCerrar: () => void; alSalida?: (visitaId: string) => void; titulo?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const [ocr, setOcr] = useState<'cargando' | 'listo' | 'sin'>('cargando');
  const [camara, setCamara] = useState(camaraGuardada());

  useEffect(() => {
    let vivo = true;
    let stream: MediaStream | null = null;
    let tCodigos: number | undefined;
    let tOcr: number | undefined;
    type Trabajador = { recognize: (c: HTMLCanvasElement) => Promise<{ data: { text: string } }>; setParameters: (p: object) => Promise<unknown>; terminate: () => Promise<unknown> };
    let trabajador: Trabajador | null = null;
    const terminar = (d: DatosDocumento) => { if (!vivo) return; vivo = false; alLeer(d); };
    // Modo salida: solo el QR de la etiqueta ("RV:<id>"). Modo documento: cédula, licencia o pasaporte;
    // se ignoran otros códigos (p. ej. el QR cifrado del Tribunal Electoral, que no trae datos legibles).
    const terminarCodigo = (texto: string) => {
      if (alSalida) {
        const m = /^RV:([0-9a-f-]{36})$/i.exec(texto.trim());
        if (m) { if (!vivo) return; vivo = false; alSalida(m[1].toLowerCase()); }
        return;
      }
      const d = interpretarDocumento(texto); if (d.tipo !== 'otro') terminar(d);
    };

    (async () => {
      // 1) Cámara
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: camara ? { exact: camara } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: camara ? undefined : 'environment' },
        });
        if (!vivo) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.current!.srcObject = stream;
        await video.current!.play().catch(() => {});
      } catch (e) {
        setError((e as Error).name === 'NotAllowedError' ? 'Permite el acceso a la cámara.' : 'No se pudo abrir la cámara para leer el documento.');
        return;
      }

      // 2) Motor rápido: zxing-wasm (WebAssembly servido localmente). Devuelve TODOS los códigos del cuadro.
      type LeerCodigos = (img: ImageData) => Promise<{ text: string }[]>;
      let leerCodigos: LeerCodigos | null = null;
      try {
        const zx = await import('zxing-wasm/reader');
        // El wasm se sirve desde la propia aplicación (sin internet). Se precarga para que la 1.ª lectura no tarde.
        await zx.prepareZXingModule({
          overrides: { locateFile: (ruta: string, prefijo: string) => (ruta.endsWith('.wasm') ? `${location.origin}/zxing/zxing_reader.wasm` : prefijo + ruta) },
          fireImmediately: true,
        });
        if (!vivo) return;
        // Solo QR (cédula/etiqueta) y PDF417 (licencia): lo necesario, para ir más rápido.
        leerCodigos = (img) => zx.readBarcodes(img, { formats: ['QRCode', 'PDF417'], tryHarder: true, tryRotate: false, tryInvert: false, maxNumberOfSymbols: 4 });
      } catch { leerCodigos = null; }

      // Respaldo: zxing-js (más lento, un código por intento) si el wasm no está disponible.
      type Zxing = { decodeFromCanvas: (c: HTMLCanvasElement) => { getText: () => string } };
      let zxingJs: Zxing | null = null;
      if (!leerCodigos) {
        try {
          const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
          if (!vivo) return;
          zxingJs = new BrowserMultiFormatReader(new Map<number, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE, BarcodeFormat.PDF_417, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39]], [DecodeHintType.TRY_HARDER, true]]) as never) as unknown as Zxing;
        } catch { zxingJs = null; }
      }

      // Bucle de lectura sobre el cuadro completo (reducido a 1280 px de ancho para ir rápido).
      const lienzo = document.createElement('canvas');
      const ctx = lienzo.getContext('2d', { willReadFrequently: true })!;
      const MAXW = 1280;
      const escanear = async () => {
        if (!vivo) return;
        const v = video.current;
        if (v && v.videoWidth) {
          const k = Math.min(1, MAXW / v.videoWidth);
          lienzo.width = Math.round(v.videoWidth * k); lienzo.height = Math.round(v.videoHeight * k);
          ctx.drawImage(v, 0, 0, lienzo.width, lienzo.height);
          if (leerCodigos) {
            try {
              const codigos = await leerCodigos(ctx.getImageData(0, 0, lienzo.width, lienzo.height));
              if (!vivo) return;
              for (const c of codigos) if (c.text) terminarCodigo(c.text);
            } catch { /* cuadro sin código */ }
          } else if (zxingJs) {
            try { const x = zxingJs.decodeFromCanvas(lienzo); if (x) terminarCodigo(x.getText()); } catch { /* sin código */ }
          }
        }
        if (vivo) tCodigos = window.setTimeout(escanear, leerCodigos ? 90 : 150);
      };
      escanear();

      // En modo salida no se lee el pasaporte: solo interesa el QR de la etiqueta.
      if (alSalida) return;

      // 3) Pasaporte (OCR de la MRZ): se prepara aparte y empieza con un retraso, para no competir con los
      //    códigos durante el primer segundo (que es cuando se lee la cédula o la licencia).
      try {
        const { createWorker } = await import('tesseract.js');
        const base = `${location.origin}/ocr`;
        const t = await createWorker('eng', 1, { workerPath: `${base}/worker.min.js`, corePath: `${base}/core`, langPath: `${base}/lang` }) as unknown as Trabajador;
        trabajador = t;
        await t.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<', tessedit_pageseg_mode: '6' });
        if (!vivo) { await t.terminate(); return; }
        setOcr('listo');
        const lienzoMrz = document.createElement('canvas');
        const leer = async () => {
          const v = video.current;
          if (!vivo || !trabajador) return;
          if (v && v.videoWidth) {
            const sy = Math.round(v.videoHeight * (1 - FRANJA_MRZ)), sh = v.videoHeight - sy;
            const escala = Math.min(2, 1500 / v.videoWidth);
            lienzoMrz.width = Math.round(v.videoWidth * escala); lienzoMrz.height = Math.round(sh * escala);
            const c = lienzoMrz.getContext('2d')!;
            c.filter = 'grayscale(1) contrast(1.6)';
            c.drawImage(v, 0, sy, v.videoWidth, sh, 0, 0, lienzoMrz.width, lienzoMrz.height);
            try {
              const r = await trabajador.recognize(lienzoMrz);
              const d = r.data.text.includes('<') ? interpretarMrz(r.data.text) : null;
              if (d) { terminar(d); return; }
            } catch { /* cuadro ilegible: se intenta con el siguiente */ }
          }
          if (vivo) tOcr = window.setTimeout(leer, 700);
        };
        tOcr = window.setTimeout(leer, 1000);
      } catch {
        setOcr('sin');
      }
    })();
    return () => {
      vivo = false;
      clearTimeout(tCodigos);
      clearTimeout(tOcr);
      stream?.getTracks().forEach((t) => t.stop());
      trabajador?.terminate().catch(() => {});
    };
  }, [camara]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal abierto ancho="lg" titulo={titulo} alCerrar={alCerrar}>
      <style>{'@keyframes escaneo{0%,100%{top:6%}50%{top:94%}}'}</style>
      <div className="space-y-3">
        <SelectorCamara onCambio={setCamara} />
        <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-900">
          <video ref={video} className="h-full w-full object-cover" muted playsInline />
          {/* Línea de escaneo: recorre el cuadro de arriba abajo; detecta el código en cualquier posición */}
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute inset-x-4 h-0.5 rounded-full bg-emerald-400 shadow-[0_0_14px_3px_rgba(16,185,129,0.85)]"
              style={{ top: '6%', animation: 'escaneo 2.6s ease-in-out infinite' }} />
          </div>
        </div>
        {alSalida ? (
          <ul className="space-y-1 text-sm text-slate-600">
            <li>Muestra la <b>etiqueta de la visita</b> con su código QR frente a la cámara. Se detecta sola.</li>
            <li className="text-slate-500">También puedes dar salida desde la lista de visitas.</li>
          </ul>
        ) : (
          <ul className="space-y-1 text-sm text-slate-600">
            <li>Muestra el <b>código QR o de barras</b> del documento frente a la cámara: <b>se detecta solo</b>, sin encuadrarlo.</li>
            <li><b>Cédula</b> y <b>licencia de conducir</b>: el reverso. <b>Pasaporte</b>: la página de la foto, con las dos líneas inferiores visibles y buena luz.
              {ocr === 'cargando' && <span className="text-slate-400"> (preparando la lectura del pasaporte…)</span>}
              {ocr === 'sin' && <span className="text-amber-700"> (la lectura del pasaporte no está disponible en este equipo: escribe los datos)</span>}</li>
            <li className="text-slate-500">Con un lector USB o de pasaportes, también puedes escanear directamente en el campo "Número".</li>
          </ul>
        )}
        {error && <Aviso>{error}</Aviso>}
        <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
      </div>
    </Modal>
  );
}
