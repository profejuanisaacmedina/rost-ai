import { Briefcase, CalendarOff, Clock, Download, Droplet, Flag, Hash, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Aviso, Boton, Campo, Cargando, Casilla, cn, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaLarga } from '../../lib/formato';
import { Jornadas } from './Estructura';

const PESTANAS = [
  ['cargos', 'Cargos', Briefcase], ['nacionalidades', 'Nacionalidades', Flag], ['sangre', 'Tipos de sangre', Droplet], ['jornadas', 'Turnos y jornadas', Clock],
  ['feriados', 'Feriados', CalendarOff], ['codigo', 'Código de empleado', Hash],
] as const;

export default function Catalogos() {
  const [p, setP] = useState<(typeof PESTANAS)[number][0]>('cargos');
  return (
    <>
      <Encabezado titulo="Catálogos" descripcion="Listas que se usan en los expedientes, las marcaciones y las solicitudes." />
      <div className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
        {PESTANAS.map(([k, t, I]) => (
          <button key={k} onClick={() => setP(k)} className={cn('-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium', p === k ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-500 hover:text-slate-700')}>
            <I className="size-4" />{t}
          </button>
        ))}
      </div>
      {p === 'cargos' && <Items tipo="cargo" />}
      {p === 'nacionalidades' && <Items tipo="nacionalidad" />}
      {p === 'sangre' && <Items tipo="tipo_sangre" />}
      {p === 'jornadas' && <Jornadas />}
      {p === 'feriados' && <Feriados />}
      {p === 'codigo' && <CodigoEmpleado />}
    </>
  );
}

// ------------------------------------------------------------------ Cargos / nacionalidades
function Items({ tipo }: { tipo: 'cargo' | 'nacionalidad' | 'tipo_sangre' }) {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const [importando, setImportando] = useState(false);
  const [vaciando, setVaciando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  const cargar = () => api.get(`/catalogos/items?tipo=${tipo}`).then(setFilas);
  useEffect(() => { setFilas(null); cargar(); }, [tipo]); // eslint-disable-line react-hooks/exhaustive-deps
  const etiqueta = tipo === 'cargo' ? 'cargo' : tipo === 'tipo_sangre' ? 'tipo de sangre' : 'nacionalidad';

  async function importar(f: File | undefined) {
    if (!f) return;
    setImportando(true); setMsg(null);
    try {
      const archivo = await new Promise<string>((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = mal; r.readAsDataURL(f); });
      const r = await api.post(`/catalogos/items/importar?tipo=${tipo}`, { archivo });
      setMsg({ tipo: 'exito', texto: `Importación lista: ${r.nuevos} nuevos de ${r.filas} filas${r.repetidos ? ` (${r.repetidos} ya existían)` : ''}.${r.enlazados ? ` ${r.enlazados} empleados quedaron enlazados de nuevo a su cargo.` : ''}` });
      cargar();
    } catch (e) { setMsg({ tipo: 'error', texto: (e as Error).message }); }
    finally { setImportando(false); }
  }
  async function borrar(x: any) {
    if (!confirm(`¿Eliminar "${x.nombre}"?`)) return;
    try { await api.del(`/catalogos/items/${x.id}`); cargar(); } catch (e) { setMsg({ tipo: 'error', texto: (e as Error).message }); }
  }

  return (
    <Tarjeta titulo={tipo === 'cargo' ? 'Cargos' : tipo === 'tipo_sangre' ? 'Tipos de sangre' : 'Nacionalidades'} acciones={<>
      <a href={`/api/catalogos/items/plantilla?tipo=${tipo}`}><Boton tam="sm" variante="secundario"><Download className="size-3.5" />Plantilla Excel</Boton></a>
      <label className={cn('inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50', importando && 'opacity-50')}>
        <Upload className="size-3.5" />{importando ? 'Importando…' : 'Importar Excel'}
        <input type="file" accept=".xlsx" className="hidden" disabled={importando} onChange={(e) => { importar(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {!!filas?.length && <Boton tam="sm" variante="secundario" onClick={() => setVaciando(true)}><Trash2 className="size-3.5" />Eliminar todos</Boton>}
      <Boton tam="sm" onClick={() => setEditando({})}><Plus className="size-3.5" />Nuevo {etiqueta}</Boton>
    </>}>
      {msg && <div className="mb-3"><Aviso tipo={msg.tipo}>{msg.texto}</Aviso></div>}
      <p className="mb-3 text-xs text-slate-500">Para importar: columna A = nombre, columna B = código (opcional). Los repetidos se omiten.</p>
      {!filas ? <Cargando /> : (
        <Tabla columnas={['Nombre', 'Código', 'Empleados', 'Estado', '']} vacio={!filas.length}>
          {filas.map((x) => (
            <tr key={x.id} className={x.activo ? '' : 'opacity-50'}>
              <Td className="font-medium">{x.nombre}</Td><Td>{x.codigo ?? '—'}</Td><Td>{x.en_uso}</Td>
              <Td>{x.activo ? <Insignia color="verde">Activo</Insignia> : <Insignia>Inactivo</Insignia>}</Td>
              <Td><div className="flex gap-1">
                <Boton tam="sm" variante="fantasma" onClick={() => setEditando(x)}><Pencil className="size-3.5" /></Boton>
                {x.en_uso === 0 && <Boton tam="sm" variante="fantasma" onClick={() => borrar(x)}><Trash2 className="size-3.5" /></Boton>}
              </div></Td>
            </tr>
          ))}
        </Tabla>
      )}
      {editando && <FormItem tipo={tipo} x={editando} alCerrar={(ok) => { setEditando(null); if (ok) cargar(); }} />}
      {vaciando && filas && <Vaciar tipo={tipo} filas={filas} alCerrar={(texto) => { setVaciando(false); if (texto) { setMsg({ tipo: 'exito', texto }); cargar(); } }} />}
    </Tarjeta>
  );
}

/** Elimina todo el catálogo (para volver a cargarlo). Pide escribir ELIMINAR. */
function Vaciar({ tipo, filas, alCerrar }: { tipo: string; filas: any[]; alCerrar: (texto?: string) => void }) {
  const [conf, setConf] = useState('');
  const [error, setError] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const enUso = filas.reduce((s, x) => s + (x.en_uso || 0), 0);
  const nombre = tipo === 'cargo' ? 'cargos' : tipo === 'tipo_sangre' ? 'tipos de sangre' : 'nacionalidades';
  async function enviar(e: FormEvent) {
    e.preventDefault(); setTrabajando(true); setError('');
    try {
      const r = await api.post(`/catalogos/items/vaciar?tipo=${tipo}`, { confirmacion: conf });
      alCerrar(`Se eliminaron ${r.eliminados} ${nombre}.${r.desenlazados ? ` ${r.desenlazados} empleados conservan el nombre de su cargo y se vuelven a enlazar al importar el catálogo.` : ''}`);
    } catch (err) { setError((err as Error).message); }
    finally { setTrabajando(false); }
  }
  return (
    <Modal abierto titulo={`Eliminar todos los ${nombre}`} alCerrar={() => alCerrar()}>
      <form onSubmit={enviar} className="space-y-4">
        <Aviso>Se eliminarán los {filas.length} {nombre} del catálogo. Esta acción no se puede deshacer.</Aviso>
        {tipo === 'cargo' && enUso > 0 && (
          <p className="text-sm text-slate-600">{enUso} empleados tienen uno de estos cargos: no se borra de su expediente (conservan el nombre del cargo) y,
            al importar de nuevo un cargo con el mismo nombre, quedan enlazados otra vez.</p>
        )}
        <Campo etiqueta="Escribe ELIMINAR para confirmar"><Entrada autoFocus value={conf} onChange={(e) => setConf(e.target.value)} /></Campo>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2">
          <Boton type="button" variante="secundario" onClick={() => alCerrar()}>Cancelar</Boton>
          <Boton variante="peligro" cargando={trabajando} disabled={conf.trim().toUpperCase() !== 'ELIMINAR'}>Eliminar todos</Boton>
        </div>
      </form>
    </Modal>
  );
}

function FormItem({ tipo, x, alCerrar }: { tipo: string; x: any; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({ nombre: x.nombre ?? '', codigo: x.codigo ?? '', activo: x.activo ?? true });
  const [error, setError] = useState('');
  async function enviar(e: FormEvent) {
    e.preventDefault();
    try { x.id ? await api.put(`/catalogos/items/${x.id}`, d) : await api.post(`/catalogos/items?tipo=${tipo}`, d); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal abierto titulo={x.id ? `Editar ${x.nombre}` : `Nuevo ${tipo}`} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
        <Campo etiqueta="Código (opcional)"><Entrada value={d.codigo} onChange={(e) => setD({ ...d, codigo: e.target.value })} /></Campo>
        {x.id && <Casilla etiqueta="Activo (los inactivos no aparecen al elegir)" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />}
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Feriados
const TIPO_FERIADO: Record<string, ['azul' | 'gris' | 'ambar' | 'verde', string]> = {
  nacional: ['azul', 'Feriado nacional'], duelo: ['gris', 'Duelo nacional'], puente: ['ambar', 'Día puente / libre'], empresa: ['verde', 'De la empresa'],
};

function Feriados() {
  const [anio, setAnio] = useState(new Date().getFullYear());
  const [filas, setFilas] = useState<any[] | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [msg, setMsg] = useState('');
  const cargar = () => { setFilas(null); api.get(`/catalogos/feriados?desde=${anio}-01-01&hasta=${anio}-12-31`).then(setFilas); };
  useEffect(() => { cargar(); }, [anio]); // eslint-disable-line react-hooks/exhaustive-deps
  async function cargarPanama() {
    const r = await api.post('/catalogos/feriados/cargar', { anio });
    setMsg(r.nuevos ? `Se agregaron ${r.nuevos} feriados de Panamá para ${anio}.` : `Los feriados de Panamá de ${anio} ya estaban cargados.`);
    cargar();
  }
  return (
    <Tarjeta titulo="Feriados y días libres" acciones={<>
      <Selector value={anio} onChange={(e) => setAnio(Number(e.target.value))} className="w-28">
        {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - 1 + i).map((a) => <option key={a} value={a}>{a}</option>)}
      </Selector>
      <Boton tam="sm" variante="secundario" onClick={cargarPanama}><Flag className="size-3.5" />Cargar feriados de Panamá {anio}</Boton>
      <Boton tam="sm" onClick={() => setNuevo(true)}><Plus className="size-3.5" />Agregar día</Boton>
    </>}>
      {msg && <div className="mb-3"><Aviso tipo="exito">{msg}</Aviso></div>}
      <p className="mb-3 text-xs text-slate-500">En estos días no se cuentan ausencias ni tardanzas. Incluye los movibles (Carnaval y Viernes Santo) y el descanso del lunes cuando un feriado cae domingo. Valida cada año los decretos de días puente.</p>
      {!filas ? <Cargando /> : (
        <Tabla columnas={['Fecha', 'Nombre', 'Tipo', '']} vacio={!filas.length}>
          {filas.map((f) => (
            <tr key={f.id}>
              <Td className="capitalize">{fechaLarga(f.fecha)}</Td><Td className="font-medium">{f.nombre}</Td>
              <Td><Insignia color={TIPO_FERIADO[f.tipo][0]}>{TIPO_FERIADO[f.tipo][1]}</Insignia></Td>
              <Td><Boton tam="sm" variante="fantasma" onClick={async () => { if (confirm(`¿Quitar "${f.nombre}"?`)) { await api.del(`/catalogos/feriados/${f.id}`); cargar(); } }}><Trash2 className="size-3.5" /></Boton></Td>
            </tr>
          ))}
        </Tabla>
      )}
      {nuevo && <FormFeriado anio={anio} alCerrar={(ok) => { setNuevo(false); if (ok) cargar(); }} />}
    </Tarjeta>
  );
}

function FormFeriado({ anio, alCerrar }: { anio: number; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({ fecha: `${anio}-01-01`, nombre: '', tipo: 'empresa' });
  const [error, setError] = useState('');
  async function enviar(e: FormEvent) {
    e.preventDefault();
    try { await api.post('/catalogos/feriados', d); alCerrar(true); } catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal abierto titulo="Agregar día libre o feriado" alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Fecha"><Entrada type="date" required value={d.fecha} onChange={(e) => setD({ ...d, fecha: e.target.value })} /></Campo>
        <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} placeholder="Ej.: Fiestas patronales de la provincia" /></Campo>
        <Campo etiqueta="Tipo">
          <Selector value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })}>{Object.entries(TIPO_FERIADO).map(([k, [, t]]) => <option key={k} value={k}>{t}</option>)}</Selector>
        </Campo>
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Código de empleado
function CodigoEmpleado() {
  const [d, setD] = useState<{ prefijo: string; digitos: number; siguiente: number } | null>(null);
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  useEffect(() => { api.get('/catalogos/secuencia').then(setD); }, []);
  if (!d) return <Cargando />;
  const ejemplo = `${d.prefijo}${String(d.siguiente).padStart(d.digitos, '0')}`;
  async function guardar(e: FormEvent) {
    e.preventDefault();
    try { await api.put('/catalogos/secuencia', d); setMsg({ tipo: 'exito', texto: 'Configuración guardada.' }); }
    catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
  }
  return (
    <Tarjeta titulo="Código automático de empleado">
      <form onSubmit={guardar} className="max-w-xl space-y-4">
        <p className="text-sm text-slate-600">Al crear un empleado sin código, se asigna el siguiente de la secuencia. Si un código ya existe, se salta al siguiente libre.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo etiqueta="Caracteres previos (prefijo)"><Entrada value={d.prefijo} onChange={(e) => setD({ ...d, prefijo: e.target.value.toUpperCase() })} placeholder="EMP-" /></Campo>
          <Campo etiqueta="Dígitos"><Entrada type="number" min={1} max={12} value={d.digitos} onChange={(e) => setD({ ...d, digitos: Number(e.target.value) })} /></Campo>
          <Campo etiqueta="Siguiente número"><Entrada type="number" min={1} value={d.siguiente} onChange={(e) => setD({ ...d, siguiente: Number(e.target.value) })} /></Campo>
        </div>
        <p className="text-sm">Próximo código: <code className="rounded bg-blue-50 px-2 py-1 font-mono text-blue-800">{ejemplo}</code></p>
        {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Tarjeta>
  );
}
