import { ArrowRight, Check, CircleSlash, Clock, FileText, Paperclip, User, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { abrirDocumento, api, archivoComoDataUrl, TIPOS_DOCUMENTO } from '../lib/api';
import { fechaCorta, fechaHora, hora12 } from '../lib/formato';
import { TarjetaResolucion } from './ResolucionVacaciones';
import { DistintivoFirma } from './Firma';
import GenerarDocumento from './GenerarDocumento';
import { AreaTexto, Aviso, Boton, Campo, Cargando, cn, Entrada, Insignia, Modal, Selector, Tabla, Td } from './ui';

export const ESTADO_SOLICITUD: Record<string, ['ambar' | 'verde' | 'rojo' | 'gris', string]> = {
  pendiente: ['ambar', 'Pendiente'], aprobada: ['verde', 'Aprobada'], rechazada: ['rojo', 'Rechazada'], anulada: ['gris', 'Anulada'],
};
const RESULTADO: Record<string, string> = { aplicada: 'Aplicada', descontada: 'Para descontar', archivada: 'Archivada en expediente' };
const ROL_PASO: Record<string, string> = { jefe: 'Jefe inmediato', director: 'Director', rrhh: 'Analista de RRHH' };

export function EstadoSolicitud({ s }: { s: { estado: string; resultado?: string | null; vencida?: boolean } }) {
  const [c, t] = ESTADO_SOLICITUD[s.estado] ?? ['gris', s.estado];
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Insignia color={s.vencida ? 'rojo' : c}>{s.vencida ? 'Vencida' : t}</Insignia>
      {s.resultado && <Insignia color="azul">{RESULTADO[s.resultado]}</Insignia>}
    </span>
  );
}

/** Rango legible de fechas y cantidad. */
export function Periodo({ s }: { s: any }) {
  if (!s.fecha_inicio) return <span className="text-slate-400">—</span>;
  const rango = s.fecha_fin && s.fecha_fin !== s.fecha_inicio ? `${fechaCorta(s.fecha_inicio)} al ${fechaCorta(s.fecha_fin)}` : fechaCorta(s.fecha_inicio);
  const cant = s.cantidad ? ` · ${Number(s.cantidad)} ${s.unidad === 'horas' ? 'h' : s.unidad === 'dias' ? 'días' : ''}` : '';
  return <span>{rango}{cant}</span>;
}

// ------------------------------------------------------------------ Diagrama del flujo (R12)
type EstadoPaso = 'hecho' | 'actual' | 'omitido' | 'rechazado' | 'futuro';

export function FlujoDiagrama({ flujo, eventos, estado, pasoActual, compacto }: {
  flujo: { rol: string; nombre: string }[]; eventos?: any[]; estado?: string; pasoActual?: number; compacto?: boolean;
}) {
  const estados: EstadoPaso[] = flujo.map((_, i) => {
    const ev = (eventos ?? []).filter((e) => e.paso === i && ['aprobada', 'rechazada', 'omitido'].includes(e.accion)).at(-1);
    if (ev?.accion === 'rechazada') return 'rechazado';
    if (ev?.accion === 'omitido') return 'omitido';
    if (ev?.accion === 'aprobada') return 'hecho';
    if (estado === 'pendiente' && pasoActual === i) return 'actual';
    return 'futuro';
  });
  const final = estado === 'aprobada' ? 'hecho' : estado === 'rechazada' || estado === 'anulada' ? 'rechazado' : 'futuro';
  const nodo = (titulo: string, sub: string, e: EstadoPaso, icono?: React.ReactNode) => (
    <div className={cn('flex min-w-28 flex-col items-center rounded-lg border px-3 py-2 text-center', compacto && 'min-w-20 px-2 py-1',
      { hecho: 'border-emerald-300 bg-emerald-50 text-emerald-800', actual: 'border-amber-400 bg-amber-50 text-amber-900 ring-2 ring-amber-200',
        omitido: 'border-dashed border-slate-300 bg-slate-50 text-slate-400', rechazado: 'border-rose-300 bg-rose-50 text-rose-800',
        futuro: 'border-slate-200 bg-white text-slate-500' }[e])}>
      <span className="flex items-center gap-1 text-xs font-semibold">{icono}{titulo}</span>
      {!compacto && <span className="text-[11px] opacity-80">{sub}</span>}
    </div>
  );
  const ico = (e: EstadoPaso) => e === 'hecho' ? <Check className="size-3" /> : e === 'rechazado' ? <X className="size-3" /> : e === 'actual' ? <Clock className="size-3" /> : e === 'omitido' ? <CircleSlash className="size-3" /> : null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {nodo('Empleado', 'Solicita', eventos ? 'hecho' : 'futuro', <User className="size-3" />)}
      {flujo.map((p, i) => (
        <span key={i} className="flex items-center gap-1.5">
          <ArrowRight className="size-4 shrink-0 text-slate-300" />
          {nodo(p.nombre, `${ROL_PASO[p.rol] ?? p.rol}${estados[i] === 'omitido' ? ' · omitido' : ''}`, estados[i], ico(estados[i]))}
        </span>
      ))}
      <ArrowRight className="size-4 shrink-0 text-slate-300" />
      {nodo('Resultado', estado === 'rechazada' ? 'Rechazada' : estado === 'anulada' ? 'Anulada' : 'Aplicar / descontar / archivar', final, ico(final))}
    </div>
  );
}

// ------------------------------------------------------------------ Adjuntos
export function Adjuntos({ archivos, onChange }: { archivos: { nombre: string; archivo: string }[]; onChange: (a: { nombre: string; archivo: string }[]) => void }) {
  const [error, setError] = useState('');
  async function agregar(lista: FileList | null) {
    setError('');
    try { onChange([...archivos, ...(await Promise.all(Array.from(lista ?? []).map(archivoComoDataUrl)))]); }
    catch (e) { setError((e as Error).message); }
  }
  return (
    <div>
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
        <Paperclip className="size-4" />Adjuntar evidencia (PDF, JPG, PNG o Word; máx. 10 MB)
        <input type="file" multiple accept={TIPOS_DOCUMENTO} className="hidden" onChange={(e) => { agregar(e.target.files); e.target.value = ''; }} />
      </label>
      {archivos.length > 0 && (
        <ul className="mt-2 space-y-1">
          {archivos.map((a, i) => (
            <li key={i} className="flex items-center justify-between rounded bg-slate-50 px-2 py-1 text-sm">
              <span className="flex items-center gap-1.5 truncate"><FileText className="size-4 text-slate-400" />{a.nombre}</span>
              <button type="button" onClick={() => onChange(archivos.filter((_, j) => j !== i))} className="text-slate-400 hover:text-rose-600"><X className="size-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-1 text-sm text-rose-600">{error}</p>}
    </div>
  );
}

/** Días laborables (lunes a viernes, sin feriados) entre dos fechas, incluidas. */
/** Días del rango. Las vacaciones cuentan días calendario (incluye sábados, domingos y feriados); lo demás, solo hábiles. */
function diasHabiles(a: string, b: string, feriados: Set<string>, calendario = false) {
  let n = 0;
  for (let d = new Date(`${a}T12:00:00`); d <= new Date(`${b}T12:00:00`); d.setDate(d.getDate() + 1)) {
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (calendario || (d.getDay() % 6 !== 0 && !feriados.has(iso))) n++;
  }
  return n;
}
function horasEntre(a: string, b: string) {
  const m = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  return Math.max(0, Math.round(((m(b) - m(a)) / 60) * 100) / 100);
}

// ------------------------------------------------------------------ Nueva solicitud
export function NuevaSolicitud({ preset, alCerrar }: { preset?: { codigo?: string; fecha?: string; categoria?: string }; alCerrar: (ok: boolean) => void }) {
  const [procesos, setProcesos] = useState<any[] | null>(null);
  const [saldos, setSaldos] = useState<any>(null);
  const [feriados, setFeriados] = useState<Set<string>>(new Set());
  const [d, setD] = useState({ proceso_id: '', fecha_inicio: preset?.fecha ?? '', fecha_fin: preset?.fecha ?? '', hora_inicio: '', hora_fin: '', cantidad: '', motivo: '' });
  const [evidencias, setEvidencias] = useState<{ nombre: string; archivo: string }[]>([]);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    api.get('/solicitudes/procesos').then((ps) => {
      setProcesos(ps);
      const ini = ps.find((p: any) => p.codigo === preset?.codigo) ?? ps.find((p: any) => !preset?.categoria || p.categoria === preset.categoria);
      if (ini) setD((x) => ({ ...x, proceso_id: ini.id }));
    });
    api.get('/auth/yo').then((yo) => yo.empleado_id && api.get(`/expediente/${yo.empleado_id}`).then((e) => setSaldos(e.saldos)));
    const anio = new Date().getFullYear();
    api.get(`/catalogos/feriados?desde=${anio - 1}-01-01&hasta=${anio + 1}-12-31`).then((fs) => setFeriados(new Set(fs.map((f: any) => f.fecha)))).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const p = useMemo(() => procesos?.find((x) => x.id === d.proceso_id), [procesos, d.proceso_id]);
  // Cantidad sugerida: días del rango (calendario en vacaciones, hábiles en lo demás) o horas entre las dos horas
  useEffect(() => {
    if (!p) return;
    if (p.unidad === 'dias' && d.fecha_inicio) setD((x) => ({ ...x, cantidad: String(diasHabiles(x.fecha_inicio, x.fecha_fin || x.fecha_inicio, feriados, p.saldo_concepto === 'vacaciones')) }));
    if (p.unidad === 'horas' && d.hora_inicio && d.hora_fin) setD((x) => ({ ...x, cantidad: String(horasEntre(x.hora_inicio, x.hora_fin)) }));
  }, [p, d.fecha_inicio, d.fecha_fin, d.hora_inicio, d.hora_fin, feriados]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setError('');
    try {
      await api.post('/solicitudes', {
        proceso_id: d.proceso_id, fecha_inicio: d.fecha_inicio || null, fecha_fin: d.fecha_fin || null,
        hora_inicio: d.hora_inicio || null, hora_fin: d.hora_fin || null, cantidad: d.cantidad === '' ? null : Number(d.cantidad),
        motivo: d.motivo, evidencias,
      });
      alCerrar(true);
    } catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }

  const saldoTexto = () => {
    if (!p?.saldo_concepto || !saldos) return null;
    const s = saldos[p.saldo_concepto];
    const disp = p.saldo_concepto === 'compensatorio' ? s.disponible : s.disponibles;
    return `Saldo de ${p.saldo_concepto}: ${disp} ${s.unidad}${p.saldo_signo === 1 ? ' (esta solicitud suma)' : ''}`;
  };
  const grupos = [['incidencia', 'Incidencias y ausencias'], ['documento', 'Certificaciones'], ['otro', 'Otras solicitudes']];

  return (
    <Modal abierto titulo="Nueva solicitud" ancho="lg" alCerrar={() => alCerrar(false)}>
      {!procesos ? <Cargando /> : (
        <form onSubmit={enviar} className="space-y-4">
          <Campo etiqueta="Tipo de solicitud">
            <Selector value={d.proceso_id} onChange={(e) => setD({ ...d, proceso_id: e.target.value })}>
              {grupos.map(([g, t]) => (
                <optgroup key={g} label={t}>{procesos.filter((x) => x.categoria === g).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</optgroup>
              ))}
            </Selector>
          </Campo>
          {p && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3">
              {p.descripcion && <p className="text-sm text-slate-600">{p.descripcion}</p>}
              <FlujoDiagrama flujo={p.flujo} compacto />
              <p className="text-xs text-slate-500">Tiempo de respuesta esperado: {p.tiempo_min_horas} a {p.tiempo_max_horas} horas por paso.</p>
              {saldoTexto() && <p className="text-sm font-medium text-blue-800">{saldoTexto()}</p>}
              {p.limite_cantidad && <p className="text-sm text-slate-700">Límite: <b>{Number(p.limite_cantidad)} {p.unidad === 'horas' ? 'horas' : 'días'}</b> por {({ anio: 'año', mes: 'mes', evento: 'evento' } as Record<string, string>)[p.limite_periodo]}{p.remunerado === false ? ' · no remunerado' : ''}{p.base_legal ? ` · ${p.base_legal}` : ''}</p>}
            </div>
          )}
          {p?.categoria === 'incidencia' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Desde"><Entrada type="date" required value={d.fecha_inicio} onChange={(e) => setD({ ...d, fecha_inicio: e.target.value, fecha_fin: d.fecha_fin && d.fecha_fin >= e.target.value ? d.fecha_fin : e.target.value })} /></Campo>
              <Campo etiqueta="Hasta"><Entrada type="date" value={d.fecha_fin} min={d.fecha_inicio} onChange={(e) => setD({ ...d, fecha_fin: e.target.value })} /></Campo>
              {p.unidad === 'horas' && <>
                <Campo etiqueta="Hora de inicio"><Entrada type="time" value={d.hora_inicio} onChange={(e) => setD({ ...d, hora_inicio: e.target.value })} /></Campo>
                <Campo etiqueta="Hora de fin"><Entrada type="time" value={d.hora_fin} onChange={(e) => setD({ ...d, hora_fin: e.target.value })} /></Campo>
              </>}
              {p.unidad !== 'ninguna' && (
                <Campo etiqueta={`Cantidad de ${p.unidad === 'dias' ? 'días' : 'horas'}`} ayuda="Se calcula sola; ajústala si hace falta.">
                  <Entrada type="number" step="0.01" min="0" value={d.cantidad} onChange={(e) => setD({ ...d, cantidad: e.target.value })} />
                </Campo>
              )}
            </div>
          )}
          <Campo etiqueta={p?.categoria === 'documento' ? 'Para qué la necesitas' : 'Motivo'}>
            <AreaTexto required rows={3} value={d.motivo} onChange={(e) => setD({ ...d, motivo: e.target.value })} />
          </Campo>
          <div>
            {p?.requiere_evidencia && <p className="mb-1 text-sm font-medium text-amber-700">Este trámite requiere adjuntar una evidencia.</p>}
            <Adjuntos archivos={evidencias} onChange={setEvidencias} />
          </div>
          {error && <Aviso>{error}</Aviso>}
          <Boton cargando={enviando}>Enviar solicitud</Boton>
        </form>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ Detalle y acciones
const ACCION: Record<string, string> = {
  creada: 'Creó la solicitud', aprobada: 'Aprobó', rechazada: 'Rechazó', omitido: 'Paso omitido', comentario: 'Comentó', anulada: 'Anuló',
  aplicada: 'Aplicó al saldo y cerró', descontada: 'Marcó para descuento y cerró', archivada: 'Archivó en el expediente', documento: 'Adjuntó',
};

export function DetalleSolicitud({ id, alCerrar }: { id: string; alCerrar: (cambio: boolean) => void }) {
  const [s, setS] = useState<any>(null);
  const [error, setError] = useState('');
  const [comentario, setComentario] = useState('');
  const [resultado, setResultado] = useState('');
  const [adjuntos, setAdjuntos] = useState<{ nombre: string; archivo: string }[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [cambio, setCambio] = useState(false);
  const [emitir, setEmitir] = useState(false);

  const cargar = () => api.get(`/solicitudes/${id}`).then((x) => {
    setS(x);
    setResultado(x.saldo_concepto ? 'aplicada' : 'archivada');
  }).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const ultimoPaso = s && s.paso_actual >= s.flujo.length - 1;
  async function accion(f: () => Promise<unknown>) {
    setEnviando(true); setError('');
    try { await f(); setComentario(''); setAdjuntos([]); setCambio(true); await cargar(); }
    catch (e) { setError((e as Error).message); }
    finally { setEnviando(false); }
  }
  const decidir = (decision: 'aprobar' | 'rechazar') => accion(() => api.post(`/solicitudes/${id}/decidir`, {
    decision, comentario: comentario || null, resultado: decision === 'aprobar' && ultimoPaso ? resultado : undefined, documento: adjuntos[0],
  }));

  return (
    <Modal abierto ancho="xl" titulo={s ? `Solicitud #${s.numero} · ${s.proceso}` : 'Solicitud'} alCerrar={() => alCerrar(cambio)}>
      {!s ? (error ? <Aviso>{error}</Aviso> : <Cargando />) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-slate-900">{s.nombres} {s.apellidos} <span className="font-normal text-slate-500">· {s.cedula}</span></p>
              <p className="text-sm text-slate-500">{[s.cargo, s.dependencia, s.unidad_nombre].filter(Boolean).join(' · ')}</p>
            </div>
            <EstadoSolicitud s={s} />
          </div>
          <FlujoDiagrama flujo={s.flujo} eventos={s.eventos} estado={s.estado} pasoActual={s.paso_actual} />
          {s.estado === 'pendiente' && (
            <p className="text-sm text-slate-600">
              Pendiente de: <b>{s.aprobadores.join(', ') || '—'}</b>
              {s.vence && <> · vence {fechaHora(s.vence)} {s.vencida && <Insignia color="rojo">Fuera de tiempo</Insignia>}</>}
            </p>
          )}
          <dl className="grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-3">
            <div><dt className="text-slate-500">Periodo</dt><dd className="font-medium"><Periodo s={s} /></dd></div>
            {s.hora_inicio && <div><dt className="text-slate-500">Horario</dt><dd className="font-medium">{hora12(s.hora_inicio)} – {hora12(s.hora_fin)}</dd></div>}
            {s.saldos && s.saldo_concepto && (
              <div><dt className="text-slate-500">Saldo actual de {s.saldo_concepto}</dt>
                <dd className="font-medium">{s.saldo_concepto === 'compensatorio' ? s.saldos.compensatorio.disponible : s.saldos[s.saldo_concepto].disponibles} {s.saldos[s.saldo_concepto].unidad}</dd></div>
            )}
            <div className="sm:col-span-3"><dt className="text-slate-500">Motivo</dt><dd className="whitespace-pre-wrap">{s.motivo}</dd></div>
          </dl>
          {(s.resolucion || (s.puedo_resolucion && !['rechazada', 'anulada'].includes(s.estado))) && (
            <TarjetaResolucion solicitudId={s.id} resolucion={s.resolucion} puedo={s.puedo_resolucion && !['rechazada', 'anulada'].includes(s.estado)}
              alCambiar={() => { setCambio(true); cargar(); }} />
          )}
          {!s.resolucion && !s.puedo_resolucion && s.saldo_concepto === 'vacaciones' && s.estado === 'aprobada' && (
            <Aviso tipo="info">Vacaciones aprobadas. Recursos Humanos emitirá la resolución; aparecerá aquí cuando esté lista.</Aviso>
          )}
          {s.categoria === 'documento' && (s.puedo_documento ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/50 p-4">
              <div className="flex items-start gap-2">
                <FileText className="mt-0.5 size-5 text-blue-700" />
                <div>
                  <p className="font-medium text-slate-900">{s.proceso}</p>
                  <p className="text-sm text-slate-600">Genérala con el modelo de la empresa, fírmala y queda adjunta a esta solicitud y en el expediente.</p>
                </div>
              </div>
              <Boton tam="sm" onClick={() => setEmitir(true)}>{s.documentos.some((d: any) => d.categoria === 'respuesta') ? 'Emitir otra' : 'Emitir documento'}</Boton>
            </div>
          ) : !s.documentos.some((d: any) => d.categoria === 'respuesta') && !['rechazada', 'anulada'].includes(s.estado) && (
            <Aviso tipo="info">Recursos Humanos emitirá el documento; aparecerá aquí cuando esté listo.</Aviso>
          ))}
          {emitir && <GenerarDocumento empleadoId={s.empleado_id} categoria={s.modelo_categoria} solicitudId={s.id}
            alCerrar={(ok) => { setEmitir(false); if (ok) { setCambio(true); cargar(); } }} />}
          {s.documentos.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium text-slate-700">Documentos</p>
              <ul className="space-y-1">
                {s.documentos.map((doc: any) => (
                  <li key={doc.id}>
                    <button onClick={() => abrirDocumento(doc.id)} className="inline-flex items-center gap-1.5 text-sm text-blue-700 hover:underline">
                      <FileText className="size-4" />{doc.nombre}
                    </button>
                    <span className="ml-2 text-xs text-slate-500">{doc.categoria === 'respuesta' ? 'Respuesta de RRHH' : 'Evidencia'} · {doc.subido_por}</span>
                    <DistintivoFirma codigo={doc.firma_codigo} tipo={doc.firma_tipo} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">Historial</p>
            <ol className="space-y-2 border-l-2 border-slate-200 pl-4">
              {s.eventos.map((e: any) => (
                <li key={e.id} className="text-sm">
                  <span className="font-medium">{e.usuario ?? 'Sistema'}</span> · {ACCION[e.accion] ?? e.accion}
                  {e.paso_nombre && <span className="text-slate-500"> ({e.paso_nombre})</span>}
                  <span className="ml-2 text-xs text-slate-400">{fechaHora(e.fecha)}</span>
                  {e.comentario && <p className="mt-0.5 rounded bg-slate-50 px-2 py-1 text-slate-600">{e.comentario}</p>}
                </li>
              ))}
            </ol>
          </div>
          {error && <Aviso>{error}</Aviso>}
          {(s.puedo_decidir || s.estado === 'pendiente') && (
            <div className="space-y-3 rounded-lg border border-slate-200 p-4">
              <Campo etiqueta={s.puedo_decidir ? 'Comentario (obligatorio si rechazas)' : 'Agregar comentario'}>
                <AreaTexto rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} />
              </Campo>
              <Adjuntos archivos={adjuntos} onChange={(a) => setAdjuntos(a.slice(-1))} />
              {s.puedo_decidir && ultimoPaso && (
                <Campo etiqueta="Al aprobar, ¿qué se hace?">
                  <Selector value={resultado} onChange={(e) => setResultado(e.target.value)}>
                    {s.saldo_concepto && <option value="aplicada">Aplicar al saldo de {s.saldo_concepto} ({s.saldo_signo === 1 ? 'suma' : 'resta'} {Number(s.cantidad)})</option>}
                    <option value="archivada">Archivar en el expediente</option>
                    <option value="descontada">Marcar para descuento en nómina</option>
                  </Selector>
                </Campo>
              )}
              <div className="flex flex-wrap gap-2">
                {s.puedo_decidir && <>
                  <Boton cargando={enviando} onClick={() => decidir('aprobar')}><Check className="size-4" />{ultimoPaso ? 'Aprobar y cerrar' : 'Aprobar y enviar al siguiente paso'}</Boton>
                  <Boton variante="peligro" cargando={enviando} onClick={() => decidir('rechazar')}><X className="size-4" />Rechazar</Boton>
                </>}
                <Boton variante="secundario" disabled={!comentario.trim()} cargando={enviando}
                  onClick={() => accion(() => api.post(`/solicitudes/${id}/comentar`, { comentario, documento: adjuntos[0] }))}>Solo comentar</Boton>
                {s.soy_solicitante && s.estado === 'pendiente' && (
                  <Boton variante="fantasma" cargando={enviando} onClick={() => confirm('¿Anular esta solicitud?') && accion(() => api.post(`/solicitudes/${id}/anular`))}>Anular mi solicitud</Boton>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Tabla de solicitudes reutilizable. */
export function TablaSolicitudes({ filas, conEmpleado, alAbrir }: { filas: any[]; conEmpleado?: boolean; alAbrir: (id: string) => void }) {
  return (
    <Tabla columnas={['N.º', ...(conEmpleado ? ['Empleado'] : []), 'Tipo', 'Periodo', 'Estado', 'Paso', 'Creada']} vacio={!filas.length}>
      {filas.map((s) => (
        <tr key={s.id} className="cursor-pointer hover:bg-blue-50/50" onClick={() => alAbrir(s.id)}>
          <Td className="font-medium text-blue-800">#{s.numero}</Td>
          {conEmpleado && <Td><span className="font-medium">{s.apellidos}, {s.nombres}</span><span className="block text-xs text-slate-500">{s.dependencia ?? s.cedula}</span></Td>}
          <Td>{s.proceso}{s.documentos > 0 && <Paperclip className="ml-1 inline size-3.5 text-slate-400" />}</Td>
          <Td><Periodo s={s} /></Td>
          <Td><EstadoSolicitud s={s} /></Td>
          <Td className="text-xs text-slate-500">{s.estado === 'pendiente' ? s.flujo[s.paso_actual]?.nombre : '—'}</Td>
          <Td className="text-xs text-slate-500">{fechaHora(s.creado)}</Td>
        </tr>
      ))}
    </Tabla>
  );
}
