import { BookOpen, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Casilla, Encabezado, Entrada, Insignia, Modal, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaHora } from '../../lib/formato';

/** Políticas y reglamentos que el asistente usa para responder (R6). */
export default function Conocimiento() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const cargar = () => api.get('/ia/conocimiento').then(setFilas);
  useEffect(() => { cargar(); }, []);
  const total = filas?.filter((f) => f.activo).reduce((s, f) => s + f.caracteres, 0) ?? 0;
  return (
    <>
      <Encabezado titulo="Base de conocimiento" descripcion="Reglamento interno, políticas de vacaciones, permisos, horarios, beneficios… El asistente responde SOLO con esto y con los datos del empleado."
        acciones={<Boton onClick={() => setEditando({})}><Plus className="size-4" />Nuevo artículo</Boton>} />
      {total > 25000 && <div className="mb-4"><Aviso tipo="info">Hay mucho contenido ({total.toLocaleString('es-PA')} caracteres): el asistente usará en cada pregunta los artículos más relacionados.</Aviso></div>}
      {!filas ? <Cargando /> : !filas.length ? (
        <Tarjeta><div className="py-6 text-center text-sm text-slate-500"><BookOpen className="mx-auto mb-2 size-8 text-slate-300" />Aún no hay artículos. Sin ellos, el asistente solo responde con los datos del empleado y pasa las dudas de políticas a RRHH.</div></Tarjeta>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filas.map((f) => (
            <article key={f.id} className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${f.activo ? '' : 'opacity-60'}`}>
              <div className="mb-2 flex items-start justify-between gap-2">
                <h3 className="font-semibold text-slate-900">{f.titulo} {!f.activo && <Insignia>Inactivo</Insignia>}</h3>
                <div className="flex gap-1">
                  <Boton tam="sm" variante="fantasma" onClick={() => setEditando(f)}><Pencil className="size-3.5" /></Boton>
                  <Boton tam="sm" variante="fantasma" onClick={async () => { if (confirm(`¿Eliminar "${f.titulo}"?`)) { await api.del(`/ia/conocimiento/${f.id}`); cargar(); } }}><Trash2 className="size-3.5" /></Boton>
                </div>
              </div>
              <p className="line-clamp-4 whitespace-pre-wrap text-sm text-slate-600">{f.contenido}</p>
              <p className="mt-2 text-xs text-slate-400">{f.caracteres.toLocaleString('es-PA')} caracteres · {fechaHora(f.actualizado)}</p>
            </article>
          ))}
        </div>
      )}
      {editando && <FormArticulo a={editando} alCerrar={(ok) => { setEditando(null); if (ok) cargar(); }} />}
    </>
  );
}

function FormArticulo({ a, alCerrar }: { a: any; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({ titulo: a.titulo ?? '', contenido: a.contenido ?? '', activo: a.activo ?? true });
  const [error, setError] = useState('');
  async function enviar(e: FormEvent) {
    e.preventDefault();
    try { a.id ? await api.put(`/ia/conocimiento/${a.id}`, d) : await api.post('/ia/conocimiento', d); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }
  async function leerArchivo(f: File | undefined) {
    if (!f) return;
    const t = await f.text();
    setD((x) => ({ ...x, titulo: x.titulo || f.name.replace(/\.[^.]+$/, ''), contenido: t.slice(0, 60000) }));
  }
  return (
    <Modal abierto ancho="lg" titulo={a.id ? `Editar: ${a.titulo}` : 'Nuevo artículo'} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Título"><Entrada required value={d.titulo} onChange={(e) => setD({ ...d, titulo: e.target.value })} placeholder="Política de vacaciones" /></Campo>
        <Campo etiqueta="Contenido" ayuda="Pega el texto del reglamento o la política. Máximo 60 000 caracteres por artículo.">
          <AreaTexto required rows={14} value={d.contenido} onChange={(e) => setD({ ...d, contenido: e.target.value })} />
        </Campo>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-blue-700 hover:underline">
          <Upload className="size-4" />Cargar desde un archivo de texto (.txt o .md)
          <input type="file" accept=".txt,.md,text/plain" className="hidden" onChange={(e) => leerArchivo(e.target.files?.[0])} />
        </label>
        <Casilla etiqueta="Activo (el asistente lo usa)" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Modal>
  );
}
