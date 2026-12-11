import { RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as PE } from 'react';

/**
 * Encuadre cuadrado de una foto: arrastrar para mover, rueda/deslizador para acercar y botón para girar.
 * `alCambiar` recibe una función que devuelve el JPEG recortado (lado `salida` px).
 */
export default function Encuadre({ src, salida = 800, alCambiar }: {
  src: string; salida?: number; alCambiar: (exportar: () => string) => void;
}) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [giro, setGiro] = useState(0);            // 0, 90, 180, 270
  const [desp, setDesp] = useState({ x: 0, y: 0 }); // desplazamiento en fracción del lado del visor
  const arrastre = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const toques = useRef(new Map<number, { x: number; y: number }>());
  const pellizco = useRef<{ d: number; z: number } | null>(null);

  useEffect(() => { const i = new Image(); i.onload = () => setImg(i); i.src = src; setZoom(1); setGiro(0); setDesp({ x: 0, y: 0 }); }, [src]);

  // Medidas con el giro aplicado y escala base para cubrir el cuadro
  const dims = () => {
    const w = img!.naturalWidth, h = img!.naturalHeight;
    return giro % 180 === 0 ? { w, h } : { w: h, h: w };
  };
  // Límite del desplazamiento (fracción del lado) para que la foto siempre cubra el cuadro
  const limitar = (d: { x: number; y: number }, z = zoom) => {
    if (!img) return d;
    const { w, h } = dims(); const base = 1 / Math.min(w, h);
    const lx = Math.max(0, (w * base * z - 1) / 2), ly = Math.max(0, (h * base * z - 1) / 2);
    return { x: Math.max(-lx, Math.min(lx, d.x)), y: Math.max(-ly, Math.min(ly, d.y)) };
  };

  const dibujar = (ctx: CanvasRenderingContext2D, lado: number) => {
    const { w, h } = dims();
    const s = (lado / Math.min(w, h)) * zoom;
    ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, lado, lado);
    ctx.save();
    ctx.translate(lado / 2 + desp.x * lado, lado / 2 + desp.y * lado);
    ctx.rotate((giro * Math.PI) / 180);
    ctx.scale(s, s);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img!, -img!.naturalWidth / 2, -img!.naturalHeight / 2);
    ctx.restore();
  };

  useEffect(() => {
    if (!img || !lienzo.current || !caja.current) return;
    const lado = Math.round(caja.current.clientWidth * (window.devicePixelRatio || 1));
    lienzo.current.width = lienzo.current.height = lado;
    dibujar(lienzo.current.getContext('2d')!, lado);
    alCambiar(() => {
      const c = document.createElement('canvas'); c.width = c.height = salida;
      dibujar(c.getContext('2d')!, salida);
      return c.toDataURL('image/jpeg', 0.88);
    });
  }, [img, zoom, giro, desp]); // eslint-disable-line react-hooks/exhaustive-deps

  const cambiarZoom = (z: number) => { const nz = Math.min(4, Math.max(1, z)); setZoom(nz); setDesp((d) => limitar(d, nz)); };

  function abajo(e: PE<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    toques.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (toques.current.size === 2) {
      const [a, b] = [...toques.current.values()];
      pellizco.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom }; arrastre.current = null;
    } else arrastre.current = { x: e.clientX, y: e.clientY, dx: desp.x, dy: desp.y };
  }
  function mover(e: PE<HTMLDivElement>) {
    if (!toques.current.has(e.pointerId)) return;
    toques.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pellizco.current && toques.current.size === 2) {
      const [a, b] = [...toques.current.values()];
      cambiarZoom(pellizco.current.z * (Math.hypot(a.x - b.x, a.y - b.y) / pellizco.current.d));
      return;
    }
    if (!arrastre.current || !caja.current) return;
    const lado = caja.current.clientWidth;
    setDesp(limitar({ x: arrastre.current.dx + (e.clientX - arrastre.current.x) / lado, y: arrastre.current.dy + (e.clientY - arrastre.current.y) / lado }));
  }
  function arriba(e: PE<HTMLDivElement>) {
    toques.current.delete(e.pointerId);
    if (toques.current.size < 2) pellizco.current = null;
    if (toques.current.size === 0) arrastre.current = null;
  }

  // La rueda del ratón acerca o aleja (sin desplazar la página)
  useEffect(() => {
    const el = caja.current; if (!el) return;
    const rueda = (e: WheelEvent) => { e.preventDefault(); cambiarZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); };
    el.addEventListener('wheel', rueda, { passive: false });
    return () => el.removeEventListener('wheel', rueda);
  });

  return (
    <div className="space-y-3">
      <div ref={caja} onPointerDown={abajo} onPointerMove={mover} onPointerUp={arriba} onPointerCancel={arriba}
        className="relative mx-auto aspect-square w-full max-w-xs cursor-grab touch-none select-none overflow-hidden rounded-xl bg-slate-900 active:cursor-grabbing">
        <canvas ref={lienzo} className="h-full w-full" />
        <div className="pointer-events-none absolute inset-[12%] rounded-full border-2 border-dashed border-white/70" />
      </div>
      <div className="mx-auto flex max-w-xs items-center gap-2">
        <button type="button" onClick={() => cambiarZoom(zoom / 1.2)} className="rounded p-1 text-slate-600 hover:bg-slate-100" title="Alejar"><ZoomOut className="size-4" /></button>
        <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => cambiarZoom(Number(e.target.value))} className="flex-1 accent-blue-700" aria-label="Acercar" />
        <button type="button" onClick={() => cambiarZoom(zoom * 1.2)} className="rounded p-1 text-slate-600 hover:bg-slate-100" title="Acercar"><ZoomIn className="size-4" /></button>
        <button type="button" onClick={() => { setGiro((g) => (g + 90) % 360); setDesp({ x: 0, y: 0 }); }} className="rounded p-1 text-slate-600 hover:bg-slate-100" title="Girar"><RotateCw className="size-4" /></button>
      </div>
      <p className="text-center text-xs text-slate-500">Arrastra para mover la foto y usa el deslizador (o la rueda del ratón) para acercar. El rostro debe quedar dentro del círculo.</p>
    </div>
  );
}
