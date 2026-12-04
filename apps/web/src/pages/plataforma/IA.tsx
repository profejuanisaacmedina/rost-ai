import { Pencil, PlugZap, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Aviso, Boton, Campo, Cargando, Casilla, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaHora } from '../../lib/formato';

const PROVEEDOR: Record<string, string> = { gemini: 'Google Gemini', anthropic: 'Anthropic Claude', openai: 'OpenAI', openai_compatible: 'Compatible con OpenAI' };
const MODELO_SUGERIDO: Record<string, string> = { gemini: 'gemini-3.6-flash', anthropic: 'claude-sonnet-5-5', openai: '', openai_compatible: '' };
const ESTADO: Record<string, ['verde' | 'ambar' | 'rojo' | 'gris', string]> = {
  ok: ['verde', 'Funciona'], sin_probar: ['gris', 'Sin probar'], sin_saldo: ['rojo', 'Sin saldo'], llave_invalida: ['rojo', 'Llave inválida'],
  limite: ['ambar', 'Límite temporal'], error: ['rojo', 'Error'],
};
const miles = (n: number) => Number(n || 0).toLocaleString('es-PA');

export default function IA() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const [prueba, setPrueba] = useState<Record<string, { cargando?: boolean; texto?: string; ok?: boolean }>>({});
  const cargar = () => api.get('/plataforma/ia').then(setFilas);
  useEffect(() => { cargar(); }, []);

  async function probar(id: string) {
    setPrueba((p) => ({ ...p, [id]: { cargando: true } }));
    const r = await api.post(`/plataforma/ia/${id}/probar`).catch((e) => ({ ok: false, mensaje: e.message }));
    setPrueba((p) => ({ ...p, [id]: { ok: r.ok, texto: r.ok ? `Respondió en ${(r.ms / 1000).toFixed(1)} s (${r.modelo})` : r.mensaje } }));
    cargar();
  }
  async function borrar(p: any) {
    if (!confirm(`¿Eliminar la llave "${p.etiqueta}"?`)) return;
    await api.del(`/plataforma/ia/${p.id}`); cargar();
  }

  if (!filas) return <Cargando />;
  return (
    <>
      <Encabezado titulo="IA y API keys" descripcion="Llaves para el chatbot de RRHH y la Consulta con IA. Se usan en orden de prioridad: si una falla o se queda sin saldo, se pasa a la siguiente."
        acciones={<Boton onClick={() => setEditando({ proveedor: 'gemini', modelo: MODELO_SUGERIDO.gemini })}><Plus className="size-4" />Agregar llave</Boton>} />
      {filas.length === 0 && <div className="mb-4"><Aviso tipo="info">Agrega tu API key de Gemini (Google AI Studio → Get API key). Se guarda cifrada y nunca se vuelve a mostrar.</Aviso></div>}
      <Tarjeta>
        <Tabla columnas={['Prioridad', 'Llave', 'Proveedor / modelo', 'Estado', 'Uso del mes', 'Último uso', '']} vacio={!filas.length}>
          {filas.map((p) => {
            const [color, texto] = ESTADO[p.estado] ?? ['gris', p.estado];
            const pausada = p.pausado_hasta && new Date(p.pausado_hasta) > new Date();
            return (
              <tr key={p.id} className={p.activo ? '' : 'opacity-50'}>
                <Td>{p.prioridad}</Td>
                <Td><span className="font-medium">{p.etiqueta}</span><span className="block text-xs text-slate-500">••••{p.llave_pista}</span></Td>
                <Td>{PROVEEDOR[p.proveedor]}<span className="block text-xs text-slate-500">{p.modelo}</span></Td>
                <Td className="whitespace-normal">
                  <Insignia color={color}>{texto}</Insignia>
                  {pausada && <span className="block text-xs text-amber-700">Pausada hasta {fechaHora(p.pausado_hasta)}</span>}
                  {prueba[p.id]?.texto && <span className={`block max-w-xs text-xs ${prueba[p.id].ok ? 'text-emerald-700' : 'text-rose-700'}`}>{prueba[p.id].texto}</span>}
                </Td>
                <Td className="text-xs">{miles(p.entrada_mes)} entrada · {miles(p.salida_mes)} salida<span className="block text-slate-500">{p.solicitudes_mes} solicitudes{p.tope_tokens_mes ? ` · tope ${miles(p.tope_tokens_mes)}` : ''}</span></Td>
                <Td className="text-xs text-slate-500">{fechaHora(p.ultimo_uso)}</Td>
                <Td>
                  <div className="flex gap-1">
                    <Boton tam="sm" variante="secundario" cargando={prueba[p.id]?.cargando} onClick={() => probar(p.id)}><PlugZap className="size-3.5" />Probar</Boton>
                    <Boton tam="sm" variante="fantasma" onClick={() => setEditando(p)}><Pencil className="size-3.5" /></Boton>
                    <Boton tam="sm" variante="fantasma" onClick={() => borrar(p)}><Trash2 className="size-3.5" /></Boton>
                  </div>
                </Td>
              </tr>
            );
          })}
        </Tabla>
      </Tarjeta>
      {editando && <FormLlave p={editando} alCerrar={(ok) => { setEditando(null); if (ok) cargar(); }} />}
    </>
  );
}

function FormLlave({ p, alCerrar }: { p: any; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({
    etiqueta: p.etiqueta ?? '', proveedor: p.proveedor ?? 'gemini', modelo: p.modelo ?? '', base_url: p.base_url ?? '', llave: '',
    prioridad: p.prioridad ?? 100, activo: p.activo ?? true, tope_tokens_mes: p.tope_tokens_mes ?? '', precio_entrada: p.precio_entrada ?? '', precio_salida: p.precio_salida ?? '',
  });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const set = (k: keyof typeof d) => (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value });
  const num = (v: string | number) => (v === '' ? null : Number(v));
  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setError('');
    const datos = { ...d, prioridad: Number(d.prioridad), tope_tokens_mes: num(d.tope_tokens_mes), precio_entrada: num(d.precio_entrada), precio_salida: num(d.precio_salida), llave: d.llave || undefined };
    try { p.id ? await api.put(`/plataforma/ia/${p.id}`, datos) : await api.post('/plataforma/ia', datos); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }
  return (
    <Modal abierto ancho="lg" titulo={p.id ? `Editar ${p.etiqueta}` : 'Agregar API key'} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Nombre de la llave"><Entrada required value={d.etiqueta} onChange={set('etiqueta')} placeholder="Gemini principal" /></Campo>
          <Campo etiqueta="Proveedor">
            <Selector value={d.proveedor} onChange={(e) => setD({ ...d, proveedor: e.target.value, modelo: d.modelo || MODELO_SUGERIDO[e.target.value] })}>
              {Object.entries(PROVEEDOR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Selector>
          </Campo>
          <Campo etiqueta="Modelo" ayuda="Nombre exacto del modelo según el proveedor."><Entrada required value={d.modelo} onChange={set('modelo')} /></Campo>
          <Campo etiqueta="Prioridad" ayuda="Menor número = se usa primero."><Entrada type="number" min={0} value={d.prioridad} onChange={set('prioridad')} /></Campo>
          {d.proveedor === 'openai_compatible' && <Campo etiqueta="URL base" className="sm:col-span-2"><Entrada required value={d.base_url} onChange={set('base_url')} placeholder="https://openrouter.ai/api/v1" /></Campo>}
          <Campo etiqueta="API key" className="sm:col-span-2" ayuda={p.id ? 'Déjala vacía para conservar la actual.' : 'Se guarda cifrada. No se vuelve a mostrar.'}>
            <Entrada type="password" autoComplete="off" required={!p.id} value={d.llave} onChange={set('llave')} />
          </Campo>
          <Campo etiqueta="Tope de tokens al mes (opcional)"><Entrada type="number" min={1} value={d.tope_tokens_mes} onChange={set('tope_tokens_mes')} /></Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="USD / millón entrada"><Entrada type="number" step="any" min={0} value={d.precio_entrada} onChange={set('precio_entrada')} /></Campo>
            <Campo etiqueta="USD / millón salida"><Entrada type="number" step="any" min={0} value={d.precio_salida} onChange={set('precio_salida')} /></Campo>
          </div>
        </div>
        {p.id && <Casilla etiqueta="Llave activa" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />}
        {error && <Aviso>{error}</Aviso>}
        <Boton cargando={enviando}>Guardar</Boton>
      </form>
    </Modal>
  );
}
