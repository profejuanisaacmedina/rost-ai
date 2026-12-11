import { Pencil, Plus } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { NOMBRE_ENTIDAD } from '../../components/Planilla';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Casilla, cn, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import { useSesion } from '../../lib/sesion';

/** Bancos (con su ruta ACH), financieras, cooperativas, pensiones alimenticias y demás entidades que reciben descuentos. */
export default function Entidades() {
  const { puede } = useSesion();
  const [filas, setFilas] = useState<any[] | null>(null);
  const [tipo, setTipo] = useState('banco');
  const [editando, setEditando] = useState<any | null>(null);
  const cargar = () => api.get('/planilla/entidades').then(setFilas);
  useEffect(() => { cargar(); }, []);
  if (!filas) return <Cargando />;
  const tipos = Object.keys(NOMBRE_ENTIDAD);
  const lista = filas.filter((f) => f.tipo === tipo);
  const bancos = filas.filter((f) => f.tipo === 'banco' && f.activo);
  const sinRuta = bancos.filter((b) => !b.ruta_ach && b.empleados > 0);
  return (
    <>
      <Encabezado titulo="Entidades" descripcion="Bancos, financieras, cooperativas, pensiones alimenticias y otras entidades que reciben pagos o descuentos automáticos."
        acciones={puede('planilla.gestionar') && <Boton onClick={() => setEditando({ tipo })}><Plus className="size-4" />Nueva entidad</Boton>} />
      {sinRuta.length > 0 && <div className="mb-4"><Aviso>Falta la ruta ACH de {sinRuta.map((b) => b.nombre).join(', ')}: hay empleados que cobran en {sinRuta.length > 1 ? 'esos bancos' : 'ese banco'}.</Aviso></div>}
      <div className="mb-4 flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 text-sm">
        {tipos.map((t) => {
          const n = filas.filter((f) => f.tipo === t).length;
          return (
            <button key={t} onClick={() => setTipo(t)} className={cn('rounded-md px-3 py-1.5', tipo === t ? 'bg-white font-medium text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
              {NOMBRE_ENTIDAD[t]}{n ? <span className="ml-1 text-xs text-slate-400">{n}</span> : null}
            </button>
          );
        })}
      </div>
      <Tarjeta>
        <Tabla columnas={tipo === 'banco' ? ['Banco', 'Ruta ACH', 'Empleados', 'Estado', ''] : ['Entidad', 'RUC', 'Cuenta para pagos', 'Descuentos activos', 'Estado', '']} vacio={!lista.length}>
          {lista.map((e) => (
            <tr key={e.id}>
              <Td className="font-medium">{e.nombre}{e.contacto && <span className="block text-xs font-normal text-slate-500">{e.contacto}</span>}</Td>
              {tipo === 'banco' ? <>
                <Td>{e.ruta_ach ? <span className="font-mono">{e.ruta_ach}</span> : <span className="text-xs text-amber-700">Sin ruta</span>}</Td>
                <Td>{e.empleados}</Td>
              </> : <>
                <Td className="text-xs">{e.ruc ?? '—'}</Td>
                <Td className="text-xs">{e.cuenta ? `${e.banco ?? ''} · ${e.tipo_cuenta ?? ''} •••• ${e.cuenta.slice(-4)}` : '—'}</Td>
                <Td>{e.descuentos_activos}</Td>
              </>}
              <Td>{e.activo ? <Insignia color="verde">Activa</Insignia> : <Insignia>Inactiva</Insignia>}</Td>
              <Td>{puede('planilla.gestionar') && <Boton tam="sm" variante="fantasma" onClick={() => setEditando(e)}><Pencil className="size-3.5" /></Boton>}</Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      {tipo === 'banco' && <p className="mt-3 text-xs text-slate-500">La ruta ACH (código del banco en la red ACH) la entrega tu banco junto con la especificación del archivo de pagos masivos. Sin ella no se genera el archivo.</p>}
      {editando && <FormEntidad e={editando} bancos={bancos} alCerrar={(c) => { setEditando(null); if (c) cargar(); }} />}
    </>
  );
}

function FormEntidad({ e, bancos, alCerrar }: { e: any; bancos: any[]; alCerrar: (cambio: boolean) => void }) {
  const [d, setD] = useState({
    tipo: e.tipo ?? 'financiera', nombre: e.nombre ?? '', ruc: e.ruc ?? '', ruta_ach: e.ruta_ach ?? '', banco_id: e.banco_id ?? '',
    tipo_cuenta: e.tipo_cuenta ?? '', cuenta: e.cuenta ?? '', contacto: e.contacto ?? '', nota: e.nota ?? '', activo: e.activo ?? true,
    clave_descuento: e.clave_descuento ?? '', subclave_descuento: e.subclave_descuento ?? '',
  });
  const [error, setError] = useState('');
  const set = (k: keyof typeof d) => (ev: { target: { value: string } }) => setD({ ...d, [k]: ev.target.value });
  async function enviar(ev: FormEvent) {
    ev.preventDefault(); setError('');
    const datos = { ...d, ruc: d.ruc || null, ruta_ach: d.ruta_ach || null, banco_id: d.banco_id || null, tipo_cuenta: d.tipo_cuenta || null,
      cuenta: d.cuenta || null, contacto: d.contacto || null, nota: d.nota || null,
      clave_descuento: d.clave_descuento || null, subclave_descuento: d.subclave_descuento || null };
    try { if (e.id) await api.put(`/planilla/entidades/${e.id}`, datos); else await api.post('/planilla/entidades', datos); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }
  const esBanco = d.tipo === 'banco';
  const publico = useSesion().yo?.empresa?.sector === 'publico';
  return (
    <Modal abierto titulo={e.id ? `Editar ${e.nombre}` : 'Nueva entidad'} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Tipo"><Selector value={d.tipo} onChange={set('tipo')}>{Object.entries(NOMBRE_ENTIDAD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector></Campo>
          <Campo etiqueta="RUC (opcional)"><Entrada value={d.ruc} onChange={set('ruc')} /></Campo>
        </div>
        <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={set('nombre')} /></Campo>
        {esBanco ? (
          <Campo etiqueta="Ruta ACH" ayuda="Código del banco en la red ACH. Pídelo a tu banco."><Entrada value={d.ruta_ach} inputMode="numeric" onChange={set('ruta_ach')} /></Campo>
        ) : (
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="mb-2 text-sm font-medium text-slate-700">Cuenta donde recibe los pagos (opcional)</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Selector value={d.banco_id} onChange={set('banco_id')}><option value="">Banco…</option>{bancos.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}</Selector>
              <Selector value={d.tipo_cuenta} onChange={set('tipo_cuenta')}><option value="">Tipo…</option><option value="ahorro">Ahorro</option><option value="corriente">Corriente</option></Selector>
              <Entrada placeholder="Número de cuenta" inputMode="numeric" value={d.cuenta} onChange={set('cuenta')} />
            </div>
            <p className="mt-2 text-xs text-slate-500">Con cuenta, el archivo ACH puede incluir el pago a esta entidad. Se guarda cifrada.</p>
          </div>
        )}
        {publico && !esBanco && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Clave de descuento (Contraloría)" ayuda="Hasta 8 caracteres"><Entrada maxLength={8} value={d.clave_descuento} onChange={set('clave_descuento')} /></Campo>
            <Campo etiqueta="Subclave de descuento"><Entrada maxLength={8} value={d.subclave_descuento} onChange={set('subclave_descuento')} /></Campo>
          </div>
        )}
        <Campo etiqueta="Contacto (opcional)"><Entrada value={d.contacto} onChange={set('contacto')} placeholder="Persona, teléfono o correo" /></Campo>
        <Campo etiqueta="Nota (opcional)"><AreaTexto rows={2} value={d.nota} onChange={set('nota')} /></Campo>
        {e.id && <Casilla etiqueta="Activa" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />}
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Modal>
  );
}
