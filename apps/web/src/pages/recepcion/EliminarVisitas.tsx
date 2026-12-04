// Eliminar visitas de la base de datos (de Visitas-QR): solo Administración y RRHH (permiso visitas.administrar).
// La eliminación es definitiva: borra la visita, su foto y, si no tiene más visitas, al visitante. Queda en la auditoría.
import { AlertTriangle, CalendarRange, Loader2, Search, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Aviso, Boton, Cargando, Casilla, cn, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaCorta, hora12, hoyISO, numero, sumarDias, TIPO_DOC } from '../../lib/formato';
import { consulta, fechasDe } from './PanelVisitas';
import { FotoVisita } from './Visitas';

type Rango = 'hoy' | '7' | '30' | 'personalizado';
const RANGOS: [Rango, string][] = [['hoy', 'Hoy'], ['7', '7 días'], ['30', '30 días'], ['personalizado', 'Personalizado']];
const FILTROS_VACIOS = { estado: '', buscar: '' };

export default function EliminarVisitas() {
  const [rango, setRango] = useState<Rango>('hoy');
  const [libre, setLibre] = useState({ desde: sumarDias(hoyISO(), -6), hasta: hoyISO() });
  const [f, setF] = useState(FILTROS_VACIOS);
  const [lista, setLista] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [aEliminar, setAEliminar] = useState<any | null>(null);
  const [mensaje, setMensaje] = useState('');

  const fechas = fechasDe(rango, libre.desde, libre.hasta);
  const q = consulta({ ...fechas, ...f });
  const activos = Object.values(f).filter(Boolean).length;

  useEffect(() => {
    const t = setTimeout(() => {
      setCargando(true); setError('');
      api.get(`/visitas${q}&limite=500`)
        .then((l) => setLista(l))
        .catch((e) => setError((e as Error).message))
        .finally(() => setCargando(false));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const set = (c: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [c]: e.target.value });

  return (
    <>
      <Encabezado titulo="Eliminar visitas" descripcion="Elimina definitivamente registros de visita de la base de datos. Úsalo solo para corregir errores o atender solicitudes de depuración." />

      <Aviso tipo="error">
        <span className="inline-flex items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>La eliminación es <strong>definitiva</strong>: borra la visita, su foto y —si la persona no tiene más visitas— también al visitante.
            No se puede deshacer. Cada eliminación queda registrada en la auditoría con tu usuario, la fecha y el documento afectado.</span>
        </span>
      </Aviso>

      {mensaje && <div className="mt-4"><Aviso tipo="exito">{mensaje}</Aviso></div>}

      {/* Filtros */}
      <section className="mb-6 mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="Filtros">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarRange className="size-4 text-slate-500" />
          <div className="flex flex-wrap rounded-lg bg-slate-100 p-0.5 text-sm" role="group" aria-label="Periodo">
            {RANGOS.map(([r, t]) => (
              <button key={r} onClick={() => setRango(r)} aria-pressed={rango === r}
                className={cn('rounded-md px-3 py-1', rango === r ? 'bg-white font-medium text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>{t}</button>
            ))}
          </div>
          {rango === 'personalizado' && (
            <div className="flex items-center gap-2 text-sm">
              <Entrada type="date" aria-label="Desde" value={libre.desde} max={libre.hasta} onChange={(e) => setLibre({ ...libre, desde: e.target.value })} className="w-40 py-1" />
              <span className="text-slate-500">a</span>
              <Entrada type="date" aria-label="Hasta" value={libre.hasta} min={libre.desde} max={hoyISO()} onChange={(e) => setLibre({ ...libre, hasta: e.target.value })} className="w-40 py-1" />
            </div>
          )}
          {cargando && <Loader2 className="size-4 animate-spin text-slate-400" />}
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-slate-400" />
            <Entrada className="pl-8" placeholder="Nombre, documento…" aria-label="Buscar" value={f.buscar} onChange={set('buscar')} />
          </div>
          <Selector aria-label="Estado" value={f.estado} onChange={set('estado')}>
            <option value="">Con y sin salida</option><option value="dentro">Sin salida</option><option value="salio">Con salida</option>
          </Selector>
        </div>
        {activos > 0 && (
          <button onClick={() => setF(FILTROS_VACIOS)} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline">
            <X className="size-3.5" />Quitar {activos} filtro{activos === 1 ? '' : 's'}
          </button>
        )}
      </section>

      {error && <p className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}

      <Tarjeta titulo="Visitas encontradas"
        acciones={lista && <span className="text-sm text-slate-500">{numero(lista.length)}{lista.length >= 500 ? '+ (afina los filtros)' : ''} registro{lista.length === 1 ? '' : 's'}</span>}>
        {!lista ? <Cargando /> : (
          <div className="-my-5"><Tabla columnas={['', 'Fecha', 'Visitante', 'Documento', 'Área / persona', 'Entrada', 'Salida', '']} vacio={!lista.length}>
            {lista.map((v) => (
              <tr key={v.id} className="hover:bg-slate-50">
                <Td><FotoVisita id={v.tiene_foto ? v.id : null} className="size-8 rounded-md" /></Td>
                <Td>{fechaCorta(v.entrada)}</Td>
                <Td className="font-medium text-slate-900">{v.nombres} {v.apellidos ?? ''}{v.procedencia && <span className="block text-xs font-normal text-slate-500">{v.procedencia}</span>}</Td>
                <Td><span className="text-xs text-slate-500">{TIPO_DOC[v.tipo_documento]}</span><br />{v.numero_documento}</Td>
                <Td className="max-w-56 truncate">{v.area ?? '—'}{v.visita_a && <span className="block text-xs text-slate-500">{v.visita_a}</span>}</Td>
                <Td>{hora12(v.entrada)}</Td>
                <Td>{v.salida ? hora12(v.salida) : <Insignia color="ambar">Sin salida</Insignia>}</Td>
                <Td className="text-right">
                  <Boton tam="sm" variante="peligro" onClick={() => setAEliminar(v)}><Trash2 className="size-4" />Eliminar</Boton>
                </Td>
              </tr>
            ))}
          </Tabla></div>
        )}
      </Tarjeta>

      {aEliminar && (
        <ConfirmarEliminar
          visita={aEliminar}
          alCerrar={() => setAEliminar(null)}
          alEliminado={(r) => {
            setLista((xs) => (xs ? xs.filter((x) => x.id !== aEliminar.id) : xs));
            setMensaje(`Visita de ${aEliminar.nombres} ${aEliminar.apellidos ?? ''} (${aEliminar.numero_documento}) eliminada${r.visitante_eliminado ? ', junto con el visitante (no tenía más visitas)' : ''}.`);
            setAEliminar(null);
          }}
        />
      )}
    </>
  );
}

function ConfirmarEliminar({ visita, alCerrar, alEliminado }: { visita: any; alCerrar: () => void; alEliminado: (r: { visitante_eliminado: boolean }) => void }) {
  const [confirmo, setConfirmo] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  const eliminar = async () => {
    setCargando(true); setError('');
    try {
      const r = await api.del<{ ok: boolean; visitante_eliminado: boolean }>(`/visitas/${visita.id}`);
      alEliminado(r);
    } catch (e) {
      setError((e as Error).message);
      setCargando(false);
    }
  };

  return (
    <Modal abierto titulo="Eliminar visita definitivamente" alCerrar={alCerrar}>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <p>Esta acción <strong>no se puede deshacer</strong>. Se borrará la visita y su foto. Si la persona no tiene más visitas registradas, también se eliminará el visitante.</p>
        </div>
        <dl className="rounded-lg border border-slate-200 text-sm">
          {[
            ['Visitante', `${visita.nombres} ${visita.apellidos ?? ''}`.trim()],
            ['Documento', `${TIPO_DOC[visita.tipo_documento]} ${visita.numero_documento}`],
            ['Fecha de entrada', `${fechaCorta(visita.entrada)} · ${hora12(visita.entrada)}`],
            ['Persona visitada', visita.visita_a ?? '—'],
            ['Área', visita.area ?? '—'],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-slate-100 px-3 py-2 last:border-0">
              <dt className="text-slate-500">{k}</dt><dd className="text-right font-medium text-slate-800">{v}</dd>
            </div>
          ))}
        </dl>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Casilla etiqueta="Entiendo que la eliminación es definitiva y quedará registrada en la auditoría." checked={confirmo} onChange={setConfirmo} />
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={alCerrar} disabled={cargando}>Cancelar</Boton>
          <Boton variante="peligro" disabled={!confirmo} cargando={cargando} onClick={eliminar}><Trash2 className="size-4" />Eliminar definitivamente</Boton>
        </div>
      </div>
    </Modal>
  );
}
