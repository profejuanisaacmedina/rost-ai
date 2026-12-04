// Gráficos de una sola serie, sin librerías: columnas (tiempo / horas) y barras horizontales (categorías).
// Marcas delgadas con extremo redondeado de 4px, separación de 2px, cuadrícula tenue, tooltip al pasar el cursor
// y valores en texto (nunca solo color). El título de cada tarjeta nombra la serie: no hace falta leyenda.
import { useState, type ReactNode } from 'react';
import { numero } from '../lib/formato';
import { cn } from './ui';

export interface Dato { etiqueta: string; valor: number; detalle?: string }

/** Escala "redonda" para el eje: 0, 5, 10, 15… */
function escala(max: number) {
  if (max <= 4) return { tope: Math.max(max, 1), paso: 1 };
  const bruto = max / 4;
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * pot).find((p) => p >= bruto)!;
  return { tope: Math.ceil(max / paso) * paso, paso };
}

function Tooltip({ children, x }: { children: ReactNode; x: number }) {
  return (
    <div role="tooltip" className="pointer-events-none absolute -top-2 z-10 -translate-y-full whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg"
      style={{ left: `${x}%`, transform: `translate(${x > 75 ? '-100%' : x < 25 ? '0' : '-50%'}, -100%)` }}>
      {children}
    </div>
  );
}

/** Columnas verticales. `cadaEtiqueta`: muestra una etiqueta del eje X cada N columnas. */
export function Columnas({ datos, alto = 200, unidad = 'visitas', cadaEtiqueta }: { datos: Dato[]; alto?: number; unidad?: string; cadaEtiqueta?: number }) {
  const [activo, setActivo] = useState<number | null>(null);
  const max = Math.max(0, ...datos.map((d) => d.valor));
  const { tope, paso } = escala(max);
  const marcas = Array.from({ length: Math.round(tope / paso) + 1 }, (_, i) => i * paso);
  const cada = cadaEtiqueta ?? Math.max(1, Math.ceil(datos.length / 12));
  if (!datos.length) return <p className="py-10 text-center text-sm text-slate-500">Sin datos.</p>;
  return (
    <div className="flex gap-2" role="img" aria-label={`Gráfico de columnas: ${datos.map((d) => `${d.etiqueta} ${d.valor}`).join(', ')}`}>
      {/* Eje Y */}
      <div className="relative w-8 shrink-0 text-right text-[11px] tabular-nums text-slate-400" style={{ height: alto }}>
        {marcas.map((m) => <span key={m} className="absolute right-0" style={{ bottom: `${(m / tope) * 100}%`, transform: 'translateY(50%)' }}>{numero(m)}</span>)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative" style={{ height: alto }} onMouseLeave={() => setActivo(null)}>
          {marcas.map((m) => <div key={m} className={cn('absolute inset-x-0 border-t', m === 0 ? 'border-slate-300' : 'border-slate-100')} style={{ bottom: `${(m / tope) * 100}%` }} />)}
          <div className="absolute inset-0 flex items-end gap-[2px]">
            {datos.map((d, i) => (
              // Zona de interacción de toda la altura (más grande que la barra)
              <div key={i} className="relative flex h-full min-w-0 flex-1 items-end justify-center" onMouseEnter={() => setActivo(i)}>
                <div className={cn('w-full max-w-10 rounded-t-[4px] transition-colors', activo === i ? 'bg-blue-800' : 'bg-blue-600')}
                  style={{ height: `${(d.valor / tope) * 100}%`, minHeight: d.valor ? 2 : 0 }} />
              </div>
            ))}
          </div>
          {activo !== null && datos[activo] && (
            <Tooltip x={((activo + 0.5) / datos.length) * 100}>
              <b>{datos[activo].detalle ?? datos[activo].etiqueta}</b><br />{numero(datos[activo].valor)} {unidad}
            </Tooltip>
          )}
        </div>
        {/* Eje X */}
        <div className="mt-1.5 flex gap-[2px] text-[11px] text-slate-500">
          {datos.map((d, i) => <span key={i} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">{i % cada === 0 ? d.etiqueta : ''}</span>)}
        </div>
      </div>
    </div>
  );
}

/** Barras horizontales ordenadas (categorías con nombres largos). */
export function BarrasH({ datos, total, max = 8, unidad = 'visitas' }: { datos: Dato[]; total?: number; max?: number; unidad?: string }) {
  const [todos, setTodos] = useState(false);
  const suma = total ?? datos.reduce((s, d) => s + d.valor, 0);
  const tope = Math.max(1, ...datos.map((d) => d.valor));
  // Más de `max` categorías: el resto se agrupa en "Otras" (no se generan colores nuevos)
  const visibles = todos || datos.length <= max + 1 ? datos
    : [...datos.slice(0, max), { etiqueta: `Otras (${datos.length - max})`, valor: datos.slice(max).reduce((s, d) => s + d.valor, 0) }];
  if (!datos.length) return <p className="py-10 text-center text-sm text-slate-500">Sin datos.</p>;
  return (
    <div>
      <ul className="space-y-2.5">
        {visibles.map((d) => (
          <li key={d.etiqueta} className="group" title={`${d.etiqueta}: ${numero(d.valor)} ${unidad} (${suma ? Math.round((d.valor / suma) * 100) : 0} %)`}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate text-slate-700">{d.etiqueta}</span>
              <span className="shrink-0 tabular-nums text-slate-900"><b>{numero(d.valor)}</b> <span className="text-xs text-slate-500">{suma ? Math.round((d.valor / suma) * 100) : 0} %</span></span>
            </div>
            <div className="h-2 rounded-r-[4px] bg-slate-100">
              <div className="h-2 rounded-r-[4px] bg-blue-600 transition-colors group-hover:bg-blue-800" style={{ width: `${(d.valor / tope) * 100}%`, minWidth: d.valor ? 2 : 0 }} />
            </div>
          </li>
        ))}
      </ul>
      {datos.length > max + 1 && (
        <button onClick={() => setTodos(!todos)} className="mt-3 text-xs font-medium text-blue-700 hover:underline">{todos ? 'Ver menos' : `Ver las ${datos.length}`}</button>
      )}
    </div>
  );
}

/** Reparto de un total en dos o tres partes (barra apilada con separación de 2px y etiquetas en texto). */
export function Reparto({ partes }: { partes: { etiqueta: string; valor: number; clase: string }[] }) {
  const total = partes.reduce((s, p) => s + p.valor, 0);
  if (!total) return <p className="py-3 text-sm text-slate-500">Sin datos.</p>;
  return (
    <div>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-[4px]">
        {partes.filter((p) => p.valor).map((p) => <div key={p.etiqueta} className={p.clase} style={{ width: `${(p.valor / total) * 100}%` }} title={`${p.etiqueta}: ${p.valor}`} />)}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {partes.map((p) => (
          <li key={p.etiqueta} className="flex items-center gap-1.5">
            <span className={cn('size-2.5 rounded-sm', p.clase)} aria-hidden />
            <span className="text-slate-600">{p.etiqueta}</span>
            <b className="tabular-nums text-slate-900">{numero(p.valor)}</b>
            <span className="text-xs text-slate-500">({Math.round((p.valor / total) * 100)} %)</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
