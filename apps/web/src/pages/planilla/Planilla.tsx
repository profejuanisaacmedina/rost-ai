import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, Clock, FileArchive, FileSpreadsheet, FileText, Landmark, Lock, Printer, RefreshCw, Trash2, Unlock, UserPlus, Wallet } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { ModalPagoAdicional } from './PagoAdicional';
import { useNavigate, useParams } from 'react-router-dom';
import { Comprobante, dinero, imprimir, NOMBRE_ENTIDAD, NOMBRE_ESTADO, NOMBRE_FRECUENCIA, NOMBRE_TIPO_PLANILLA } from '../../components/Planilla';
import { Aviso, Boton, Campo, Cargando, cn, Encabezado, Entrada, Indicador, Insignia, Modal, Selector, Tarjeta } from '../../components/ui';
import { api, blobUrl, descargar } from '../../lib/api';
import { Cheque, type DatosCheque, type FormatoCheque } from '../../components/Cheque';
import { fechaCorta } from '../../lib/formato';
import { useSesion } from '../../lib/sesion';

export default function Planilla() {
  const { id } = useParams();
  const nav = useNavigate();
  const { puede } = useSesion();
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState('');
  const [renglon, setRenglon] = useState<string | null>(null);
  const [modal, setModal] = useState<'ach' | 'cheques' | 'agregar' | 'contraloria' | 'adicional' | null>(null);
  const { yo } = useSesion();
  const contraloria = yo?.empresa?.tipo_estatal === 'descentralizada';
  const sectorPublico = yo?.empresa?.sector === 'publico';
  const [buscar, setBuscar] = useState('');
  const cargar = () => api.get(`/planilla/planillas/${id}`).then(setD).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function accion(ruta: string, pregunta?: string) {
    if (pregunta && !confirm(pregunta)) return;
    setOcupado(ruta); setError('');
    try { await api.post(`/planilla/planillas/${id}/${ruta}`); await cargar(); }
    catch (e) { setError((e as Error).message); }
    finally { setOcupado(''); }
  }
  async function comprobantes() {
    const c = await api.get(`/planilla/planillas/${id}/comprobantes`);
    imprimir(`Comprobantes · ${c.planilla.descripcion}`, (
      <div className="space-y-6 p-2">
        {c.comprobantes.map((x: any, i: number) => (
          <div key={x.id} className={cn(i % 2 === 1 && 'salto')}><Comprobante c={x} planilla={c.planilla} empresa={c.empresa} /></div>
        ))}
      </div>
    ));
  }

  if (!d) return error ? <Aviso>{error}</Aviso> : <Cargando />;
  const p = d.planilla, t = d.totales;
  const borrador = p.estado === 'borrador';
  const pagable = p.estado === 'aprobada' || p.estado === 'pagada';
  const gestiona = puede('planilla.gestionar') && borrador;
  const aprueba = puede('planilla.aprobar');
  const filas = d.renglones.filter((r: any) => !buscar || `${r.nombres} ${r.apellidos} ${r.cedula}`.toLowerCase().includes(buscar.toLowerCase()));
  const conAlertas = d.renglones.filter((r: any) => r.alertas.length).length;
  const cheques = d.renglones.filter((r: any) => r.forma_pago === 'cheque' && r.neto > 0).length;

  return (
    <>
      <Encabezado titulo={p.descripcion}
        descripcion={`${NOMBRE_TIPO_PLANILLA[p.tipo]} · ${NOMBRE_FRECUENCIA[p.frecuencia]} · del ${fechaCorta(p.desde)} al ${fechaCorta(p.hasta)} · pago ${fechaCorta(p.fecha_pago)}`}
        acciones={<Boton variante="secundario" onClick={() => nav('/planilla/planillas')}><ArrowLeft className="size-4" />Planillas</Boton>} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Insignia color={NOMBRE_ESTADO[p.estado][1]}>{NOMBRE_ESTADO[p.estado][0]}</Insignia>
        {p.aprobado_por_nombre && <span className="text-xs text-slate-500">Aprobada por {p.aprobado_por_nombre}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          {gestiona && <Boton variante="secundario" cargando={ocupado === 'recalcular'} onClick={() => accion('recalcular')} title="Vuelve a leer salarios, cuentas y descuentos automáticos">
            <RefreshCw className="size-4" />Recalcular</Boton>}
          {gestiona && <Boton variante="secundario" onClick={() => setModal('agregar')}><UserPlus className="size-4" />Agregar persona</Boton>}
          {borrador && aprueba && <Boton cargando={ocupado === 'aprobar'} onClick={() => accion('aprobar', '¿Aprobar la planilla? Se descontarán los saldos de los préstamos y ya no se podrá editar (salvo reabrirla).')}>
            <Lock className="size-4" />Aprobar</Boton>}
          {p.estado === 'aprobada' && aprueba && <>
            <Boton variante="secundario" onClick={() => accion('reabrir', '¿Reabrir la planilla para corregirla? Los saldos de los préstamos se devuelven.')}><Unlock className="size-4" />Reabrir</Boton>
            <Boton onClick={() => accion('pagar', '¿Marcar la planilla como pagada? Ya no se podrá reabrir ni anular.')}><CheckCircle2 className="size-4" />Marcar pagada</Boton>
          </>}
          {pagable && aprueba && !contraloria && <Boton variante="secundario" onClick={() => setModal('ach')}><Landmark className="size-4" />Archivo ACH</Boton>}
          {pagable && aprueba && !contraloria && cheques > 0 && <Boton variante="secundario" onClick={() => setModal('cheques')}><Wallet className="size-4" />Cheques ({cheques})</Boton>}
          {pagable && aprueba && contraloria && <Boton variante="secundario" onClick={() => setModal('contraloria')}><Landmark className="size-4" />Contraloría</Boton>}
          {sectorPublico && aprueba && p.estado !== 'anulada' && <Boton variante="secundario" onClick={() => setModal('adicional')} title="Archivos AUDITO, PLANILLA, DESCUENT y PARTIDA"><FileArchive className="size-4" />Pago adicional (Contraloría)</Boton>}
          <Boton variante="secundario" onClick={comprobantes}><Printer className="size-4" />Comprobantes</Boton>
          <Boton variante="secundario" onClick={() => descargar(`/planilla/planillas/${id}/excel`).catch((e) => alert(e.message))}><FileSpreadsheet className="size-4" />Excel</Boton>
          {(borrador || p.estado === 'aprobada') && aprueba && (
            <Boton variante="fantasma" onClick={() => accion('anular', '¿Anular esta planilla? No se puede deshacer.')} title="Anular"><Ban className="size-4 text-rose-600" /></Boton>
          )}
        </div>
      </div>
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador titulo="Total ingresos" valor={dinero(t.ingresos)} detalle={`${d.renglones.length} persona${d.renglones.length === 1 ? '' : 's'}`} />
        <Indicador titulo="Descuentos" valor={dinero(t.descuentos)} detalle={`CSS ${dinero(t.css)} · SE ${dinero(t.se)} · ISR ${dinero(t.isr)} · otros ${dinero(t.otros_descuentos)}`} color="rose" />
        <Indicador titulo="Neto a pagar" valor={dinero(t.neto)} color="emerald" />
        <Indicador titulo="Aporte patronal" valor={dinero(t.patronal)} detalle={`CSS ${dinero(t.patronal_css)} · SE ${dinero(t.patronal_se)} · R. prof. ${dinero(t.patronal_rp)} · costo total ${dinero(t.costo_total)}`} color="amber" />
      </div>
      {conAlertas > 0 && <div className="mb-4"><Aviso>Hay {conAlertas} persona{conAlertas > 1 ? 's' : ''} con alertas (marcadas con <AlertTriangle className="inline size-3.5" />): revísalas antes de aprobar.</Aviso></div>}

      <Tarjeta titulo="Detalle por persona" acciones={<Entrada className="w-64 py-1" placeholder="Buscar por nombre o cédula" value={buscar} onChange={(e) => setBuscar(e.target.value)} />}>
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr>{['Persona', 'Salario', 'Ingresos', 'CSS', 'SE', 'ISR', 'Otros desc.', 'Neto', 'Pago'].map((c, i) => <th key={c} className={cn('px-3 py-2 font-semibold', i > 0 && i < 8 && 'text-right')}>{c}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filas.map((r: any) => (
                <tr key={r.id} onClick={() => setRenglon(r.id)} className="cursor-pointer hover:bg-blue-50/60">
                  <td className="px-3 py-2">
                    <span className="font-medium text-slate-900">{r.apellidos}, {r.nombres}</span>
                    {r.alertas.length > 0 && <AlertTriangle className="ml-1 inline size-3.5 text-amber-600" aria-label={r.alertas.join(' ')} />}
                    <span className="block text-xs text-slate-500">{r.cedula}{r.tipo_trabajador === 'servicios_profesionales' ? ' · servicios profesionales' : ''}</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-500">{dinero(r.salario_base)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{dinero(r.total_ingresos)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{dinero(r.css)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{dinero(r.se)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{dinero(r.isr)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{dinero(r.otros_descuentos)}</td>
                  <td className={cn('px-3 py-2 text-right font-semibold tabular-nums', r.neto < 0 ? 'text-rose-700' : 'text-slate-900')}>{dinero(r.neto)}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{r.forma_pago === 'ach' ? `ACH · ${r.banco ?? 'sin banco'}` : r.forma_pago === 'cheque' ? `Cheque${r.numero_cheque ? ` ${r.numero_cheque}` : ''}` : 'Efectivo'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50 font-semibold">
              <tr>
                <td className="px-3 py-2">Totales</td><td />
                {[t.ingresos, t.css, t.se, t.isr, t.otros_descuentos, t.neto].map((v, i) => <td key={i} className="px-3 py-2 text-right tabular-nums">{dinero(v)}</td>)}<td />
              </tr>
            </tfoot>
          </table>
        </div>
        {!d.renglones.length && <p className="py-6 text-center text-sm text-slate-500">Sin personas. {gestiona ? 'Usa "Agregar persona" o registra salarios en la pestaña Pago de cada empleado y pulsa "Recalcular".' : ''}</p>}
      </Tarjeta>

      {d.por_entidad.length > 0 && (
        <Tarjeta titulo="Pagos a entidades (descuentos)" className="mt-6">
          <ul className="divide-y divide-slate-100 text-sm">
            {d.por_entidad.map((e: any) => (
              <li key={e.id} className="flex justify-between py-2"><span>{e.nombre} <span className="text-xs text-slate-500">· {e.descuentos} descuento{e.descuentos > 1 ? 's' : ''}</span></span><b className="tabular-nums">{dinero(e.monto)}</b></li>
            ))}
          </ul>
        </Tarjeta>
      )}

      {renglon && <Renglon planilla={p} renglonId={renglon} editable={gestiona} alCerrar={(cambio) => { setRenglon(null); if (cambio) cargar(); }} />}
      {modal === 'ach' && <ModalAch planillaId={id!} alCerrar={() => setModal(null)} />}
      {modal === 'adicional' && <ModalPagoAdicional planillaId={id!} tipo={p.tipo} descripcion={p.descripcion} aprobada={pagable} alCerrar={() => setModal(null)} />}
      {modal === 'contraloria' && <ModalContraloria planillaId={id!} alCerrar={() => { setModal(null); cargar(); }} />}
      {modal === 'cheques' && <ModalCheques planillaId={id!} alCerrar={() => { setModal(null); cargar(); }} />}
      {modal === 'agregar' && <AgregarPersona planillaId={id!} presentes={d.renglones.map((r: any) => r.empleado_id)} alCerrar={(c) => { setModal(null); if (c) cargar(); }} />}
    </>
  );
}

/** Detalle de una persona: líneas, agregar horas extra / bonos / vales / descuentos y sugerencia desde marcaciones. */
function Renglon({ planilla, renglonId, editable, alCerrar }: { planilla: any; renglonId: string; editable: boolean; alCerrar: (cambio: boolean) => void }) {
  const [d, setD] = useState<any>(null);
  const [conceptos, setConceptos] = useState<any[]>([]);
  const [entidades, setEntidades] = useState<any[]>([]);
  const [nueva, setNueva] = useState({ concepto_id: '', cantidad: '', monto: '', entidad_id: '', nota: '' });
  const [error, setError] = useState('');
  const [cambio, setCambio] = useState(false);
  const cargar = () => api.get(`/planilla/planillas/${planilla.id}/renglones/${renglonId}`).then(setD).catch((e) => setError(e.message));
  useEffect(() => {
    cargar();
    if (editable) {
      api.get('/planilla/conceptos').then((c) => setConceptos(c.filter((x: any) => x.activo && x.clase !== 'salario')));
      api.get('/planilla/entidades').then((e) => setEntidades(e.filter((x: any) => x.activo)));
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const concepto = conceptos.find((c) => c.id === nueva.concepto_id);

  async function agregar(e: FormEvent) {
    e.preventDefault(); setError('');
    try {
      await api.post(`/planilla/planillas/${planilla.id}/renglones/${renglonId}/lineas`, {
        concepto_id: nueva.concepto_id, cantidad: concepto?.factor ? Number(nueva.cantidad) : null, monto: concepto?.factor ? null : Number(nueva.monto),
        entidad_id: nueva.entidad_id || null, nota: nueva.nota || null,
      });
      setNueva({ concepto_id: nueva.concepto_id, cantidad: '', monto: '', entidad_id: '', nota: '' }); setCambio(true); cargar();
    } catch (err) { setError((err as Error).message); }
  }
  async function quitar(lid: number) {
    try { await api.del(`/planilla/planillas/${planilla.id}/renglones/${renglonId}/lineas/${lid}`); setCambio(true); cargar(); }
    catch (err) { setError((err as Error).message); }
  }
  async function quitarPersona() {
    if (!confirm('¿Quitar a esta persona de la planilla?')) return;
    try { await api.del(`/planilla/planillas/${planilla.id}/renglones/${renglonId}`); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }

  const r = d?.renglon;
  const grupos: [string, string, string][] = [['ingreso', 'Ingresos', 'text-emerald-700'], ['legal', 'Deducciones de ley', 'text-rose-700'], ['descuento', 'Otros descuentos', 'text-rose-700']];
  return (
    <Modal abierto ancho="lg" titulo={r ? `${r.nombres} ${r.apellidos}` : 'Detalle'} alCerrar={() => alCerrar(cambio)}>
      {!d ? <Cargando /> : (
        <div className="space-y-5">
          <p className="text-sm text-slate-600">
            Cédula {r.cedula}{r.cargo ? ` · ${r.cargo}` : ''} · {r.tipo_trabajador === 'servicios_profesionales' ? 'Servicios profesionales' : 'Planilla'} ·
            salario {dinero(r.salario_base)}{Number(r.sobresueldo) > 0 ? ` · sobresueldo ${dinero(r.sobresueldo)}` : ''} · tarifa por hora {dinero(r.tarifa_hora)}
          </p>
          {r.alertas.map((a: string) => <Aviso key={a}>{a}</Aviso>)}
          <div className="space-y-4">
            {grupos.map(([tipo, titulo, color]) => {
              const ls = d.lineas.filter((l: any) => l.tipo === tipo);
              if (!ls.length) return null;
              return (
                <div key={tipo}>
                  <p className={cn('mb-1 text-xs font-semibold uppercase', color)}>{titulo}</p>
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                    {ls.map((l: any) => (
                      <li key={l.id} className="flex items-center gap-3 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p>{l.nombre}{l.cantidad ? <span className="text-slate-500"> · {l.cantidad} h</span> : null}
                            {l.origen === 'manual' && <Insignia color="azul">manual</Insignia>}{l.origen === 'recurrente' && <Insignia>automático</Insignia>}</p>
                          {l.nota && <p className="text-xs text-slate-500">{l.nota}</p>}
                        </div>
                        <span className="tabular-nums">{dinero(l.monto)}</span>
                        {editable && l.origen === 'manual' && <button onClick={() => quitar(l.id)} className="text-slate-400 hover:text-rose-600" aria-label="Quitar"><Trash2 className="size-4" /></button>}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between rounded-lg bg-blue-50 px-4 py-3">
            <span className="text-sm text-slate-600">Ingresos {dinero(r.total_ingresos)} − descuentos {dinero(r.total_descuentos)}</span>
            <span className="text-lg font-bold text-blue-900">Neto {dinero(r.neto)}</span>
          </div>
          <p className="text-xs text-slate-500">Base CSS {dinero(r.base_css)} · base SE {dinero(r.base_se)} · base ISR {dinero(r.base_isr)} · aporte patronal {dinero(r.patronal?.total)}</p>

          {d.horas_de_mas && d.horas_de_mas.total > 0 && (
            <Aviso tipo="info">
              <Clock className="mr-1 inline size-4" />Según sus marcaciones trabajó <b>{d.horas_de_mas.total} h</b> más que su jornada en el período
              ({d.horas_de_mas.dias.slice(0, 6).map((x: any) => `${fechaCorta(x.fecha)}: ${x.de_mas} h`).join(' · ')}{d.horas_de_mas.dias.length > 6 ? '…' : ''}).
              Solo se pagan como extra si fueron autorizadas.
            </Aviso>
          )}

          {editable && (
            <form onSubmit={agregar} className="space-y-3 rounded-xl border border-dashed border-slate-300 p-4">
              <p className="text-sm font-semibold text-slate-800">Agregar horas extra, bono, vale o descuento</p>
              <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
                <Selector required value={nueva.concepto_id} onChange={(e) => setNueva({ ...nueva, concepto_id: e.target.value })}>
                  <option value="">Elige el concepto…</option>
                  <optgroup label="Ingresos">{conceptos.filter((c) => c.tipo === 'ingreso').map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.factor ? ` (×${c.factor})` : ''}</option>)}</optgroup>
                  <optgroup label="Descuentos">{conceptos.filter((c) => c.tipo === 'descuento').map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</optgroup>
                </Selector>
                {concepto?.factor
                  ? <Entrada type="number" step="0.25" min="0.25" required placeholder="Horas" value={nueva.cantidad} onChange={(e) => setNueva({ ...nueva, cantidad: e.target.value })} />
                  : <Entrada type="number" step="0.01" min="0.01" required placeholder="Monto B/." value={nueva.monto} onChange={(e) => setNueva({ ...nueva, monto: e.target.value })} />}
              </div>
              {concepto?.tipo === 'descuento' && ['prestamo', 'pension', 'otro_descuento'].includes(concepto.clase) && (
                <Selector value={nueva.entidad_id} onChange={(e) => setNueva({ ...nueva, entidad_id: e.target.value })}>
                  <option value="">Entidad que recibe el descuento (opcional)</option>
                  {Object.entries(NOMBRE_ENTIDAD).map(([t, n]) => entidades.some((x) => x.tipo === t) && (
                    <optgroup key={t} label={n}>{entidades.filter((x) => x.tipo === t).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</optgroup>
                  ))}
                </Selector>
              )}
              <Entrada placeholder="Nota (opcional)" value={nueva.nota} onChange={(e) => setNueva({ ...nueva, nota: e.target.value })} />
              {concepto && <p className="text-xs text-slate-500">
                {concepto.factor ? `Se paga: horas × ${dinero(r.tarifa_hora)} × ${concepto.factor}. ` : ''}
                {concepto.tipo === 'ingreso' ? (concepto.afecta_css ? 'Paga Seguro Social' : 'No paga Seguro Social') + (concepto.afecta_isr ? ' e impuesto sobre la renta.' : ' ni impuesto sobre la renta.') : concepto.afecta_css ? 'Reduce la base de Seguro Social e impuesto.' : ''}
              </p>}
              {error && <Aviso>{error}</Aviso>}
              <div className="flex justify-between">
                <Boton>Agregar</Boton>
                <Boton type="button" variante="fantasma" onClick={quitarPersona}><Trash2 className="size-4 text-rose-600" />Quitar de la planilla</Boton>
              </div>
            </form>
          )}
          {!editable && error && <Aviso>{error}</Aviso>}
        </div>
      )}
    </Modal>
  );
}

function ModalAch({ planillaId, alCerrar }: { planillaId: string; alCerrar: () => void }) {
  const { yo } = useSesion();
  const publica = yo?.empresa?.sector === 'publico';
  const [formatos, setFormatos] = useState<any[]>([]);
  const [formato, setFormato] = useState('');
  const [entidades, setEntidades] = useState(false);
  const [referencia, setReferencia] = useState('');
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  useEffect(() => {
    api.get('/planilla/formatos').then((f) => {
      const a = f.filter((x: any) => x.activo); setFormatos(a);
      // Entidades públicas: el archivo se carga en la plataforma de Caja de Ahorros
      setFormato((publica && a.find((x: any) => /caja de ahorros/i.test(x.nombre)))?.id ?? a[0]?.id ?? '');
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function generar() {
    setMsg(null);
    try {
      const h = await descargar(`/planilla/planillas/${planillaId}/ach?formato_id=${formato}&entidades=${entidades ? 1 : 0}${referencia ? `&referencia=${encodeURIComponent(referencia)}` : ''}`);
      setMsg({ tipo: 'exito', texto: `Archivo generado: ${h.get('x-pagos')} pagos por ${dinero(h.get('x-total'))}. Súbelo en la banca en línea de tu banco (pagos masivos / ACH).` });
    } catch (e) { setMsg({ tipo: 'error', texto: (e as Error).message }); }
  }
  const f = formatos.find((x) => x.id === formato);
  return (
    <Modal abierto titulo="Archivo para pago por ACH" alCerrar={alCerrar}>
      <div className="space-y-4">
        <Campo etiqueta="Formato del banco" ayuda="Configúralo en Planilla → Configuración → Formatos bancarios, según la especificación de tu banco.">
          <Selector value={formato} onChange={(e) => setFormato(e.target.value)}>{formatos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</Selector>
        </Campo>
        {f?.nota && <p className="text-xs text-slate-500">{f.nota}</p>}
        {publica && /caja de ahorros/i.test(f?.nombre ?? '') && (
          <Aviso tipo="info">Entidad pública: descarga el archivo y cárgalo en la plataforma de Caja de Ahorros, que transfiere a las cuentas de los demás bancos.</Aviso>
        )}
        <Campo etiqueta="Referencia (opcional)" ayuda="Por omisión, la descripción de la planilla."><Entrada value={referencia} maxLength={80} onChange={(e) => setReferencia(e.target.value)} /></Campo>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={entidades} onChange={(e) => setEntidades(e.target.checked)} />
          <span>Incluir los pagos a entidades (financieras, cooperativas, pensiones) que tengan cuenta registrada.</span>
        </label>
        {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
        <Boton onClick={generar} disabled={!formato}><FileText className="size-4" />Generar archivo</Boton>
      </div>
    </Modal>
  );
}

function ModalCheques({ planillaId, alCerrar }: { planillaId: string; alCerrar: () => void }) {
  const [d, setD] = useState<any>(null);
  const [formatos, setFormatos] = useState<FormatoCheque[]>([]);
  const [formatoId, setFormatoId] = useState('');
  const [fondo, setFondo] = useState<string | null>(null);
  const [conFondo, setConFondo] = useState(false);
  const [inicial, setInicial] = useState('');
  const [error, setError] = useState('');
  const cargar = () => api.get(`/planilla/planillas/${planillaId}/cheques`).then(setD);
  useEffect(() => {
    cargar();
    api.get('/planilla/formatos-cheque').then((f) => { const a = f.filter((x: any) => x.activo); setFormatos(a); setFormatoId(a[0]?.id ?? ''); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const formato = formatos.find((f) => f.id === formatoId);
  useEffect(() => {
    let url: string | null = null;
    setFondo(null);
    if (formato?.tiene_fondo) blobUrl(`/planilla/formatos-cheque/${formato.id}/fondo`).then((u) => { url = u; setFondo(u); }).catch(() => {});
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [formatoId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function numerar(e: FormEvent) {
    e.preventDefault(); setError('');
    try { await api.post(`/planilla/planillas/${planillaId}/cheques`, { inicial: Number(inicial) }); cargar(); }
    catch (err) { setError((err as Error).message); }
  }
  const datosDe = (c: any): DatosCheque => ({
    numero: c.numero_cheque ?? '', fecha: fechaCheque(d.planilla.fecha_pago), beneficiario: c.beneficiario.toUpperCase(),
    monto: `***${Number(c.neto).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    letras: c.en_letras, concepto: d.planilla.descripcion, cedula: c.cedula, empresa: d.empresa,
  });
  function imprimirCheques() {
    if (!formato) return;
    imprimir('Cheques', (
      <div>
        {d.cheques.map((c: any, i: number) => (
          <div key={c.id} className={cn(i < d.cheques.length - 1 && 'salto')}>
            <Cheque formato={formato} datos={datosDe(c)} fondo={conFondo ? fondo : null} plantilla={conFondo} />
          </div>
        ))}
      </div>
    ), `size: ${formato.ancho_mm}mm ${formato.alto_mm}mm; margin: 0`);
  }
  const escala = formato ? Math.min(3.2, 680 / formato.ancho_mm) : 3;
  return (
    <Modal abierto ancho="xl" titulo="Cheques" alCerrar={alCerrar}>
      {!d ? <Cargando /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <form onSubmit={numerar} className="flex items-end gap-2">
              <Campo etiqueta="Número del primer cheque"><Entrada type="number" min="1" required value={inicial} onChange={(e) => setInicial(e.target.value)} className="w-40" /></Campo>
              <Boton variante="secundario">Numerar</Boton>
            </form>
            <Campo etiqueta="Modelo de cheque" className="min-w-64 flex-1">
              <Selector value={formatoId} onChange={(e) => setFormatoId(e.target.value)}>
                {formatos.map((f) => <option key={f.id} value={f.id}>{f.nombre}{f.tiene_fondo ? ' · con imagen del banco' : ''}</option>)}
              </Selector>
            </Campo>
          </div>
          {error && <Aviso>{error}</Aviso>}
          {!formato ? <Aviso tipo="info">Crea un modelo de cheque en Planilla → Configuración → Cheques.</Aviso> : (
            <>
              <p className="text-xs text-slate-500">Vista previa a escala ({formato.ancho_mm} × {formato.alto_mm} mm). Para ajustar dónde cae cada dato, edita el modelo en Configuración → Cheques.</p>
              <div className="max-h-[52vh] space-y-4 overflow-y-auto rounded-xl bg-slate-100 p-4">
                {d.cheques.map((c: any) => (
                  <div key={c.id} className="mx-auto w-fit shadow-md ring-1 ring-slate-300">
                    <Cheque formato={formato} datos={datosDe(c)} fondo={fondo} plantilla escala={escala} />
                  </div>
                ))}
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={conFondo} onChange={(e) => setConFondo(e.target.checked)} />
                <span>Imprimir también {fondo ? 'la imagen del cheque' : 'la plantilla (líneas y rótulos)'}: solo si imprimes en papel en blanco. Para chequeras pre-impresas déjalo sin marcar y se imprimen solo los datos.</span>
              </label>
              <div className="flex flex-wrap gap-2">
                <Boton onClick={imprimirCheques}><Printer className="size-4" />Imprimir o guardar PDF ({d.cheques.length})</Boton>
                <Boton variante="secundario" onClick={() => descargar(`/planilla/planillas/${planillaId}/cheques/listado`).catch((e) => setError(e.message))}><FileText className="size-4" />Listado de cheques (TXT)</Boton>
              </div>
              <p className="text-xs text-slate-500">En el diálogo de impresión elige escala 100 % (tamaño real) y sin márgenes. Prueba primero en una hoja en blanco puesta sobre un cheque.</p>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

const fechaCheque = (iso: string) => iso.split('-').reverse().join('/');

/** Entidad descentralizada: archivo para la Contraloría y carga del archivo con los pagos que devuelve. */
function ModalContraloria({ planillaId, alCerrar }: { planillaId: string; alCerrar: () => void }) {
  const [res, setRes] = useState<any>(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  async function subir(f: File | undefined) {
    if (!f) return;
    setError(''); setRes(null); setCargando(true);
    try {
      const archivo = await new Promise<string>((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => mal(new Error('No se pudo leer el archivo')); r.readAsDataURL(f); });
      setRes(await api.post(`/planilla/planillas/${planillaId}/contraloria/pagos`, { archivo }));
    } catch (e) { setError((e as Error).message); }
    finally { setCargando(false); }
  }
  return (
    <Modal abierto ancho="lg" titulo="Contraloría General de la República" alCerrar={alCerrar}>
      <div className="space-y-5">
        <Aviso tipo="info">Entidad descentralizada: la planilla llega hasta los descuentos de ley (CSS, Seguro Educativo e ISR). La Contraloría paga o refrenda y devuelve el libro y el archivo con los pagos.</Aviso>
        <div>
          <p className="mb-2 text-sm font-semibold text-slate-800">1. Enviar la planilla</p>
          <Boton variante="secundario" onClick={() => descargar(`/planilla/planillas/${planillaId}/contraloria`).catch((e) => setError(e.message))}><FileSpreadsheet className="size-4" />Descargar archivo para la Contraloría (Excel)</Boton>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-slate-800">2. Cargar los pagos que devolvió la Contraloría</p>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-4 py-2.5 text-sm hover:bg-slate-50">
            <FileText className="size-4 text-blue-700" />{cargando ? 'Procesando…' : 'Elegir archivo (Excel o CSV)'}
            <input type="file" className="hidden" accept=".xlsx,.csv,.txt" onChange={(e) => subir(e.target.files?.[0])} />
          </label>
          <p className="mt-1 text-xs text-slate-500">Debe tener una columna de cédula y una de monto pagado (neto); si trae número de cheque o referencia y fecha, también se guardan.</p>
        </div>
        {error && <Aviso>{error}</Aviso>}
        {res && (
          <Aviso tipo={res.no_encontrados.length || res.diferencias.length ? 'error' : 'exito'}>
            {res.pagados} pago(s) registrados{res.sin_pago ? ` · ${res.sin_pago} persona(s) aún sin pago` : ' · planilla pagada'}.
            {res.no_encontrados.length > 0 && <span className="block">Cédulas que no están en la planilla: {res.no_encontrados.slice(0, 10).join(', ')}</span>}
            {res.diferencias.length > 0 && <span className="block">Montos distintos al neto: {res.diferencias.slice(0, 6).map((x: any) => `${x.cedula} (neto ${dinero(x.neto)}, pagado ${dinero(x.pagado)})`).join(' · ')}</span>}
          </Aviso>
        )}
      </div>
    </Modal>
  );
}

function AgregarPersona({ planillaId, presentes, alCerrar }: { planillaId: string; presentes: string[]; alCerrar: (cambio: boolean) => void }) {
  const [empleados, setEmpleados] = useState<any[]>([]);
  const [sel, setSel] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api.get('/empleados?estado=activo').then((e) => setEmpleados(e.filter((x: any) => !presentes.includes(x.id)))); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function agregar(e: FormEvent) {
    e.preventDefault(); setError('');
    try { await api.post(`/planilla/planillas/${planillaId}/empleados`, { empleado_id: sel }); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal abierto titulo="Agregar persona a la planilla" alCerrar={() => alCerrar(false)}>
      <form onSubmit={agregar} className="space-y-4">
        <Selector required value={sel} onChange={(e) => setSel(e.target.value)}>
          <option value="">Elige…</option>{empleados.map((x) => <option key={x.id} value={x.id}>{x.apellidos}, {x.nombres} · {x.cedula}</option>)}
        </Selector>
        <p className="text-xs text-slate-500">Debe tener salario registrado en la pestaña <b>Pago</b> de su ficha.</p>
        {error && <Aviso>{error}</Aviso>}
        <Boton>Agregar</Boton>
      </form>
    </Modal>
  );
}

