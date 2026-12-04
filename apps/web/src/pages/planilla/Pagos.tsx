import { AlertTriangle, Ban, CheckCircle2, FileText, HandCoins, Printer, Send, Undo2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Cheque, type FormatoCheque } from '../../components/Cheque';
import { dinero, imprimir } from '../../components/Planilla';
import { AreaTexto, Aviso, Boton, Campo, Cargando, cn, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api, blobUrl, descargar } from '../../lib/api';
import { fechaCorta, hoyISO } from '../../lib/formato';
import { useSesion } from '../../lib/sesion';

const ESTADO_INC: Record<string, [string, 'ambar' | 'azul' | 'verde' | 'gris']> = {
  pendiente: ['Pendiente', 'ambar'], reenviado_ach: ['Reenviado por ACH', 'azul'], pagado_cheque: ['Pagado con cheque', 'verde'], pagado: ['Pagado', 'verde'], anulado: ['Anulado', 'gris'],
};
const TIPO_INC: Record<string, string> = { rechazo_ach: 'Rechazo de ACH', cheque_vencido: 'Cheque vencido o no entregado', cheque_anulado: 'Cheque anulado' };

/** Pagos que no llegaron: rechazos de ACH y cheques vencidos o no entregados. */
export default function Pagos() {
  const [p, setP] = useState<'incidencias' | 'cheques'>('incidencias');
  return (
    <>
      <Encabezado titulo="Pagos pendientes" descripcion="Rechazos de ACH del banco y cheques vencidos o no entregados: regístralos y repón el pago." />
      <div className="mb-5 flex gap-1 border-b border-slate-200">
        {([['incidencias', 'Rechazos y reposiciones'], ['cheques', 'Cheques emitidos']] as const).map(([k, t]) => (
          <button key={k} onClick={() => setP(k)} className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium', p === k ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-500 hover:text-slate-700')}>{t}</button>
        ))}
      </div>
      {p === 'incidencias' ? <Incidencias /> : <Cheques />}
    </>
  );
}

// ------------------------------------------------------------------ Rechazos y reposiciones
function Incidencias() {
  const { puede } = useSesion();
  const aprueba = puede('planilla.aprobar');
  const [d, setD] = useState<{ motivos: string[]; incidencias: any[] } | null>(null);
  const [filtro, setFiltro] = useState('pendientes');
  const [sel, setSel] = useState<string[]>([]);
  const [modal, setModal] = useState<'rechazo' | 'reenvio' | null>(null);
  const [resolver, setResolver] = useState<any | null>(null);
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  const cargar = () => api.get(`/planilla/pagos/incidencias${filtro === 'todas' ? '' : `?estado=${filtro}`}`).then((x) => { setD(x); setSel([]); });
  useEffect(() => { setD(null); cargar(); }, [filtro]); // eslint-disable-line react-hooks/exhaustive-deps
  async function accion(i: any, ruta: string, cuerpo: object, pregunta?: string) {
    if (pregunta && !confirm(pregunta)) return;
    setMsg(null);
    try { await api.post(`/planilla/pagos/incidencias/${i.id}/${ruta}`, cuerpo); cargar(); }
    catch (e) { setMsg({ tipo: 'error', texto: (e as Error).message }); }
  }
  if (!d) return <Cargando />;
  const pendientes = d.incidencias.filter((i) => i.estado === 'pendiente');
  const total = d.incidencias.filter((i) => sel.includes(i.id)).reduce((s, i) => s + i.monto, 0);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Selector className="w-48" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="pendientes">Pendientes</option><option value="reenviado_ach">Reenviados por ACH</option><option value="todas">Todas</option>
        </Selector>
        <div className="ml-auto flex flex-wrap gap-2">
          {aprueba && sel.length > 0 && <Boton variante="secundario" onClick={() => setModal('reenvio')}><Send className="size-4" />Archivo ACH de reenvío ({sel.length} · {dinero(total)})</Boton>}
          {aprueba && <Boton onClick={() => setModal('rechazo')}><Undo2 className="size-4" />Registrar rechazo de ACH</Boton>}
        </div>
      </div>
      {msg && <div className="mb-4"><Aviso tipo={msg.tipo}>{msg.texto}</Aviso></div>}
      <Tarjeta>
        <Tabla columnas={['', 'Persona', 'Incidencia', 'Monto', 'Pago actual', 'Estado', '']} vacio={!d.incidencias.length}>
          {d.incidencias.map((i) => (
            <tr key={i.id}>
              <Td>{i.estado === 'pendiente' && aprueba && <input type="checkbox" checked={sel.includes(i.id)} onChange={(e) => setSel(e.target.checked ? [...sel, i.id] : sel.filter((x) => x !== i.id))} aria-label="Elegir para reenvío" />}</Td>
              <Td><span className="font-medium">{i.beneficiario}</span><span className="block text-xs text-slate-500">{i.cedula} · {i.planilla}</span></Td>
              <Td className="max-w-xs whitespace-normal"><span className="text-sm">{TIPO_INC[i.tipo]}</span><span className="block text-xs text-slate-500">{i.motivo} · {fechaCorta(i.fecha)}{i.nota ? ` · ${i.nota}` : ''}</span></Td>
              <Td className="font-medium tabular-nums">{dinero(i.monto)}</Td>
              <Td className="text-xs">{i.forma_pago_actual === 'ach' ? `ACH · ${i.banco_actual ?? 'sin banco'}` : i.forma_pago_actual ?? '—'}</Td>
              <Td><Insignia color={ESTADO_INC[i.estado][1]}>{ESTADO_INC[i.estado][0]}</Insignia>{i.numero_cheque && <span className="block text-xs text-slate-500">Cheque {i.numero_cheque}</span>}</Td>
              <Td>{aprueba && (
                <div className="flex gap-1">
                  {i.estado === 'pendiente' && <Boton tam="sm" variante="secundario" onClick={() => setResolver(i)}>Resolver</Boton>}
                  {i.estado === 'reenviado_ach' && <Boton tam="sm" variante="secundario" onClick={() => accion(i, 'confirmar-reenvio', {}, '¿El banco confirmó el pago reenviado?')}><CheckCircle2 className="size-3.5" />Pagado</Boton>}
                  {i.estado === 'pagado_cheque' && <ImprimirReposicion i={i} />}
                </div>
              )}</Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      {pendientes.length > 0 && <p className="mt-3 text-xs text-slate-500">
        Para reenviar por ACH: corrige primero la cuenta en la pestaña <b>Pago</b> de la persona, marca las filas y genera el archivo. Si el banco vuelve a rechazar, regístralo de nuevo.
      </p>}
      {modal === 'rechazo' && <RegistrarRechazo motivos={d.motivos} alCerrar={(c) => { setModal(null); if (c) { setMsg({ tipo: 'exito', texto: c }); cargar(); } }} />}
      {modal === 'reenvio' && <Reenvio ids={sel} alCerrar={(c) => { setModal(null); if (c) { setMsg({ tipo: 'exito', texto: c }); cargar(); } }} />}
      {resolver && <Resolver i={resolver} alCerrar={(c) => { setResolver(null); if (c) cargar(); }} />}
    </>
  );
}

function RegistrarRechazo({ motivos, alCerrar }: { motivos: string[]; alCerrar: (mensaje: string | null) => void }) {
  const [planillas, setPlanillas] = useState<any[]>([]);
  const [pl, setPl] = useState('');
  const [pagos, setPagos] = useState<any[] | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [motivo, setMotivo] = useState(motivos[0]);
  const [otro, setOtro] = useState('');
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api.get('/planilla/planillas').then((l) => setPlanillas(l.filter((x: any) => x.estado === 'aprobada' || x.estado === 'pagada'))); }, []);
  useEffect(() => { if (pl) { setPagos(null); setSel([]); api.get(`/planilla/pagos/planillas/${pl}/ach`).then(setPagos); } }, [pl]);
  async function enviar(e: FormEvent) {
    e.preventDefault(); setError('');
    try {
      const r = await api.post('/planilla/pagos/rechazos', { renglones: sel, motivo: motivo === 'Otro' ? otro || 'Otro' : motivo, fecha, nota: nota || null });
      alCerrar(`Se registraron ${r.registrados} rechazo(s). Quedan pendientes de reposición.`);
    } catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal abierto ancho="lg" titulo="Registrar rechazo de ACH" alCerrar={() => alCerrar(null)}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Planilla"><Selector required value={pl} onChange={(e) => setPl(e.target.value)}><option value="">Elige la planilla…</option>
          {planillas.map((x) => <option key={x.id} value={x.id}>{x.descripcion} · pago {fechaCorta(x.fecha_pago)}</option>)}</Selector></Campo>
        {pl && (!pagos ? <Cargando /> : !pagos.length ? <Aviso tipo="info">Esta planilla no tiene pagos por ACH.</Aviso> : (
          <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 text-sm">
            {pagos.map((x) => (
              <li key={x.id} className={cn('flex items-center gap-3 px-3 py-2', x.rechazado && 'opacity-50')}>
                <input type="checkbox" disabled={x.rechazado} checked={sel.includes(x.id)} onChange={(e) => setSel(e.target.checked ? [...sel, x.id] : sel.filter((y) => y !== x.id))} />
                <span className="flex-1">{x.nombre} <span className="text-xs text-slate-500">· {x.cedula} · {x.banco}</span>{x.rechazado && <span className="ml-1 text-xs">(ya registrado)</span>}</span>
                <b className="tabular-nums">{dinero(x.monto)}</b>
              </li>
            ))}
          </ul>
        ))}
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Motivo del rechazo"><Selector value={motivo} onChange={(e) => setMotivo(e.target.value)}>{motivos.map((m) => <option key={m}>{m}</option>)}</Selector></Campo>
          <Campo etiqueta="Fecha del rechazo"><Entrada type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} /></Campo>
        </div>
        {motivo === 'Otro' && <Campo etiqueta="Describe el motivo"><Entrada required value={otro} onChange={(e) => setOtro(e.target.value)} /></Campo>}
        <Campo etiqueta="Nota (opcional)"><AreaTexto rows={2} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Código o mensaje del banco" /></Campo>
        {error && <Aviso>{error}</Aviso>}
        <Boton disabled={!sel.length}>Registrar {sel.length || ''} rechazo{sel.length === 1 ? '' : 's'}</Boton>
      </form>
    </Modal>
  );
}

function Reenvio({ ids, alCerrar }: { ids: string[]; alCerrar: (mensaje: string | null) => void }) {
  const [formatos, setFormatos] = useState<any[]>([]);
  const [formato, setFormato] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api.get('/planilla/formatos').then((f) => { const a = f.filter((x: any) => x.activo); setFormatos(a); setFormato(a[0]?.id ?? ''); }); }, []);
  async function generar() {
    setError('');
    try {
      const h = await descargar(`/planilla/pagos/reenvio-ach?formato_id=${formato}&ids=${ids.join(',')}`);
      alCerrar(`Archivo generado: ${h.get('x-pagos')} pagos por ${dinero(h.get('x-total'))}. Cárgalo en el banco; cuando confirme, marca cada uno como pagado.`);
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <Modal abierto titulo="Archivo ACH de reenvío" alCerrar={() => alCerrar(null)}>
      <div className="space-y-4">
        <Aviso tipo="info">Se usan la cuenta y el banco <b>actuales</b> de cada persona (corrígelos antes en su pestaña Pago).</Aviso>
        <Campo etiqueta="Formato del banco"><Selector value={formato} onChange={(e) => setFormato(e.target.value)}>{formatos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</Selector></Campo>
        {error && <Aviso>{error}</Aviso>}
        <Boton onClick={generar} disabled={!formato}><FileText className="size-4" />Generar archivo</Boton>
      </div>
    </Modal>
  );
}

function Resolver({ i, alCerrar }: { i: any; alCerrar: (cambio: boolean) => void }) {
  const [accion, setAccion] = useState<'cheque' | 'pagado' | 'anular'>('cheque');
  const [numero, setNumero] = useState('');
  const [nota, setNota] = useState('');
  const [error, setError] = useState('');
  async function enviar(e: FormEvent) {
    e.preventDefault(); setError('');
    try { await api.post(`/planilla/pagos/incidencias/${i.id}/resolver`, { accion, numero_cheque: accion === 'cheque' ? numero : null, nota: nota || null }); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal abierto titulo={`Reponer el pago a ${i.beneficiario}`} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <p className="text-sm text-slate-600">{TIPO_INC[i.tipo]} · {i.motivo} · <b>{dinero(i.monto)}</b></p>
        <div className="grid gap-2">
          {([['cheque', 'Pagar con un cheque de reposición', HandCoins], ['pagado', 'Ya se pagó por otro medio (efectivo, transferencia manual)', CheckCircle2], ['anular', 'Anular (no corresponde pagar)', Ban]] as const).map(([k, t, I]) => (
            <label key={k} className={cn('flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm', accion === k ? 'border-blue-500 bg-blue-50' : 'border-slate-200')}>
              <input type="radio" checked={accion === k} onChange={() => setAccion(k)} /><I className="size-4 text-slate-500" />{t}
            </label>
          ))}
        </div>
        {accion === 'cheque' && <Campo etiqueta="Número del cheque de reposición"><Entrada required value={numero} onChange={(e) => setNumero(e.target.value)} /></Campo>}
        <Campo etiqueta="Nota (opcional)"><Entrada value={nota} onChange={(e) => setNota(e.target.value)} /></Campo>
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
        {accion === 'cheque' && <p className="text-xs text-slate-500">Después podrás imprimir el cheque con tu modelo de cheque.</p>}
      </form>
    </Modal>
  );
}

/** Imprime el cheque de reposición con el primer modelo de cheque activo. */
function ImprimirReposicion({ i }: { i: any }) {
  async function imprimirCheque() {
    const formatos: FormatoCheque[] = (await api.get('/planilla/formatos-cheque')).filter((f: any) => f.activo);
    const f = formatos[0];
    if (!f) { alert('Crea un modelo de cheque en Planilla → Configuración → Cheques.'); return; }
    const conFondo = confirm('¿Imprimir en papel en blanco (con la plantilla o la imagen del cheque)? Acepta = papel en blanco · Cancelar = chequera pre-impresa (solo datos).');
    const fondo = conFondo && f.tiene_fondo ? await blobUrl(`/planilla/formatos-cheque/${f.id}/fondo`).catch(() => null) : null;
    imprimir('Cheque de reposición', (
      <Cheque formato={f} fondo={fondo} plantilla={conFondo} datos={{
        numero: i.numero_cheque, fecha: hoyISO().split('-').reverse().join('/'), beneficiario: i.beneficiario.toUpperCase(),
        monto: `***${Number(i.monto).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, letras: i.en_letras,
        concepto: `Reposición · ${i.planilla}`, cedula: i.cedula,
      }} />
    ), `size: ${f.ancho_mm}mm ${f.alto_mm}mm; margin: 0`);
  }
  return <Boton tam="sm" variante="secundario" onClick={imprimirCheque}><Printer className="size-3.5" />Cheque</Boton>;
}

// ------------------------------------------------------------------ Cheques emitidos
function Cheques() {
  const { puede } = useSesion();
  const aprueba = puede('planilla.aprobar');
  const [d, setD] = useState<{ vigencia_dias: number; cheques: any[] } | null>(null);
  const [filtro, setFiltro] = useState<'pendientes' | 'vencidos' | 'todos'>('pendientes');
  const [entregar, setEntregar] = useState<any | null>(null);
  const [error, setError] = useState('');
  const cargar = () => api.get('/planilla/pagos/cheques').then(setD);
  useEffect(() => { cargar(); }, []);
  if (!d) return <Cargando />;
  const lista = d.cheques.filter((c) => filtro === 'todos' || (filtro === 'vencidos' ? c.vencido : c.cheque_estado === 'emitido'));
  const vencidos = d.cheques.filter((c) => c.vencido).length;
  async function accion(ch: any, ruta: string, cuerpo: object = {}) {
    setError('');
    try { await api.post(`/planilla/pagos/cheques/${ch.id}/${ruta}`, cuerpo); cargar(); }
    catch (e) { setError((e as Error).message); }
  }
  async function anular(ch: any) {
    const motivo = prompt(`Motivo para anular el cheque ${ch.numero_cheque} de ${ch.beneficiario}:`, ch.vencido ? 'Cheque vencido sin entregar' : 'Cheque no entregado');
    if (motivo) await accion(ch, 'anular', { motivo });
  }
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm">
          {([['pendientes', 'Sin entregar'], ['vencidos', `Vencidos (${vencidos})`], ['todos', 'Todos']] as const).map(([k, t]) => (
            <button key={k} onClick={() => setFiltro(k)} className={cn('rounded-md px-3 py-1', filtro === k ? 'bg-white font-medium text-blue-800 shadow-sm' : 'text-slate-500')}>{t}</button>
          ))}
        </div>
        <span className="ml-auto text-xs text-slate-500">Un cheque sin entregar después de {d.vigencia_dias} días se marca como vencido (Configuración → Tasas).</span>
      </div>
      {vencidos > 0 && filtro !== 'vencidos' && <div className="mb-4"><Aviso><AlertTriangle className="mr-1 inline size-4" />Hay {vencidos} cheque(s) vencido(s) sin entregar: anúlalos y repón el pago desde "Rechazos y reposiciones".</Aviso></div>}
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      <Tarjeta>
        <Tabla columnas={['Cheque', 'Beneficiario', 'Planilla', 'Monto', 'Estado', '']} vacio={!lista.length}>
          {lista.map((c) => (
            <tr key={c.id}>
              <Td className="font-mono">{c.numero_cheque}</Td>
              <Td><span className="font-medium">{c.beneficiario}</span><span className="block text-xs text-slate-500">{c.cedula}</span></Td>
              <Td className="text-xs">{c.planilla}<span className="block text-slate-500">emitido {fechaCorta(c.fecha_pago)} · hace {c.dias} días</span></Td>
              <Td className="tabular-nums">{dinero(c.monto)}</Td>
              <Td>
                {c.vencido ? <Insignia color="rojo">Vencido</Insignia>
                  : <Insignia color={c.cheque_estado === 'emitido' ? 'ambar' : c.cheque_estado === 'anulado' ? 'gris' : 'verde'}>
                    {{ emitido: 'Sin entregar', entregado: 'Entregado', cobrado: 'Cobrado', anulado: 'Anulado' }[c.cheque_estado as string] ?? c.cheque_estado}</Insignia>}
                {c.cheque_entregado_en && <span className="block text-xs text-slate-500">{fechaCorta(c.cheque_entregado_en)}{c.cheque_entregado_a ? ` · ${c.cheque_entregado_a}` : ''}</span>}
              </Td>
              <Td>{aprueba && (
                <div className="flex gap-1">
                  {c.cheque_estado === 'emitido' && !c.vencido && <Boton tam="sm" variante="secundario" onClick={() => setEntregar(c)}>Entregado</Boton>}
                  {(c.cheque_estado === 'emitido' || c.cheque_estado === 'entregado') && !c.vencido && <Boton tam="sm" variante="fantasma" onClick={() => accion(c, 'cobrado')}>Cobrado</Boton>}
                  {(c.cheque_estado === 'emitido' || c.cheque_estado === 'entregado') && <Boton tam="sm" variante={c.vencido ? 'primario' : 'fantasma'} onClick={() => anular(c)}><Ban className="size-3.5" />Anular</Boton>}
                </div>
              )}</Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      {entregar && <Entregar c={entregar} alCerrar={(x) => { setEntregar(null); if (x) cargar(); }} />}
    </>
  );
}

function Entregar({ c, alCerrar }: { c: any; alCerrar: (cambio: boolean) => void }) {
  const [fecha, setFecha] = useState(hoyISO());
  const [a, setA] = useState(c.beneficiario);
  const [error, setError] = useState('');
  async function enviar(e: FormEvent) {
    e.preventDefault(); setError('');
    try { await api.post(`/planilla/pagos/cheques/${c.id}/entregar`, { fecha, entregado_a: a || null }); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal abierto titulo={`Entrega del cheque ${c.numero_cheque}`} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Fecha de entrega"><Entrada type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} /></Campo>
        <Campo etiqueta="Recibido por" ayuda="El beneficiario o la persona autorizada."><Entrada value={a} onChange={(e) => setA(e.target.value)} /></Campo>
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Modal>
  );
}
