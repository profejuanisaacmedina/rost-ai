import { AlertTriangle, Clock, Coffee, LogOut, ScanFace, ShieldAlert, UserCheck, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Cargando, Encabezado, Indicador, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaLarga } from '../../lib/formato';
import { useSesion } from '../../lib/sesion';

export default function Inicio() {
  const { yo } = useSesion();
  const [d, setD] = useState<any>(null);
  useEffect(() => { api.get('/panel').then(setD); }, []);
  if (!d) return <Cargando />;
  const k = d.indicadores;
  const maxSemana = Math.max(1, ...d.semana.map((x: any) => x.entradas));
  const maxDep = Math.max(1, ...d.porDependencia.map((x: any) => x.trabajadores));

  return (
    <>
      <Encabezado titulo={`Hola, ${yo?.nombre.split(' ')[0]}`} descripcion={`${yo?.empresa?.nombre} · ${fechaLarga(d.fecha)}`} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Indicador titulo="Empleados activos" valor={k.activos} icono={<Users className="size-5" />} detalle={`${k.con_rostro} con rostro registrado`} />
        <Indicador titulo="Presentes ahora" valor={k.presentes} color="emerald" icono={<UserCheck className="size-5" />} detalle={`${k.activos ? Math.round((k.presentes / k.activos) * 100) : 0} % del personal`} />
        <Indicador titulo="Tardanzas hoy" valor={k.tardanzas} color="amber" icono={<Clock className="size-5" />} detalle="Entrada después de la tolerancia" />
        <Indicador titulo="Sin marcar" valor={k.sin_marcar} color="slate" icono={<AlertTriangle className="size-5" />} detalle="Aún no registran entrada" />
        <Indicador titulo="En almuerzo" valor={k.almuerzo} color="blue" icono={<Coffee className="size-5" />} />
        <Indicador titulo="Ya salieron" valor={k.salieron} color="slate" icono={<LogOut className="size-5" />} />
        <Indicador titulo="Sin rostro" valor={k.activos - k.con_rostro} color="rose" icono={<ScanFace className="size-5" />} detalle="No pueden marcar" />
        <Indicador titulo="Intentos fallidos" valor={k.intentos_24h} color="rose" icono={<ShieldAlert className="size-5" />} detalle="Últimas 24 horas" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Tarjeta titulo="Entradas de los últimos 14 días">
          <div className="flex h-48 items-end gap-1.5">
            {d.semana.map((x: any) => (
              <div key={x.fecha} className="flex flex-1 flex-col items-center gap-1" title={`${x.fecha}: ${x.entradas}`}>
                <span className="text-[10px] text-slate-500">{x.entradas || ''}</span>
                <div className="w-full rounded-t bg-blue-600" style={{ height: `${(x.entradas / maxSemana) * 150}px`, minHeight: x.entradas ? 4 : 1 }} />
                <span className="text-[10px] text-slate-400">{x.fecha.slice(8)}</span>
              </div>
            ))}
          </div>
        </Tarjeta>
        <Tarjeta titulo="Presencia por dependencia">
          {d.porDependencia.length === 0 ? <p className="text-sm text-slate-500">Sin empleados activos.</p> : (
            <ul className="space-y-3">
              {d.porDependencia.map((x: any) => (
                <li key={x.nombre}>
                  <div className="mb-1 flex justify-between text-sm"><span className="font-medium text-slate-700">{x.nombre}</span><span className="text-slate-500">{x.presentes} / {x.trabajadores}</span></div>
                  <div className="h-2 rounded-full bg-slate-100">
                    <div className="h-2 rounded-full bg-blue-200" style={{ width: `${(x.trabajadores / maxDep) * 100}%` }}>
                      <div className="h-2 rounded-full bg-blue-700" style={{ width: `${x.trabajadores ? (x.presentes / x.trabajadores) * 100 : 0}%` }} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>
    </>
  );
}
