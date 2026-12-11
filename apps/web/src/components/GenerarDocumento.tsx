import { FileDown } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Aviso, Boton, Campo, Cargando, Casilla, Entrada, Modal, Selector } from './ui';
import { api, descargar } from '../lib/api';
import { useSesion } from '../lib/sesion';
import { SelectorFirma, type ModoFirma } from './Firma';

const NOMBRES: Record<string, string> = {
  duracion_contrato: 'Duración del contrato', periodo_prueba: 'Período de prueba', dirigido_a: 'Dirigido a',
  firma_nombre: 'Nombre de quien firma', firma_cargo: 'Cargo de quien firma',
};
const etiqueta = (v: string) => NOMBRES[v] ?? v.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Genera un documento (contrato, certificación, constancia...) para una persona a partir de un modelo en Word. */
export default function GenerarDocumento({ empleadoId, categoria, solicitudId, alCerrar }: {
  empleadoId: string; categoria?: string; solicitudId?: string; alCerrar: (guardado: boolean) => void;
}) {
  const { yo } = useSesion();
  const [firma, setFirma] = useState<ModoFirma>('ninguna');
  const [modelos, setModelos] = useState<any[] | null>(null);
  const [sel, setSel] = useState('');
  const [campos, setCampos] = useState<{ automaticas: string[]; extras: string[] } | null>(null);
  const [extras, setExtras] = useState<Record<string, string>>({});
  const [guardar, setGuardar] = useState(true);
  const [error, setError] = useState('');
  const [listo, setListo] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    api.get('/documentos/plantillas').then((l) => {
      const a = l.filter((m: any) => m.activo); setModelos(a);
      setSel((a.find((m: any) => m.categoria === categoria) ?? a[0])?.id ?? '');
    });
  }, [categoria]);
  useEffect(() => { if (sel) { setCampos(null); setExtras({}); api.get(`/documentos/plantillas/${sel}/campos`).then(setCampos).catch((e) => setError(e.message)); } }, [sel]);
  async function generar(e: FormEvent) {
    e.preventDefault(); setError(''); setListo(''); setEnviando(true);
    try {
      await descargar(`/documentos/plantillas/${sel}/generar`, { empleado_id: empleadoId, extras, guardar: guardar || !!solicitudId, firma, solicitud_id: solicitudId ?? null });
      setListo(solicitudId ? 'Documento descargado y adjunto a la solicitud (el empleado ya lo puede ver) y a su expediente.'
        : guardar ? 'Documento descargado y guardado en su expediente (Documentos).' : 'Documento descargado.');
    } catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }
  return (
    <Modal abierto ancho="lg" titulo={solicitudId ? 'Emitir documento de la solicitud' : 'Generar documento'} alCerrar={() => alCerrar(!!listo && (guardar || !!solicitudId))}>
      {!modelos ? <Cargando /> : !modelos.length ? (
        <Aviso tipo="info">No hay modelos de documentos. Súbelos en <Link to="/documentos/modelos" className="underline">Modelos de documentos</Link> (o carga los ejemplos).</Aviso>
      ) : (
        <form onSubmit={generar} className="space-y-4">
          <Campo etiqueta="Modelo"><Selector value={sel} onChange={(e) => setSel(e.target.value)}>{modelos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</Selector></Campo>
          {!campos ? <Cargando texto="Leyendo el modelo…" /> : <>
            <p className="text-xs text-slate-500">Se llenan solos: {campos.automaticas.length} datos de la persona y la empresa.</p>
            {campos.extras.length > 0 && (
              <div className="space-y-3 rounded-lg border border-slate-200 p-3">
                <p className="text-sm font-medium text-slate-700">Completa estos datos del documento</p>
                {campos.extras.map((v) => (
                  <Campo key={v} etiqueta={etiqueta(v)}>
                    <Entrada value={extras[v] ?? ''} onChange={(e) => setExtras({ ...extras, [v]: e.target.value })}
                      placeholder={v === 'duracion_contrato' ? 'indefinido / definido hasta el 31 de diciembre de 2027' : v === 'periodo_prueba' ? 'tres (3) meses' : v === 'dirigido_a' ? 'A quien pueda interesar' : ''} />
                  </Campo>
                ))}
              </div>
            )}
          </>}
          <SelectorFirma valor={firma} onChange={(m) => {
            setFirma(m);
            if (m !== 'ninguna' && campos?.extras.includes('firma_nombre') && !extras.firma_nombre) setExtras({ ...extras, firma_nombre: yo?.nombre ?? '' });
          }} />
          {!solicitudId && <Casilla etiqueta="Guardar una copia en su expediente" checked={guardar} onChange={setGuardar} />}
          {error && <Aviso>{error}</Aviso>}
          {listo && <Aviso tipo="exito">{listo}</Aviso>}
          <Boton cargando={enviando} disabled={!campos}><FileDown className="size-4" />Generar y descargar (Word)</Boton>
        </form>
      )}
    </Modal>
  );
}
