// Pago de planilla adicional para la Contraloría General de la República (entidades del Estado):
// AUDITO.TXT, PLANILLA.TXT, DESCUENT.TXT y PARTIDA.TXT en un .zip.
import { Download, FileArchive, Save } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, descargar } from '../../lib/api';
import { useSesion } from '../../lib/sesion';
import { dinero } from '../../components/Planilla';
import { Aviso, Boton, Campo, Cargando, Entrada, Modal, Selector, Tarjeta } from '../../components/ui';

const GRUPOS = { R: 'R · Pago regular', X: 'X · Décimo tercer mes', J: 'J · Jubilado', G: 'G · Gasto de representación' };

export function ModalPagoAdicional({ planillaId, tipo, descripcion, aprobada, alCerrar }: {
  planillaId: string; tipo: string; descripcion: string; aprobada: boolean; alCerrar: () => void;
}) {
  const [o, setO] = useState({ leyenda: descripcion.slice(0, 80), tipo_pago: 'A', tipo_planilla: 'N', grupo: tipo === 'decimo' ? 'X' : 'R', dias: '', codigo_dias: 'D' });
  const [rev, setRev] = useState<any>(null);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const datos = () => ({ ...o, dias: o.dias === '' ? undefined : Number(o.dias) });
  const revisar = () => { setError(''); api.post(`/planilla/planillas/${planillaId}/pago-adicional/revision`, datos()).then(setRev).catch((e) => setError(e.message)); };
  useEffect(revisar, [o.tipo_planilla, o.grupo]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof o) => (e: { target: { value: string } }) => setO({ ...o, [k]: e.target.value });
  async function bajar() {
    setEnviando(true); setError('');
    try { await descargar(`/planilla/planillas/${planillaId}/pago-adicional`, datos()); revisar(); }
    catch (e) { setError((e as Error).message); } finally { setEnviando(false); }
  }
  return (
    <Modal abierto ancho="xl" titulo="Pago de planilla adicional · Contraloría" alCerrar={alCerrar}>
      <div className="space-y-4">
        <Aviso tipo="info">Genera los cuatro archivos del formato de la Dirección Nacional de Informática de la Contraloría
          (<b>AUDITO.TXT</b>, <b>PLANILLA.TXT</b>, <b>DESCUENT.TXT</b> y <b>PARTIDA.TXT</b>) en un .zip.</Aviso>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo etiqueta="Leyenda de la planilla" className="sm:col-span-3"><Entrada maxLength={80} value={o.leyenda} onChange={set('leyenda')} /></Campo>
          <Campo etiqueta="Tipo de pago"><Selector value={o.tipo_pago} onChange={set('tipo_pago')}><option value="A">A · Adicional</option><option value="D">D · Diferencia</option></Selector></Campo>
          <Campo etiqueta="Tipo de planilla"><Selector value={o.tipo_planilla} onChange={set('tipo_planilla')}><option value="N">N · Normal</option><option value="C">C · Contrato</option></Selector></Campo>
          <Campo etiqueta="Grupo de pago"><Selector value={o.grupo} onChange={set('grupo')}>{Object.entries(GRUPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector></Campo>
          <Campo etiqueta="Días a pagar" ayuda="Vacío: los del periodo (máx. 30) o los proporcionales de quien ingresó en el periodo.">
            <Entrada type="number" min="0" max="999" value={o.dias} onChange={set('dias')} onBlur={revisar} />
          </Campo>
          <Campo etiqueta="Código días / meses"><Selector value={o.codigo_dias} onChange={set('codigo_dias')}><option value="D">D · Por día</option><option value="M">M · Mensual</option></Selector></Campo>
        </div>
        {!rev ? (error ? null : <Cargando />) : (
          <>
            <div className="grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-4">
              <p><span className="text-slate-500">Empleados</span><br /><b>{rev.resumen.empleados}</b></p>
              <p><span className="text-slate-500">Monto bruto</span><br /><b>{dinero(rev.resumen.total_bruto)}</b></p>
              <p><span className="text-slate-500">Descuentos</span><br /><b>{rev.resumen.descuentos}</b></p>
              <p><span className="text-slate-500">Partidas</span><br /><b>{rev.resumen.partidas}</b></p>
            </div>
            {rev.avisos.length > 0 ? (
              <Aviso>
                <b>Revisa antes de enviar ({rev.avisos.length}):</b>
                <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5">{rev.avisos.map((a: string) => <li key={a}>{a}</li>)}</ul>
              </Aviso>
            ) : <Aviso tipo="exito">Todos los datos obligatorios están completos.</Aviso>}
            <details className="text-xs">
              <summary className="cursor-pointer text-slate-600">Ver los primeros registros de cada archivo</summary>
              {Object.entries(rev.muestra).map(([k, v]) => (
                <div key={k} className="mt-2">
                  <p className="font-semibold text-slate-700">{k}</p>
                  <pre className="overflow-x-auto rounded bg-slate-900 p-2 text-[11px] leading-snug text-emerald-200">{(v as string[]).join('\n') || '(sin registros)'}</pre>
                </div>
              ))}
            </details>
          </>
        )}
        {error && <Aviso>{error}</Aviso>}
        {!aprobada && <Aviso>Aprueba la planilla para descargar los archivos. Mientras tanto puedes revisar los datos.</Aviso>}
        <Boton cargando={enviando} disabled={!aprobada} onClick={bajar}><Download className="size-4" />Descargar archivos ({rev?.resumen.prefijo ?? 'AN'}.zip)</Boton>
      </div>
    </Modal>
  );
}

/** Configuración → Contraloría: códigos de la institución. */
export function ConfigContraloria() {
  const { puede } = useSesion();
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  useEffect(() => { api.get('/planilla/pago-adicional/config').then((x) => setD({ area: '', entidad: '', area_partida: '', entidad_partida: '', provincia: '', unidad: '', ...x })); }, []);
  if (!d) return <Cargando />;
  const set = (k: string) => (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value });
  async function guardar(e: FormEvent) {
    e.preventDefault(); setMsg(null);
    try { await api.put('/planilla/pago-adicional/config', Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v === '' ? null : v]))); setMsg({ tipo: 'exito', texto: 'Códigos guardados.' }); }
    catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
  }
  const editable = puede('planilla.gestionar');
  return (
    <Tarjeta titulo={<span className="inline-flex items-center gap-2"><FileArchive className="size-4 text-blue-700" />Pago de planilla adicional (Contraloría)</span>}>
      <form onSubmit={guardar} className="space-y-4">
        <p className="text-sm text-slate-600">Códigos que asigna la Contraloría a la institución. Se usan en los archivos AUDITO, PLANILLA, DESCUENT y PARTIDA.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo etiqueta="Área" ayuda="1 dígito"><Entrada required disabled={!editable} value={d.area} onChange={set('area')} maxLength={1} inputMode="numeric" /></Campo>
          <Campo etiqueta="Entidad" ayuda="2 dígitos (p. ej. 13)"><Entrada required disabled={!editable} value={d.entidad} onChange={set('entidad')} maxLength={2} inputMode="numeric" /></Campo>
          <Campo etiqueta="Provincia predeterminada" ayuda="Si la dependencia del empleado no tiene provincia"><Entrada disabled={!editable} value={d.provincia ?? ''} onChange={set('provincia')} maxLength={2} inputMode="numeric" /></Campo>
          <Campo etiqueta="Área de la partida" ayuda="Solo si difiere (patronatos)"><Entrada disabled={!editable} value={d.area_partida ?? ''} onChange={set('area_partida')} maxLength={1} inputMode="numeric" /></Campo>
          <Campo etiqueta="Entidad de la partida" ayuda="Solo si difiere (p. ej. Salud 12)"><Entrada disabled={!editable} value={d.entidad_partida ?? ''} onChange={set('entidad_partida')} maxLength={2} inputMode="numeric" /></Campo>
          <Campo etiqueta="Unidad (planilla) predeterminada" ayuda="Si el empleado no tiene una propia"><Entrada disabled={!editable} value={d.unidad ?? ''} onChange={set('unidad')} maxLength={5} inputMode="numeric" /></Campo>
        </div>
        <p className="text-xs text-slate-500">Por empleado (pestaña Pago): unidad (planilla), partida presupuestaria, clave de renta y dependientes. La posición y el Seguro Social salen del expediente.
          Por acreedor (Entidades): clave y subclave de descuento.</p>
        {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
        {editable && <Boton><Save className="size-4" />Guardar</Boton>}
      </form>
    </Tarjeta>
  );
}
