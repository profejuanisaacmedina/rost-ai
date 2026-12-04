import { Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { fechaHora } from '../lib/formato';
import { cn, Tarjeta } from './ui';

export function Estrellas({ n, tam = 'size-4' }: { n: number; tam?: string }) {
  return (
    <span className="inline-flex" aria-label={`${n} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={cn(tam, i <= n ? 'fill-amber-400 text-amber-400' : 'text-slate-300')} />)}
    </span>
  );
}

/** Evaluaciones de atención del empleado (RRHH, supervisores y el propio empleado). */
export function Evaluaciones({ empleadoId, propio }: { empleadoId: string; propio?: boolean }) {
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get(`/carnet/evaluaciones/${empleadoId}`).then(setD).catch((e) => setError(e.message)); }, [empleadoId]);
  if (error) return null;
  if (!d) return null;
  const max = Math.max(1, ...d.distribucion.map((x: any) => x.n));
  return (
    <Tarjeta titulo={<span className="inline-flex items-center gap-2"><Star className="size-4 text-amber-500" />{propio ? 'Mis evaluaciones' : 'Evaluaciones de atención'}</span>}>
      {!d.total ? <p className="text-sm text-slate-500">Aún no hay evaluaciones.</p> : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
            <div className="text-center">
              <p className="text-4xl font-semibold text-slate-900">{d.promedio}</p>
              <Estrellas n={Math.round(d.promedio)} />
              <p className="text-xs text-slate-500">{d.total} evaluaciones</p>
            </div>
            <div className="space-y-1">
              {[...d.distribucion].reverse().map((x: any) => (
                <div key={x.puntuacion} className="grid grid-cols-[2rem_1fr_2rem] items-center gap-2 text-xs">
                  <span className="text-slate-600">{x.puntuacion} ★</span>
                  <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-amber-400" style={{ width: `${(x.n / max) * 100}%` }} /></div>
                  <span className="text-right tabular-nums text-slate-600">{x.n}</span>
                </div>
              ))}
            </div>
          </div>
          <ul className="divide-y divide-slate-100">
            {d.lista.slice(0, 50).map((e: any) => (
              <li key={e.id} className="py-2.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Estrellas n={e.puntuacion} />
                  <span className="text-xs text-slate-400">{fechaHora(e.fecha)}</span>
                </div>
                {e.comentario && <p className="mt-1 text-slate-700">{e.comentario}</p>}
                {!propio && (e.nombre || e.contacto) && <p className="text-xs text-slate-500">{[e.nombre, e.contacto].filter(Boolean).join(' · ')}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Tarjeta>
  );
}
