import { hora12 } from '../../lib/formato';
import { ChevronRight, Copy, Download, ExternalLink, FileSpreadsheet, List, Network, Pencil, Plus, Printer, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FotoProtegida } from '../../components/Compartidos';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Aviso, Boton, Campo, Cargando, Casilla, cn, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import CargaEstructura from './CargaEstructura';

const TIPO_UNIDAD: Record<string, string> = { direccion: 'Dirección ejecutiva', departamento: 'Departamento', seccion: 'Sección', otro: 'Otro' };
const TIPO_JORNADA: Record<string, string> = { diurna: 'Diurna', nocturna: 'Nocturna', mixta: 'Mixta', especial: 'Especial' };
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export default function Estructura() {
  return (
    <>
      <Encabezado titulo="Organigrama" descripcion="Direcciones ejecutivas, departamentos y secciones, con su responsable y su secretaría o recepción. Las jornadas están en Catálogos." />
      <Unidades />
    </>
  );
}

function Unidades() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const [viendo, setViendo] = useState<string | null>(null);
  const [vista, setVista] = useState<'diagrama' | 'lista'>('diagrama');
  const [cargando, setCargando] = useState(false);
  const cargar = () => api.get('/estructura/unidades').then(setFilas);
  useEffect(() => { cargar(); }, []);
  if (!filas) return <Cargando />;

  const hijos = (padre: string | null) => filas.filter((u) => (u.padre_id ?? null) === padre);
  const Nodo = ({ u, nivel }: { u: any; nivel: number }) => (
    <>
      <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 hover:bg-slate-50" style={{ paddingLeft: 8 + nivel * 24 }}>
        <div className="flex flex-wrap items-center gap-2">
          {nivel > 0 && <ChevronRight className="size-4 text-slate-300" />}
          <button onClick={() => setViendo(u.id)} className={cn('font-medium hover:text-blue-800 hover:underline', !u.activo && 'text-slate-400 line-through')}>{u.nombre}</button>
          <Insignia color={u.tipo === 'direccion' ? 'azul' : u.tipo === 'departamento' ? 'verde' : 'gris'}>{TIPO_UNIDAD[u.tipo]}</Insignia>
          <span className="text-xs text-slate-500">{u.trabajadores} trabajadores{u.responsable ? ` · Responsable: ${u.responsable}` : ''}{u.secretaria ? ` · Secretaría: ${u.secretaria}` : ''}</span>
        </div>
        <div className="flex gap-1">
          <Boton tam="sm" variante="fantasma" onClick={() => setEditando({ padre_id: u.id, tipo: u.tipo === 'direccion' ? 'departamento' : 'seccion' })}><Plus className="size-3.5" />Subunidad</Boton>
          <Boton tam="sm" variante="fantasma" onClick={() => setEditando(u)}><Pencil className="size-3.5" /></Boton>
        </div>
      </div>
      {hijos(u.id).map((h) => <Nodo key={h.id} u={h} nivel={nivel + 1} />)}
    </>
  );

  return (
    <Tarjeta titulo="Organigrama" acciones={<>
      <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm">
        {([['diagrama', 'Diagrama', Network], ['lista', 'Lista', List]] as const).map(([k, t, I]) => (
          <button key={k} onClick={() => setVista(k)} className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1', vista === k ? 'bg-white font-medium text-blue-800 shadow-sm' : 'text-slate-500')}><I className="size-3.5" />{t}</button>
        ))}
      </div>
      <Boton tam="sm" variante="secundario" onClick={() => setCargando(true)}><FileSpreadsheet className="size-4" />Cargar desde Excel</Boton>
      <Boton tam="sm" onClick={() => setEditando({ tipo: 'direccion' })}><Plus className="size-4" />Nueva unidad</Boton>
    </>}>
      {filas.length === 0 ? <p className="text-sm text-slate-500">Crea la primera dirección ejecutiva.</p>
        : vista === 'diagrama' ? <OrganigramaMermaid unidades={filas} alEditar={setViendo} />
        : hijos(null).map((u) => <Nodo key={u.id} u={u} nivel={0} />)}
      {viendo && <DetalleUnidad unidad={filas.find((x) => x.id === viendo)} todas={filas}
        alEditar={(u) => { setViendo(null); setEditando(u); }} alCerrar={() => setViendo(null)} />}
      <CargaEstructura entidad="unidades" abierto={cargando} alCerrar={() => setCargando(false)} alTerminar={cargar} />
      {editando && <FormUnidad u={editando} todas={filas} alCerrar={(ok) => { setEditando(null); if (ok) cargar(); }} />}
    </Tarjeta>
  );
}

/** Personas que trabajan en la unidad (y, si se pide, en sus subunidades). */
function DetalleUnidad({ unidad, todas, alEditar, alCerrar }: { unidad: any; todas: any[]; alEditar: (u: any) => void; alCerrar: () => void }) {
  const [empleados, setEmpleados] = useState<any[] | null>(null);
  const [subunidades, setSubunidades] = useState(false);
  const [buscar, setBuscar] = useState('');
  useEffect(() => { api.get('/empleados?estado=activo').then(setEmpleados); }, []);
  // La unidad y todas sus descendientes
  const ids = useMemo(() => {
    const r = new Set<string>([unidad.id]);
    let creció = true;
    while (creció) { creció = false; for (const u of todas) if (u.padre_id && r.has(u.padre_id) && !r.has(u.id)) { r.add(u.id); creció = true; } }
    return r;
  }, [unidad, todas]);
  if (!unidad) return null;
  const nombreUnidad = (id: string) => todas.find((u) => u.id === id)?.nombre ?? '';
  const lista = (empleados ?? []).filter((e) => (subunidades ? ids.has(e.unidad_id) : e.unidad_id === unidad.id)
    && (!buscar || `${e.nombres} ${e.apellidos} ${e.cedula} ${e.cargo ?? ''}`.toLowerCase().includes(buscar.toLowerCase())));
  const marca = (id: string) => (id === unidad.responsable_id ? 'Responsable' : id === unidad.secretaria_id ? 'Secretaría' : null);
  lista.sort((a, b) => (marca(b.id) ? 1 : 0) - (marca(a.id) ? 1 : 0));
  return (
    <Modal abierto ancho="lg" titulo={unidad.nombre} alCerrar={alCerrar}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <Insignia color={unidad.tipo === 'direccion' ? 'azul' : unidad.tipo === 'departamento' ? 'verde' : 'gris'}>{TIPO_UNIDAD[unidad.tipo]}</Insignia>
          {unidad.responsable && <span>Responsable: <b>{unidad.responsable}</b></span>}
          {unidad.secretaria && <span>· Secretaría: <b>{unidad.secretaria}</b></span>}
          <Boton tam="sm" variante="secundario" className="ml-auto" onClick={() => alEditar(unidad)}><Pencil className="size-3.5" />Editar unidad</Boton>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Entrada className="w-64 py-1.5" placeholder="Buscar persona o cargo" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          {ids.size > 1 && <Casilla etiqueta={`Incluir sus ${ids.size - 1} subunidades`} checked={subunidades} onChange={setSubunidades} />}
          <span className="ml-auto inline-flex items-center gap-1 text-sm text-slate-500"><Users className="size-4" />{empleados ? lista.length : '…'} persona{lista.length === 1 ? '' : 's'}</span>
        </div>
        {!empleados ? <Cargando /> : !lista.length ? (
          <p className="py-6 text-center text-sm text-slate-500">No hay personas activas asignadas{subunidades ? '' : ' directamente'} a esta unidad. Se asignan en la ficha de cada empleado (campo Unidad).</p>
        ) : (
          <ul className="grid max-h-[55vh] gap-2 overflow-y-auto sm:grid-cols-2">
            {lista.map((e) => (
              <li key={e.id}>
                <Link to={`/rrhh/empleados/${e.id}`} className="flex items-center gap-3 rounded-lg border border-slate-200 p-2.5 hover:border-blue-300 hover:bg-blue-50/50">
                  <FotoProtegida ruta={e.tiene_foto ? `/empleados/${e.id}/foto` : null} alt="" className="size-10 shrink-0 rounded-full" />
                  <span className="min-w-0 text-sm">
                    <span className="block truncate font-medium text-slate-900">{e.nombres} {e.apellidos}</span>
                    <span className="block truncate text-xs text-slate-500">{e.cargo || 'Sin cargo'}{subunidades && e.unidad_id !== unidad.id ? ` · ${nombreUnidad(e.unidad_id)}` : ''}</span>
                  </span>
                  {marca(e.id) && <span className="ml-auto"><Insignia color="azul">{marca(e.id)}</Insignia></span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function FormUnidad({ u, todas, alCerrar }: { u: any; todas: any[]; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({ nombre: u.nombre ?? '', tipo: u.tipo ?? 'departamento', codigo: u.codigo ?? '', padre_id: u.padre_id ?? '', activo: u.activo ?? true,
    responsable_id: u.responsable_id ?? '', secretaria_id: u.secretaria_id ?? '' });
  const [emps, setEmps] = useState<any[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/empleados?estado=activo').then(setEmps).catch(() => {}); }, []);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    const datos = { ...d, padre_id: d.padre_id || null, codigo: d.codigo || null, responsable_id: d.responsable_id || null, secretaria_id: d.secretaria_id || null };
    try { u.id ? await api.put(`/estructura/unidades/${u.id}`, datos) : await api.post('/estructura/unidades', datos); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }
  const opcionesEmp = emps.map((x) => <option key={x.id} value={x.id}>{x.apellidos}, {x.nombres}{x.cargo ? ` · ${x.cargo}` : ''}</option>);
  return (
    <Modal abierto titulo={u.id ? `Editar ${u.nombre}` : 'Nueva unidad'} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Tipo"><Selector value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })}>{Object.entries(TIPO_UNIDAD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector></Campo>
          <Campo etiqueta="Código"><Entrada value={d.codigo} onChange={(e) => setD({ ...d, codigo: e.target.value })} /></Campo>
        </div>
        <Campo etiqueta="Unidad superior">
          <Selector value={d.padre_id} onChange={(e) => setD({ ...d, padre_id: e.target.value })}>
            <option value="">— (nivel superior)</option>{todas.filter((x) => x.id !== u.id).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </Selector>
        </Campo>
        <Campo etiqueta="Responsable (jefe del área)">
          <Selector value={d.responsable_id} onChange={(e) => setD({ ...d, responsable_id: e.target.value })}><option value="">—</option>{opcionesEmp}</Selector>
        </Campo>
        <Campo etiqueta="Secretaría o recepción del área" ayuda="Recibe el aviso cuando llega una visita para esta área.">
          <Selector value={d.secretaria_id} onChange={(e) => setD({ ...d, secretaria_id: e.target.value })}><option value="">—</option>{opcionesEmp}</Selector>
        </Campo>
        <Casilla etiqueta="Activa" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Modal>
  );
}

/** Texto seguro para etiquetas de Mermaid (sin comillas ni símbolos que rompan la sintaxis). */
const limpio = (t: string) => t.replace(/["<>{}[\]|#;`]/g, ' ').replace(/\s+/g, ' ').trim();

/** Código Mermaid del organigrama (también sirve para pegarlo en diagrams.net: Organizar → Insertar → Mermaid). */
function codigoMermaid(unidades: any[]) {
  const id = (u: any) => `u${u.id.replace(/-/g, '').slice(0, 12)}`;
  const lineas = ['flowchart TB'];
  for (const u of unidades.filter((x) => x.activo)) {
    const partes = [`<b>${limpio(u.nombre)}</b>`, limpio(TIPO_UNIDAD[u.tipo])];
    if (u.responsable) partes.push(`Responsable: ${limpio(u.responsable)}`);
    partes.push(`${u.trabajadores} trabajadores`);
    lineas.push(`  ${id(u)}["${partes.join('<br/>')}"]:::${u.tipo}`);
  }
  for (const u of unidades.filter((x) => x.activo && x.padre_id)) {
    const p = unidades.find((x) => x.id === u.padre_id && x.activo);
    if (p) lineas.push(`  ${id(p)} --> ${id(u)}`);
  }
  lineas.push('  classDef direccion fill:#1e3a8a,stroke:#1e3a8a,color:#fff', '  classDef departamento fill:#dbeafe,stroke:#2563eb,color:#0f172a',
    '  classDef seccion fill:#f8fafc,stroke:#94a3b8,color:#0f172a', '  classDef otro fill:#f1f5f9,stroke:#cbd5e1,color:#0f172a');
  return lineas.join('\n');
}

function OrganigramaMermaid({ unidades, alEditar }: { unidades: any[]; alEditar: (id: string) => void }) {
  const caja = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  const [copiado, setCopiado] = useState(false);
  const codigo = useMemo(() => codigoMermaid(unidades), [unidades]);

  useEffect(() => {
    let vivo = true;
    import('mermaid').then(async ({ default: mermaid }) => {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'loose', theme: 'base', flowchart: { htmlLabels: true, curve: 'step' },
        themeVariables: { fontFamily: 'Inter, Segoe UI, sans-serif', fontSize: '14px', lineColor: '#64748b' } });
      try {
        const r = await mermaid.render(`org${Date.now()}`, codigo);
        if (vivo) { setSvg(r.svg); setError(''); }
      } catch (e) { if (vivo) setError((e as Error).message); }
    });
    return () => { vivo = false; };
  }, [codigo]); // eslint-disable-line react-hooks/exhaustive-deps

  function descargar() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    a.download = 'organigrama.svg';
    a.click();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Boton tam="sm" variante="secundario" onClick={descargar} disabled={!svg}><Download className="size-3.5" />Descargar SVG</Boton>
        <Boton tam="sm" variante="secundario" onClick={() => { navigator.clipboard?.writeText(codigo.split('\n').filter((l) => !l.includes(' click ')).join('\n')); setCopiado(true); }}>
          <Copy className="size-3.5" />{copiado ? 'Código copiado' : 'Copiar código Mermaid'}
        </Boton>
        <a href="https://app.diagrams.net/" target="_blank" rel="noreferrer"><Boton tam="sm" variante="secundario"><ExternalLink className="size-3.5" />Abrir diagrams.net</Boton></a>
        <Boton tam="sm" variante="fantasma" onClick={() => window.print()}><Printer className="size-3.5" />Imprimir</Boton>
      </div>
      <p className="text-xs text-slate-500">Haz clic en una caja para ver quiénes trabajan en esa unidad (y editarla). Para diseñarlo en diagrams.net: copia el código, ve a Organizar → Insertar → Avanzado → Mermaid y pégalo.</p>
      {error ? <Aviso>No se pudo dibujar el organigrama: {error}</Aviso>
        : !svg ? <Cargando texto="Dibujando el organigrama…" />
        : <div ref={caja} className="overflow-auto rounded-lg border border-slate-200 bg-white p-4 [&_.node]:cursor-pointer [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-none" dangerouslySetInnerHTML={{ __html: svg }}
          onClick={(e) => {
            // Un solo manejador para todo el diagrama: la caja tocada se identifica por su id (flowchart-u<12 caracteres>-N)
            const g = (e.target as Element).closest('g.node');
            const m = g && /-u([0-9a-f]{12})-/.exec(g.id);
            const u = m && unidades.find((x) => x.id.replace(/-/g, '').startsWith(m[1]));
            if (u) alEditar(u.id);
          }} />}
    </div>
  );
}

export function Jornadas() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const cargar = () => api.get('/estructura/jornadas').then(setFilas);
  useEffect(() => { cargar(); }, []);
  if (!filas) return <Cargando />;
  return (
    <Tarjeta titulo="Jornadas" acciones={<Boton tam="sm" onClick={() => setEditando({})}><Plus className="size-4" />Nueva jornada</Boton>}>
      <Tabla columnas={['Nombre', 'Tipo', 'Horario', 'Almuerzo', 'Tolerancia', 'Días', 'Trabajadores', '']} vacio={!filas.length}>
        {filas.map((j) => (
          <tr key={j.id}>
            <Td className="font-medium">{j.nombre} {!j.activo && <Insignia>Inactiva</Insignia>}</Td>
            <Td><Insignia color="azul">{TIPO_JORNADA[j.tipo] ?? j.tipo}</Insignia></Td>
            <Td>{hora12(j.entrada)} – {hora12(j.salida)}</Td>
            <Td>{j.marcar_almuerzo === false ? <span className="text-slate-400">No marca</span> : j.almuerzo_inicio ? `${hora12(j.almuerzo_inicio)} – ${hora12(j.almuerzo_fin)}` : '—'}{j.almuerzo_minutos ? <span className="block text-xs text-slate-500">{j.almuerzo_minutos} min permitidos</span> : null}</Td>
            <Td>{j.tolerancia_min} min</Td>
            <Td>{j.dias.map((n: number) => DIAS[n - 1]).join(', ')}</Td>
            <Td>{j.trabajadores}</Td>
            <Td><Boton tam="sm" variante="fantasma" onClick={() => setEditando(j)}><Pencil className="size-3.5" /></Boton></Td>
          </tr>
        ))}
      </Tabla>
      {editando && <FormJornada j={editando} alCerrar={(ok) => { setEditando(null); if (ok) cargar(); }} />}
    </Tarjeta>
  );
}

function FormJornada({ j, alCerrar }: { j: any; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({
    nombre: j.nombre ?? '', entrada: j.entrada ?? '08:00', salida: j.salida ?? '17:00', almuerzo_inicio: j.almuerzo_inicio ?? '12:00',
    almuerzo_fin: j.almuerzo_fin ?? '13:00', tolerancia_min: j.tolerancia_min ?? 5, dias: (j.dias ?? [1, 2, 3, 4, 5]) as number[], activo: j.activo ?? true, tipo: j.tipo ?? 'diurna',
    marcar_almuerzo: j.marcar_almuerzo ?? true, almuerzo_minutos: j.almuerzo_minutos ?? '',
  });
  const [error, setError] = useState('');
  async function enviar(e: FormEvent) {
    e.preventDefault();
    const conAlmuerzo = d.marcar_almuerzo;
    const datos = { ...d, tolerancia_min: Number(d.tolerancia_min), almuerzo_inicio: conAlmuerzo ? d.almuerzo_inicio || null : null, almuerzo_fin: conAlmuerzo ? d.almuerzo_fin || null : null,
      almuerzo_minutos: d.almuerzo_minutos === '' ? null : Number(d.almuerzo_minutos) };
    try { j.id ? await api.put(`/estructura/jornadas/${j.id}`, datos) : await api.post('/estructura/jornadas', datos); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }
  const h = (k: 'entrada' | 'salida' | 'almuerzo_inicio' | 'almuerzo_fin') => ({ type: 'time', value: d[k], onChange: (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value }) });
  return (
    <Modal abierto titulo={j.id ? `Editar ${j.nombre}` : 'Nueva jornada'} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} placeholder="Diurna 8:00 a 17:00" /></Campo>
        <Campo etiqueta="Tipo de jornada" ayuda="Código de Trabajo: diurna máx. 8 h/día y 48 h/semana; nocturna 7 h y 42 h; mixta 7.5 h y 45 h.">
          <Selector value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })}>
            {Object.entries(TIPO_JORNADA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Selector>
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Entrada"><Entrada required {...h('entrada')} /></Campo>
          <Campo etiqueta="Salida"><Entrada required {...h('salida')} /></Campo>
        </div>
        <div className="space-y-3 rounded-lg bg-slate-50 p-3">
          <Casilla etiqueta="En este turno se marca inicio y fin de almuerzo" checked={d.marcar_almuerzo} onChange={(v) => setD({ ...d, marcar_almuerzo: v })} />
          {d.marcar_almuerzo ? (
            <div className="grid grid-cols-3 gap-3">
              <Campo etiqueta="Inicio de almuerzo"><Entrada required {...h('almuerzo_inicio')} /></Campo>
              <Campo etiqueta="Fin de almuerzo"><Entrada required {...h('almuerzo_fin')} /></Campo>
              <Campo etiqueta="Minutos permitidos" ayuda="Vacío = la diferencia entre las dos horas.">
                <Entrada type="number" min={0} max={240} value={d.almuerzo_minutos} onChange={(e) => setD({ ...d, almuerzo_minutos: e.target.value })} />
              </Campo>
            </div>
          ) : <p className="text-xs text-slate-500">Los empleados solo marcarán entrada y salida.</p>}
        </div>
        <Campo etiqueta="Tolerancia para tardanza (minutos)"><Entrada type="number" min={0} max={120} value={d.tolerancia_min} onChange={(e) => setD({ ...d, tolerancia_min: Number(e.target.value) })} /></Campo>
        <div>
          <p className="mb-1 text-sm font-medium text-slate-700">Días laborables</p>
          <div className="flex flex-wrap gap-1.5">
            {DIAS.map((t, i) => {
              const n = i + 1, on = d.dias.includes(n);
              return <button type="button" key={t} onClick={() => setD({ ...d, dias: on ? d.dias.filter((x) => x !== n) : [...d.dias, n].sort() })}
                className={cn('rounded-lg px-3 py-1.5 text-sm', on ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600')}>{t}</button>;
            })}
          </div>
        </div>
        <Casilla etiqueta="Activa" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Modal>
  );
}
