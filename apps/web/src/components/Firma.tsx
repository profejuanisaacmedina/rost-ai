// Firma de documentos: la firma manuscrita de cada usuario (Mi perfil), el selector del modo de firma
// al emitir un documento y el distintivo de documento firmado con enlace a la verificación.
import { Eraser, PenLine, QrCode, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, blobUrl } from '../lib/api';
import { useSesion } from '../lib/sesion';
import { Aviso, Boton, cn, Tarjeta } from './ui';

export type ModoFirma = 'ninguna' | 'imagen' | 'digital';

/** URL (blob) de la firma del usuario actual, o null si no tiene. `version` fuerza recargar. */
function useMiFirma(version = 0) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let u: string | null = null;
    blobUrl('/cuenta/firma').then((x) => { u = x; setUrl(x); }).catch(() => setUrl(null));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [version]);
  return url;
}

/** Selector del modo de firma al emitir un documento (resolución, certificación...). */
export function SelectorFirma({ valor, onChange, otroFirma = false }: {
  valor: ModoFirma; onChange: (m: ModoFirma) => void;
  /** El documento puede enviarse a firma del Jefe de RRHH (resolución): quien no firma igual elige el modo */
  otroFirma?: boolean;
}) {
  const { yo, puede } = useSesion();
  const firma = useMiFirma();
  const firmo = puede('documentos.firmar');
  if (!firmo && !otroFirma) {
    return <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">El documento sale sin firma: solo el <b>Jefe de Recursos Humanos</b> (o un administrador) puede firmarlo con firma manuscrita o digital.</p>;
  }
  const opciones: { m: ModoFirma; titulo: string; detalle: string; I: typeof PenLine }[] = [
    { m: 'ninguna', titulo: 'Sin firma', detalle: 'Se firma a mano después de imprimir.', I: Eraser },
    { m: 'imagen', titulo: 'Firma manuscrita', detalle: 'Tu firma (de Mi perfil) sobre el nombre.', I: PenLine },
    { m: 'digital', titulo: 'Firma digital con QR', detalle: 'Código QR para verificar la autenticidad.', I: QrCode },
  ];
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-slate-700">Firma del documento</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {opciones.map(({ m, titulo, detalle, I }) => (
          <button key={m} type="button" onClick={() => onChange(m)}
            className={cn('flex items-start gap-2 rounded-lg border p-3 text-left text-sm transition', valor === m ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-slate-200 hover:border-slate-300')}>
            <I className={cn('mt-0.5 size-4 shrink-0', valor === m ? 'text-blue-700' : 'text-slate-400')} />
            <span><span className="block font-medium text-slate-800">{titulo}</span><span className="text-xs text-slate-500">{detalle}</span></span>
          </button>
        ))}
      </div>
      {valor !== 'ninguna' && !firmo && (
        <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          La firmará el <b>Jefe de Recursos Humanos</b>: al enviarla a firma, la revisa y la valida con su {valor === 'digital' ? 'firma digital (código QR)' : 'firma manuscrita'}.
        </p>
      )}
      {valor !== 'ninguna' && firmo && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          {firma ? <img src={firma} alt="Tu firma" className="h-10 max-w-40 object-contain" /> : null}
          <p className="flex-1">
            Firmas como <b>{yo?.nombre}</b>. {valor === 'digital'
              ? <>Se agrega un código QR: quien reciba el documento puede comprobar en línea quién lo firmó y que no fue alterado.{firma ? ' También va tu firma manuscrita.' : ''}</>
              : null}
            {firma === null && (valor === 'imagen'
              ? <span className="text-rose-700"> Aún no has subido tu firma: hazlo en <Link to="/perfil" className="underline">Mi perfil</Link>.</span>
              : <> Puedes subir tu firma manuscrita en <Link to="/perfil" className="underline">Mi perfil</Link>.</>)}
          </p>
        </div>
      )}
    </div>
  );
}

/** Distintivo de documento firmado, con enlace a la verificación pública. */
export function DistintivoFirma({ codigo, tipo }: { codigo?: string | null; tipo?: string | null }) {
  if (!codigo) return null;
  return (
    <a href={`/v/${codigo}`} target="_blank" rel="noopener noreferrer" title="Verificar la autenticidad"
      className="ml-2 inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 hover:underline">
      <ShieldCheck className="size-3" />{tipo === 'digital' ? 'Firmado digitalmente' : 'Firmado'} · {codigo}
    </a>
  );
}

// ------------------------------------------------------------------ Mi firma (Mi perfil)
/** Convierte la imagen a PNG con fondo transparente (quita el blanco/gris claro) y recorta los márgenes. */
function limpiarFirma(origen: HTMLCanvasElement | HTMLImageElement): string | null {
  const w0 = origen instanceof HTMLCanvasElement ? origen.width : origen.naturalWidth;
  const h0 = origen instanceof HTMLCanvasElement ? origen.height : origen.naturalHeight;
  const k = Math.min(1, 1600 / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(origen, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height); const p = img.data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const i = (y * c.width + x) * 4;
    const claro = (p[i] + p[i + 1] + p[i + 2]) / 3;
    // Fondo claro → transparente; el trazo conserva su color con opacidad según lo oscuro que sea
    const a = p[i + 3] === 0 ? 0 : Math.max(0, Math.min(255, Math.round((235 - claro) * 2.2)));
    p[i + 3] = Math.min(p[i + 3], a);
    if (p[i + 3] > 30) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  ctx.putImageData(img, 0, 0);
  const m = 6, w = Math.min(c.width, x1 - x0 + 1 + m * 2), h = Math.min(c.height, y1 - y0 + 1 + m * 2);
  const out = document.createElement('canvas'); out.width = Math.max(40, w); out.height = Math.max(15, h);
  out.getContext('2d')!.drawImage(c, Math.max(0, x0 - m), Math.max(0, y0 - m), w, h, 0, 0, w, h);
  return out.toDataURL('image/png');
}

export function MiFirma() {
  const [version, setVersion] = useState(0);
  const actual = useMiFirma(version);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const trazando = useRef(false);
  const [hayTrazo, setHayTrazo] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const c = lienzo.current!; const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * 2); c.height = Math.round(r.height * 2);
    const ctx = c.getContext('2d')!; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 5; ctx.strokeStyle = '#0b1f5c';
  }, []);
  const punto = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - r.left) * (e.currentTarget.width / r.width), (e.clientY - r.top) * (e.currentTarget.height / r.height)] as const;
  };
  const limpiar = () => { const c = lienzo.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); setHayTrazo(false); };

  async function guardar(dataUrl: string | null) {
    setMsg(null);
    if (!dataUrl) { setMsg({ tipo: 'error', texto: 'No se encontró ningún trazo en la imagen.' }); return; }
    setEnviando(true);
    try { await api.put('/cuenta/firma', { imagen: dataUrl }); setMsg({ tipo: 'exito', texto: 'Firma guardada.' }); limpiar(); setVersion((v) => v + 1); }
    catch (e) { setMsg({ tipo: 'error', texto: (e as Error).message }); } finally { setEnviando(false); }
  }
  async function subir(f: File | undefined) {
    if (!f) return;
    const img = new Image();
    img.onload = () => { guardar(limpiarFirma(img)); URL.revokeObjectURL(img.src); };
    img.onerror = () => setMsg({ tipo: 'error', texto: 'No se pudo leer la imagen.' });
    img.src = URL.createObjectURL(f);
  }
  async function quitar() {
    if (!confirm('¿Quitar tu firma? Los documentos ya firmados no cambian.')) return;
    await api.del('/cuenta/firma'); setVersion((v) => v + 1);
  }

  return (
    <Tarjeta titulo="Mi firma">
      <div className="space-y-3">
        <p className="text-sm text-slate-600">Se usa cuando firmas resoluciones, certificaciones y otros documentos. Solo tú puedes cambiarla.</p>
        {actual && (
          <div className="flex items-center gap-3 rounded-lg border border-slate-200 p-3">
            <img src={actual} alt="Mi firma" className="h-16 max-w-60 object-contain" />
            <span className="flex-1 text-xs text-slate-500">Firma actual</span>
            <Boton tam="sm" variante="fantasma" onClick={quitar} title="Quitar"><Trash2 className="size-4 text-rose-600" /></Boton>
          </div>
        )}
        <div>
          <p className="mb-1 text-xs font-medium text-slate-600">{actual ? 'Cambiarla: ' : ''}dibuja tu firma aquí (con el ratón, el dedo o un lápiz)</p>
          <canvas ref={lienzo} className="h-40 w-full touch-none rounded-lg border-2 border-dashed border-slate-300 bg-white"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); trazando.current = true; const ctx = e.currentTarget.getContext('2d')!; const [x, y] = punto(e); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 0.1, y + 0.1); ctx.stroke(); setHayTrazo(true); }}
            onPointerMove={(e) => { if (!trazando.current) return; const ctx = e.currentTarget.getContext('2d')!; const [x, y] = punto(e); ctx.lineTo(x, y); ctx.stroke(); }}
            onPointerUp={() => { trazando.current = false; }} onPointerCancel={() => { trazando.current = false; }} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Boton tam="sm" disabled={!hayTrazo} cargando={enviando} onClick={() => guardar(limpiarFirma(lienzo.current!))}><PenLine className="size-4" />Guardar firma dibujada</Boton>
          <Boton tam="sm" variante="secundario" disabled={!hayTrazo} onClick={limpiar}><Eraser className="size-4" />Borrar</Boton>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <Upload className="size-4" />Subir imagen de mi firma
            <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => { subir(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
        <p className="text-xs text-slate-500">Si subes una foto o escaneo, firma con tinta oscura sobre papel blanco: el fondo se quita solo.</p>
        {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      </div>
    </Tarjeta>
  );
}
