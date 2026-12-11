// Resolución de vacaciones: el analista de RRHH revisa los datos, ve el borrador en PDF (una página legal) y la valida.
// El empleado recibe solo el PDF.
import { Download, FileCheck2, FileText, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { abrirDocumento, api, descargar, ErrorApi } from '../lib/api';
import { fechaHora } from '../lib/formato';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Entrada, Modal, Selector } from './ui';
import { DistintivoFirma, SelectorFirma, type ModoFirma } from './Firma';
import { useSesion } from '../lib/sesion';

type Campos = Record<string, any>;

/** Tarjeta dentro del detalle de la solicitud. */
export function TarjetaResolucion({ solicitudId, resolucion, puedo, alCambiar }: {
  solicitudId: string; resolucion: any | null; puedo: boolean; alCambiar: () => void;
}) {
  const { puede } = useSesion();
  const puedoFirmar = puede('documentos.firmar');
  const [abierto, setAbierto] = useState(false);
  if (!resolucion && !puedo) return null;
  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2">
          <FileCheck2 className="mt-0.5 size-5 text-blue-700" />
          <div>
            <p className="font-medium text-slate-900">Resolución de vacaciones</p>
            {resolucion?.estado === 'por_firmar' && puedo ? (
              <p className="text-sm text-amber-800">
                No.{resolucion.numero} · <b>por firmar</b>: la preparó {resolucion.preparado_por ?? '—'} el {fechaHora(resolucion.preparado)} y espera la firma del Jefe de Recursos Humanos.
              </p>
            ) : resolucion?.documento_id ? (
              <p className="text-sm text-slate-600">
                No.{resolucion.numero} · validada por {resolucion.validado_por ?? '—'} el {fechaHora(resolucion.validado)}
                <DistintivoFirma codigo={resolucion.firma_codigo} tipo={resolucion.firma_tipo} />
              </p>
            ) : <p className="text-sm text-slate-600">Aún no se ha generado. Revísala y valídala antes de cerrar la solicitud.</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {resolucion?.documento_id && (
            <Boton tam="sm" variante="secundario" onClick={() => abrirDocumento(resolucion.documento_id)}><FileText className="size-4" />Ver resolución</Boton>
          )}
          {puedo && (
            <Boton tam="sm" onClick={() => setAbierto(true)}>
              {resolucion?.estado === 'por_firmar' ? (puedoFirmar ? 'Revisar y firmar' : 'Revisar') : resolucion ? 'Corregir' : 'Generar resolución'}
            </Boton>
          )}
        </div>
      </div>
      {abierto && <FormResolucion solicitudId={solicitudId} alCerrar={(ok) => { setAbierto(false); if (ok) alCambiar(); }} />}
    </div>
  );
}

function FormResolucion({ solicitudId, alCerrar }: { solicitudId: string; alCerrar: (ok: boolean) => void }) {
  const { yo } = useSesion();
  const [info, setInfo] = useState<any>(null);
  const [c, setC] = useState<Campos | null>(null);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState<'' | 'borrador' | 'pdf' | 'validar' | 'firma'>('');
  useEffect(() => {
    api.get(`/resoluciones/solicitud/${solicitudId}`).then((x) => { setInfo(x); setC(x.campos); }).catch((e) => setError(e.message));
  }, [solicitudId]);

  const set = (k: string) => (e: { target: { value: string } }) => setC({ ...c!, [k]: e.target.value });
  const datos = () => ({ ...c, dias: Number(c!.dias), posicion: c!.posicion || null, seguro_social: c!.seguro_social || null,
    copias: c!.copias || null, iniciales: c!.iniciales || null, unidad_emisora: c!.unidad_emisora || null });

  async function borrador() {
    setEnviando('borrador'); setError('');
    try { await descargar(`/resoluciones/solicitud/${solicitudId}/vista-previa`, datos(), 'Borrador resolucion.docx'); }
    catch (e) { setError((e as Error).message); } finally { setEnviando(''); }
  }
  /** Borrador en PDF, tal como lo recibirá el empleado (la pestaña se abre antes para que no la bloquee el navegador). */
  async function borradorPdf() {
    setEnviando('pdf'); setError('');
    const pestana = window.open('', '_blank');
    try {
      const r = await fetch(`/api/resoluciones/solicitud/${solicitudId}/vista-previa?formato=pdf`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos()) });
      if (!r.ok) throw new ErrorApi(r.status, (await r.json().catch(() => null))?.error || `Error ${r.status}`);
      const url = URL.createObjectURL(await r.blob());
      if (pestana) pestana.location.href = url; else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { pestana?.close(); setError((e as Error).message); } finally { setEnviando(''); }
  }
  async function enviarFirma() {
    if (!confirm(`¿Enviar la resolución No.${c!.numero} a firma del Jefe de Recursos Humanos?`)) return;
    setEnviando('firma'); setError('');
    try { await api.post(`/resoluciones/solicitud/${solicitudId}/enviar-firma`, datos()); alCerrar(true); }
    catch (e) { setError((e as Error).message); } finally { setEnviando(''); }
  }
  async function validar() {
    if (!confirm(`¿Validar la resolución No.${c!.numero}? Quedará adjunta a la solicitud y en el expediente del empleado.`)) return;
    setEnviando('validar'); setError('');
    try { await api.post(`/resoluciones/solicitud/${solicitudId}/validar`, datos()); alCerrar(true); }
    catch (e) { setError((e as Error).message); } finally { setEnviando(''); }
  }

  return (
    <Modal abierto ancho="xl" titulo="Resolución de vacaciones" alCerrar={() => alCerrar(false)}>
      {!c ? (error ? <Aviso>{error}</Aviso> : <Cargando />) : (
        <div className="space-y-4">
          <Aviso tipo="info">
            Revisa los datos, mira el borrador en PDF y, si está correcto, valídalo. La resolución se emite en PDF, en una sola página tamaño legal (si no cabe, se reduce la letra), y es lo único que recibe el empleado.
            Modelo: <b>{info.modelo?.nombre ?? 'predeterminado de Rost-AI'}</b> (puedes subir el de tu institución con su membrete en Modelos de documentos y marcarlo como «Resolución de vacaciones»).
          </Aviso>
          {info.existente && <Aviso>Esta solicitud ya tiene la resolución No.{info.existente.numero}. Si la validas de nuevo, la versión anterior se reemplaza.</Aviso>}
          <div className="grid gap-3 sm:grid-cols-3">
            <Campo etiqueta="Número de resolución"><Entrada required value={c.numero} onChange={set('numero')} /></Campo>
            <Campo etiqueta="Fecha de la resolución"><Entrada type="date" required value={c.fecha} onChange={set('fecha')} /></Campo>
            <Campo etiqueta="Fecha de la solicitud"><Entrada type="date" required value={c.fecha_solicitud} onChange={set('fecha_solicitud')} /></Campo>
            <Campo etiqueta="Días concedidos"><Entrada type="number" min="0.5" step="0.5" required value={c.dias} onChange={set('dias')} /></Campo>
            <Campo etiqueta="Desde"><Entrada type="date" required value={c.fecha_inicio} onChange={set('fecha_inicio')} /></Campo>
            <Campo etiqueta="Hasta"><Entrada type="date" required value={c.fecha_fin} onChange={set('fecha_fin')} /></Campo>
          </div>
          <Campo etiqueta="Periodo laborado al que corresponden" ayuda="Calculado con la fecha de ingreso y los días ya tomados (periodos de 11 meses). Corrígelo si hace falta.">
            <Entrada required value={c.periodo_laborado} onChange={set('periodo_laborado')} />
          </Campo>
          <div className="grid gap-3 sm:grid-cols-3">
            <Campo etiqueta="Funciones" className="sm:col-span-3"><Entrada required value={c.funciones} onChange={set('funciones')} placeholder="Jefe en la Dirección de…" /></Campo>
            <Campo etiqueta="Posición"><Entrada value={c.posicion ?? ''} onChange={set('posicion')} /></Campo>
            <Campo etiqueta="Seguro social" ayuda="Si se deja vacío se usa la cédula."><Entrada value={c.seguro_social ?? ''} onChange={set('seguro_social')} /></Campo>
            <Campo etiqueta="Ciudad"><Entrada required value={c.ciudad} onChange={set('ciudad')} /></Campo>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Campo etiqueta="Firma"><Entrada required value={c.firmante_nombre} onChange={set('firmante_nombre')} placeholder="Nombre de quien firma" /></Campo>
            <Campo etiqueta="Cargo de quien firma" className="sm:col-span-2"><Entrada required value={c.firmante_cargo} onChange={set('firmante_cargo')} /></Campo>
            <Campo etiqueta="Encabezado">
              <Selector value={c.firmante_genero} onChange={set('firmante_genero')}><option value="F">LA …</option><option value="M">EL …</option></Selector>
            </Campo>
            <Campo etiqueta="Oficina que emite" className="sm:col-span-2"><Entrada value={c.unidad_emisora ?? ''} onChange={set('unidad_emisora')} /></Campo>
          </div>
          <Campo etiqueta="Fundamento de derecho"><AreaTexto required rows={3} value={c.fundamento} onChange={set('fundamento')} /></Campo>
          <div className="grid gap-3 sm:grid-cols-3">
            <Campo etiqueta="Copias (una por línea)" className="sm:col-span-2"><AreaTexto rows={3} value={c.copias ?? ''} onChange={set('copias')} /></Campo>
            <Campo etiqueta="Iniciales"><Entrada value={c.iniciales ?? ''} onChange={set('iniciales')} placeholder="JS/ if" /></Campo>
          </div>
          {info.existente?.estado === 'por_firmar' && (
            <Aviso tipo="info">La preparó <b>{info.existente.preparado_por ?? '—'}</b> y espera la firma del Jefe de Recursos Humanos.{info.puedo_firmar ? ' Revísala y valídala para firmarla.' : ''}</Aviso>
          )}
          <SelectorFirma valor={(c.firma ?? 'ninguna') as ModoFirma} otroFirma
            onChange={(m) => setC({ ...c, firma: m, firmante_nombre: m !== 'ninguna' && !c.firmante_nombre && info.puedo_firmar ? yo?.nombre ?? '' : c.firmante_nombre })} />
          {info.puedo_firmar && c.firma && c.firma !== 'ninguna' && c.firmante_nombre && yo?.nombre && !c.firmante_nombre.toLowerCase().includes(yo.nombre.toLowerCase().split(' ')[0]) && (
            <Aviso>La resolución dice que la firma <b>{c.firmante_nombre}</b>, pero la firmarás tú (<b>{yo.nombre}</b>). Si debe firmarla otra persona, que entre con su cuenta y la valide ella.</Aviso>
          )}
          <p className="text-xs text-slate-500">La firma, el cargo, el fundamento y las copias se recuerdan para la próxima resolución.</p>
          {error && <Aviso>{error}</Aviso>}
          <div className="flex flex-wrap gap-2">
            <Boton variante="secundario" cargando={enviando === 'pdf'} disabled={!!enviando} onClick={borradorPdf}><FileText className="size-4" />Ver borrador (PDF)</Boton>
            <Boton variante="secundario" cargando={enviando === 'borrador'} disabled={!!enviando} onClick={borrador}><Download className="size-4" />Borrador en Word</Boton>
            {!info.puedo_firmar && c.firma && c.firma !== 'ninguna'
              ? <Boton cargando={enviando === 'firma'} disabled={!!enviando} onClick={enviarFirma}><Send className="size-4" />Enviar a firma</Boton>
              : <Boton cargando={enviando === 'validar'} disabled={!!enviando} onClick={validar}><FileCheck2 className="size-4" />{c.firma && c.firma !== 'ninguna' ? 'Firmar y validar' : 'Validar resolución'}</Boton>}
          </div>
        </div>
      )}
    </Modal>
  );
}
