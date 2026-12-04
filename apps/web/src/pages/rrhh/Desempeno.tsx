// Evaluación del desempeño: RRHH define plantillas (criterios con peso y escala) y períodos parametrizables
// (mensual, bimestral, trimestral, cuatrimestral, semestral, anual o personalizado) y evalúa a cada trabajador
// en el período que corresponde. Los jefes evalúan a su equipo. El trabajador la ve y la acusa en su portal.
import { CalendarRange, CheckCircle2, ClipboardCheck, Download, Lock, LockOpen, Pencil, Plus, RotateCcw, Search, Send, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Casilla, cn, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api, descargar } from '../../lib/api';
import { fechaCorta, fechaHora } from '../../lib/formato';
import { useSesion } from '../../lib/sesion';

export const PERIODICIDAD: Record<string, string> = {
  mensual: 'Mensual', bimestral: 'Bimestral', trimestral: 'Trimestral', cuatrimestral: 'Cuatrimestral', semestral: 'Semestral', anual: 'Anual', personalizado: 'Personalizado',
};
export const ESTADO_EVAL: Record<string, [string, 'gris' | 'azul' | 'verde' | 'ambar']> = {
  borrador: ['Borrador', 'ambar'], enviada: ['Enviada', 'azul'], acusada: ['Acusada', 'verde'],
};
interface Escala { valor: number; etiqueta: string }
interface Criterio { id?: string | null; nombre: string; descripcion: string | null; peso: number; tipo: 'manual' | 'asistencia' }
interface Plantilla { id: string; nombre: string; descripcion: string | null; activo: boolean; escala: Escala[]; rangos: { desde: number; etiqueta: string }[]; criterios: Criterio[]; usada: number }

/** Color de la calificación según el puntaje (0 a 100). */
export const colorPuntaje = (p: number | null | undefined) =>
  p == null ? 'text-slate-400' : p >= 75 ? 'text-emerald-700' : p >= 60 ? 'text-blue-700' : p >= 40 ? 'text-amber-700' : 'text-rose-700';

export default function Desempeno() {
  const { puede } = useSesion();
  const gestiona = puede('desempeno.gestionar');
  const [pestana, setPestana] = useState<'evaluaciones' | 'periodos' | 'plantillas'>('evaluaciones');
  const [periodos, setPeriodos] = useState<any[] | null>(null);
  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const cargar = () => {
    api.get('/desempeno/periodos').then(setPeriodos).catch(() => setPeriodos([]));
    api.get('/desempeno/plantillas').then(setPlantillas).catch(() => {});
  };
  useEffect(cargar, []);

  return (
    <>
      <Encabezado titulo="Evaluación del desempeño"
        descripcion={gestiona ? 'Evalúa a cada trabajador en el período que corresponde. Los períodos y los criterios se configuran a la medida de la organización.'
          : 'Evalúa el desempeño de las personas de tu equipo en cada período.'} />
      {gestiona && (
        <div className="mb-5 flex w-fit rounded-lg bg-slate-100 p-0.5 text-sm" role="tablist">
          {([['evaluaciones', 'Evaluaciones'], ['periodos', 'Períodos'], ['plantillas', 'Plantillas y criterios']] as const).map(([k, t]) => (
            <button key={k} role="tab" aria-selected={pestana === k} onClick={() => setPestana(k)}
              className={cn('rounded-md px-4 py-1.5', pestana === k ? 'bg-white font-medium text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>{t}</button>
          ))}
        </div>
      )}
      {!periodos ? <Cargando /> : pestana === 'evaluaciones' ? <Evaluaciones periodos={periodos} gestiona={gestiona} alCambiar={cargar} irAPeriodos={() => setPestana('periodos')} />
        : pestana === 'periodos' ? <Periodos periodos={periodos} plantillas={plantillas} alCambiar={cargar} />
          : <Plantillas plantillas={plantillas} alCambiar={cargar} />}
    </>
  );
}

// ================================================================== Evaluaciones de un período
function Evaluaciones({ periodos, gestiona, alCambiar, irAPeriodos }: { periodos: any[]; gestiona: boolean; alCambiar: () => void; irAPeriodos: () => void }) {
  const abiertos = periodos.filter((p) => p.estado === 'abierto');
  const [periodoId, setPeriodoId] = useState<string>(() => (abiertos[0] ?? periodos[0])?.id ?? '');
  const [lista, setLista] = useState<any[] | null>(null);
  const [buscar, setBuscar] = useState('');
  const [estado, setEstado] = useState('');
  const [abierta, setAbierta] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);
  const periodo = periodos.find((p) => p.id === periodoId);
  const cargar = () => { if (periodoId) api.get(`/desempeno/periodos/${periodoId}/trabajadores`).then(setLista).catch(() => setLista([])); };
  useEffect(() => { setLista(null); cargar(); }, [periodoId]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtrada = useMemo(() => (lista ?? []).filter((e) => {
    const t = `${e.nombres} ${e.apellidos} ${e.cedula ?? ''} ${e.codigo ?? ''} ${e.unidad ?? ''}`.toLowerCase();
    return (!buscar || t.includes(buscar.toLowerCase())) && (!estado || (estado === 'pendiente' ? !e.estado : e.estado === estado));
  }), [lista, buscar, estado]);
  const hechas = (lista ?? []).filter((e) => e.estado && e.estado !== 'borrador');
  const promedio = hechas.length ? hechas.reduce((s, e) => s + (e.puntaje ?? 0), 0) / hechas.length : null;

  if (!periodos.length) {
    return (
      <Tarjeta>
        <div className="py-8 text-center">
          <CalendarRange className="mx-auto size-10 text-slate-300" />
          <p className="mt-3 font-medium text-slate-800">Aún no hay períodos de evaluación.</p>
          <p className="mt-1 text-sm text-slate-500">{gestiona ? 'Crea los períodos del año (anual, semestral, trimestral…) para empezar a evaluar.' : 'Recursos Humanos debe abrir un período de evaluación.'}</p>
          {gestiona && <Boton className="mt-4" onClick={irAPeriodos}><Plus className="size-4" />Crear períodos</Boton>}
        </div>
      </Tarjeta>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Período evaluado" className="w-80">
          <Selector value={periodoId} onChange={(e) => setPeriodoId(e.target.value)}>
            {periodos.map((p) => <option key={p.id} value={p.id}>{p.nombre} · {PERIODICIDAD[p.periodicidad]}{p.estado === 'cerrado' ? ' (cerrado)' : ''}</option>)}
          </Selector>
        </Campo>
        {periodo && <p className="pb-2 text-sm text-slate-500">Del {fechaCorta(periodo.desde)} al {fechaCorta(periodo.hasta)} · Plantilla: {periodo.plantilla}</p>}
        {gestiona && periodo && (
          <Boton variante="secundario" className="ml-auto" cargando={exportando} onClick={async () => {
            setExportando(true);
            try { await descargar(`/desempeno/periodos/${periodo.id}/exportar`, undefined, 'desempeno.xlsx'); } finally { setExportando(false); }
          }}><Download className="size-4" />Exportar a Excel</Boton>
        )}
      </div>

      {lista && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Resumen titulo="Trabajadores" valor={lista.length} detalle={gestiona ? 'Activos en el período' : 'De tu equipo'} />
          <Resumen titulo="Evaluados" valor={`${hechas.length}`} detalle={lista.length ? `${Math.round((hechas.length / lista.length) * 100)} % · ${lista.filter((e) => e.estado === 'borrador').length} en borrador` : '—'} />
          <Resumen titulo="Acusados por el trabajador" valor={lista.filter((e) => e.estado === 'acusada').length} detalle="Leyeron y firmaron su evaluación" />
          <Resumen titulo="Puntaje promedio" valor={promedio == null ? '—' : promedio.toFixed(1)} detalle="Sobre 100, de las evaluaciones enviadas" claseValor={colorPuntaje(promedio)} />
        </div>
      )}

      <Tarjeta titulo="Trabajadores" acciones={<>
        <div className="relative">
          <Search className="absolute left-2.5 top-2 size-4 text-slate-400" />
          <Entrada className="w-64 py-1 pl-8" placeholder="Nombre, cédula o unidad" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        </div>
        <Selector className="w-44 py-1" value={estado} onChange={(e) => setEstado(e.target.value)} aria-label="Estado">
          <option value="">Todos</option><option value="pendiente">Sin evaluar</option><option value="borrador">En borrador</option>
          <option value="enviada">Enviadas</option><option value="acusada">Acusadas</option>
        </Selector>
      </>}>
        {!lista ? <Cargando /> : (
          <div className="-my-5">
            <Tabla columnas={['Trabajador', 'Unidad', 'Estado', 'Puntaje', 'Calificación', 'Evaluador', '']} vacio={!filtrada.length}>
              {filtrada.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50">
                  <Td><span className="font-medium text-slate-900">{e.apellidos}, {e.nombres}</span><span className="block text-xs text-slate-500">{e.cargo ?? '—'} · {e.cedula ?? e.codigo}</span></Td>
                  <Td className="max-w-56 truncate">{e.unidad ?? '—'}</Td>
                  <Td>{e.estado ? <Insignia color={ESTADO_EVAL[e.estado][1]}>{ESTADO_EVAL[e.estado][0]}</Insignia> : <span className="text-slate-400">Sin evaluar</span>}</Td>
                  <Td className={cn('font-semibold tabular-nums', colorPuntaje(e.puntaje))}>{e.puntaje == null ? '—' : e.puntaje.toFixed(1)}</Td>
                  <Td>{e.calificacion ?? '—'}</Td>
                  <Td className="text-slate-500">{e.evaluador ?? '—'}</Td>
                  <Td className="text-right">
                    <Boton tam="sm" variante={e.estado && e.estado !== 'borrador' ? 'secundario' : 'primario'} onClick={() => setAbierta(e.id)}>
                      {!e.estado ? <><ClipboardCheck className="size-3.5" />Evaluar</> : e.estado === 'borrador' ? <><Pencil className="size-3.5" />Continuar</> : 'Ver'}
                    </Boton>
                  </Td>
                </tr>
              ))}
            </Tabla>
          </div>
        )}
      </Tarjeta>
      {abierta && periodo && (
        <FormEvaluacion periodoId={periodo.id} empleadoId={abierta} gestiona={gestiona}
          alCerrar={() => setAbierta(null)} alGuardar={() => { cargar(); alCambiar(); }} />
      )}
    </div>
  );
}

function Resumen({ titulo, valor, detalle, claseValor }: { titulo: string; valor: React.ReactNode; detalle?: string; claseValor?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{titulo}</p>
      <p className={cn('mt-2 text-3xl font-semibold tabular-nums tracking-tight text-slate-900', claseValor)}>{valor}</p>
      {detalle && <p className="mt-1 text-xs text-slate-500">{detalle}</p>}
    </div>
  );
}

/** Formulario de evaluación de un trabajador en un período. */
function FormEvaluacion({ periodoId, empleadoId, gestiona, alCerrar, alGuardar }:
  { periodoId: string; empleadoId: string; gestiona: boolean; alCerrar: () => void; alGuardar: () => void }) {
  const [datos, setDatos] = useState<any | null>(null);
  const [valores, setValores] = useState<Record<string, { valor: number | null; comentario: string }>>({});
  const [textos, setTextos] = useState({ fortalezas: '', mejoras: '', plan_accion: '', comentario_evaluador: '' });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState<'' | 'borrador' | 'enviar'>('');
  const [confirmarEnvio, setConfirmarEnvio] = useState(false);

  const cargar = () => api.get(`/desempeno/evaluaciones/${periodoId}/${empleadoId}`).then((d) => {
    setDatos(d);
    const v: Record<string, { valor: number | null; comentario: string }> = {};
    for (const k of d.plantilla.criterios) {
      const r = d.respuestas.find((x: any) => x.criterio_id === k.id);
      v[k.id] = { valor: r?.valor ?? null, comentario: r?.comentario ?? '' };
    }
    setValores(v);
    setTextos({ fortalezas: d.evaluacion?.fortalezas ?? '', mejoras: d.evaluacion?.mejoras ?? '', plan_accion: d.evaluacion?.plan_accion ?? '', comentario_evaluador: d.evaluacion?.comentario_evaluador ?? '' });
  }).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pl: Plantilla | undefined = datos?.plantilla;
  const ev = datos?.evaluacion;
  const soloLectura = !!ev && ev.estado !== 'borrador' || datos?.periodo.estado === 'cerrado';
  const max = pl ? Math.max(...pl.escala.map((e) => e.valor)) : 5;
  // Puntaje en vivo (mismo cálculo que el servidor)
  const { puntaje, calificacion, faltan } = useMemo(() => {
    if (!pl) return { puntaje: null, calificacion: null, faltan: 0 };
    const resp = (pl.criterios as Required<Criterio>[]).filter((k) => valores[k.id!]?.valor != null);
    const pesos = resp.reduce((s, k) => s + k.peso, 0);
    const p = pesos ? Math.round((resp.reduce((s, k) => s + (valores[k.id!].valor! / max) * k.peso, 0) / pesos) * 10000) / 100 : null;
    const c = p == null ? null : [...pl.rangos].sort((a, b) => b.desde - a.desde).find((g) => p >= g.desde)?.etiqueta ?? null;
    return { puntaje: p, calificacion: c, faltan: pl.criterios.length - resp.length };
  }, [pl, valores, max]);

  async function guardar(enviar: boolean) {
    setGuardando(enviar ? 'enviar' : 'borrador'); setError('');
    try {
      await api.put(`/desempeno/evaluaciones/${periodoId}/${empleadoId}`, {
        respuestas: Object.entries(valores).filter(([, x]) => x.valor != null).map(([criterio_id, x]) => ({ criterio_id, valor: x.valor, comentario: x.comentario.trim() || null })),
        ...Object.fromEntries(Object.entries(textos).map(([k, v]) => [k, v.trim() || null])), enviar,
      });
      alGuardar();
      if (enviar) alCerrar(); else { await cargar(); }
    } catch (e) { setError((e as Error).message); }
    finally { setGuardando(''); setConfirmarEnvio(false); }
  }

  const e = datos?.empleado, a = datos?.asistencia;
  return (
    <Modal abierto ancho="xl" titulo={e ? `Evaluación de ${e.nombres} ${e.apellidos}` : 'Evaluación del desempeño'} alCerrar={alCerrar}>
      {!datos ? (error ? <Aviso>{error}</Aviso> : <Cargando />) : (
        <div className="space-y-5">
          {/* Encabezado: trabajador, período y resultado */}
          <div className="grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-[1fr_auto]">
            <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-slate-500">Período</dt><dd className="font-medium text-slate-900">{datos.periodo.nombre} <span className="font-normal text-slate-500">({fechaCorta(datos.periodo.desde)} – {fechaCorta(datos.periodo.hasta)})</span></dd></div>
              <div><dt className="text-xs text-slate-500">Cargo</dt><dd className="text-slate-900">{e.cargo ?? '—'}</dd></div>
              <div><dt className="text-xs text-slate-500">Unidad</dt><dd className="text-slate-900">{e.unidad ?? '—'}</dd></div>
              <div><dt className="text-xs text-slate-500">Jefe inmediato</dt><dd className="text-slate-900">{e.jefe ?? '—'}</dd></div>
              {ev && <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Estado</dt><dd className="flex flex-wrap items-center gap-2">
                <Insignia color={ESTADO_EVAL[ev.estado][1]}>{ESTADO_EVAL[ev.estado][0]}</Insignia>
                <span className="text-xs text-slate-500">Evaluó {ev.evaluador ?? '—'}{ev.enviada_en ? ` · enviada ${fechaHora(ev.enviada_en)}` : ''}{ev.acusada_en ? ` · acusada ${fechaHora(ev.acusada_en)}` : ''}</span>
              </dd></div>}
            </dl>
            <div className="min-w-40 rounded-lg bg-white p-3 text-center shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Puntaje</p>
              <p className={cn('text-4xl font-semibold tabular-nums', colorPuntaje(puntaje))}>{puntaje == null ? '—' : puntaje.toFixed(1)}</p>
              <p className="text-sm font-medium text-slate-700">{calificacion ?? 'Sin calificar'}</p>
              {!soloLectura && faltan > 0 && <p className="mt-1 text-xs text-slate-500">Faltan {faltan} criterio{faltan === 1 ? '' : 's'}</p>}
            </div>
          </div>

          {/* Criterios */}
          <div className="space-y-3">
            {pl!.criterios.map((k) => {
              const x = valores[k.id!] ?? { valor: null, comentario: '' };
              return (
                <div key={k.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">{k.nombre} <span className="text-xs font-normal text-slate-500">· {k.peso} %</span></p>
                      {k.descripcion && <p className="text-sm text-slate-500">{k.descripcion}</p>}
                    </div>
                    {k.tipo === 'asistencia' && a && (
                      <div className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs text-blue-900">
                        {a.vip ? 'Empleado VIP: no marca asistencia.' : a.esperados ? (
                          <>Asistencia {a.porcentaje} % ({a.asistidos} de {a.esperados} días{a.justificados ? `, ${a.justificados} justificados` : ''}) · {a.tardanzas} tardanza{a.tardanzas === 1 ? '' : 's'}
                            {a.sugerido != null && !soloLectura && x.valor !== a.sugerido && (
                              <button type="button" className="ml-2 inline-flex items-center gap-1 font-semibold underline"
                                onClick={() => setValores({ ...valores, [k.id!]: { ...x, valor: pl!.escala.some((s) => s.valor === a.sugerido) ? a.sugerido : x.valor } })}>
                                <Wand2 className="size-3" />Usar sugerido ({a.sugerido})
                              </button>
                            )}</>
                        ) : 'Sin días laborables registrados en el período.'}
                      </div>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label={k.nombre}>
                    {pl!.escala.map((s) => (
                      <button key={s.valor} type="button" role="radio" aria-checked={x.valor === s.valor} disabled={soloLectura}
                        onClick={() => setValores({ ...valores, [k.id!]: { ...x, valor: x.valor === s.valor ? null : s.valor } })}
                        className={cn('rounded-lg border px-3 py-1.5 text-sm transition disabled:cursor-default',
                          x.valor === s.valor ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-300 bg-white text-slate-700 enabled:hover:border-blue-400 enabled:hover:bg-blue-50')}>
                        <b className="tabular-nums">{s.valor}</b> · {s.etiqueta}
                      </button>
                    ))}
                  </div>
                  {(!soloLectura || x.comentario) && (
                    <Entrada className="mt-2" placeholder="Comentario o evidencia (opcional)" value={x.comentario} disabled={soloLectura} maxLength={1000}
                      onChange={(ev2) => setValores({ ...valores, [k.id!]: { ...x, comentario: ev2.target.value } })} />
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {([['fortalezas', 'Fortalezas'], ['mejoras', 'Áreas de mejora'], ['plan_accion', 'Objetivos y plan de acción para el próximo período'], ['comentario_evaluador', 'Comentario del evaluador']] as const).map(([c, t]) => (
              <Campo key={c} etiqueta={t}>
                <AreaTexto rows={3} value={textos[c]} disabled={soloLectura} maxLength={3000} onChange={(x) => setTextos({ ...textos, [c]: x.target.value })} />
              </Campo>
            ))}
          </div>
          {ev?.comentario_empleado && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              <p className="text-xs font-semibold uppercase tracking-wide">Comentario del trabajador</p>
              <p className="mt-1 whitespace-pre-wrap">{ev.comentario_empleado}</p>
            </div>
          )}

          {datos.historial.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Evaluaciones anteriores</p>
              <div className="flex flex-wrap gap-2">
                {datos.historial.map((h: any) => (
                  <span key={h.periodo} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm">
                    {h.periodo}: <b className={colorPuntaje(h.puntaje)}>{h.puntaje?.toFixed(1) ?? '—'}</b> <span className="text-slate-500">{h.calificacion}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {datos.periodo.estado === 'cerrado' && <Aviso tipo="info">El período está cerrado: la evaluación ya no se puede modificar.</Aviso>}
          {error && <Aviso>{error}</Aviso>}
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            {gestiona && ev && ev.estado === 'borrador' && (
              <Boton variante="fantasma" className="mr-auto text-rose-700" onClick={async () => {
                if (!confirm('¿Eliminar este borrador de evaluación?')) return;
                try { await api.del(`/desempeno/evaluaciones/${ev.id}`); alGuardar(); alCerrar(); } catch (x) { setError((x as Error).message); }
              }}><Trash2 className="size-4" />Eliminar borrador</Boton>
            )}
            {gestiona && ev && ev.estado !== 'borrador' && datos.periodo.estado === 'abierto' && (
              <Boton variante="secundario" className="mr-auto" onClick={async () => {
                if (!confirm('La evaluación volverá a borrador para corregirla; se quitará el acuse del trabajador. ¿Continuar?')) return;
                try { await api.post(`/desempeno/evaluaciones/${ev.id}/reabrir`); alGuardar(); await cargar(); } catch (x) { setError((x as Error).message); }
              }}><RotateCcw className="size-4" />Reabrir para corregir</Boton>
            )}
            <Boton variante="secundario" onClick={alCerrar}>Cerrar</Boton>
            {!soloLectura && <>
              <Boton variante="secundario" cargando={guardando === 'borrador'} onClick={() => guardar(false)}>Guardar borrador</Boton>
              {confirmarEnvio ? (
                <Boton cargando={guardando === 'enviar'} onClick={() => guardar(true)}><Send className="size-4" />Confirmar envío</Boton>
              ) : (
                <Boton disabled={faltan > 0} title={faltan > 0 ? 'Califica todos los criterios' : undefined} onClick={() => setConfirmarEnvio(true)}>
                  <Send className="size-4" />Enviar al trabajador
                </Boton>
              )}
            </>}
          </div>
          {confirmarEnvio && <p className="text-right text-xs text-slate-500">Al enviarla, el trabajador la verá en su portal y ya no se podrá editar (RRHH puede reabrirla).</p>}
        </div>
      )}
    </Modal>
  );
}

// ================================================================== Períodos
function Periodos({ periodos, plantillas, alCambiar }: { periodos: any[]; plantillas: Plantilla[]; alCambiar: () => void }) {
  const [generar, setGenerar] = useState(false);
  const [editar, setEditar] = useState<any | null>(null);
  const [aviso, setAviso] = useState('');
  const activas = plantillas.filter((p) => p.activo);
  return (
    <div className="space-y-4">
      <Aviso tipo="info">El período indica a qué lapso corresponde la evaluación. Puedes generar de una vez los períodos del año según la periodicidad
        (12 mensuales, 6 bimestrales, 4 trimestrales, 3 cuatrimestrales, 2 semestrales o 1 anual) o crear uno personalizado con las fechas que quieras.</Aviso>
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
      <Tarjeta titulo="Períodos de evaluación" acciones={<>
        <Boton tam="sm" variante="secundario" onClick={() => setEditar({})}><Plus className="size-4" />Período personalizado</Boton>
        <Boton tam="sm" onClick={() => setGenerar(true)}><Sparkles className="size-4" />Generar períodos del año</Boton>
      </>}>
        <div className="-my-5">
          <Tabla columnas={['Período', 'Fechas', 'Plantilla', 'Avance', 'Promedio', 'Estado', '']} vacio={!periodos.length}>
            {periodos.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50">
                <Td><span className="font-medium text-slate-900">{p.nombre}</span><span className="block text-xs text-slate-500">{PERIODICIDAD[p.periodicidad]}</span></Td>
                <Td>{fechaCorta(p.desde)} – {fechaCorta(p.hasta)}</Td>
                <Td className="max-w-48 truncate">{p.plantilla}</Td>
                <Td>
                  <div className="w-36">
                    <div className="flex justify-between text-xs text-slate-500"><span>{p.enviadas} de {p.trabajadores}</span><span>{p.trabajadores ? Math.round((p.enviadas / p.trabajadores) * 100) : 0} %</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-blue-600" style={{ width: `${p.trabajadores ? Math.min(100, (p.enviadas / p.trabajadores) * 100) : 0}%` }} /></div>
                  </div>
                </Td>
                <Td className={cn('font-semibold tabular-nums', colorPuntaje(p.promedio))}>{p.promedio?.toFixed(1) ?? '—'}</Td>
                <Td>{p.estado === 'abierto' ? <Insignia color="verde">Abierto</Insignia> : <Insignia>Cerrado</Insignia>}</Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1">
                    <Boton tam="sm" variante="fantasma" title="Editar" aria-label="Editar" onClick={() => setEditar(p)}><Pencil className="size-3.5" /></Boton>
                    <Boton tam="sm" variante="secundario" onClick={async () => {
                      await api.put(`/desempeno/periodos/${p.id}`, { ...p, estado: p.estado === 'abierto' ? 'cerrado' : 'abierto' });
                      alCambiar();
                    }}>{p.estado === 'abierto' ? <><Lock className="size-3.5" />Cerrar</> : <><LockOpen className="size-3.5" />Reabrir</>}</Boton>
                  </div>
                </Td>
              </tr>
            ))}
          </Tabla>
        </div>
      </Tarjeta>
      {generar && <GenerarPeriodos plantillas={activas} alCerrar={() => setGenerar(false)} alHecho={(m) => { setGenerar(false); setAviso(m); alCambiar(); }} />}
      {editar && <EditarPeriodo periodo={editar} plantillas={plantillas} alCerrar={() => setEditar(null)} alHecho={() => { setEditar(null); alCambiar(); }} />}
    </div>
  );
}

function GenerarPeriodos({ plantillas, alCerrar, alHecho }: { plantillas: Plantilla[]; alCerrar: () => void; alHecho: (m: string) => void }) {
  const [d, setD] = useState({ periodicidad: 'semestral', anio: new Date().getFullYear(), plantilla_id: plantillas[0]?.id ?? '' });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const cuantos: Record<string, number> = { mensual: 12, bimestral: 6, trimestral: 4, cuatrimestral: 3, semestral: 2, anual: 1 };
  return (
    <Modal abierto titulo="Generar períodos del año" alCerrar={alCerrar}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Periodicidad">
            <Selector value={d.periodicidad} onChange={(e) => setD({ ...d, periodicidad: e.target.value })}>
              {Object.entries(cuantos).map(([k, n]) => <option key={k} value={k}>{PERIODICIDAD[k]} ({n} período{n === 1 ? '' : 's'})</option>)}
            </Selector>
          </Campo>
          <Campo etiqueta="Año"><Entrada type="number" min={2000} max={2100} value={d.anio} onChange={(e) => setD({ ...d, anio: Number(e.target.value) })} /></Campo>
        </div>
        <Campo etiqueta="Plantilla de evaluación">
          <Selector value={d.plantilla_id} onChange={(e) => setD({ ...d, plantilla_id: e.target.value })}>
            {plantillas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </Selector>
        </Campo>
        <p className="text-sm text-slate-500">Se crearán {cuantos[d.periodicidad]} período{cuantos[d.periodicidad] === 1 ? '' : 's'} de {d.anio}. Los que ya existan con el mismo nombre se omiten.</p>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
          <Boton cargando={enviando} disabled={!d.plantilla_id} onClick={async () => {
            setEnviando(true); setError('');
            try {
              const r = await api.post('/desempeno/periodos/generar', d);
              alHecho(r.nuevos ? `Se crearon ${r.nuevos} período${r.nuevos === 1 ? '' : 's'} ${PERIODICIDAD[d.periodicidad].toLowerCase()}${r.nuevos === 1 ? '' : 'es'} de ${d.anio}.` : 'Esos períodos ya existían.');
            } catch (e) { setError((e as Error).message); setEnviando(false); }
          }}><Sparkles className="size-4" />Generar</Boton>
        </div>
      </div>
    </Modal>
  );
}

function EditarPeriodo({ periodo, plantillas, alCerrar, alHecho }: { periodo: any; plantillas: Plantilla[]; alCerrar: () => void; alHecho: () => void }) {
  const [d, setD] = useState({
    nombre: periodo.nombre ?? '', periodicidad: periodo.periodicidad ?? 'personalizado', desde: periodo.desde?.slice(0, 10) ?? '', hasta: periodo.hasta?.slice(0, 10) ?? '',
    plantilla_id: periodo.plantilla_id ?? plantillas.find((p) => p.activo)?.id ?? '', estado: periodo.estado ?? 'abierto',
  });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const set = (k: keyof typeof d) => (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value });
  return (
    <Modal abierto titulo={periodo.id ? 'Editar período' : 'Nuevo período'} alCerrar={alCerrar}>
      <div className="space-y-4">
        <Campo etiqueta="Nombre"><Entrada value={d.nombre} onChange={set('nombre')} placeholder="Ej.: Evaluación de prueba de 2026" /></Campo>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo etiqueta="Periodicidad">
            <Selector value={d.periodicidad} onChange={set('periodicidad')}>{Object.entries(PERIODICIDAD).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Selector>
          </Campo>
          <Campo etiqueta="Desde"><Entrada type="date" value={d.desde} onChange={set('desde')} /></Campo>
          <Campo etiqueta="Hasta"><Entrada type="date" value={d.hasta} min={d.desde} onChange={set('hasta')} /></Campo>
        </div>
        <Campo etiqueta="Plantilla" ayuda={periodo.evaluaciones ? 'El período ya tiene evaluaciones: la plantilla no se puede cambiar.' : undefined}>
          <Selector value={d.plantilla_id} disabled={!!periodo.evaluaciones} onChange={set('plantilla_id')}>
            {plantillas.filter((p) => p.activo || p.id === d.plantilla_id).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </Selector>
        </Campo>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
          <Boton cargando={enviando} onClick={async () => {
            setEnviando(true); setError('');
            try {
              if (periodo.id) await api.put(`/desempeno/periodos/${periodo.id}`, d); else await api.post('/desempeno/periodos', d);
              alHecho();
            } catch (e) { setError((e as Error).message); setEnviando(false); }
          }}>Guardar</Boton>
        </div>
      </div>
    </Modal>
  );
}

// ================================================================== Plantillas
function Plantillas({ plantillas, alCambiar }: { plantillas: Plantilla[]; alCambiar: () => void }) {
  const [editar, setEditar] = useState<Partial<Plantilla> | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Boton onClick={() => setEditar({
          nombre: '', descripcion: '', activo: true, usada: 0,
          escala: plantillas[0]?.escala ?? [1, 2, 3, 4, 5].map((v) => ({ valor: v, etiqueta: String(v) })),
          rangos: plantillas[0]?.rangos ?? [{ desde: 60, etiqueta: 'Cumple' }, { desde: 0, etiqueta: 'No cumple' }],
          criterios: [{ nombre: '', descripcion: '', peso: 100, tipo: 'manual' }],
        })}><Plus className="size-4" />Nueva plantilla</Boton>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {plantillas.map((p) => (
          <Tarjeta key={p.id} titulo={<span className="inline-flex items-center gap-2">{p.nombre}{!p.activo && <Insignia>Inactiva</Insignia>}</span>}
            acciones={<Boton tam="sm" variante="secundario" onClick={() => setEditar(p)}><Pencil className="size-3.5" />Editar</Boton>}>
            {p.descripcion && <p className="mb-3 text-sm text-slate-500">{p.descripcion}</p>}
            <ul className="divide-y divide-slate-100 text-sm">
              {p.criterios.map((k) => (
                <li key={k.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="text-slate-700">{k.nombre}{k.tipo === 'asistencia' && <span className="ml-2 text-xs text-blue-700">(con marcaciones)</span>}</span>
                  <span className="tabular-nums text-slate-500">{k.peso} %</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-500">Escala: {p.escala.map((e) => `${e.valor} ${e.etiqueta}`).join(' · ')}</p>
            <p className="text-xs text-slate-500">Calificación: {[...p.rangos].sort((a, b) => b.desde - a.desde).map((r) => `${r.etiqueta} ≥ ${r.desde}`).join(' · ')}</p>
            {p.usada > 0 && <p className="mt-1 text-xs text-slate-400">Usada en {p.usada} evaluación{p.usada === 1 ? '' : 'es'}.</p>}
          </Tarjeta>
        ))}
      </div>
      {editar && <EditarPlantilla plantilla={editar} alCerrar={() => setEditar(null)} alHecho={() => { setEditar(null); alCambiar(); }} />}
    </div>
  );
}

function EditarPlantilla({ plantilla, alCerrar, alHecho }: { plantilla: Partial<Plantilla>; alCerrar: () => void; alHecho: () => void }) {
  const [d, setD] = useState({
    nombre: plantilla.nombre ?? '', descripcion: plantilla.descripcion ?? '', activo: plantilla.activo ?? true,
    escala: (plantilla.escala ?? []).map((x) => ({ ...x })), rangos: (plantilla.rangos ?? []).map((x) => ({ ...x })),
    criterios: (plantilla.criterios ?? []).map((x) => ({ ...x, descripcion: x.descripcion ?? '' })),
  });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const bloqueada = (plantilla.usada ?? 0) > 0;
  const suma = d.criterios.reduce((s, k) => s + (Number(k.peso) || 0), 0);
  const fila = 'grid items-center gap-2';
  return (
    <Modal abierto ancho="xl" titulo={plantilla.id ? 'Editar plantilla' : 'Nueva plantilla'} alCerrar={alCerrar}>
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <Campo etiqueta="Nombre"><Entrada value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
          <div className="pt-6"><Casilla etiqueta="Activa" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} /></div>
        </div>
        <Campo etiqueta="Descripción"><Entrada value={d.descripcion} onChange={(e) => setD({ ...d, descripcion: e.target.value })} /></Campo>
        {bloqueada && <Aviso tipo="info">Esta plantilla ya se usó en evaluaciones: solo puedes cambiar el nombre, la descripción y si está activa. Para otros criterios, crea una plantilla nueva.</Aviso>}

        <fieldset disabled={bloqueada} className="space-y-5 disabled:opacity-60">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold text-slate-800">Criterios</p>
              <span className={cn('text-sm font-medium tabular-nums', Math.abs(suma - 100) < 0.01 ? 'text-emerald-700' : 'text-rose-700')}>
                {Math.abs(suma - 100) < 0.01 ? <CheckCircle2 className="mr-1 inline size-4" /> : null}Suma de pesos: {suma} %{Math.abs(suma - 100) >= 0.01 ? ' (debe ser 100 %)' : ''}
              </span>
            </div>
            <div className="space-y-2">
              {d.criterios.map((k, i) => (
                <div key={i} className={cn(fila, 'rounded-lg border border-slate-200 p-2 md:grid-cols-[1fr_1.4fr_90px_170px_auto]')}>
                  <Entrada placeholder="Criterio" value={k.nombre} onChange={(e) => { const c = [...d.criterios]; c[i] = { ...k, nombre: e.target.value }; setD({ ...d, criterios: c }); }} />
                  <Entrada placeholder="Qué se evalúa (opcional)" value={k.descripcion ?? ''} onChange={(e) => { const c = [...d.criterios]; c[i] = { ...k, descripcion: e.target.value }; setD({ ...d, criterios: c }); }} />
                  <div className="relative">
                    <Entrada type="number" min={1} max={100} value={k.peso} aria-label="Peso" className="pr-7" onChange={(e) => { const c = [...d.criterios]; c[i] = { ...k, peso: Number(e.target.value) }; setD({ ...d, criterios: c }); }} />
                    <span className="absolute right-2.5 top-2 text-sm text-slate-400">%</span>
                  </div>
                  <Selector value={k.tipo} aria-label="Tipo" onChange={(e) => { const c = [...d.criterios]; c[i] = { ...k, tipo: e.target.value as Criterio['tipo'] }; setD({ ...d, criterios: c }); }}>
                    <option value="manual">Lo califica el evaluador</option><option value="asistencia">Sugerido por marcaciones</option>
                  </Selector>
                  <Boton tam="sm" variante="fantasma" aria-label="Quitar criterio" disabled={d.criterios.length === 1}
                    onClick={() => setD({ ...d, criterios: d.criterios.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></Boton>
                </div>
              ))}
            </div>
            <Boton tam="sm" variante="secundario" className="mt-2" onClick={() => setD({ ...d, criterios: [...d.criterios, { nombre: '', descripcion: '', peso: Math.max(0, 100 - suma) || 10, tipo: 'manual' }] })}>
              <Plus className="size-3.5" />Agregar criterio
            </Boton>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800">Escala de calificación</p>
              <div className="space-y-2">
                {d.escala.map((s, i) => (
                  <div key={i} className={cn(fila, 'grid-cols-[70px_1fr_auto]')}>
                    <Entrada type="number" min={0} max={10} value={s.valor} aria-label="Valor" onChange={(e) => { const x = [...d.escala]; x[i] = { ...s, valor: Number(e.target.value) }; setD({ ...d, escala: x }); }} />
                    <Entrada value={s.etiqueta} aria-label="Etiqueta" onChange={(e) => { const x = [...d.escala]; x[i] = { ...s, etiqueta: e.target.value }; setD({ ...d, escala: x }); }} />
                    <Boton tam="sm" variante="fantasma" aria-label="Quitar" disabled={d.escala.length <= 2} onClick={() => setD({ ...d, escala: d.escala.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></Boton>
                  </div>
                ))}
              </div>
              <Boton tam="sm" variante="secundario" className="mt-2" onClick={() => setD({ ...d, escala: [...d.escala, { valor: Math.max(0, ...d.escala.map((x) => x.valor)) + 1, etiqueta: '' }] })}><Plus className="size-3.5" />Agregar nivel</Boton>
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800">Calificación final (puntaje desde)</p>
              <div className="space-y-2">
                {d.rangos.map((r, i) => (
                  <div key={i} className={cn(fila, 'grid-cols-[80px_1fr_auto]')}>
                    <Entrada type="number" min={0} max={100} value={r.desde} aria-label="Desde" onChange={(e) => { const x = [...d.rangos]; x[i] = { ...r, desde: Number(e.target.value) }; setD({ ...d, rangos: x }); }} />
                    <Entrada value={r.etiqueta} aria-label="Calificación" onChange={(e) => { const x = [...d.rangos]; x[i] = { ...r, etiqueta: e.target.value }; setD({ ...d, rangos: x }); }} />
                    <Boton tam="sm" variante="fantasma" aria-label="Quitar" disabled={d.rangos.length <= 1} onClick={() => setD({ ...d, rangos: d.rangos.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></Boton>
                  </div>
                ))}
              </div>
              <Boton tam="sm" variante="secundario" className="mt-2" onClick={() => setD({ ...d, rangos: [...d.rangos, { desde: 0, etiqueta: '' }] })}><Plus className="size-3.5" />Agregar rango</Boton>
              <p className="mt-2 text-xs text-slate-500">El puntaje va de 0 a 100: cada criterio aporta su peso según el nivel de la escala obtenido.</p>
            </div>
          </div>
        </fieldset>

        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
          <Boton cargando={enviando} onClick={async () => {
            setEnviando(true); setError('');
            const cuerpo = { ...d, criterios: d.criterios.map((k) => ({ ...k, peso: Number(k.peso), descripcion: k.descripcion || null })) };
            try {
              if (plantilla.id) await api.put(`/desempeno/plantillas/${plantilla.id}`, cuerpo); else await api.post('/desempeno/plantillas', cuerpo);
              alHecho();
            } catch (e) { setError((e as Error).message); setEnviando(false); }
          }}>Guardar</Boton>
        </div>
      </div>
    </Modal>
  );
}

/** Historial de evaluaciones del desempeño en la ficha del empleado. */
export function DesempenoEmpleado({ empleadoId }: { empleadoId: string }) {
  const [lista, setLista] = useState<any[] | null>(null);
  useEffect(() => { api.get(`/desempeno/empleados/${empleadoId}`).then(setLista).catch(() => setLista([])); }, [empleadoId]);
  return (
    <Tarjeta titulo={<span className="inline-flex items-center gap-2"><ClipboardCheck className="size-4" />Evaluaciones del desempeño</span>}>
      {!lista ? <Cargando /> : !lista.length ? <p className="text-sm text-slate-500">Sin evaluaciones del desempeño.</p> : (
        <div className="-my-5">
          <Tabla columnas={['Período', 'Fechas', 'Estado', 'Puntaje', 'Calificación', 'Evaluador']}>
            {lista.map((e) => (
              <tr key={e.id}>
                <Td className="font-medium text-slate-900">{e.periodo}</Td>
                <Td>{fechaCorta(e.desde)} – {fechaCorta(e.hasta)}</Td>
                <Td><Insignia color={ESTADO_EVAL[e.estado][1]}>{ESTADO_EVAL[e.estado][0]}</Insignia></Td>
                <Td className={cn('font-semibold tabular-nums', colorPuntaje(e.puntaje))}>{e.puntaje?.toFixed(1) ?? '—'}</Td>
                <Td>{e.calificacion ?? '—'}</Td>
                <Td className="text-slate-500">{e.evaluador ?? '—'}</Td>
              </tr>
            ))}
          </Tabla>
        </div>
      )}
    </Tarjeta>
  );
}
