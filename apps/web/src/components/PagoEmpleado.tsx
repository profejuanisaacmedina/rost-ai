import { Pencil, Plus } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { dinero, NOMBRE_ENTIDAD, NOMBRE_ESTADO } from './Planilla';
import { Aviso, Boton, Campo, Cargando, Casilla, cn, Entrada, Insignia, Modal, Selector, Tarjeta } from './ui';
import { api } from '../lib/api';
import { useSesion } from '../lib/sesion';
import { fechaCorta, hoyISO } from '../lib/formato';

const VACIO = { tipo_trabajador: 'planilla', tipo_salario: 'fijo', salario: '', sobresueldo: '0', horas_mes: '208', frecuencia: 'quincenal', forma_pago: 'ach',
  banco_id: '', tipo_cuenta: 'ahorro', cuenta: '', exento_isr: false, retencion_pct: '0',
  unidad_planilla: '', partida: '', clave_renta: 'A', dependientes: '0' };

/** Pestaña "Pago" del empleado: salario, forma de pago, cuenta, descuentos automáticos e historial. */
export default function PagoEmpleado({ empleadoId, editable }: { empleadoId: string; editable: boolean }) {
  const [d, setD] = useState<any>(null);
  const [f, setF] = useState<typeof VACIO>(VACIO);
  const [bancos, setBancos] = useState<any[]>([]);
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  const [descuento, setDescuento] = useState<any | null>(null);
  const publico = useSesion().yo?.empresa?.sector === 'publico';
  const cargar = () => api.get(`/planilla/empleados/${empleadoId}/pago`).then((x) => {
    setD(x);
    if (x.pago) setF(Object.fromEntries(Object.keys(VACIO).map((k) => [k, x.pago[k] === null || x.pago[k] === undefined ? (VACIO as any)[k] : typeof x.pago[k] === 'number' ? String(x.pago[k]) : x.pago[k]])) as typeof VACIO);
  });
  useEffect(() => { cargar(); api.get('/planilla/entidades').then((e) => setBancos(e.filter((x: any) => x.tipo === 'banco' && x.activo))); }, [empleadoId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function guardar(e: FormEvent) {
    e.preventDefault(); setMsg(null);
    try {
      await api.put(`/planilla/empleados/${empleadoId}/pago`, {
        ...f, salario: Number(f.salario), sobresueldo: Number(f.sobresueldo || 0), horas_mes: Number(f.horas_mes), retencion_pct: Number(f.retencion_pct),
        dependientes: Number(f.dependientes || 0), clave_renta: f.clave_renta || 'A',
        banco_id: f.forma_pago === 'ach' ? f.banco_id || null : null, tipo_cuenta: f.forma_pago === 'ach' ? f.tipo_cuenta : null, cuenta: f.forma_pago === 'ach' ? f.cuenta || null : null,
      });
      setMsg({ tipo: 'exito', texto: 'Datos de pago guardados.' }); cargar();
    } catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
  }
  if (!d) return <Cargando />;
  const set = (k: keyof typeof VACIO) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const profesional = f.tipo_trabajador === 'servicios_profesionales';
  const porHora = f.tipo_salario === 'por_hora';
  const tarifa = porHora ? Number(f.salario) : Number(f.salario) / Number(f.horas_mes || 208);

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
      <form onSubmit={guardar}>
        <Tarjeta titulo="Salario y forma de pago">
          <fieldset disabled={!editable} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Tipo de trabajador">
                <Selector value={f.tipo_trabajador} onChange={set('tipo_trabajador')}><option value="planilla">Planilla (empleado)</option><option value="servicios_profesionales">Servicios profesionales</option></Selector>
              </Campo>
              <Campo etiqueta="Frecuencia de pago">
                <Selector value={f.frecuencia} onChange={set('frecuencia')}><option value="quincenal">Quincenal</option><option value="mensual">Mensual</option><option value="semanal">Semanal</option></Selector>
              </Campo>
              <Campo etiqueta="Tipo de salario">
                <Selector value={f.tipo_salario} onChange={set('tipo_salario')}><option value="fijo">Fijo mensual</option><option value="por_hora">Por hora</option></Selector>
              </Campo>
              <Campo etiqueta={porHora ? 'Tarifa por hora (B/.)' : profesional ? 'Honorarios mensuales (B/.)' : 'Salario mensual (B/.)'}>
                <Entrada type="number" step="0.01" min="0" required value={f.salario} onChange={set('salario')} />
              </Campo>
              {!porHora && !profesional && (
                <Campo etiqueta="Sobresueldo mensual (B/.)" ayuda="Sector público (antigüedad, jefatura...). Se paga en cada planilla regular como «Sobresueldo», con CSS, Seguro Educativo e ISR, y va en la columna Sueldo del SIPE.">
                  <Entrada type="number" step="0.01" min="0" value={f.sobresueldo} onChange={set('sobresueldo')} />
                </Campo>
              )}
              {!porHora && <Campo etiqueta="Horas al mes" ayuda="Para la tarifa de las horas extra (48 h × 52 / 12 = 208)."><Entrada type="number" step="0.5" min="1" value={f.horas_mes} onChange={set('horas_mes')} /></Campo>}
              <div className="flex items-end pb-2 text-sm text-slate-600">Tarifa por hora: <b className="ml-1">{dinero(tarifa || 0)}</b></div>
            </div>
            {profesional
              ? <Campo etiqueta="Retención sobre honorarios (%)" ayuda="0 si no corresponde retener."><Entrada type="number" step="0.01" min="0" max="100" value={f.retencion_pct} onChange={set('retencion_pct')} className="w-32" /></Campo>
              : <Casilla etiqueta="Exento de impuesto sobre la renta" checked={f.exento_isr} onChange={(v) => setF({ ...f, exento_isr: v })} />}
            <div className="rounded-lg border border-slate-200 p-3">
              <Campo etiqueta="Forma de pago">
                <Selector value={f.forma_pago} onChange={set('forma_pago')}><option value="ach">Transferencia ACH</option><option value="cheque">Cheque</option><option value="efectivo">Efectivo</option></Selector>
              </Campo>
              {f.forma_pago === 'ach' && (
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <Selector required value={f.banco_id} onChange={set('banco_id')}><option value="">Banco…</option>{bancos.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}</Selector>
                  <Selector value={f.tipo_cuenta} onChange={set('tipo_cuenta')}><option value="ahorro">Ahorro</option><option value="corriente">Corriente</option></Selector>
                  <Entrada required placeholder="Número de cuenta" inputMode="numeric" value={f.cuenta} onChange={set('cuenta')} />
                </div>
              )}
              {f.forma_pago === 'ach' && <p className="mt-2 text-xs text-slate-500">La cuenta se guarda cifrada y solo la ve quien gestiona la planilla.</p>}
            </div>
            {publico && (
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="mb-2 text-sm font-medium text-slate-700">Pago adicional (Contraloría)</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Campo etiqueta="Unidad (planilla)" ayuda="Hasta 5 dígitos. Vacío: la de la institución."><Entrada inputMode="numeric" maxLength={5} value={f.unidad_planilla} onChange={set('unidad_planilla')} /></Campo>
                  <Campo etiqueta="Partida presupuestaria" ayuda="Tipo, programa, fuente, subprograma, actividad y objeto (12 dígitos), p. ej. 1.0.111.01.01.001"><Entrada value={f.partida} onChange={set('partida')} /></Campo>
                  <Campo etiqueta="Clave de renta" ayuda="Letra de la declaración de renta (A, B, C…)."><Entrada maxLength={1} value={f.clave_renta} onChange={set('clave_renta')} className="w-20 uppercase" /></Campo>
                  <Campo etiqueta="Dependientes"><Entrada type="number" min="0" max="99" value={f.dependientes} onChange={set('dependientes')} className="w-24" /></Campo>
                </div>
              </div>
            )}
            {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
            {editable && <Boton>Guardar datos de pago</Boton>}
          </fieldset>
        </Tarjeta>
      </form>

      <div className="space-y-6">
        <Tarjeta titulo="Descuentos automáticos" acciones={editable && <Boton tam="sm" onClick={() => setDescuento({})}><Plus className="size-3.5" />Agregar</Boton>}>
          {!d.descuentos.length ? <p className="text-sm text-slate-500">Sin descuentos. Agrega préstamos, pensiones alimenticias, cooperativas u otros que se descuentan en cada pago.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {d.descuentos.map((x: any) => (
                <li key={x.id} className={cn('flex items-center gap-3 py-2', !x.activo && 'opacity-50')}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{x.concepto}{x.entidad ? ` · ${x.entidad}` : ''} {!x.activo && <Insignia>Inactivo</Insignia>}</p>
                    <p className="text-xs text-slate-500">
                      {x.modo === 'porcentaje' ? `${x.valor} % del neto` : `${dinero(x.valor)} por pago`}
                      {x.aplicar !== 'cada_pago' ? (x.aplicar === 'primera_quincena' ? ' · solo 1.ª quincena' : ' · solo 2.ª quincena') : ''}
                      {x.referencia ? ` · Ref. ${x.referencia}` : ''}{x.hasta ? ` · hasta ${fechaCorta(x.hasta)}` : ''}
                    </p>
                  </div>
                  {x.monto_total !== null && <span className="text-right text-xs"><b className="block text-sm tabular-nums">{dinero(x.saldo)}</b>de {dinero(x.monto_total)}</span>}
                  {editable && <Boton tam="sm" variante="fantasma" onClick={() => setDescuento(x)}><Pencil className="size-3.5" /></Boton>}
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
        <Tarjeta titulo="Últimos pagos">
          {!d.pagos.length ? <p className="text-sm text-slate-500">Aún no aparece en ninguna planilla.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {d.pagos.map((x: any) => (
                <li key={x.id} className="flex items-center justify-between gap-3 py-2">
                  <Link to={`/planilla/planillas/${x.planilla_id}`} className="text-blue-800 hover:underline">{x.descripcion}</Link>
                  <span className="flex items-center gap-2"><Insignia color={NOMBRE_ESTADO[x.estado][1]}>{NOMBRE_ESTADO[x.estado][0]}</Insignia><b className="tabular-nums">{dinero(x.neto)}</b></span>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>
      {descuento && <FormDescuento empleadoId={empleadoId} x={descuento} alCerrar={(c) => { setDescuento(null); if (c) cargar(); }} />}
    </div>
  );
}

function FormDescuento({ empleadoId, x, alCerrar }: { empleadoId: string; x: any; alCerrar: (cambio: boolean) => void }) {
  const [conceptos, setConceptos] = useState<any[]>([]);
  const [entidades, setEntidades] = useState<any[]>([]);
  const [d, setD] = useState({
    concepto_id: x.concepto_id ?? '', entidad_id: x.entidad_id ?? '', referencia: x.referencia ?? '', modo: x.modo ?? 'monto', valor: x.valor ?? '',
    aplicar: x.aplicar ?? 'cada_pago', monto_total: x.monto_total ?? '', saldo: x.saldo ?? '', desde: x.desde ?? hoyISO(), hasta: x.hasta ?? '', activo: x.activo ?? true,
  });
  const [error, setError] = useState('');
  // Entidad: primero el tipo; si es banco se elige de la lista, si no se escribe (se crea si no existe)
  const [tipoEntidad, setTipoEntidad] = useState<string>('');
  const [nombreEntidad, setNombreEntidad] = useState('');
  useEffect(() => {
    api.get('/planilla/conceptos').then((c) => setConceptos(c.filter((k: any) => k.tipo === 'descuento' && k.activo)));
    api.get('/planilla/entidades').then((e) => {
      const activas = e.filter((k: any) => k.activo); setEntidades(activas);
      const actual = activas.find((k: any) => k.id === x.entidad_id);
      if (actual) { setTipoEntidad(actual.tipo); setNombreEntidad(actual.nombre); }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const deTipo = entidades.filter((k) => k.tipo === tipoEntidad);
  // Al elegir el concepto se sugiere el tipo de entidad
  const elegirConcepto = (id: string) => {
    setD({ ...d, concepto_id: id });
    const clase = conceptos.find((k) => k.id === id)?.clase;
    if (!tipoEntidad) setTipoEntidad(clase === 'pension' ? 'pension_alimenticia' : clase === 'prestamo' ? 'banco' : '');
  };
  async function entidadId(): Promise<string | null> {
    if (!tipoEntidad) return null;
    if (tipoEntidad === 'banco') return d.entidad_id || null;
    const nombre = nombreEntidad.trim();
    if (!nombre) return null;
    const existe = deTipo.find((k) => k.nombre.toLowerCase() === nombre.toLowerCase());
    if (existe) return existe.id;
    const r = await api.post('/planilla/entidades', { tipo: tipoEntidad, nombre });
    return r.id;
  }
  const set = (k: keyof typeof d) => (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value });
  async function enviar(e: FormEvent) {
    e.preventDefault(); setError('');
    try {
      const datos = { ...d, entidad_id: await entidadId(), referencia: d.referencia || null, valor: Number(d.valor),
        monto_total: d.monto_total === '' ? null : Number(d.monto_total), saldo: d.saldo === '' ? null : Number(d.saldo), hasta: d.hasta || null };
      if (x.id) await api.put(`/planilla/descuentos/${x.id}`, datos); else await api.post(`/planilla/empleados/${empleadoId}/descuentos`, datos);
      alCerrar(true);
    } catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal abierto titulo={x.id ? 'Editar descuento' : 'Nuevo descuento automático'} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Concepto" className="sm:col-span-2"><Selector required value={d.concepto_id} onChange={(e) => elegirConcepto(e.target.value)}><option value="">Elige…</option>{conceptos.map((k) => <option key={k.id} value={k.id}>{k.nombre}</option>)}</Selector></Campo>
          <Campo etiqueta="Tipo de entidad">
            <Selector value={tipoEntidad} onChange={(e) => { setTipoEntidad(e.target.value); setD({ ...d, entidad_id: '' }); setNombreEntidad(''); }}>
              <option value="">Sin entidad</option>{Object.entries(NOMBRE_ENTIDAD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Selector>
          </Campo>
          {tipoEntidad === 'banco' ? (
            <Campo etiqueta="Banco"><Selector required value={d.entidad_id} onChange={set('entidad_id')}><option value="">Elige el banco…</option>{deTipo.map((k) => <option key={k.id} value={k.id}>{k.nombre}</option>)}</Selector></Campo>
          ) : tipoEntidad ? (
            <Campo etiqueta="Nombre de la entidad" ayuda={deTipo.length ? 'Elige una de la lista o escribe una nueva.' : 'Escribe el nombre; se agrega al catálogo de entidades.'}>
              <Entrada required list="entidades-tipo" value={nombreEntidad} onChange={(e) => setNombreEntidad(e.target.value)}
                placeholder={tipoEntidad === 'pension_alimenticia' ? 'Juzgado de Niñez y Adolescencia de…' : tipoEntidad === 'cooperativa' ? 'Cooperativa…' : 'Nombre'} />
              <datalist id="entidades-tipo">{deTipo.map((k) => <option key={k.id} value={k.nombre} />)}</datalist>
            </Campo>
          ) : <div />}
          <Campo etiqueta="Referencia" ayuda="N.° de préstamo, expediente u oficio."><Entrada value={d.referencia} onChange={set('referencia')} /></Campo>
          <Campo etiqueta="Se aplica">
            <Selector value={d.aplicar} onChange={set('aplicar')}><option value="cada_pago">En cada pago</option><option value="primera_quincena">Solo en la 1.ª quincena</option><option value="segunda_quincena">Solo en la 2.ª quincena</option></Selector>
          </Campo>
          <Campo etiqueta="Cálculo"><Selector value={d.modo} onChange={set('modo')}><option value="monto">Monto fijo</option><option value="porcentaje">Porcentaje del neto</option></Selector></Campo>
          <Campo etiqueta={d.modo === 'monto' ? 'Monto por pago (B/.)' : 'Porcentaje (%)'}><Entrada type="number" step="0.01" min="0.01" required value={d.valor} onChange={set('valor')} /></Campo>
          <Campo etiqueta="Deuda total (opcional)" ayuda="Se detiene al llegar a cero."><Entrada type="number" step="0.01" min="0" value={d.monto_total} onChange={set('monto_total')} /></Campo>
          {x.id && d.monto_total !== '' && <Campo etiqueta="Saldo pendiente"><Entrada type="number" step="0.01" min="0" value={d.saldo} onChange={set('saldo')} /></Campo>}
          <Campo etiqueta="Desde"><Entrada type="date" required value={d.desde} onChange={set('desde')} /></Campo>
          <Campo etiqueta="Hasta (opcional)"><Entrada type="date" value={d.hasta} onChange={set('hasta')} /></Campo>
        </div>
        {x.id && <Casilla etiqueta="Activo" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />}
        <p className="text-xs text-slate-500">Orden: primero las pensiones alimenticias, luego los préstamos y los demás. Si el neto no alcanza, el descuento se reduce y se avisa.</p>
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Modal>
  );
}
