import { useEffect, useState } from 'react';
import { DetalleSolicitud, TablaSolicitudes } from '../../components/Solicitudes';
import { Campo, Cargando, Casilla, Encabezado, Entrada, Indicador, Selector, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';
import { useSesion } from '../../lib/sesion';
import { fechaHora } from '../../lib/formato';
import { hoyISO, sumarDias } from '../../lib/formato';
import { AlertTriangle, CheckCircle2, Clock, PenLine, XCircle } from 'lucide-react';

export default function SolicitudesRRHH() {
  const [f, setF] = useState({ estado: '', proceso: '', desde: sumarDias(hoyISO(), -60), hasta: hoyISO(), vencidas: false });
  const [filas, setFilas] = useState<any[] | null>(null);
  const [procesos, setProcesos] = useState<any[]>([]);
  const [abierta, setAbierta] = useState<string | null>(null);
  useEffect(() => { api.get('/solicitudes/procesos').then(setProcesos); }, []);
  const q = new URLSearchParams({ ...(f.estado && { estado: f.estado }), ...(f.proceso && { proceso: f.proceso }), desde: f.desde, hasta: f.hasta, ...(f.vencidas && { vencidas: '1' }) }).toString();
  const cargar = () => { setFilas(null); api.get(`/solicitudes?${q}`).then(setFilas); };
  useEffect(() => { cargar(); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = (e: string) => filas?.filter((s) => s.estado === e).length ?? 0;
  // Resoluciones que esperan la firma del Jefe de Recursos Humanos
  const { puede } = useSesion();
  const [porFirmar, setPorFirmar] = useState<any[]>([]);
  const cargarPorFirmar = () => { if (puede('documentos.firmar')) api.get('/resoluciones/por-firmar').then(setPorFirmar).catch(() => setPorFirmar([])); };
  useEffect(cargarPorFirmar, [abierta]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Encabezado titulo="Solicitudes" descripcion="Todas las solicitudes de los empleados a tu cargo, con su paso actual y tiempos." />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Indicador titulo="Pendientes" valor={n('pendiente')} color="amber" icono={<Clock className="size-5" />} />
        <Indicador titulo="Vencidas" valor={filas?.filter((s) => s.vencida).length ?? 0} color="rose" icono={<AlertTriangle className="size-5" />} detalle="Superaron el tiempo máximo" />
        <Indicador titulo="Aprobadas" valor={n('aprobada')} color="emerald" icono={<CheckCircle2 className="size-5" />} />
        <Indicador titulo="Rechazadas" valor={n('rechazada')} color="slate" icono={<XCircle className="size-5" />} />
      </div>
      {porFirmar.length > 0 && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-900"><PenLine className="size-4" />Resoluciones por firmar ({porFirmar.length})</p>
          <ul className="divide-y divide-amber-100 text-sm">
            {porFirmar.map((r) => (
              <li key={r.solicitud_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>Resolución No.{r.numero} · <b>{r.empleado}</b> · solicitud #{r.solicitud_numero}
                  <span className="text-slate-500"> · preparada por {r.preparado_por ?? '—'} el {fechaHora(r.preparado)}</span></span>
                <button type="button" onClick={() => setAbierta(r.solicitud_id)} className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-medium text-white hover:bg-amber-700">Revisar y firmar</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Tarjeta>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <Campo etiqueta="Desde"><Entrada type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} /></Campo>
          <Campo etiqueta="Hasta"><Entrada type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} /></Campo>
          <Campo etiqueta="Estado">
            <Selector value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })}>
              <option value="">Todos</option><option value="pendiente">Pendientes</option><option value="aprobada">Aprobadas</option>
              <option value="rechazada">Rechazadas</option><option value="anulada">Anuladas</option>
            </Selector>
          </Campo>
          <Campo etiqueta="Tipo">
            <Selector value={f.proceso} onChange={(e) => setF({ ...f, proceso: e.target.value })}>
              <option value="">Todos</option>{procesos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </Selector>
          </Campo>
          <div className="pb-2"><Casilla etiqueta="Solo vencidas" checked={f.vencidas} onChange={(v) => setF({ ...f, vencidas: v })} /></div>
        </div>
        {!filas ? <Cargando /> : <TablaSolicitudes filas={filas} conEmpleado alAbrir={setAbierta} />}
      </Tarjeta>
      {abierta && <DetalleSolicitud id={abierta} alCerrar={(c) => { setAbierta(null); if (c) cargar(); }} />}
    </>
  );
}
