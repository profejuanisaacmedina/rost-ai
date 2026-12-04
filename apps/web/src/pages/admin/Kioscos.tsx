import { Copy, KeyRound, MonitorSmartphone, Pencil, Plus } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Aviso, Boton, Campo, Cargando, Casilla, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import FondoKiosco from '../../components/FondoKiosco';
import { fechaHora } from '../../lib/formato';

const MODO: Record<string, string> = { cedula_rostro: 'Cédula + rostro', rostro: 'Solo rostro' };

/** Kioscos: equipos fijos que solo registran asistencia biométrica. */
export default function Kioscos() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const [codigo, setCodigo] = useState<{ nombre: string; codigo: string } | null>(null);
  const cargar = () => api.get('/kiosco/dispositivos').then(setFilas);
  useEffect(() => { cargar(); }, []);
  async function regenerar(k: any) {
    if (!confirm(`¿Generar un código nuevo para "${k.nombre}"? El equipo actual dejará de funcionar hasta vincularlo de nuevo.`)) return;
    const r = await api.post(`/kiosco/dispositivos/${k.id}/codigo`);
    setCodigo({ nombre: k.nombre, codigo: r.codigo });
  }
  if (!filas) return <Cargando />;
  return (
    <>
      <Encabezado titulo="Kioscos de marcación" descripcion="Tabletas o computadoras fijas donde los empleados solo registran su asistencia con el rostro, sin entrar al portal."
        acciones={<Boton onClick={() => setEditando({})}><Plus className="size-4" />Nuevo kiosco</Boton>} />
      {codigo && <div className="mb-4"><CodigoVinculacion {...codigo} /></div>}
      <Tarjeta>
        <Tabla columnas={['Kiosco', 'Dependencia', 'Modo', 'Estado', 'Marcaciones (30 días)', 'Último uso', '']} vacio={!filas.length}>
          {filas.map((k) => (
            <tr key={k.id} className={k.activo ? '' : 'opacity-50'}>
              <Td><span className="inline-flex items-center gap-2 font-medium"><MonitorSmartphone className="size-4 text-slate-400" />{k.nombre}</span></Td>
              <Td>{k.dependencia ?? '—'}</Td>
              <Td><Insignia color={k.modo === 'rostro' ? 'ambar' : 'azul'}>{MODO[k.modo]}</Insignia></Td>
              <Td>{k.activo ? <Insignia color="verde">Activo</Insignia> : <Insignia>Inactivo</Insignia>}</Td>
              <Td>{k.marcaciones_30d}</Td>
              <Td className="text-xs text-slate-500">{fechaHora(k.ultimo_uso)}</Td>
              <Td><div className="flex gap-1">
                <Boton tam="sm" variante="fantasma" onClick={() => setEditando(k)}><Pencil className="size-3.5" /></Boton>
                <Boton tam="sm" variante="fantasma" onClick={() => regenerar(k)} title="Nuevo código de vinculación"><KeyRound className="size-3.5" /></Boton>
              </div></Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      <div className="my-6"><FondoKiosco /></div>
      <Aviso tipo="info">
        <p className="font-medium">Cómo instalar un kiosco</p>
        <p className="mt-1">1. En el equipo, abre <code className="rounded bg-white px-1">{window.location.origin}/kiosco</code> (por HTTPS si es una tableta o celular).</p>
        <p>2. Escribe el código de vinculación. 3. Pulsa el botón de pantalla completa y deja el equipo en la entrada.</p>
        <p className="mt-1"><b>Solo rostro</b> identifica a la persona entre todos los empleados: es más rápido, pero en empresas grandes conviene <b>Cédula + rostro</b>.</p>
      </Aviso>
      {editando && <FormKiosco k={editando} alCerrar={(r) => { setEditando(null); if (r?.codigo) setCodigo(r.codigo); if (r) cargar(); }} />}
    </>
  );
}

function CodigoVinculacion({ nombre, codigo }: { nombre: string; codigo: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <Aviso tipo="exito">
      <p className="font-medium">Código de vinculación de "{nombre}" (no se volverá a mostrar):</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <code className="rounded bg-white px-3 py-1.5 font-mono text-base">{codigo}</code>
        <Boton tam="sm" variante="secundario" onClick={() => { navigator.clipboard?.writeText(codigo); setCopiado(true); }}><Copy className="size-3.5" />{copiado ? 'Copiado' : 'Copiar'}</Boton>
      </div>
      <p className="mt-2 text-xs">Escríbelo en el equipo en {window.location.origin}/kiosco</p>
    </Aviso>
  );
}

function FormKiosco({ k, alCerrar }: { k: any; alCerrar: (r: null | { codigo?: { nombre: string; codigo: string } }) => void }) {
  const [d, setD] = useState({ nombre: k.nombre ?? '', dependencia_id: k.dependencia_id ?? '', modo: k.modo ?? 'cedula_rostro', activo: k.activo ?? true });
  const [deps, setDeps] = useState<any[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/estructura/dependencias').then(setDeps); }, []);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    const datos = { ...d, dependencia_id: d.dependencia_id || null };
    try {
      if (k.id) { await api.put(`/kiosco/dispositivos/${k.id}`, datos); alCerrar({}); }
      else { const r = await api.post('/kiosco/dispositivos', datos); alCerrar({ codigo: { nombre: d.nombre, codigo: r.codigo } }); }
    } catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal abierto titulo={k.id ? `Editar ${k.nombre}` : 'Nuevo kiosco'} alCerrar={() => alCerrar(null)}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} placeholder="Entrada principal" /></Campo>
        <Campo etiqueta="Dependencia" ayuda="Las marcaciones del kiosco se registran en esta sede, con sus coordenadas.">
          <Selector value={d.dependencia_id} onChange={(e) => setD({ ...d, dependencia_id: e.target.value })}>
            <option value="">—</option>{deps.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </Selector>
        </Campo>
        <Campo etiqueta="Modo de identificación">
          <Selector value={d.modo} onChange={(e) => setD({ ...d, modo: e.target.value })}>
            <option value="cedula_rostro">Cédula + rostro (más seguro)</option><option value="rostro">Solo rostro (más rápido)</option>
          </Selector>
        </Campo>
        {k.id && <Casilla etiqueta="Kiosco activo" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />}
        {error && <Aviso>{error}</Aviso>}
        <Boton>{k.id ? 'Guardar' : 'Crear y generar código'}</Boton>
      </form>
    </Modal>
  );
}
