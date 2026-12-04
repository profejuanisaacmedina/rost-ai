// Recepción de visitas (con lo nuevo de Visitas-QR): visitante registrado por documento (sus datos y su última visita),
// motivo de catálogo, etiqueta con QR para dar salida escaneándola, detalle de la visita y salida automática.
import { AlertTriangle, Camera, DoorOpen, History, IdCard, Loader2, LogOut, Printer, QrCode, Repeat, Search, UserPlus, UserRound, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FotoProtegida } from '../../components/Compartidos';
import EscanerDocumento, { interpretarDocumento, type DatosDocumento } from '../../components/EscanerDocumento';
import FotoCaptura from '../../components/FotoCaptura';
import { Telefono } from '../../components/Telefono';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Casilla, cn, Encabezado, Entrada, Insignia, Modal, Selector, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';
import { imprimirEtiqueta } from '../../lib/etiqueta';
import { duracion, fechaCorta, fechaHoraLocal, hora12, hoyISO, TIPO_DOC } from '../../lib/formato';
import { useSesion } from '../../lib/sesion';

export interface Destinos {
  unidades: { id: string; nombre: string; secretaria?: string | null }[];
  empleados: { id: string; nombres: string; apellidos: string; cargo: string | null; unidad_id: string | null; unidad: string | null }[];
  motivos: { id: string; nombre: string }[];
}

const VACIO = {
  tipo_documento: 'cedula', numero_documento: '', nombres: '', apellidos: '', sexo: '', nacionalidad: '', fecha_nacimiento: '',
  procedencia: '', telefono: '', unidad_id: '', empleado_id: '', motivo_id: '', observacion: '',
};

export default function Visitas() {
  const { yo } = useSesion();
  const [destinos, setDestinos] = useState<Destinos>({ unidades: [], empleados: [], motivos: [] });
  const [lista, setLista] = useState<any[] | null>(null);
  const [filtro, setFiltro] = useState<'dentro' | 'todas'>('dentro');
  const [buscar, setBuscar] = useState('');
  const [fecha, setFecha] = useState(hoyISO());
  const [detalle, setDetalle] = useState<any | null>(null);
  const [salidaQr, setSalidaQr] = useState(false);
  const [porSalir, setPorSalir] = useState<any | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'error' | 'info'; texto: string } | null>(null);
  const cargar = () => api.get(`/visitas?desde=${fecha}&hasta=${fecha}${filtro === 'dentro' ? '&estado=dentro' : ''}${buscar ? `&buscar=${encodeURIComponent(buscar)}` : ''}`)
    .then(setLista).catch(() => setLista([]));
  useEffect(() => { api.get('/visitas/destinos').then(setDestinos); }, []);
  useEffect(() => { const t = setTimeout(cargar, 250); return () => clearTimeout(t); }, [filtro, buscar, fecha]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Al leer el QR de una etiqueta, trae la visita para confirmar su salida. */
  async function salidaPorQr(id: string) {
    setSalidaQr(false); setAviso(null);
    try { setPorSalir(await api.get(`/visitas/${id}`)); } catch (e) { setAviso({ tipo: 'error', texto: (e as Error).message }); }
  }
  async function imprimir(v: any) {
    try { await imprimirEtiqueta({ ...v, persona_visitada: v.visita_a }, yo?.empresa?.nombre ?? ''); }
    catch (e) { setAviso({ tipo: 'error', texto: (e as Error).message }); }
  }

  return (
    <>
      <Encabezado titulo="Recepción de visitas" descripcion="Escanea la cédula, la licencia de conducir o el pasaporte para llenar los datos en segundos. Se avisa a la persona visitada y a la secretaría del área." />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <NuevaVisita destinos={destinos} alRegistrar={cargar} alImprimir={imprimir} />
        <Tarjeta titulo={<span className="inline-flex items-center gap-2"><DoorOpen className="size-4" />Visitas</span>} acciones={<>
          <Boton tam="sm" variante="secundario" onClick={() => { setSalidaQr(true); setAviso(null); }} title="Escanear la etiqueta de una visita para registrar su salida">
            <QrCode className="size-4" />Salida por QR
          </Boton>
          <Entrada type="date" aria-label="Fecha" value={fecha} max={hoyISO()} onChange={(e) => setFecha(e.target.value || hoyISO())} className="w-40 py-1" />
          <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm" role="group" aria-label="Estado">
            {([['dentro', 'Adentro'], ['todas', 'Todas']] as const).map(([k, t]) => (
              <button key={k} onClick={() => setFiltro(k)} aria-pressed={filtro === k}
                className={cn('rounded-md px-3 py-1', filtro === k ? 'bg-white font-medium text-blue-800 shadow-sm' : 'text-slate-500')}>{t}</button>
            ))}
          </div>
        </>}>
          <div className="relative mb-3">
            <Search className="absolute left-3 top-2.5 size-4 text-slate-400" />
            <Entrada className="pl-9" placeholder="Buscar por nombre, documento, institución o persona visitada" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          </div>
          {aviso && <div className="mb-3"><Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso></div>}
          {!lista ? <Cargando /> : !lista.length ? (
            <p className="py-10 text-center text-sm text-slate-500">{filtro === 'dentro' ? 'No hay visitantes adentro.' : 'No hay visitas en esta fecha.'}</p>
          ) : (
            <>
              <p className="mb-1 text-xs text-slate-500">{lista.length} visita{lista.length === 1 ? '' : 's'}</p>
              <ul className="divide-y divide-slate-100">
                {lista.map((v) => (
                  <li key={v.id} className="flex gap-3 py-3">
                    <button onClick={() => setDetalle(v)} className="shrink-0" aria-label={`Ver detalle de ${v.nombres}`}>
                      <FotoVisita id={v.tiene_foto ? v.id : null} className="size-12 rounded-lg" />
                    </button>
                    <button onClick={() => setDetalle(v)} className="min-w-0 flex-1 text-left text-sm">
                      <p className="font-medium text-slate-900">{v.nombres} {v.apellidos ?? ''} <span className="font-normal text-slate-500">· {v.numero_documento}</span></p>
                      <p className="truncate text-slate-600">{v.visita_a ? `Visita a ${v.visita_a}` : ''}{v.visita_a && v.area ? ' · ' : ''}{v.area ?? ''}</p>
                      <p className="truncate text-xs text-slate-500">{v.motivo}{v.procedencia ? ` · ${v.procedencia}` : ''}</p>
                      <p className="text-xs text-slate-400">Entrada {hora12(v.entrada)}{v.salida ? ` · Salida ${hora12(v.salida)}${v.salida_automatica ? '' : ` (${duracion(v.minutos)})`}` : ''} · {v.registrado_por}</p>
                    </button>
                    <div className="flex items-center gap-1.5 self-center">
                      {!v.salida && (
                        <Boton tam="sm" variante="secundario" title="Imprimir etiqueta con QR" aria-label="Imprimir etiqueta" onClick={() => imprimir(v)}><Printer className="size-3.5" /></Boton>
                      )}
                      {v.salida ? (v.salida_automatica ? <Insignia color="ambar">Salida automática</Insignia> : <Insignia>Salió</Insignia>) : (
                        <Boton tam="sm" variante="secundario" onClick={async () => {
                          try { await api.post(`/visitas/${v.id}/salida`); cargar(); } catch (e) { setAviso({ tipo: 'error', texto: (e as Error).message }); }
                        }}><LogOut className="size-3.5" />Salida</Boton>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Tarjeta>
      </div>
      {detalle && <DetalleVisita visita={detalle} alCerrar={() => setDetalle(null)} />}
      {salidaQr && <EscanerDocumento alLeer={() => {}} alSalida={salidaPorQr} titulo="Escanear etiqueta para dar salida" alCerrar={() => setSalidaQr(false)} />}
      {porSalir && <ConfirmarSalida visita={porSalir} alCerrar={() => setPorSalir(null)}
        alHecho={(m) => { setPorSalir(null); setAviso({ tipo: 'exito', texto: m }); cargar(); }} />}
    </>
  );
}

/** Confirma y registra la salida de la visita leída por su etiqueta QR (con una observación opcional). */
function ConfirmarSalida({ visita: v, alCerrar, alHecho }: { visita: any; alCerrar: () => void; alHecho: (m: string) => void }) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [observacion, setObservacion] = useState('');
  const yaSalio = !!v.salida;
  async function marcar() {
    setEnviando(true); setError('');
    try {
      await api.post(`/visitas/${v.id}/salida`, { observacion: observacion.trim() || null });
      alHecho(`Salida registrada: ${v.nombres} ${v.apellidos ?? ''}.`);
    } catch (e) { setError((e as Error).message); setEnviando(false); }
  }
  return (
    <Modal abierto titulo="Registrar salida" alCerrar={alCerrar}>
      <div className="space-y-4">
        <div className="flex gap-3">
          <FotoVisita id={v.tiene_foto ? v.id : null} className="size-16 shrink-0 rounded-lg" />
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-slate-900">{v.nombres} {v.apellidos ?? ''}</p>
            <p className="text-slate-600">{TIPO_DOC[v.tipo_documento]} {v.numero_documento}</p>
            <p className="truncate text-slate-600">{v.area}{v.visita_a ? ` · ${v.visita_a}` : ''}</p>
            <p className="text-xs text-slate-500">Entrada {fechaHoraLocal(v.entrada)}</p>
          </div>
        </div>
        {yaSalio ? (
          <Aviso tipo="info">Esta visita ya tiene salida registrada ({v.salida_automatica ? 'automática' : fechaHoraLocal(v.salida)}).</Aviso>
        ) : (
          <Campo etiqueta="Observación (opcional)"><Entrada value={observacion} maxLength={500} onChange={(e) => setObservacion(e.target.value)} placeholder="Ej.: devolvió el gafete" /></Campo>
        )}
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar} disabled={enviando}>{yaSalio ? 'Cerrar' : 'Cancelar'}</Boton>
          {!yaSalio && <Boton cargando={enviando} onClick={marcar}><LogOut className="size-4" />Marcar salida</Boton>}
        </div>
      </div>
    </Modal>
  );
}

/** Foto del visitante (se descarga con la sesión; no es pública). */
export function FotoVisita({ id, className }: { id: string | null; className?: string }) {
  if (!id) return <div className={cn('grid place-items-center bg-slate-100 text-slate-400', className)}><UserRound className="size-1/2" /></div>;
  return <FotoProtegida ruta={`/visitas/${id}/foto`} alt="" className={className} />;
}

export function DetalleVisita({ visita: v, alCerrar }: { visita: any; alCerrar: () => void }) {
  const filas: [string, string | null | undefined][] = [
    ['Documento', `${TIPO_DOC[v.tipo_documento]} ${v.numero_documento}`], ['Sexo', v.sexo === 'M' ? 'Masculino' : v.sexo === 'F' ? 'Femenino' : null],
    ['Nacionalidad', v.nacionalidad], ['Fecha de nacimiento', v.fecha_nacimiento ? fechaCorta(v.fecha_nacimiento) : null],
    ['Empresa o institución', v.procedencia], ['Teléfono', v.telefono], ['Sede', v.sede], ['Área', v.area], ['Persona visitada', v.visita_a],
    ['Motivo', v.motivo], ['Detalle', v.detalle], ['Entrada', fechaHoraLocal(v.entrada)],
    ['Salida', v.salida ? `${fechaHoraLocal(v.salida)} · ${v.salida_automatica ? 'automática' : duracion(v.minutos)}` : 'Aún adentro'],
    ['Registrado por', v.registrado_por], ['Salida marcada por', v.salida ? v.salida_por : null], ['Observación de salida', v.observacion_salida],
  ];
  return (
    <Modal abierto titulo={`${v.nombres} ${v.apellidos ?? ''}`} alCerrar={alCerrar} ancho="lg">
      <div className="grid gap-5 sm:grid-cols-[160px_1fr]">
        <FotoVisita id={v.tiene_foto ? v.id : null} className="aspect-square w-40 rounded-xl" />
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
          {filas.filter(([, x]) => x).map(([k, x]) => (
            <div key={k}><dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{k}</dt><dd className="text-slate-900">{x}</dd></div>
          ))}
        </dl>
      </div>
    </Modal>
  );
}

/** Visitante ya registrado, encontrado por su documento. */
interface Conocido {
  id: string; tipo_documento: string; numero_documento: string; nombres: string; apellidos: string | null; sexo: string | null;
  nacionalidad: string | null; fecha_nacimiento: string | null; telefono: string | null; visitas_previas: number;
  ultima: { procedencia: string | null; unidad_id: string | null; area: string | null; motivo_id: string | null; motivo: string | null;
    empleado_id: string | null; visita_a: string | null; entrada: string; foto_id: string | null } | null;
  abierta: { id: string; entrada: string } | null;
}

/** Normaliza la cédula como la guarda el servidor ('08-0123-04567' → '8-123-4567'), para no repetir búsquedas. */
const claveDoc = (n: string) => n.trim().toUpperCase().split(/[\s-]+/).map((p) => (/^\d+$/.test(p) ? String(Number(p)) : p)).join('-');
const pareceDocumento = (n: string) => /^[0-9A-Z]{1,4}-\d{1,4}-\d{1,6}$/i.test(n.trim()) || /^[A-Z0-9]{6,12}$/i.test(n.trim());

function NuevaVisita({ destinos, alRegistrar, alImprimir }: { destinos: Destinos; alRegistrar: () => void; alImprimir: (v: any) => void }) {
  // Imprimir la etiqueta al registrar: se recuerda en este equipo
  const [autoEtiqueta, setAutoEtiqueta] = useState(() => localStorage.getItem('rostai.etiqueta') === 'si');
  useEffect(() => { localStorage.setItem('rostai.etiqueta', autoEtiqueta ? 'si' : 'no'); }, [autoEtiqueta]);
  const [d, setD] = useState(VACIO);
  const [foto, setFoto] = useState<string | null>(null);
  const [doc, setDoc] = useState<DatosDocumento | null>(null);
  const [conocido, setConocido] = useState<Conocido | null>(null);
  const [buscando, setBuscando] = useState(false);
  const buscado = useRef('');
  const lineaMrz = useRef('');
  const numeroRef = useRef<HTMLInputElement>(null);
  const [escanear, setEscanear] = useState(false);
  const [tomarFoto, setTomarFoto] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [version, setVersion] = useState(0);
  const set = (k: keyof typeof d) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));
  const personas = useMemo(() => destinos.empleados.filter((x) => !d.unidad_id || x.unidad_id === d.unidad_id), [destinos, d.unidad_id]);
  const enfocarArea = () => setTimeout(() => document.getElementById('campo-area')?.focus(), 0);

  // Búsqueda automática: al terminar de escribir una cédula o pasaporte completo se traen los datos del visitante
  useEffect(() => {
    const n = d.numero_documento;
    if (lineaMrz.current || n.includes('<') || !pareceDocumento(n) || claveDoc(n) === buscado.current) return;
    const t = setTimeout(() => buscarVisitante(n), 700);
    return () => clearTimeout(t);
  }, [d.numero_documento]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Completa el formulario con lo leído; si el documento ya está registrado, trae sus datos. */
  async function aplicar(leido: DatosDocumento) {
    setEscanear(false); setMsg(null);
    setDoc(leido.tipo === 'otro' ? null : leido);
    setD((x) => ({
      ...x, tipo_documento: leido.tipo, numero_documento: leido.numero || x.numero_documento,
      nombres: leido.nombres || x.nombres, apellidos: leido.apellidos || x.apellidos, sexo: leido.sexo || x.sexo,
      nacionalidad: leido.nacionalidad || x.nacionalidad, fecha_nacimiento: leido.nacimiento || x.fecha_nacimiento,
    }));
    const encontrado = await buscarVisitante(leido.numero, leido.cedula, !!leido.revisar_nombres);
    if (!encontrado) enfocarArea();
  }

  /** Busca al visitante por su documento (o por la cédula que trae el pasaporte) y completa sus datos. */
  async function buscarVisitante(numero: string, otro?: string, reemplazarNombres = false): Promise<boolean> {
    if (numero.trim().length < 4) return false;
    buscado.current = claveDoc(numero);
    setBuscando(true);
    const p = await api.get<Conocido | null>(`/visitas/documento/${encodeURIComponent(numero.trim())}${otro ? `?otro=${encodeURIComponent(otro)}` : ''}`).catch(() => null);
    setBuscando(false);
    if (buscado.current !== claveDoc(numero)) return false; // el número cambió mientras se buscaba
    setConocido(p);
    if (!p) return false;
    // Los datos guardados ganan sobre los escritos a medias; el nombre leído por OCR (pasaporte) se reemplaza por el ya confirmado
    setD((x) => ({
      ...x,
      tipo_documento: x.numero_documento && claveDoc(x.numero_documento) === claveDoc(p.numero_documento) ? p.tipo_documento : x.tipo_documento,
      nombres: reemplazarNombres || !x.nombres ? p.nombres : x.nombres,
      apellidos: reemplazarNombres || !x.apellidos ? p.apellidos ?? '' : x.apellidos,
      sexo: x.sexo || p.sexo || '', nacionalidad: x.nacionalidad || p.nacionalidad || '',
      fecha_nacimiento: x.fecha_nacimiento || p.fecha_nacimiento || '',
      telefono: x.telefono || p.telefono || '',
      procedencia: x.procedencia || p.ultima?.procedencia || '',
    }));
    setVersion((v) => v + 1); // el campo de teléfono toma el valor nuevo
    if (!p.abierta) enfocarArea();
    return true;
  }

  /** Copia el destino de la última visita (área, persona y motivo), si siguen disponibles. */
  function repetirUltima() {
    const u = conocido?.ultima;
    if (!u) return;
    const unidad = u.unidad_id && destinos.unidades.some((x) => x.id === u.unidad_id) ? u.unidad_id : '';
    const persona = u.empleado_id && destinos.empleados.some((x) => x.id === u.empleado_id) ? u.empleado_id : '';
    const motivo = u.motivo_id && destinos.motivos.some((x) => x.id === u.motivo_id) ? u.motivo_id : '';
    setD((x) => ({ ...x, unidad_id: unidad, empleado_id: persona, motivo_id: motivo }));
  }

  async function marcarSalidaAbierta() {
    if (!conocido?.abierta) return;
    try {
      await api.post(`/visitas/${conocido.abierta.id}/salida`);
      setConocido({ ...conocido, abierta: null });
      alRegistrar();
      enfocarArea();
    } catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
  }

  // Solo lo necesario del documento (no se guarda el contenido completo del código)
  const resumenDoc = (x: DatosDocumento | null) => x && JSON.stringify({ tipo: x.tipo, numero: x.numero, cedula: x.cedula, nacionalidad: x.nacionalidad, vence: x.vence });
  const vencido = !!doc?.vence && doc.vence < hoyISO();

  function limpiar() {
    setD(VACIO); setFoto(null); setDoc(null); setConocido(null); lineaMrz.current = ''; buscado.current = ''; setVersion((v) => v + 1);
    setTimeout(() => numeroRef.current?.focus(), 0);
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setMsg(null);
    try {
      const r = await api.post('/visitas', {
        ...d, visitante_id: conocido?.id ?? null, unidad_id: d.unidad_id || null, empleado_id: d.empleado_id || null, motivo_id: d.motivo_id || null,
        foto, datos_escaneados: resumenDoc(doc),
      });
      const aviso = r.notificados ? ` Se avisó a ${r.notificados} persona${r.notificados > 1 ? 's' : ''}.` : ' No hay a quién avisar: indica la secretaría del área en el Organigrama.';
      setMsg({ tipo: 'exito', texto: `Visita de ${d.nombres} ${d.apellidos} registrada a las ${hora12(r.entrada)}${r.nuevo ? ' (visitante nuevo)' : ''}.${aviso}` });
      if (autoEtiqueta) {
        alImprimir({ id: r.id, nombres: d.nombres, apellidos: d.apellidos, numero_documento: d.numero_documento, entrada: r.entrada, area: r.area, visita_a: r.visita_a });
      }
      limpiar();
      alRegistrar();
    } catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
    finally { setEnviando(false); }
  }

  const u = conocido?.ultima;
  return (
    <Tarjeta titulo={<span className="inline-flex items-center gap-2"><UserPlus className="size-4" />Nueva visita</span>}
      acciones={<Boton tam="sm" onClick={() => setEscanear(true)}><QrCode className="size-4" />Escanear cédula, licencia o pasaporte</Boton>}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[150px_1fr]">
          <Campo etiqueta="Documento">
            <Selector value={d.tipo_documento} onChange={set('tipo_documento')}><option value="cedula">Cédula</option><option value="pasaporte">Pasaporte</option><option value="otro">Otro</option></Selector>
          </Campo>
          <Campo etiqueta="Número" ayuda="Al escribirlo completo se buscan los datos del visitante. También acepta lector USB (Enter).">
            <div className="relative">
              <Entrada ref={numeroRef} required value={d.numero_documento} placeholder="8-123-4567"
                onChange={(e) => {
                  const v = e.target.value;
                  // Si cambia el documento deja de ser el visitante encontrado: se quitan sus datos para no mezclarlos con otra persona
                  if (conocido && claveDoc(v) !== claveDoc(conocido.numero_documento)) {
                    setConocido(null); buscado.current = ''; setVersion((n) => n + 1);
                    setD((x) => (doc ? { ...x, numero_documento: v } : { ...VACIO, tipo_documento: x.tipo_documento, numero_documento: v,
                      unidad_id: x.unidad_id, empleado_id: x.empleado_id, motivo_id: x.motivo_id, observacion: x.observacion }));
                  } else setD((x) => ({ ...x, numero_documento: v }));
                }}
                onBlur={() => { if (!lineaMrz.current && claveDoc(d.numero_documento) !== buscado.current) buscarVisitante(d.numero_documento); }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  if (d.numero_documento.length <= 8) { buscarVisitante(d.numero_documento); return; }
                  // Lector de pasaportes: escribe la 1.ª línea de la MRZ, Enter, y luego la 2.ª
                  if (!lineaMrz.current && /^P[<A-Z][A-Z]{3}/.test(d.numero_documento) && d.numero_documento.length >= 40) {
                    lineaMrz.current = d.numero_documento; setD({ ...d, numero_documento: '' }); return;
                  }
                  const texto = lineaMrz.current ? `${lineaMrz.current}\n${d.numero_documento}` : d.numero_documento;
                  lineaMrz.current = '';
                  aplicar(interpretarDocumento(texto));
                }} />
              {buscando && <Loader2 className="absolute right-3 top-2.5 size-4 animate-spin text-slate-400" aria-label="Buscando" />}
            </div>
          </Campo>
        </div>

        {doc && (
          <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-sm', vencido ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900')}>
            <IdCard className="size-4" />
            <span className="font-medium">{doc.tipo === 'pasaporte' ? `Pasaporte ${doc.numero}` : `Cédula ${doc.numero}`}</span>
            {doc.cedula && <span>· cédula {doc.cedula}</span>}
            {doc.nacionalidad && <span>· {doc.nacionalidad}</span>}
            {doc.vence && <span>· {vencido ? <b className="inline-flex items-center gap-1"><AlertTriangle className="size-3.5" />vencido el {fechaCorta(doc.vence)}</b> : `vigente hasta ${fechaCorta(doc.vence)}`}</span>}
            {doc.revisar_nombres && !conocido && <span className="w-full text-xs text-slate-600">Confirma los nombres: en el pasaporte se leen de una foto y pueden tener errores.</span>}
          </div>
        )}
        {conocido && (
          <div className={cn('flex gap-3 rounded-lg p-3 text-sm', conocido.abierta ? 'bg-amber-50 text-amber-900' : 'bg-sky-50 text-sky-900')}>
            <FotoVisita id={u?.foto_id ?? null} className="size-14 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="flex items-center gap-1.5 font-medium">
                {conocido.abierta ? <AlertTriangle className="size-4 shrink-0" /> : <History className="size-4 shrink-0" />}
                Visitante registrado · {TIPO_DOC[conocido.tipo_documento]} {conocido.numero_documento} · {conocido.visitas_previas} visita{conocido.visitas_previas === 1 ? '' : 's'}
              </p>
              {conocido.abierta ? (
                <p>Tiene una visita de hoy sin salida (entrada {hora12(conocido.abierta.entrada)}). Marca su salida para registrar la nueva.</p>
              ) : u && (
                <p className="text-sky-800">Última: {fechaCorta(u.entrada)} · {u.area ?? 'sin área'}{u.visita_a ? ` · ${u.visita_a}` : ''}{u.motivo ? ` · ${u.motivo}` : ''}</p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {conocido.abierta
                  ? <Boton type="button" tam="sm" onClick={marcarSalidaAbierta}><LogOut className="size-3.5" />Marcar salida</Boton>
                  : (u?.unidad_id || u?.empleado_id) && <Boton type="button" tam="sm" variante="secundario" onClick={repetirUltima}><Repeat className="size-3.5" />Repetir última visita</Boton>}
              </div>
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Nombres"><Entrada required value={d.nombres} onChange={set('nombres')} /></Campo>
          <Campo etiqueta="Apellidos"><Entrada value={d.apellidos} onChange={set('apellidos')} /></Campo>
        </div>
        <div className="grid gap-3 sm:grid-cols-[150px_1fr_1fr]">
          <Campo etiqueta="Sexo">
            <Selector value={d.sexo} onChange={set('sexo')}><option value="">—</option><option value="F">Femenino</option><option value="M">Masculino</option></Selector>
          </Campo>
          <Campo etiqueta="Empresa o institución"><Entrada value={d.procedencia} onChange={set('procedencia')} placeholder="Particular, si no representa a ninguna" /></Campo>
          <Campo etiqueta="Teléfono"><Telefono key={version} valor={d.telefono} onChange={(v) => setD((x) => ({ ...x, telefono: v }))} /></Campo>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Área a la que se dirige">
            <Selector id="campo-area" value={d.unidad_id} onChange={(e) => setD({ ...d, unidad_id: e.target.value, empleado_id: '' })}>
              <option value="">—</option>{destinos.unidades.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </Selector>
          </Campo>
          <Campo etiqueta="Persona que lo atenderá">
            <Selector value={d.empleado_id} onChange={set('empleado_id')}>
              <option value="">—</option>{personas.map((x) => <option key={x.id} value={x.id}>{x.apellidos}, {x.nombres}{x.cargo ? ` · ${x.cargo}` : ''}</option>)}
            </Selector>
          </Campo>
          <Campo etiqueta="Motivo de la visita">
            <Selector required value={d.motivo_id} onChange={set('motivo_id')}>
              <option value="">Selecciona…</option>{destinos.motivos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </Selector>
          </Campo>
          <Campo etiqueta="Detalle u observaciones"><AreaTexto rows={1} value={d.observacion} onChange={set('observacion')} /></Campo>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {foto ? (
            <div className="relative">
              <img src={foto} alt="Foto del visitante" className="size-20 rounded-lg object-cover" />
              <button type="button" onClick={() => setFoto(null)} className="absolute -right-2 -top-2 rounded-full bg-white p-0.5 shadow" aria-label="Quitar foto"><X className="size-4" /></button>
            </div>
          ) : <Boton type="button" variante="secundario" onClick={() => setTomarFoto(true)}><Camera className="size-4" />{u?.foto_id ? 'Tomar foto nueva (opcional)' : 'Tomar foto (opcional)'}</Boton>}
        </div>

        <Casilla etiqueta="Imprimir la etiqueta con QR al registrar" checked={autoEtiqueta} onChange={setAutoEtiqueta} />
        {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
        <div className="flex flex-wrap gap-2">
          <Boton cargando={enviando} disabled={!!conocido?.abierta}>Registrar visita y avisar</Boton>
          <Boton type="button" variante="secundario" onClick={() => { limpiar(); setMsg(null); }}>Limpiar</Boton>
        </div>
      </form>
      {escanear && <EscanerDocumento alLeer={aplicar} alCerrar={() => setEscanear(false)} />}
      {tomarFoto && <FotoCaptura titulo="Foto del visitante" alCerrar={(f) => { setTomarFoto(false); if (f) setFoto(f); }} />}
    </Tarjeta>
  );
}
