import * as Banderas from 'country-flag-icons/react/3x2';
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { ChevronDown, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSesion } from '../lib/sesion';
import { cn } from './ui';

const nombres = new Intl.DisplayNames(['es'], { type: 'region' });
export const PAISES = getCountries()
  .map((c) => ({ codigo: c, nombre: nombres.of(c) ?? c, prefijo: getCountryCallingCode(c) }))
  .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

export function Bandera({ pais, className }: { pais: string; className?: string }) {
  const B = (Banderas as Record<string, React.ComponentType<{ className?: string; title?: string }>>)[pais];
  return B ? <B className={cn('inline-block h-3.5 w-5 shrink-0 rounded-[2px] shadow-sm', className)} title={pais} /> : <span className="inline-block h-3.5 w-5 rounded-[2px] bg-slate-200" />;
}

/** Selector de país con bandera y búsqueda. */
export function SelectorPais({ valor, onChange, mostrarPrefijo, deshabilitado, className }: {
  valor: string; onChange: (pais: string) => void; mostrarPrefijo?: boolean; deshabilitado?: boolean; className?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const [buscar, setBuscar] = useState('');
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, [abierto]);
  const lista = useMemo(() => {
    const q = buscar.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return q ? PAISES.filter((p) => p.nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q) || p.prefijo.startsWith(q.replace('+', '')) || p.codigo.toLowerCase() === q) : PAISES;
  }, [buscar]);
  const actual = PAISES.find((p) => p.codigo === valor);
  return (
    <div ref={caja} className={cn('relative', className)}>
      <button type="button" disabled={deshabilitado} onClick={() => setAbierto(!abierto)}
        className="flex h-full w-full items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100">
        <Bandera pais={valor} />
        <span className="truncate">{mostrarPrefijo ? `+${actual?.prefijo ?? ''}` : actual?.nombre ?? 'Elige un país'}</span>
        <ChevronDown className="ml-auto size-4 shrink-0 text-slate-400" />
      </button>
      {abierto && (
        <div className="absolute z-40 mt-1 w-72 rounded-lg border border-slate-200 bg-white shadow-lg">
          <div className="relative border-b border-slate-100 p-2">
            <Search className="absolute left-4 top-4 size-4 text-slate-400" />
            <input autoFocus value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar país o código"
              className="w-full rounded-md border border-slate-200 py-1.5 pl-8 pr-2 text-sm focus:border-blue-500 focus:outline-none" />
          </div>
          <ul className="max-h-64 overflow-y-auto py-1">
            {lista.map((p) => (
              <li key={p.codigo}>
                <button type="button" onClick={() => { onChange(p.codigo); setAbierto(false); setBuscar(''); }}
                  className={cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-blue-50', p.codigo === valor && 'bg-blue-50 font-medium')}>
                  <Bandera pais={p.codigo} /><span className="flex-1 truncate">{p.nombre}</span><span className="text-slate-400">+{p.prefijo}</span>
                </button>
              </li>
            ))}
            {!lista.length && <li className="px-3 py-2 text-sm text-slate-500">Sin resultados</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** País por defecto: el de la empresa (Panamá si no hay). */
export function usePaisEmpresa(): string {
  const { yo } = useSesion();
  return (yo?.empresa as { pais?: string } | null)?.pais ?? 'PA';
}

/** Teléfono con código de país. Guarda "+507 6123-4567". */
export function Telefono({ valor, onChange, deshabilitado }: { valor: string; onChange: (v: string) => void; deshabilitado?: boolean }) {
  const porDefecto = usePaisEmpresa();
  const inicial = useMemo(() => {
    const p = valor?.startsWith('+') ? parsePhoneNumberFromString(valor) : undefined;
    if (p?.country) return { pais: p.country as string, numero: p.formatNational() };
    if (valor?.startsWith('+')) {
      const [cod, ...resto] = valor.slice(1).split(' ');
      const pais = PAISES.find((x) => x.prefijo === cod)?.codigo ?? porDefecto;
      return { pais, numero: resto.join(' ') };
    }
    return { pais: porDefecto, numero: valor ?? '' };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [pais, setPais] = useState(inicial.pais);
  const [numero, setNumero] = useState(inicial.numero);
  const emitir = (p: string, n: string) => onChange(n.trim() ? `+${getCountryCallingCode(p as CountryCode)} ${n.trim()}` : '');
  return (
    <div className="flex gap-2">
      <SelectorPais valor={pais} mostrarPrefijo deshabilitado={deshabilitado} className="w-28 shrink-0" onChange={(p) => { setPais(p); emitir(p, numero); }} />
      <input type="tel" disabled={deshabilitado} value={numero} placeholder={pais === 'PA' ? '6123-4567' : 'Número'}
        onChange={(e) => { const n = e.target.value.replace(/[^\d\s()-]/g, ''); setNumero(n); emitir(pais, n); }}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100" />
    </div>
  );
}
