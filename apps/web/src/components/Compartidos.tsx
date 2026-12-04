import { ImageOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, blobUrl } from '../lib/api';
import { Campo, cn, Selector } from './ui';

type Opcion = { id: number; nombre: string };

/** Provincia → distrito → corregimiento (catálogo INEC). */
export function UbicacionCampos({ valor, onChange }: {
  valor: { provincia_id: number | null; distrito_id: number | null; corregimiento_id: number | null };
  onChange: (v: { provincia_id: number | null; distrito_id: number | null; corregimiento_id: number | null }) => void;
}) {
  const [provincias, setProvincias] = useState<Opcion[]>([]);
  const [distritos, setDistritos] = useState<Opcion[]>([]);
  const [corregimientos, setCorregimientos] = useState<Opcion[]>([]);
  useEffect(() => { api.get('/catalogos/provincias').then(setProvincias); }, []);
  useEffect(() => { valor.provincia_id ? api.get(`/catalogos/distritos?provincia=${valor.provincia_id}`).then(setDistritos) : setDistritos([]); }, [valor.provincia_id]);
  useEffect(() => { valor.distrito_id ? api.get(`/catalogos/corregimientos?distrito=${valor.distrito_id}`).then(setCorregimientos) : setCorregimientos([]); }, [valor.distrito_id]);
  const n = (v: string) => (v ? Number(v) : null);
  return (
    <>
      <Campo etiqueta="Provincia / comarca">
        <Selector value={valor.provincia_id ?? ''} onChange={(e) => onChange({ provincia_id: n(e.target.value), distrito_id: null, corregimiento_id: null })}>
          <option value="">—</option>{provincias.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </Selector>
      </Campo>
      <Campo etiqueta="Distrito">
        <Selector value={valor.distrito_id ?? ''} disabled={!distritos.length} onChange={(e) => onChange({ ...valor, distrito_id: n(e.target.value), corregimiento_id: null })}>
          <option value="">—</option>{distritos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </Selector>
      </Campo>
      <Campo etiqueta="Corregimiento">
        <Selector value={valor.corregimiento_id ?? ''} disabled={!corregimientos.length} onChange={(e) => onChange({ ...valor, corregimiento_id: n(e.target.value) })}>
          <option value="">—</option>{corregimientos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </Selector>
      </Campo>
    </>
  );
}

/** Mapa de OpenStreetMap con un marcador. */
export function Mapa({ lat, lng, alto = 280 }: { lat: number; lng: number; alto?: number }) {
  const d = 0.004;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d},${lat - d},${lng + d},${lat + d}&layer=mapnik&marker=${lat},${lng}`;
  return (
    <div>
      <iframe title="Ubicación" src={src} loading="lazy" className="w-full rounded-lg border border-slate-200" style={{ height: alto }} />
      <a className="mt-1 inline-block text-xs text-blue-700 hover:underline" target="_blank" rel="noreferrer"
        href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`}>
        {lat.toFixed(5)}, {lng.toFixed(5)} · abrir mapa
      </a>
    </div>
  );
}

/** Imagen protegida (requiere sesión): se descarga como blob. */
export function FotoProtegida({ ruta, alt, className, espejo }: { ruta: string | null; alt: string; className?: string; espejo?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!ruta) return;
    let u: string | null = null;
    setUrl(null); setError(false);
    blobUrl(ruta).then((x) => { u = x; setUrl(x); }).catch(() => setError(true));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [ruta]);
  if (!ruta || error) return <div className={cn('grid place-items-center bg-slate-100 text-slate-400', className)}><ImageOff className="size-6" /></div>;
  if (!url) return <div className={cn('animate-pulse bg-slate-100', className)} />;
  return <img src={url} alt={alt} className={cn('object-cover', espejo && '-scale-x-100', className)} />;
}
