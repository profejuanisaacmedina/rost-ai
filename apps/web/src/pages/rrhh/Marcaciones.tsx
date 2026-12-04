import { FileSpreadsheet, MapPin, Plus, Printer, ShieldAlert } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { FotoProtegida, Mapa } from '../../components/Compartidos';
import {
  AreaTexto, Aviso, Boton, Campo, Cargando, cn, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td,
} from '../../components/ui';
import { api } from '../../lib/api';
import { COLOR_TIPO, hoyISO, sumarDias, TIPO_MARCACION, hora12 } from '../../lib/formato';
import { useSesion } from '../../lib/sesion';

const AGRUPAR: [string, string][] = [
  ['', 'Sin agrupar'], ['pais', 'País'], ['provincia', 'Provincia'], ['distrito', 'Distrito'], ['corregimiento', 'Corregimiento'],
  ['dependencia', 'Instalación / dependencia'], ['direccion', 'Dirección ejecutiva'], ['departamento', 'Departamento'],
  ['seccion', 'Sección'], ['empleado', 'Empleado'],
];

export default function Marcaciones() {
  const { puede } = useSesion();
  const [pestana, setPestana] = useState<'marcaciones' | 'intentos'>('marcaciones');
  const [f, setF] = useState({ desde: sumarDias(hoyISO(), -6), hasta: hoyISO(), dependencia: '', unidad: '', provincia: '', tipo: '', buscar: '', agrupar: '' });
  const [datos, setDatos] = useState<{ filas: any[]; grupos: any[] | null } | null>(null);
  const [error, setError] = useState('');
  const [cat, setCat] = useState<{ deps: any[]; unis: any[]; provs: any[] }>({ deps: [], unis: [], provs: [] });
  const [detalle, setDetalle] = useState<any>(null);
  const [manual, setManual] = useState(false);

  useEffect(() => {
    Promise.all([api.get('/estructura/dependencias'), api.get('/estructura/unidades'), api.get('/catalogos/provincias')])
      .then(([deps, unis, provs]) => setCat({ deps, unis, provs }));
  }, []);

  const consulta = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();
  const cargar = () => { setDatos(null); setError(''); api.get(`/marcaciones?${consulta}`).then(setDatos).catch((e) => setError(e.message)); };
  useEffect(() => {
    const t = setTimeout(cargar, 250);
    return () => clearTimeout(t);
  }, [consulta]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <>
      <Encabezado titulo="Marcaciones" descripcion="Registros con foto, ubicación y agrupaciones por territorio u organización."
        acciones={<>
          {puede('marcaciones.manual') && <Boton variante="secundario" onClick={() => setManual(true)}><Plus className="size-4" />Marcación manual</Boton>}
          <Boton variante="secundario" onClick={() => window.print()}><Printer className="size-4" />Imprimir / PDF</Boton>
          <a href={`/api/marcaciones/excel?${consulta}`}><Boton><FileSpreadsheet className="size-4" />Exportar Excel</Boton></a>
        </>} />

      <div className="no-imprimir mb-4 flex gap-1 border-b border-slate-200">
        {([['marcaciones', 'Marcaciones'], ['intentos', 'Intentos fallidos']] as const).map(([k, t]) => (
          <button key={k} onClick={() => setPestana(k)} className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium', pestana === k ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-500 hover:text-slate-700')}>{t}</button>
        ))}
      </div>

      {pestana === 'intentos' ? <Intentos /> : (
        <>
          <Tarjeta className="no-imprimir mb-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Campo etiqueta="Desde"><Entrada type="date" value={f.desde} onChange={set('desde')} /></Campo>
              <Campo etiqueta="Hasta"><Entrada type="date" value={f.hasta} onChange={set('hasta')} /></Campo>
              <Campo etiqueta="Buscar empleado"><Entrada placeholder="Nombre o cédula" value={f.buscar} onChange={set('buscar')} /></Campo>
              <Campo etiqueta="Tipo">
                <Selector value={f.tipo} onChange={set('tipo')}><option value="">Todos</option>{Object.entries(TIPO_MARCACION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector>
              </Campo>
              <Campo etiqueta="Provincia">
                <Selector value={f.provincia} onChange={set('provincia')}><option value="">Todas</option>{cat.provs.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</Selector>
              </Campo>
              <Campo etiqueta="Dependencia">
                <Selector value={f.dependencia} onChange={set('dependencia')}><option value="">Todas</option>{cat.deps.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</Selector>
              </Campo>
              <Campo etiqueta="Unidad">
                <Selector value={f.unidad} onChange={set('unidad')}><option value="">Todas</option>{cat.unis.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</Selector>
              </Campo>
              <Campo etiqueta="Agrupar por">
                <Selector value={f.agrupar} onChange={set('agrupar')}>{AGRUPAR.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector>
              </Campo>
            </div>
          </Tarjeta>

          {error && <Aviso>{error}</Aviso>}
          {!datos && !error && <Cargando />}
          {datos?.grupos && (
            <Tarjeta titulo={`Resumen por ${AGRUPAR.find(([k]) => k === f.agrupar)?.[1].toLowerCase()}`} className="mb-6">
              <Tabla columnas={['Grupo', 'Marcaciones', 'Empleados', 'Entradas', 'Salidas', 'Tardanzas']} vacio={!datos.grupos.length}>
                {datos.grupos.map((g) => (
                  <tr key={g.grupo}><Td className="font-medium">{g.grupo}</Td><Td>{g.marcaciones}</Td><Td>{g.empleados}</Td><Td>{g.entradas}</Td><Td>{g.salidas}</Td>
                    <Td>{g.tardanzas ? <Insignia color="ambar">{g.tardanzas}</Insignia> : 0}</Td></tr>
                ))}
              </Tabla>
            </Tarjeta>
          )}
          {datos && (
            <Tarjeta titulo={`${datos.filas.length} marcaciones`}>
              <Tabla columnas={['Fecha', 'Hora', 'Empleado', 'Tipo', 'Dependencia', 'Unidad', 'Tardanza', 'Verificación', '']} vacio={!datos.filas.length}>
                {datos.filas.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <Td>{m.fecha}</Td><Td className="font-medium">{hora12(m.hora)}{m.tipo_marcado !== m.tipo && <span className="block text-[11px] font-normal text-amber-700" title="Solo hubo dos marcaciones ese día: la segunda cuenta como salida">marcada como {TIPO_MARCACION[m.tipo_marcado]?.toLowerCase()}</span>}</Td>
                    <Td><span className="font-medium text-slate-900">{m.apellidos}, {m.nombres}</span><span className="block text-xs text-slate-500">{m.cedula}</span></Td>
                    <Td><Insignia color={COLOR_TIPO[m.tipo]}>{TIPO_MARCACION[m.tipo]}</Insignia></Td>
                    <Td>{m.dependencia ?? '—'}</Td><Td>{m.unidad ?? '—'}</Td>
                    <Td>{m.tardanza_min ? <Insignia color="ambar">{m.tardanza_min} min</Insignia> : ''}</Td>
                    <Td>{m.metodo === 'manual' ? <Insignia color="gris">Manual</Insignia> : <span className="text-xs text-slate-500">Rostro {m.similitud != null ? `${Math.round(m.similitud * 100)} %` : ''}</span>}</Td>
                    <Td>{(m.tiene_foto || m.lat != null || m.observacion) && (
                      <button className="no-imprimir inline-flex items-center gap-1 text-sm font-medium text-blue-700 hover:underline" onClick={() => setDetalle(m)}>
                        <MapPin className="size-3.5" />Ver
                      </button>)}
                    </Td>
                  </tr>
                ))}
              </Tabla>
            </Tarjeta>
          )}
        </>
      )}

      <Modal abierto={!!detalle} alCerrar={() => setDetalle(null)} ancho="lg" titulo={detalle ? `${detalle.nombres} ${detalle.apellidos} · ${TIPO_MARCACION[detalle.tipo]} · ${detalle.fecha} ${hora12(detalle.hora)}` : ''}>
        {detalle && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-sm font-medium text-slate-700">Foto de la marcación</p>
              {detalle.tiene_foto ? <FotoProtegida ruta={`/marcaciones/${detalle.id}/foto`} alt="Foto de la marcación" espejo className="aspect-[3/4] w-full rounded-lg" />
                : <Aviso tipo="info">Marcación sin foto{detalle.metodo === 'manual' ? ' (manual)' : ''}.</Aviso>}
              {detalle.observacion && <p className="mt-2 text-sm text-slate-600">Observación: {detalle.observacion}</p>}
            </div>
            <div>
              <p className="mb-1 text-sm font-medium text-slate-700">Ubicación</p>
              {detalle.lat != null ? <Mapa lat={detalle.lat} lng={detalle.lng} alto={320} /> : <Aviso tipo="info">El dispositivo no compartió la ubicación.</Aviso>}
              {detalle.precision_m != null && <p className="mt-1 text-xs text-slate-500">Precisión aproximada: {Math.round(detalle.precision_m)} m</p>}
            </div>
          </div>
        )}
      </Modal>
      {manual && <MarcacionManual alCerrar={(ok) => { setManual(false); if (ok) cargar(); }} />}
    </>
  );
}

function Intentos() {
  const [filas, setFilas] = useState<any[] | null>(null);
  useEffect(() => { api.get('/marcaciones/intentos').then(setFilas); }, []);
  if (!filas) return <Cargando />;
  return (
    <Tarjeta titulo={<span className="inline-flex items-center gap-2"><ShieldAlert className="size-4 text-rose-600" />Intentos fallidos (últimos 300)</span>}>
      <Tabla columnas={['Fecha y hora', 'Empleado', 'Acción', 'Motivo', 'Detalle para RRHH']} vacio={!filas.length}>
        {filas.map((i) => (
          <tr key={i.id}>
            <Td>{i.fecha_hora}</Td>
            <Td>{i.nombre ? <><span className="font-medium">{i.nombre}</span><span className="block text-xs text-slate-500">{i.cedula}</span></> : '—'}</Td>
            <Td>{{ marcar: 'Marcar', entrar: 'Entrar', enrolar: 'Registro de rostro' }[i.proposito as string] ?? i.proposito}</Td>
            <Td className="whitespace-normal">{i.motivo}</Td>
            <Td className="whitespace-normal text-xs text-slate-500">{i.detalle ? Object.entries(i.detalle).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join(' · ') : ''}</Td>
          </tr>
        ))}
      </Tabla>
    </Tarjeta>
  );
}

function MarcacionManual({ alCerrar }: { alCerrar: (ok: boolean) => void }) {
  const [emps, setEmps] = useState<any[]>([]);
  const [d, setD] = useState({ empleado_id: '', tipo: 'entrada', fecha: hoyISO(), hora: '08:00', observacion: '' });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => { api.get('/empleados?estado=activo').then(setEmps); }, []);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setError('');
    try { await api.post('/marcaciones/manual', d); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }
  return (
    <Modal abierto titulo="Marcación manual" alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <Aviso tipo="info">Úsala solo cuando el empleado no pudo marcar (falla del dispositivo, misión, etc.). Queda registrado quién la hizo.</Aviso>
        <Campo etiqueta="Empleado">
          <Selector required value={d.empleado_id} onChange={(e) => setD({ ...d, empleado_id: e.target.value })}>
            <option value="">Elige…</option>{emps.map((x) => <option key={x.id} value={x.id}>{x.apellidos}, {x.nombres} · {x.cedula}</option>)}
          </Selector>
        </Campo>
        <div className="grid grid-cols-3 gap-3">
          <Campo etiqueta="Tipo"><Selector value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })}>{Object.entries(TIPO_MARCACION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector></Campo>
          <Campo etiqueta="Fecha"><Entrada type="date" required value={d.fecha} onChange={(e) => setD({ ...d, fecha: e.target.value })} /></Campo>
          <Campo etiqueta="Hora"><Entrada type="time" required value={d.hora} onChange={(e) => setD({ ...d, hora: e.target.value })} /></Campo>
        </div>
        <Campo etiqueta="Motivo"><AreaTexto required rows={3} value={d.observacion} onChange={(e) => setD({ ...d, observacion: e.target.value })} /></Campo>
        {error && <Aviso>{error}</Aviso>}
        <Boton cargando={enviando}>Registrar</Boton>
      </form>
    </Modal>
  );
}
