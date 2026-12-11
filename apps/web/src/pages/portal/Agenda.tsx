import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { NuevaSolicitud } from '../../components/Solicitudes';
import { Boton, Cargando, cn, Encabezado, Insignia, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';
import { COLOR_TIPO, hoyISO, sumarDias, TIPO_CORTO, TIPO_MARCACION, hora12 } from '../../lib/formato';

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const lunes = (iso: string) => sumarDias(iso, -((new Date(`${iso}T12:00:00`).getDay() + 6) % 7));

export default function Agenda() {
  const [vista, setVista] = useState<'mes' | 'semana'>('mes');
  const [ref, setRef] = useState(hoyISO());
  const [datos, setDatos] = useState<{ marcaciones: any[]; incidencias: any[]; solicitudes: any[]; feriados?: any[] } | null>(null);
  const [justificar, setJustificar] = useState<null | { codigo?: string; fecha?: string }>(null);

  const { desde, hasta, dias, titulo } = useMemo(() => {
    if (vista === 'semana') {
      const d = lunes(ref);
      const ds = Array.from({ length: 7 }, (_, i) => sumarDias(d, i));
      return { desde: d, hasta: ds[6], dias: ds, titulo: `Semana del ${new Date(`${d}T12:00:00`).toLocaleDateString('es-PA', { day: 'numeric', month: 'long' })}` };
    }
    const primero = `${ref.slice(0, 7)}-01`;
    const ultimo = sumarDias(`${sumarDias(primero, 32).slice(0, 7)}-01`, -1);
    const ini = lunes(primero);
    const n = Math.ceil((Number(ultimo.slice(8)) + (new Date(`${primero}T12:00:00`).getDay() + 6) % 7) / 7) * 7;
    return { desde: primero, hasta: ultimo, dias: Array.from({ length: n }, (_, i) => sumarDias(ini, i)),
      titulo: new Date(`${primero}T12:00:00`).toLocaleDateString('es-PA', { month: 'long', year: 'numeric' }) };
  }, [vista, ref]);

  const cargar = () => { setDatos(null); api.get(`/portal/agenda?desde=${desde}&hasta=${hasta}`).then(setDatos).catch(() => setDatos({ marcaciones: [], incidencias: [], solicitudes: [] })); };
  useEffect(() => { cargar(); }, [desde, hasta]); // eslint-disable-line react-hooks/exhaustive-deps

  const porDia = useMemo(() => {
    const m: Record<string, { marcas: any[]; incidencia?: any; solicitudes: any[]; feriado?: any }> = {};
    const de = (f: string) => (m[f] ??= { marcas: [], solicitudes: [] });
    for (const x of datos?.marcaciones ?? []) de(x.fecha).marcas.push(x);
    for (const x of datos?.incidencias ?? []) de(x.fecha).incidencia = x;
    for (const f of datos?.feriados ?? []) de(f.fecha).feriado = f;
    for (const s of datos?.solicitudes ?? []) for (let f = s.fecha_inicio; f <= s.fecha_fin; f = sumarDias(f, 1)) if (f >= desde && f <= hasta) de(f).solicitudes.push(s);
    return m;
  }, [datos, desde, hasta]);
  const hoy = hoyISO();
  // Desde el calendario solo se justifica lo de los últimos 3 días; lo anterior, con «Nueva solicitud»
  const limiteJustificar = sumarDias(hoy, -3);
  const mover = (n: number) => setRef(vista === 'semana' ? sumarDias(ref, 7 * n) : `${sumarDias(`${ref.slice(0, 7)}-15`, 30 * n).slice(0, 7)}-01`);
  const pendientes = (datos?.incidencias ?? []).filter((i) => !i.solicitud).length;

  return (
    <>
      <Encabezado titulo="Mi agenda" descripcion="Tus marcaciones, tardanzas, ausencias y solicitudes. Desde el calendario justificas hasta 3 días atrás; lo anterior, con «Nueva solicitud»."
        acciones={<Boton onClick={() => setJustificar({})}><Plus className="size-4" />Nueva solicitud</Boton>} />
      {pendientes > 0 && <p className="mb-3 text-sm text-amber-700">Tienes {pendientes} {pendientes === 1 ? 'incidencia' : 'incidencias'} sin justificar en este periodo.</p>}
      <Tarjeta
        titulo={<span className="capitalize">{titulo}</span>}
        acciones={<>
          <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm">
            {(['semana', 'mes'] as const).map((v) => (
              <button key={v} onClick={() => setVista(v)} className={cn('rounded-md px-3 py-1 capitalize', vista === v ? 'bg-white font-medium text-blue-800 shadow-sm' : 'text-slate-500')}>{v}</button>
            ))}
          </div>
          <Boton variante="secundario" tam="sm" onClick={() => mover(-1)} aria-label="Anterior"><ChevronLeft className="size-4" /></Boton>
          <Boton variante="secundario" tam="sm" onClick={() => setRef(hoyISO())}>Hoy</Boton>
          <Boton variante="secundario" tam="sm" onClick={() => mover(1)} aria-label="Siguiente"><ChevronRight className="size-4" /></Boton>
        </>}
      >
        {!datos ? <Cargando /> : (
          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200">
            {DIAS.map((d) => <div key={d} className="bg-slate-50 py-1.5 text-center text-xs font-semibold text-slate-500">{d}</div>)}
            {dias.map((d) => {
              const fuera = vista === 'mes' && d.slice(0, 7) !== desde.slice(0, 7);
              const x = porDia[d];
              const inc = x?.incidencia;
              return (
                <div key={d} className={cn('bg-white p-1.5', vista === 'semana' ? 'min-h-52' : 'min-h-28', fuera && 'bg-slate-50/60 opacity-50',
                  inc && !inc.solicitud && 'bg-rose-50/60')}>
                  <p className={cn('mb-1 text-xs font-medium', d === hoy ? 'inline-grid size-6 place-items-center rounded-full bg-blue-700 text-white' : 'text-slate-500')}>{Number(d.slice(8))}</p>
                  <div className="space-y-1">
                    {x?.feriado && <div className="truncate rounded bg-violet-50 px-1 text-[11px] font-medium text-violet-800" title={x.feriado.nombre}>{x.feriado.nombre}</div>}
                    {(x?.marcas ?? []).map((m) => (
                      <div key={m.id} className="flex flex-wrap items-center gap-1 text-[11px]">
                        <span className="font-semibold text-slate-700">{hora12(m.hora)}</span>
                        <Insignia color={COLOR_TIPO[m.tipo]}>{vista === 'semana' ? TIPO_MARCACION[m.tipo] : TIPO_CORTO[m.tipo]}</Insignia>
                      </div>
                    ))}
                    {(x?.solicitudes ?? []).map((s) => (
                      <div key={s.id} className={cn('truncate rounded px-1 text-[11px]', s.estado === 'aprobada' ? 'bg-blue-50 text-blue-800' : 'bg-amber-50 text-amber-800')} title={`#${s.numero} ${s.proceso} (${s.estado})`}>
                        {s.proceso}
                      </div>
                    ))}
                    {inc && !inc.solicitud && (
                      <div className="space-y-0.5">
                        <Insignia color="rojo">{inc.tipo === 'tardanza' ? `Tardanza ${inc.minutos} min` : 'Ausencia'}</Insignia>
                        {d >= limiteJustificar
                          ? <button className="block text-[11px] font-medium text-blue-700 hover:underline"
                              onClick={() => setJustificar({ codigo: inc.tipo === 'tardanza' ? 'tardanza' : 'ausencia', fecha: d })}>Justificar</button>
                          : <p className="text-[10px] leading-tight text-slate-500" title="Desde el calendario solo se justifica hasta 3 días atrás. Usa «Nueva solicitud».">Más de 3 días: usa «Nueva solicitud»</p>}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-3 text-xs text-slate-500">Las tardanzas y ausencias se calculan con tu jornada; los feriados (en morado) no cuentan.</p>
      </Tarjeta>
      {justificar && <NuevaSolicitud preset={justificar} alCerrar={(ok) => { setJustificar(null); if (ok) cargar(); }} />}
    </>
  );
}
