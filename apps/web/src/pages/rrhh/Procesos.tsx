import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { FlujoDiagrama } from '../../components/Solicitudes';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Casilla, Encabezado, Entrada, Insignia, Modal, Selector } from '../../components/ui';
import { api } from '../../lib/api';

const CATEGORIA: Record<string, string> = { incidencia: 'Incidencia', documento: 'Certificación', otro: 'Otra' };
const PERIODO: Record<string, string> = { anio: 'año', mes: 'mes', evento: 'evento' };
const ROLES: [string, string][] = [['jefe', 'Jefe inmediato'], ['director', 'Director (jefe del jefe)'], ['rrhh', 'Analista de RRHH']];

export default function Procesos() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const cargar = () => api.get('/solicitudes/config/procesos').then(setFilas);
  useEffect(() => { cargar(); }, []);
  if (!filas) return <Cargando />;
  return (
    <>
      <Encabezado titulo="Procesos y flujos" descripcion="Por dónde pasa cada solicitud, quién la atiende y en cuánto tiempo. El último paso de RRHH decide si se aplica, se descuenta o se archiva."
        acciones={<Boton onClick={() => setEditando({ flujo: [{ rol: 'jefe', nombre: 'Jefe inmediato' }, { rol: 'rrhh', nombre: 'Analista de RRHH' }] })}><Plus className="size-4" />Nuevo proceso</Boton>} />
      <div className="space-y-4">
        {filas.map((p) => (
          <article key={p.id} className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${p.activo ? '' : 'opacity-60'}`}>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-slate-900">{p.nombre} {!p.activo && <Insignia>Inactivo</Insignia>}</h3>
                <p className="text-sm text-slate-500">{p.descripcion}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Insignia color="azul">{CATEGORIA[p.categoria]}</Insignia>
                {p.requiere_evidencia && <Insignia color="ambar">Exige evidencia</Insignia>}
                {p.saldo_concepto && <Insignia color="verde">{p.saldo_signo === 1 ? 'Suma a' : 'Resta de'} {p.saldo_concepto}</Insignia>}
                {p.limite_cantidad && <Insignia color="azul">Máx. {Number(p.limite_cantidad)} {p.unidad === 'horas' ? 'h' : 'días'} por {PERIODO[p.limite_periodo]}</Insignia>}
                {!p.remunerado && <Insignia color="ambar">No remunerado</Insignia>}
                <span className="text-slate-500">{p.tiempo_min_horas}–{p.tiempo_max_horas} h por paso</span>
                {p.pendientes > 0 && <Insignia color="ambar">{p.pendientes} pendientes</Insignia>}
                {p.horas_promedio != null && <span className="text-slate-500">Promedio de cierre: {p.horas_promedio} h</span>}
                <Boton tam="sm" variante="secundario" onClick={() => setEditando(p)}><Pencil className="size-3.5" />Editar</Boton>
              </div>
            </div>
            <FlujoDiagrama flujo={p.flujo} />
            {p.base_legal && <p className="mt-2 text-xs text-slate-500">Base legal: {p.base_legal}</p>}
            {p.analistas.length > 0 && <p className="mt-2 text-xs text-slate-500">Analistas asignados: {p.analistas.map((a: any) => a.nombre).join(', ')}</p>}
          </article>
        ))}
      </div>
      {editando && <FormProceso p={editando} alCerrar={(ok) => { setEditando(null); if (ok) cargar(); }} />}
    </>
  );
}

function FormProceso({ p, alCerrar }: { p: any; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({
    nombre: p.nombre ?? '', descripcion: p.descripcion ?? '', categoria: p.categoria ?? 'incidencia', unidad: p.unidad ?? 'dias',
    requiere_evidencia: p.requiere_evidencia ?? false, saldo: p.saldo_concepto ? `${p.saldo_concepto}:${p.saldo_signo}` : '',
    tiempo_min_horas: p.tiempo_min_horas ?? 4, tiempo_max_horas: p.tiempo_max_horas ?? 48, activo: p.activo ?? true, orden: p.orden ?? 100,
    limite_cantidad: p.limite_cantidad ?? '', limite_periodo: p.limite_periodo ?? '', remunerado: p.remunerado ?? true, base_legal: p.base_legal ?? '',
  });
  const [flujo, setFlujo] = useState<{ rol: string; nombre: string }[]>(p.flujo ?? []);
  const [analistas, setAnalistas] = useState<string[]>((p.analistas ?? []).map((a: any) => a.id));
  const [usuarios, setUsuarios] = useState<any[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/solicitudes/config/analistas').then(setUsuarios).catch(() => {}); }, []);

  const mover = (i: number, k: number) => { const f = [...flujo]; [f[i], f[i + k]] = [f[i + k], f[i]]; setFlujo(f); };
  async function enviar(e: FormEvent) {
    e.preventDefault();
    const [concepto, signo] = d.saldo ? d.saldo.split(':') : [null, null];
    const datos = { ...d, saldo_concepto: concepto, saldo_signo: signo ? Number(signo) : null, flujo, analistas,
      tiempo_min_horas: Number(d.tiempo_min_horas), tiempo_max_horas: Number(d.tiempo_max_horas), orden: Number(d.orden),
      limite_cantidad: d.limite_cantidad === '' ? null : Number(d.limite_cantidad), limite_periodo: d.limite_periodo || null };
    try { p.id ? await api.put(`/solicitudes/config/procesos/${p.id}`, datos) : await api.post('/solicitudes/config/procesos', datos); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }

  return (
    <Modal abierto ancho="xl" titulo={p.id ? `Editar: ${p.nombre}` : 'Nuevo proceso'} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo etiqueta="Nombre" className="sm:col-span-2"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
          <Campo etiqueta="Categoría">
            <Selector value={d.categoria} onChange={(e) => setD({ ...d, categoria: e.target.value })}>{Object.entries(CATEGORIA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector>
          </Campo>
          <Campo etiqueta="Descripción para el empleado" className="sm:col-span-3"><AreaTexto rows={2} value={d.descripcion} onChange={(e) => setD({ ...d, descripcion: e.target.value })} /></Campo>
          <Campo etiqueta="Se mide en">
            <Selector value={d.unidad} onChange={(e) => setD({ ...d, unidad: e.target.value })}><option value="dias">Días</option><option value="horas">Horas</option><option value="ninguna">No aplica</option></Selector>
          </Campo>
          <Campo etiqueta="Efecto en saldos al aplicar">
            <Selector value={d.saldo} onChange={(e) => setD({ ...d, saldo: e.target.value })}>
              <option value="">Ninguno</option><option value="vacaciones:-1">Resta de vacaciones</option><option value="vacaciones:1">Suma a vacaciones</option>
              <option value="compensatorio:1">Suma a compensatorio</option><option value="compensatorio:-1">Resta de compensatorio</option>
              <option value="incapacidad:-1">Resta de incapacidad</option>
              <option value="permisos:-1">Resta de permisos (horas)</option>
            </Selector>
          </Campo>
          <Campo etiqueta="Orden en la lista"><Entrada type="number" value={d.orden} onChange={(e) => setD({ ...d, orden: Number(e.target.value) })} /></Campo>
          <Campo etiqueta="Tiempo mínimo por paso (horas)" ayuda="Tiempo esperado de atención."><Entrada type="number" min={0} value={d.tiempo_min_horas} onChange={(e) => setD({ ...d, tiempo_min_horas: Number(e.target.value) })} /></Campo>
          <Campo etiqueta="Tiempo máximo por paso (horas)" ayuda="Pasado este tiempo, la solicitud se marca vencida."><Entrada type="number" min={1} value={d.tiempo_max_horas} onChange={(e) => setD({ ...d, tiempo_max_horas: Number(e.target.value) })} /></Campo>
          <div className="flex flex-col justify-end gap-2 pb-1">
            <Casilla etiqueta="Exige evidencia adjunta" checked={d.requiere_evidencia} onChange={(v) => setD({ ...d, requiere_evidencia: v })} />
            <Casilla etiqueta="Activo" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />
          </div>
        </div>

        <div className="grid gap-4 rounded-lg bg-slate-50 p-3 sm:grid-cols-4">
          <p className="text-sm font-semibold text-slate-800 sm:col-span-4">Límite permitido (opcional)</p>
          <Campo etiqueta={`Cantidad (${d.unidad === 'horas' ? 'horas' : 'días'})`}>
            <Entrada type="number" min={0} step="0.5" value={d.limite_cantidad} onChange={(e) => setD({ ...d, limite_cantidad: e.target.value })} placeholder="Sin límite" />
          </Campo>
          <Campo etiqueta="Por">
            <Selector value={d.limite_periodo} onChange={(e) => setD({ ...d, limite_periodo: e.target.value })}>
              <option value="">—</option><option value="evento">Evento (cada solicitud)</option><option value="mes">Mes</option><option value="anio">Año</option>
            </Selector>
          </Campo>
          <Campo etiqueta="Base legal o reglamento" className="sm:col-span-2"><Entrada value={d.base_legal} onChange={(e) => setD({ ...d, base_legal: e.target.value })} placeholder="Ej.: Código de Trabajo, art. 54" /></Campo>
          <div className="sm:col-span-4"><Casilla etiqueta="Remunerado (si no, se marca para descuento en nómina)" checked={d.remunerado} onChange={(v) => setD({ ...d, remunerado: v })} /></div>
        </div>

        <div>
          <p className="mb-2 text-sm font-semibold text-slate-800">Pasos de aprobación (en orden)</p>
          <div className="space-y-2">
            {flujo.map((paso, i) => (
              <div key={i} className="grid items-center gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-[2rem_1fr_1fr_auto]">
                <span className="text-center text-sm font-semibold text-slate-500">{i + 1}</span>
                <Selector value={paso.rol} onChange={(e) => setFlujo(flujo.map((x, j) => j === i ? { ...x, rol: e.target.value } : x))}>
                  {ROLES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Selector>
                <Entrada placeholder="Nombre del paso (ej. Analista de vacaciones)" value={paso.nombre} onChange={(e) => setFlujo(flujo.map((x, j) => j === i ? { ...x, nombre: e.target.value } : x))} />
                <div className="flex gap-1">
                  <Boton type="button" tam="sm" variante="fantasma" disabled={i === 0} onClick={() => mover(i, -1)}><ArrowUp className="size-3.5" /></Boton>
                  <Boton type="button" tam="sm" variante="fantasma" disabled={i === flujo.length - 1} onClick={() => mover(i, 1)}><ArrowDown className="size-3.5" /></Boton>
                  <Boton type="button" tam="sm" variante="fantasma" onClick={() => setFlujo(flujo.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></Boton>
                </div>
              </div>
            ))}
          </div>
          <Boton type="button" tam="sm" variante="secundario" className="mt-2" onClick={() => setFlujo([...flujo, { rol: 'rrhh', nombre: 'Analista de RRHH' }])}><Plus className="size-3.5" />Agregar paso</Boton>
          <div className="mt-3"><FlujoDiagrama flujo={flujo.filter((x) => x.nombre)} /></div>
          <p className="mt-2 text-xs text-slate-500">Si un paso no tiene a quién asignarse (por ejemplo, el empleado no tiene jefe registrado), se omite y queda anotado en el historial.</p>
        </div>

        <div>
          <p className="mb-1 text-sm font-semibold text-slate-800">Analistas de RRHH que atienden este proceso</p>
          <p className="mb-2 text-xs text-slate-500">Si no eliges ninguno, lo atiende cualquier usuario de RRHH con alcance sobre el empleado.</p>
          <div className="flex flex-wrap gap-1.5">
            {analistas.map((id) => (
              <span key={id} className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs text-blue-800">
                {usuarios.find((u) => u.id === id)?.nombre ?? '…'}<button type="button" onClick={() => setAnalistas(analistas.filter((x) => x !== id))}><X className="size-3" /></button>
              </span>
            ))}
          </div>
          <Selector className="mt-2 max-w-sm" value="" onChange={(e) => e.target.value && !analistas.includes(e.target.value) && setAnalistas([...analistas, e.target.value])}>
            <option value="">+ Agregar analista…</option>{usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre} ({u.rol})</option>)}
          </Selector>
        </div>
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar proceso</Boton>
      </form>
    </Modal>
  );
}
