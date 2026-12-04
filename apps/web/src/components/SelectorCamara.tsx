import { Camera } from 'lucide-react';
import { useEffect, useState } from 'react';

const CLAVE = 'rostai.camara';

/** Cámara elegida en este equipo (vacío = la predeterminada). */
export const camaraGuardada = () => localStorage.getItem(CLAVE) || '';

/** Restricciones de video para getUserMedia con la cámara elegida. */
export function videoConCamara(extra: MediaTrackConstraints = {}): MediaTrackConstraints {
  const id = camaraGuardada();
  return id ? { ...extra, deviceId: { exact: id } } : { facingMode: 'user', ...extra };
}

/** Lista las cámaras del equipo para elegir cuál usar. Los nombres aparecen después de dar permiso a la cámara. */
export default function SelectorCamara({ onCambio, className }: { onCambio?: (id: string) => void; className?: string }) {
  const [camaras, setCamaras] = useState<MediaDeviceInfo[]>([]);
  const [actual, setActual] = useState(camaraGuardada());
  useEffect(() => {
    const leer = () => navigator.mediaDevices?.enumerateDevices().then((ds) => setCamaras(ds.filter((d) => d.kind === 'videoinput'))).catch(() => {});
    leer();
    navigator.mediaDevices?.addEventListener('devicechange', leer);
    // Al conceder el permiso aparecen los nombres: se vuelve a leer después de unos segundos
    const t = setTimeout(leer, 2500);
    return () => { navigator.mediaDevices?.removeEventListener('devicechange', leer); clearTimeout(t); };
  }, []);
  if (camaras.length < 2) return null;
  return (
    <label className={`flex items-center gap-2 text-sm text-slate-600 ${className ?? ''}`}>
      <Camera className="size-4 shrink-0" />
      <select value={actual} onChange={(e) => { localStorage.setItem(CLAVE, e.target.value); setActual(e.target.value); onCambio?.(e.target.value); }}
        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
        <option value="">Cámara predeterminada</option>
        {camaras.map((c, i) => <option key={c.deviceId || i} value={c.deviceId}>{c.label || `Cámara ${i + 1}`}</option>)}
      </select>
    </label>
  );
}
