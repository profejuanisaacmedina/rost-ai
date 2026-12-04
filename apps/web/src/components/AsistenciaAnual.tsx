import { Table2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { Boton, Cargando, cn, Selector, Tabla, Tarjeta, Td } from './ui';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const SERIE = '#1d4ed8';     // azul de la marca (validado: contraste y croma)
const REJILLA = '#e2e8f0';

interface Mes { mes: number; esperados: number; asistidos: number; justificados: number; asistencia: number | null; con_justificadas: number | null }

/** Gráfica lineal: porcentaje de asistencia por mes del año (días con entrada / días laborables). */
export default function AsistenciaAnual({ empleadoId }: { empleadoId: string }) {
  const anioActual = new Date().getFullYear();
  const [anio, setAnio] = useState(anioActual);
  const [d, setD] = useState<{ vip?: boolean; meses: Mes[]; total: { asistencia: number | null; con_justificadas: number | null; esperados: number; asistidos: number } } | null>(null);
  const [tabla, setTabla] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => { setD(null); api.get(`/expediente/${empleadoId}/asistencia?anio=${anio}`).then(setD).catch(() => setD({ meses: [], total: { asistencia: null, con_justificadas: null, esperados: 0, asistidos: 0 } })); }, [empleadoId, anio]);

  // Geometría
  const W = 720, H = 260, M = { t: 16, r: 56, b: 30, l: 44 };
  const x = (i: number) => M.l + (i * (W - M.l - M.r)) / 11;
  const y = (v: number) => M.t + ((100 - v) * (H - M.t - M.b)) / 100;
  const puntos = useMemo(() => (d?.meses ?? []).map((m, i) => ({ ...m, i })).filter((m) => m.asistencia !== null), [d]);
  const linea = puntos.map((p, k) => `${k ? 'L' : 'M'}${x(p.i)},${y(p.asistencia!)}`).join(' ');
  const area = puntos.length ? `${linea} L${x(puntos.at(-1)!.i)},${y(0)} L${x(puntos[0].i)},${y(0)} Z` : '';
  const ultimo = puntos.at(-1);
  const h = hover !== null ? d?.meses[hover] : null;

  if (d?.vip) return <Tarjeta titulo="Asistencia mensual"><p className="text-sm text-slate-500">Empleado VIP: no registra asistencia, por eso no se calcula su porcentaje.</p></Tarjeta>;
  return (
    <Tarjeta
      titulo={<span>Asistencia mensual {anio} {d?.total.asistencia != null && <span className="ml-2 text-sm font-normal text-slate-500">· promedio del año {d.total.asistencia} %</span>}</span>}
      acciones={<>
        <Selector value={anio} onChange={(e) => setAnio(Number(e.target.value))} className="w-24 py-1">
          {[anioActual, anioActual - 1, anioActual - 2].map((a) => <option key={a} value={a}>{a}</option>)}
        </Selector>
        <Boton tam="sm" variante="fantasma" onClick={() => setTabla(!tabla)} aria-pressed={tabla}><Table2 className="size-4" />{tabla ? 'Ver gráfica' : 'Ver tabla'}</Boton>
      </>}>
      {!d ? <Cargando /> : !puntos.length ? (
        <p className="py-6 text-center text-sm text-slate-500">No hay días laborables registrados en {anio} (revisa la jornada y la fecha de ingreso).</p>
      ) : tabla ? (
        <Tabla columnas={['Mes', 'Días laborables', 'Asistió', 'Justificados', 'Asistencia', 'Con justificados']}>
          {d.meses.filter((m) => m.esperados).map((m) => (
            <tr key={m.mes}><Td className="capitalize">{MES_LARGO[m.mes - 1]}</Td><Td>{m.esperados}</Td><Td>{m.asistidos}</Td><Td>{m.justificados}</Td>
              <Td className="font-medium">{m.asistencia} %</Td><Td>{m.con_justificadas} %</Td></tr>
          ))}
        </Tabla>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img"
            aria-label={`Porcentaje de asistencia por mes en ${anio}. ${puntos.map((p) => `${MES_LARGO[p.mes - 1]}: ${p.asistencia} %`).join('; ')}.`}
            onMouseLeave={() => setHover(null)}>
            {/* Rejilla y eje Y (recesivos) */}
            {[0, 25, 50, 75, 100].map((v) => (
              <g key={v}>
                <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} stroke={REJILLA} strokeWidth={1} />
                <text x={M.l - 8} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-slate-400 text-[11px]">{v} %</text>
              </g>
            ))}
            {MESES.map((m, i) => <text key={m} x={x(i)} y={H - 8} textAnchor="middle" className={cn('text-[11px]', hover === i ? 'fill-slate-700 font-semibold' : 'fill-slate-400')}>{m}</text>)}
            {/* Área (lavado ~10 %), línea de 2 px y marcadores con anillo del color de fondo */}
            <path d={area} fill={SERIE} opacity={0.1} />
            <path d={linea} fill="none" stroke={SERIE} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {hover !== null && h?.asistencia != null && <line x1={x(hover)} x2={x(hover)} y1={M.t} y2={y(0)} stroke="#94a3b8" strokeWidth={1} />}
            {puntos.map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.asistencia!)} r={hover === p.i ? 6 : 4} fill={SERIE} stroke="#fff" strokeWidth={2} />)}
            {/* Etiqueta solo al final de la línea */}
            {ultimo && <text x={x(ultimo.i) + 10} y={y(ultimo.asistencia!)} dominantBaseline="middle" className="fill-slate-700 text-[12px] font-semibold">{ultimo.asistencia} %</text>}
            {/* Zonas de detección por mes (más grandes que la marca) */}
            {MESES.map((_, i) => <rect key={i} x={x(i) - (W - M.l - M.r) / 22} y={M.t} width={(W - M.l - M.r) / 11} height={H - M.t - M.b} fill="transparent" onMouseEnter={() => setHover(i)} />)}
          </svg>
          {h && h.esperados > 0 && hover !== null && (
            <div className="pointer-events-none absolute top-2 z-10 w-52 rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-lg"
              style={{ left: `${(x(hover) / W) * 100}%`, transform: hover > 7 ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }}>
              <p className="mb-1 font-semibold capitalize text-slate-800">{MES_LARGO[hover]} {anio}</p>
              <p className="flex items-center justify-between text-slate-600"><span className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: SERIE }} />Asistencia</span><b className="text-slate-900">{h.asistencia} %</b></p>
              <p className="flex justify-between text-slate-500"><span>Días con entrada</span><span>{h.asistidos} de {h.esperados}</span></p>
              <p className="flex justify-between text-slate-500"><span>Ausencias justificadas</span><span>{h.justificados}</span></p>
              <p className="flex justify-between text-slate-500"><span>Con justificadas</span><span>{h.con_justificadas} %</span></p>
            </div>
          )}
          <p className="mt-1 text-xs text-slate-500">Días con marcación de entrada sobre los días laborables de su jornada (sin feriados). Pasa el cursor por cada mes para ver el detalle.</p>
        </div>
      )}
    </Tarjeta>
  );
}
