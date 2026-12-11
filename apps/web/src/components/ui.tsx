import { Loader2, X } from 'lucide-react';
import {
  useEffect, type ButtonHTMLAttributes, type Ref, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variante = 'primario' | 'secundario' | 'fantasma' | 'peligro';
const VARIANTES: Record<Variante, string> = {
  primario: 'bg-blue-700 text-white hover:bg-blue-800 shadow-sm',
  secundario: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50',
  fantasma: 'text-slate-600 hover:bg-slate-100',
  peligro: 'bg-rose-600 text-white hover:bg-rose-700',
};

export function Boton({ variante = 'primario', cargando, tam = 'md', className, children, ...resto }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; cargando?: boolean; tam?: 'sm' | 'md' | 'lg' }) {
  return (
    <button {...resto} disabled={resto.disabled || cargando}
      className={cn('inline-flex items-center justify-center gap-2 rounded-lg font-medium transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50',
        tam === 'sm' ? 'px-2.5 py-1.5 text-sm' : tam === 'lg' ? 'px-6 py-3 text-base' : 'px-4 py-2 text-sm', VARIANTES[variante], className)}>
      {cargando && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Tarjeta({ titulo, acciones, className, children }: { titulo?: ReactNode; acciones?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cn('rounded-xl border border-slate-200 bg-white shadow-sm', className)}>
      {(titulo || acciones) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
          <h2 className="text-base font-semibold text-slate-800">{titulo}</h2>
          <div className="flex flex-wrap gap-2">{acciones}</div>
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Campo({ etiqueta, ayuda, className, children }: { etiqueta: string; ayuda?: string; className?: string; children: ReactNode }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1 block text-sm font-medium text-slate-700">{etiqueta}</span>
      {children}
      {ayuda && <span className="mt-1 block text-xs text-slate-500">{ayuda}</span>}
    </label>
  );
}

const clsInput = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100';
// Si se indica un ancho propio (w-24, w-28...), reemplaza al ancho completo por defecto
const conAncho = (c?: string) => cn(c && /(^|\s)w-/.test(c) ? clsInput.replace('w-full ', '') : clsInput, c);
export const Entrada = (p: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) => <input {...p} className={conAncho(p.className)} />;
export const AreaTexto = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={conAncho(p.className)} />;
export const Selector = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={conAncho(p.className)} />;

export function Casilla({ etiqueta, checked, onChange }: { etiqueta: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" className="size-4 accent-blue-700" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {etiqueta}
    </label>
  );
}

const COLOR_INSIGNIA = {
  azul: 'bg-blue-50 text-blue-700 ring-blue-200',
  verde: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  ambar: 'bg-amber-50 text-amber-700 ring-amber-200',
  rojo: 'bg-rose-50 text-rose-700 ring-rose-200',
  gris: 'bg-slate-100 text-slate-600 ring-slate-200',
};
export function Insignia({ color = 'gris', children }: { color?: keyof typeof COLOR_INSIGNIA; children: ReactNode }) {
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', COLOR_INSIGNIA[color])}>{children}</span>;
}

export function Aviso({ tipo = 'error', children }: { tipo?: 'error' | 'info' | 'exito'; children: ReactNode }) {
  const c = { error: 'border-rose-200 bg-rose-50 text-rose-800', info: 'border-blue-200 bg-blue-50 text-blue-800', exito: 'border-emerald-200 bg-emerald-50 text-emerald-800' }[tipo];
  return <div className={cn('rounded-lg border px-4 py-3 text-sm', c)}>{children}</div>;
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><Loader2 className="size-5 animate-spin" />{texto}</div>;
}

export function Vacio({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-slate-500">{children}</p>;
}

export function Tabla({ columnas, children, vacio }: { columnas: ReactNode[]; children: ReactNode; vacio?: boolean }) {
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            {columnas.map((c, i) => <th key={i} className="whitespace-nowrap px-5 py-2.5">{c}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
      {vacio && <Vacio>No hay registros.</Vacio>}
    </div>
  );
}
export const Td = ({ children, className }: { children?: ReactNode; className?: string }) => <td className={cn('whitespace-nowrap px-5 py-2.5', className)}>{children}</td>;

export function Modal({ abierto, alCerrar, titulo, ancho = 'md', children }: { abierto: boolean; alCerrar: () => void; titulo: string; ancho?: 'md' | 'lg' | 'xl'; children: ReactNode }) {
  useEffect(() => {
    if (!abierto) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && alCerrar();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [abierto, alCerrar]);
  if (!abierto) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4" onMouseDown={alCerrar}>
      <div className={cn('my-8 w-full rounded-xl bg-white shadow-xl', { md: 'max-w-lg', lg: 'max-w-3xl', xl: 'max-w-5xl' }[ancho])} onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h3 className="font-semibold text-slate-800">{titulo}</h3>
          <button onClick={alCerrar} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Cerrar"><X className="size-5" /></button>
        </header>
        <div className="p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Encabezado({ titulo, descripcion, acciones }: { titulo: string; descripcion?: string; acciones?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{titulo}</h1>
        {descripcion && <p className="mt-0.5 text-sm text-slate-500">{descripcion}</p>}
      </div>
      {acciones && <div className="flex flex-wrap gap-2 no-imprimir">{acciones}</div>}
    </div>
  );
}

export function Indicador({ titulo, valor, detalle, icono, color = 'blue' }: { titulo: string; valor: ReactNode; detalle?: ReactNode; icono?: ReactNode; color?: 'blue' | 'emerald' | 'amber' | 'rose' | 'slate' }) {
  const c = { blue: 'bg-blue-50 text-blue-700', emerald: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', rose: 'bg-rose-50 text-rose-700', slate: 'bg-slate-100 text-slate-600' }[color];
  return (
    <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {icono && <div className={cn('rounded-lg p-2', c)}>{icono}</div>}
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{titulo}</p>
        <p className="text-2xl font-semibold text-slate-900">{valor}</p>
        {detalle && <p className="text-xs text-slate-500">{detalle}</p>}
      </div>
    </div>
  );
}

/** Muestra una clave temporal una sola vez. */
export function ClaveTemporal({ email, clave }: { email: string; clave: string }) {
  return (
    <Aviso tipo="info">
      <p className="font-medium">Entrega estos datos a la persona (la contraseña no se volverá a mostrar):</p>
      <p className="mt-1">Correo: <b>{email}</b></p>
      <p>Contraseña temporal: <code className="rounded bg-white px-1.5 py-0.5 font-mono text-base">{clave}</code></p>
      <p className="mt-1 text-xs">Al entrar, el sistema le pedirá crear su propia contraseña.</p>
    </Aviso>
  );
}

/** Pie de página de todas las pantallas: firma de MyTics AI. */
export function PiePagina({ tono = 'claro', className }: { tono?: 'claro' | 'oscuro'; className?: string }) {
  return (
    <footer className={cn('px-4 py-4 text-center text-xs', tono === 'oscuro' ? 'text-blue-100/80' : 'text-slate-500', className)}>
      Innovación que impulsa tu gestión ·{' '}
      <a href="https://mytics-ai.com/" target="_blank" rel="noopener noreferrer"
        className={cn('font-semibold underline-offset-2 hover:underline', tono === 'oscuro' ? 'text-white' : 'text-blue-700')}>MyTics AI</a>
    </footer>
  );
}
