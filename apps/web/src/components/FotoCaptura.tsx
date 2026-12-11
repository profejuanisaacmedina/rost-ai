import { Camera, RefreshCw, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { imagenComoDataUrl } from '../lib/api';
import { Aviso, Boton, Modal } from './ui';
import SelectorCamara, { videoConCamara } from './SelectorCamara';
import Encuadre from './Encuadre';

/** Elegir una foto: tomarla con la cámara o cargar un archivo, y encuadrarla. Devuelve un JPEG cuadrado (data URL). */
export default function FotoCaptura({ titulo = 'Foto', alCerrar }: { titulo?: string; alCerrar: (foto: string | null) => void }) {
  const [modo, setModo] = useState<'elegir' | 'camara' | 'vista'>('elegir');
  const [foto, setFoto] = useState<string | null>(null);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const exportar = useRef<() => string>(() => foto ?? '');

  const apagar = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => apagar, []);

  async function abrirCamara() {
    setError('');
    try {
      apagar();
      stream.current = await navigator.mediaDevices.getUserMedia({ video: videoConCamara({ width: { ideal: 1280 }, height: { ideal: 960 } }), audio: false });
      setModo('camara');
      setTimeout(() => { if (video.current) { video.current.srcObject = stream.current; video.current.play().catch(() => {}); } }, 0);
    } catch (e) {
      setError((e as Error).name === 'NotAllowedError' ? 'Permite el acceso a la cámara en el navegador.' : 'No se pudo abrir la cámara (la página debe abrirse en localhost o por HTTPS).');
    }
  }

  function capturar() {
    const v = video.current!;
    // Cuadro completo (sin espejo, máximo 1600 px); luego se encuadra
    const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    setFoto(c.toDataURL('image/jpeg', 0.92));
    apagar();
    setModo('vista');
  }

  async function cargar(f: File | undefined) {
    if (!f) return;
    try { setFoto(await imagenComoDataUrl(f, 1600)); setModo('vista'); } catch (e) { setError((e as Error).message); }
  }

  return (
    <Modal abierto titulo={titulo} alCerrar={() => { apagar(); alCerrar(null); }}>
      <div className="space-y-4">
        {modo === 'elegir' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={abrirCamara} className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-6 text-slate-600 hover:border-blue-400 hover:bg-blue-50">
              <Camera className="size-8 text-blue-700" /><span className="font-medium">Tomar foto ahora</span><span className="text-xs">Con la cámara del equipo</span>
            </button>
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-6 text-slate-600 hover:border-blue-400 hover:bg-blue-50">
              <Upload className="size-8 text-blue-700" /><span className="font-medium">Cargar archivo</span><span className="text-xs">JPG o PNG</span>
              <input type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => cargar(e.target.files?.[0])} />
            </label>
          </div>
        )}
        {modo === 'camara' && (
          <div className="space-y-3">
            <SelectorCamara onCambio={() => abrirCamara()} className="mx-auto max-w-sm" />
            <div className="relative mx-auto aspect-square w-full max-w-sm overflow-hidden rounded-xl bg-slate-900">
              <video ref={video} playsInline muted className="h-full w-full -scale-x-100 object-cover" />
              <div className="pointer-events-none absolute inset-[12%] rounded-full border-2 border-dashed border-white/70" />
            </div>
            <div className="flex justify-center gap-2">
              <Boton type="button" onClick={capturar}><Camera className="size-4" />Capturar</Boton>
              <Boton type="button" variante="secundario" onClick={() => { apagar(); setModo('elegir'); }}>Cancelar</Boton>
            </div>
          </div>
        )}
        {modo === 'vista' && foto && (
          <div className="space-y-3">
            <Encuadre src={foto} alCambiar={(f) => { exportar.current = f; }} />
            <div className="flex justify-center gap-2">
              <Boton type="button" onClick={() => alCerrar(exportar.current())}>Usar esta foto</Boton>
              <Boton type="button" variante="secundario" onClick={() => { setFoto(null); setModo('elegir'); }}><RefreshCw className="size-4" />Otra</Boton>
            </div>
          </div>
        )}
        {error && <Aviso>{error}</Aviso>}
      </div>
    </Modal>
  );
}
