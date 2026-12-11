import { Copy, Download, FileText, Pencil, Plus, Sparkles, Upload } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Casilla, cn, Encabezado, Entrada, Insignia, Modal, Selector, Tarjeta } from '../../components/ui';
import { api, archivoComoDataUrl, descargar } from '../../lib/api';
import { fechaHora } from '../../lib/formato';

export const CATEGORIAS: Record<string, string> = { contrato: 'Contrato', certificacion: 'Certificación', horario: 'Horario o constancia', carta: 'Carta', otro: 'Otro' };

/** Modelos de documentos en Word con {{variables}}: contratos, certificaciones, constancias, cartas. */
export default function Modelos() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [variables, setVariables] = useState<{ nombre: string; descripcion: string; grupo?: string }[]>([]);
  const [editando, setEditando] = useState<any | null>(null);
  const [msg, setMsg] = useState('');
  const [copiada, setCopiada] = useState('');
  const cargar = () => api.get('/documentos/plantillas').then(setFilas);
  useEffect(() => { cargar(); api.get('/documentos/variables').then(setVariables); }, []);
  async function ejemplos() {
    const r = await api.post('/documentos/ejemplos');
    setMsg(r.nuevos ? `Se cargaron ${r.nuevos} modelos de ejemplo. Descárgalos, ajústalos a tu empresa y vuelve a subirlos.` : 'Los modelos de ejemplo ya estaban cargados.');
    cargar();
  }
  if (!filas) return <Cargando />;
  return (
    <>
      <Encabezado titulo="Modelos de documentos" descripcion="Sube tus modelos en Word con variables como {{nombre_completo}}: Rost-AI los llena con los datos de cada persona."
        acciones={<>
          <Boton variante="secundario" onClick={ejemplos}><Sparkles className="size-4" />Cargar ejemplos</Boton>
          <Boton onClick={() => setEditando({})}><Plus className="size-4" />Subir modelo</Boton>
        </>} />
      {msg && <div className="mb-4"><Aviso tipo="exito">{msg}</Aviso></div>}
      <div className="grid items-start gap-6 xl:grid-cols-[1fr_380px]">
        <Tarjeta>
          {!filas.length ? <p className="py-6 text-center text-sm text-slate-500">Aún no hay modelos. Sube uno o pulsa "Cargar ejemplos" (contrato, certificación laboral, constancia de horario y resolución de vacaciones).</p> : (
            <ul className="divide-y divide-slate-100">
              {filas.map((m) => (
                <li key={m.id} className={cn('flex items-center gap-3 py-3', !m.activo && 'opacity-50')}>
                  <FileText className="size-8 shrink-0 text-blue-700" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">{m.nombre} <Insignia color="azul">{CATEGORIAS[m.categoria]}</Insignia>{m.uso === 'resolucion_vacaciones' && <Insignia color="verde">Resolución de vacaciones</Insignia>}{!m.activo && <Insignia>Inactivo</Insignia>}</p>
                    {m.descripcion && <p className="text-xs text-slate-500">{m.descripcion}</p>}
                    <p className="text-xs text-slate-400">{Math.round(m.tamano / 1024)} KB · {m.subido_por ?? 'Rost-AI'} · {fechaHora(m.creado)}</p>
                  </div>
                  <Boton tam="sm" variante="fantasma" title="Descargar el modelo" onClick={() => descargar(`/documentos/plantillas/${m.id}/archivo`).catch((e) => alert(e.message))}><Download className="size-4" /></Boton>
                  <Boton tam="sm" variante="fantasma" title="Editar" onClick={() => setEditando(m)}><Pencil className="size-4" /></Boton>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-slate-500">Para generar un documento, abre la ficha de la persona (Empleados) y pulsa <b>Generar documento</b>.</p>
        </Tarjeta>
        <Tarjeta titulo="Variables disponibles">
          <p className="mb-3 text-xs text-slate-500">Escríbelas en tu Word entre llaves dobles. Clic para copiar. Si usas otra variable (por ejemplo <code>{'{{duracion_contrato}}'}</code>), Rost-AI la pedirá al generar el documento.</p>
          <ul className="max-h-[60vh] space-y-1 overflow-y-auto text-sm">
            {variables.map((v, i) => (
              <li key={v.nombre}>
                {v.grupo && variables[i - 1]?.grupo !== v.grupo && <p className="mt-3 mb-1 px-2 text-xs font-semibold uppercase text-slate-500">{v.grupo}</p>}
                <button onClick={() => { navigator.clipboard.writeText(`{{${v.nombre}}}`); setCopiada(v.nombre); setTimeout(() => setCopiada(''), 1500); }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-slate-50">
                  <code className="text-xs text-blue-800">{`{{${v.nombre}}}`}</code>
                  <span className="flex-1 truncate text-xs text-slate-500">{copiada === v.nombre ? '¡Copiada!' : v.descripcion}</span>
                  <Copy className="size-3 shrink-0 text-slate-300" />
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">El salario solo se llena si quien genera el documento puede ver la planilla.</p>
        </Tarjeta>
      </div>
      {editando && <FormModelo m={editando} alCerrar={(c) => { setEditando(null); if (c) { setMsg(c); cargar(); } }} />}
    </>
  );
}

function FormModelo({ m, alCerrar }: { m: any; alCerrar: (mensaje: string | null) => void }) {
  const [d, setD] = useState({ nombre: m.nombre ?? '', categoria: m.categoria ?? 'contrato', descripcion: m.descripcion ?? '', activo: m.activo ?? true, uso: m.uso ?? '' });
  const [archivo, setArchivo] = useState<{ nombre: string; archivo: string } | null>(null);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  async function enviar(e: FormEvent) {
    e.preventDefault(); setError(''); setEnviando(true);
    try {
      const datos = { ...d, descripcion: d.descripcion || null, uso: d.uso || null, archivo: archivo?.archivo ?? null };
      const r = m.id ? await api.put(`/documentos/plantillas/${m.id}`, datos) : await api.post('/documentos/plantillas', datos);
      const extras = r.desconocidas?.length ? ` Pedirá al generarlo: ${r.desconocidas.join(', ')}.` : '';
      alCerrar(`Modelo guardado.${r.variables ? ` Usa ${r.variables.length} variables.` : ''}${extras}`);
    } catch (err) { setError((err as Error).message); setEnviando(false); }
  }
  return (
    <Modal abierto titulo={m.id ? `Editar ${m.nombre}` : 'Subir modelo'} alCerrar={() => alCerrar(null)}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} placeholder="Contrato por tiempo indefinido" /></Campo>
        <Campo etiqueta="Categoría"><Selector value={d.categoria} onChange={(e) => setD({ ...d, categoria: e.target.value })}>{Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector></Campo>
        <Campo etiqueta="Uso automático" ayuda="Con «Resolución de vacaciones», RRHH genera con este modelo la resolución de cada solicitud de vacaciones. Solo un modelo puede tener este uso.">
          <Selector value={d.uso} onChange={(e) => setD({ ...d, uso: e.target.value })}>
            <option value="">— Ninguno (se genera a mano desde el expediente) —</option><option value="resolucion_vacaciones">Resolución de vacaciones</option>
          </Selector>
        </Campo>
        <Campo etiqueta="Descripción (opcional)"><AreaTexto rows={2} value={d.descripcion} onChange={(e) => setD({ ...d, descripcion: e.target.value })} /></Campo>
        <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-slate-300 p-4 hover:bg-slate-50">
          <Upload className="size-5 text-blue-700" />
          <span className="text-sm">{archivo ? archivo.nombre : m.id ? 'Reemplazar el archivo Word (opcional)' : 'Elige el archivo Word (.docx)'}</span>
          <input type="file" className="hidden" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) { try { setArchivo(await archivoComoDataUrl(f)); } catch (err) { setError((err as Error).message); } } }} />
        </label>
        {m.id && <Casilla etiqueta="Activo" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />}
        {error && <Aviso>{error}</Aviso>}
        <Boton cargando={enviando} disabled={!m.id && !archivo}>Guardar</Boton>
      </form>
    </Modal>
  );
}
