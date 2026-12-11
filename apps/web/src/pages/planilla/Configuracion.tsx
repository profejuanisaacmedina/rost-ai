import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { dinero } from '../../components/Planilla';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Casilla, cn, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api, blobUrl, imagenComoDataUrl } from '../../lib/api';
import { Cheque, EJEMPLO, NOMBRE_CAMPO, type CampoCheque, type FormatoCheque } from '../../components/Cheque';
import { useSesion } from '../../lib/sesion';
import { ConfigContraloria } from './PagoAdicional';

type Pestana = 'tasas' | 'conceptos' | 'formatos' | 'cheques' | 'contraloria';

export default function ConfiguracionPlanilla() {
  const [p, setP] = useState<Pestana>('tasas');
  return (
    <>
      <Encabezado titulo="Configuración de planilla" descripcion="Tasas de ley, conceptos de ingreso y descuento, y formatos de los archivos para el banco." />
      <div className="mb-5 flex gap-1 border-b border-slate-200">
        {([['tasas', 'Tasas e impuesto'], ['conceptos', 'Conceptos'], ['formatos', 'Formatos bancarios (ACH)'], ['cheques', 'Cheques'], ['contraloria', 'Contraloría']] as const).map(([k, t]) => (
          <button key={k} onClick={() => setP(k)} className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium', p === k ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-500 hover:text-slate-700')}>{t}</button>
        ))}
      </div>
      {p === 'tasas' && <Tasas />}
      {p === 'conceptos' && <Conceptos />}
      {p === 'formatos' && <Formatos />}
      {p === 'cheques' && <ModelosCheque />}
      {p === 'contraloria' && <ConfigContraloria />}
    </>
  );
}

// ------------------------------------------------------------------ Tasas
function Tasas() {
  const { puede } = useSesion();
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  useEffect(() => { api.get('/planilla/parametros').then(setD); }, []);
  if (!d) return <Cargando />;
  const num = (k: string) => ({ type: 'number', step: '0.01', min: 0, required: true, disabled: !puede('planilla.gestionar'), value: d[k], onChange: (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value }) });
  async function guardar(e: FormEvent) {
    e.preventDefault(); setMsg(null);
    const n = (k: string) => Number(d[k]);
    try {
      await api.put('/planilla/parametros', {
        css_empleado: n('css_empleado'), css_patronal: n('css_patronal'), se_empleado: n('se_empleado'), se_patronal: n('se_patronal'),
        riesgo_profesional: n('riesgo_profesional'), css_decimo_empleado: n('css_decimo_empleado'), css_decimo_patronal: n('css_decimo_patronal'),
        isr_meses: n('isr_meses'), alerta_neto_pct: n('alerta_neto_pct'), cheque_vigencia_dias: n('cheque_vigencia_dias'),
        isr_tramos: d.isr_tramos.map((t: any) => ({ desde: Number(t.desde), hasta: t.hasta === '' || t.hasta === null ? null : Number(t.hasta), tasa: Number(t.tasa), fijo: Number(t.fijo) })),
      });
      setMsg({ tipo: 'exito', texto: 'Guardado. Recalcula las planillas en borrador para aplicar los cambios.' });
    } catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
  }
  const tramo = (i: number, k: string, v: string) => setD({ ...d, isr_tramos: d.isr_tramos.map((t: any, j: number) => (j === i ? { ...t, [k]: v } : t)) });
  return (
    <form onSubmit={guardar} className="grid gap-6 lg:grid-cols-2">
      <Tarjeta titulo="Seguro Social y Seguro Educativo (%)">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="CSS trabajador"><Entrada {...num('css_empleado')} /></Campo>
          <Campo etiqueta="CSS empleador"><Entrada {...num('css_patronal')} /></Campo>
          <Campo etiqueta="Seguro Educativo trabajador"><Entrada {...num('se_empleado')} /></Campo>
          <Campo etiqueta="Seguro Educativo empleador"><Entrada {...num('se_patronal')} /></Campo>
          <Campo etiqueta="Riesgos profesionales (empleador)" ayuda="Según la actividad de la empresa."><Entrada {...num('riesgo_profesional')} /></Campo>
          <div />
          <Campo etiqueta="CSS del décimo: trabajador"><Entrada {...num('css_decimo_empleado')} /></Campo>
          <Campo etiqueta="CSS del décimo: empleador"><Entrada {...num('css_decimo_patronal')} /></Campo>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Valores iniciales (nov. 2026): CSS 9.75 % y 13.25 % (Ley 462 de 2025; sube en marzo de 2027), Seguro Educativo 1.25 % y 1.5 %, décimo 7.25 % y 10.75 %. Valídalos con tu contador.
        </p>
      </Tarjeta>
      <Tarjeta titulo="Impuesto sobre la renta (asalariados)">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-slate-500"><tr><th className="pb-1">Renta anual mayor a</th><th className="pb-1">Hasta</th><th className="pb-1">Tasa %</th><th className="pb-1">Monto fijo</th></tr></thead>
          <tbody>
            {d.isr_tramos.map((t: any, i: number) => (
              <tr key={i}>
                {(['desde', 'hasta', 'tasa', 'fijo'] as const).map((k) => (
                  <td key={k} className="pr-2 pb-2"><Entrada type="number" step="0.01" min={0} value={t[k] ?? ''} placeholder={k === 'hasta' ? 'sin límite' : ''} onChange={(e) => tramo(i, k, e.target.value)} disabled={!puede('planilla.gestionar')} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Meses de la proyección anual" ayuda="13 = 12 salarios + décimo."><Entrada {...num('isr_meses')} step="1" /></Campo>
          <Campo etiqueta="Avisar si el neto queda bajo (% de ingresos)"><Entrada {...num('alerta_neto_pct')} step="1" /></Campo>
          <Campo etiqueta="Vigencia de los cheques (días)" ayuda="Pasado este plazo sin entregarse ni cobrarse, el cheque aparece como vencido."><Entrada {...num('cheque_vigencia_dias')} step="1" /></Campo>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Tabla de la DGI: 0 % hasta B/.11,000; 15 % del excedente hasta B/.50,000; B/.5,850 + 25 % del excedente de B/.50,000.
          La retención proyecta el ingreso del período a un año y reparte el impuesto en 13 pagos mensuales (26 quincenales).
        </p>
        {puede('planilla.gestionar') && (
          <div className="mt-4 flex items-center gap-3">
            <Boton>Guardar</Boton>
            <Boton type="button" variante="fantasma" onClick={() => setD({ ...d, ...d.predeterminados })}>Restaurar valores iniciales</Boton>
          </div>
        )}
        {msg && <div className="mt-3"><Aviso tipo={msg.tipo}>{msg.texto}</Aviso></div>}
      </Tarjeta>
    </form>
  );
}

// ------------------------------------------------------------------ Conceptos
const CLASES: Record<string, string> = {
  salario: 'Salario', horas: 'Horas ordinarias', extra: 'Horas extra', bono: 'Bonificación', comision: 'Comisión', vale: 'Vale', viatico: 'Viático',
  otro_ingreso: 'Otro ingreso', ausencia: 'Ausencia o tardanza', adelanto: 'Adelanto', prestamo: 'Préstamo', pension: 'Pensión alimenticia', otro_descuento: 'Otro descuento',
  vacaciones: 'Vacaciones', combustible: 'Combustible', dieta: 'Dieta', especie: 'Salario en especie', gasto_representacion: 'Gasto de representación',
  prima: 'Prima de producción', gratificacion: 'Gratificación', preaviso: 'Preaviso', indemnizacion: 'Indemnización', dividendo: 'Dividendo', participacion: 'Participación',
};
// Columnas del archivo SIPE (Caja de Seguro Social) a las que puede ir un ingreso
const SIPE: Record<string, string> = {
  sueldo: 'F · Sueldo', horas_extras: 'G · Horas extras', decimo: 'I · Décimo tercer mes', vacaciones: 'J · Vacaciones', comisiones: 'K · Comisiones',
  bonificaciones: 'L · Bonificaciones', combustible: 'M · Combustible', dieta: 'N · Dieta', especie: 'O · Salario en especie', viaticos: 'P · Viáticos',
  gasto_representacion: 'Q · Gasto de representación', decimo_gasto_representacion: 'S · Décimo de gasto de representación', primas_produccion: 'T · Primas de producción',
  dividendo: 'U · Dividendo', participacion: 'V · Participación', gratificacion: 'W · Gratificación / aguinaldo', preaviso: 'X · Preaviso', indemnizacion: 'Y · Indemnización',
};
function Conceptos() {
  const { puede } = useSesion();
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const cargar = () => api.get('/planilla/conceptos').then(setFilas);
  useEffect(() => { cargar(); }, []);
  if (!filas) return <Cargando />;
  const si = (b: boolean) => (b ? <Insignia color="azul">Sí</Insignia> : <span className="text-xs text-slate-400">No</span>);
  return (
    <>
      <div className="mb-3 flex justify-end">{puede('planilla.gestionar') && <Boton onClick={() => setEditando({})}><Plus className="size-4" />Nuevo concepto</Boton>}</div>
      <Tarjeta>
        <Tabla columnas={['Código', 'Concepto', 'Tipo', 'Factor', 'CSS', 'SE', 'ISR', 'SIPE', '']}>
          {filas.map((c) => (
            <tr key={c.id} className={cn(!c.activo && 'opacity-50')}>
              <Td className="font-mono text-xs">{c.codigo}</Td>
              <Td className="font-medium">{c.nombre}<span className="block text-xs font-normal text-slate-500">{CLASES[c.clase]}{c.nota ? ` · ${c.nota}` : ''}</span></Td>
              <Td>{c.tipo === 'ingreso' ? <Insignia color="verde">Ingreso</Insignia> : <Insignia color="rojo">Descuento</Insignia>}</Td>
              <Td>{c.factor ? `×${c.factor}` : '—'}</Td>
              <Td>{si(c.afecta_css)}</Td><Td>{si(c.afecta_se)}</Td><Td>{si(c.afecta_isr)}</Td>
              <Td className="text-xs text-slate-500">{c.sipe ? SIPE[c.sipe]?.split(' · ')[0] : '—'}</Td>
              <Td>{puede('planilla.gestionar') && <Boton tam="sm" variante="fantasma" onClick={() => setEditando(c)}><Pencil className="size-3.5" /></Boton>}</Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      <p className="mt-3 text-xs text-slate-500">CSS / SE / ISR indican si el concepto paga (o, en descuentos, reduce la base de) Seguro Social, Seguro Educativo e impuesto sobre la renta. El factor multiplica la tarifa por hora.</p>
      {editando && <FormConcepto c={editando} alCerrar={(x) => { setEditando(null); if (x) cargar(); }} />}
    </>
  );
}
function FormConcepto({ c, alCerrar }: { c: any; alCerrar: (cambio: boolean) => void }) {
  const [d, setD] = useState({
    codigo: c.codigo ?? '', nombre: c.nombre ?? '', tipo: c.tipo ?? 'ingreso', clase: c.clase ?? 'bono', factor: c.factor ?? '',
    afecta_css: c.afecta_css ?? true, afecta_se: c.afecta_se ?? true, afecta_isr: c.afecta_isr ?? true, activo: c.activo ?? true, orden: c.orden ?? 100, nota: c.nota ?? '',
    sipe: c.sipe ?? '',
  });
  const [error, setError] = useState('');
  async function enviar(e: FormEvent) {
    e.preventDefault(); setError('');
    const datos = { ...d, factor: d.factor === '' ? null : Number(d.factor), orden: Number(d.orden), nota: d.nota || null, sipe: d.sipe || null };
    try { if (c.id) await api.put(`/planilla/conceptos/${c.id}`, datos); else await api.post('/planilla/conceptos', datos); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }
  const clases = Object.entries(CLASES).filter(([k]) => (d.tipo === 'ingreso' ? ['horas', 'extra', 'bono', 'comision', 'vale', 'viatico', 'otro_ingreso', 'vacaciones', 'combustible', 'dieta', 'especie', 'gasto_representacion', 'prima', 'gratificacion', 'preaviso', 'indemnizacion', 'dividendo', 'participacion'] : ['ausencia', 'adelanto', 'prestamo', 'pension', 'otro_descuento']).includes(k) || k === d.clase);
  return (
    <Modal abierto titulo={c.id ? `Editar ${c.nombre}` : 'Nuevo concepto'} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        {c.sistema && <Aviso tipo="info">Concepto del sistema: puedes cambiar su nombre y cómo afecta las bases, no su tipo.</Aviso>}
        <div className="grid gap-4 sm:grid-cols-[120px_1fr]">
          <Campo etiqueta="Código"><Entrada required maxLength={10} value={d.codigo} disabled={c.sistema} onChange={(e) => setD({ ...d, codigo: e.target.value.toUpperCase() })} /></Campo>
          <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo etiqueta="Tipo"><Selector value={d.tipo} disabled={c.sistema} onChange={(e) => setD({ ...d, tipo: e.target.value, clase: e.target.value === 'ingreso' ? 'bono' : 'otro_descuento' })}>
            <option value="ingreso">Ingreso</option><option value="descuento">Descuento</option></Selector></Campo>
          <Campo etiqueta="Clase"><Selector value={d.clase} disabled={c.sistema} onChange={(e) => setD({ ...d, clase: e.target.value })}>{clases.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector></Campo>
          <Campo etiqueta="Factor por hora" ayuda="Solo para horas."><Entrada type="number" step="0.01" min={0} value={d.factor} onChange={(e) => setD({ ...d, factor: e.target.value })} /></Campo>
        </div>
        <div className="flex flex-wrap gap-5">
          <Casilla etiqueta="Seguro Social" checked={d.afecta_css} onChange={(v) => setD({ ...d, afecta_css: v })} />
          <Casilla etiqueta="Seguro Educativo" checked={d.afecta_se} onChange={(v) => setD({ ...d, afecta_se: v })} />
          <Casilla etiqueta="Impuesto sobre la renta" checked={d.afecta_isr} onChange={(v) => setD({ ...d, afecta_isr: v })} />
        </div>
        {d.tipo === 'ingreso' && (
          <Campo etiqueta="Columna en el archivo SIPE" ayuda="Dónde se suma este ingreso al generar el archivo de la Caja de Seguro Social.">
            <Selector value={d.sipe} onChange={(e) => setD({ ...d, sipe: e.target.value })}><option value="">— No se reporta —</option>{Object.entries(SIPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector>
          </Campo>
        )}
        <Campo etiqueta="Nota"><AreaTexto rows={2} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} /></Campo>
        {!c.sistema && <Casilla etiqueta="Activo" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />}
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Formatos bancarios
const CAMPOS: Record<string, string> = {
  cedula: 'Cédula / identificación', nombre: 'Nombre', ruta: 'Ruta ACH del banco', cuenta: 'Número de cuenta', tipo_cuenta: 'Tipo de cuenta (código)',
  monto: 'Monto', referencia: 'Referencia', fecha_pago: 'Fecha de pago (AAAAMMDD)', secuencia: 'Secuencia (1, 2, 3…)', tipo_transaccion: 'Tipo de transacción (C)',
  correo: 'Correo', codigo_empleado: 'Código de empleado',
};
function Formatos() {
  const { puede } = useSesion();
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const cargar = () => api.get('/planilla/formatos').then(setFilas);
  useEffect(() => { cargar(); }, []);
  if (!filas) return <Cargando />;
  return (
    <>
      <Aviso tipo="info">Cada banco tiene su propio formato para los pagos masivos por ACH. Pide a tu banco la especificación del archivo y configúrala aquí: columnas, separador, formato del monto y códigos de tipo de cuenta.</Aviso>
      <div className="my-3 flex justify-end">{puede('planilla.gestionar') && <Boton onClick={() => setEditando({})}><Plus className="size-4" />Nuevo formato</Boton>}</div>
      <Tarjeta>
        <Tabla columnas={['Formato', 'Separador', 'Columnas', 'Monto', 'Archivo', '']} vacio={!filas.length}>
          {filas.map((f) => (
            <tr key={f.id} className={cn(!f.activo && 'opacity-50')}>
              <Td className="font-medium">{f.nombre}{f.nota && <span className="block max-w-sm truncate text-xs font-normal text-slate-500">{f.nota}</span>}</Td>
              <Td>{f.separador === 'fijo' ? 'Ancho fijo' : f.separador === 'tab' ? 'Tabulador' : `"${f.separador}"`}</Td>
              <Td className="text-xs">{f.columnas.map((c: any) => c.campo).join(', ')}</Td>
              <Td className="text-xs">{f.formato_monto === 'centavos' ? 'En centavos (sin punto)' : 'Con punto decimal'}</Td>
              <Td>.{f.extension}</Td>
              <Td>{puede('planilla.gestionar') && <Boton tam="sm" variante="fantasma" onClick={() => setEditando(f)}><Pencil className="size-3.5" /></Boton>}</Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      {editando && <FormFormato f={editando} alCerrar={(x) => { setEditando(null); if (x) cargar(); }} />}
    </>
  );
}
function FormFormato({ f, alCerrar }: { f: any; alCerrar: (cambio: boolean) => void }) {
  const [d, setD] = useState({
    nombre: f.nombre ?? '', separador: f.separador ?? ',', encabezado: f.encabezado ?? true, formato_monto: f.formato_monto ?? 'decimal',
    codigo_ahorro: f.codigo_ahorro ?? '03', codigo_corriente: f.codigo_corriente ?? '04', extension: f.extension ?? 'txt', nota: f.nota ?? '', activo: f.activo ?? true,
    columnas: (f.columnas ?? [{ campo: 'cedula' }, { campo: 'nombre' }, { campo: 'ruta' }, { campo: 'cuenta' }, { campo: 'tipo_cuenta' }, { campo: 'monto' }]) as any[],
  });
  const [error, setError] = useState('');
  const fijo = d.separador === 'fijo';
  const col = (i: number, k: string, v: unknown) => setD({ ...d, columnas: d.columnas.map((c, j) => (j === i ? { ...c, [k]: v } : c)) });
  const mover = (i: number, dir: -1 | 1) => { const c = [...d.columnas]; [c[i], c[i + dir]] = [c[i + dir], c[i]]; setD({ ...d, columnas: c }); };
  async function enviar(e: FormEvent) {
    e.preventDefault(); setError('');
    const datos = { ...d, nota: d.nota || null, columnas: d.columnas.map((c) => ({ campo: c.campo, titulo: c.titulo || null, ancho: c.ancho ? Number(c.ancho) : null, relleno: c.relleno || null, alinear: c.alinear || null })) };
    try { if (f.id) await api.put(`/planilla/formatos/${f.id}`, datos); else await api.post('/planilla/formatos', datos); alCerrar(true); }
    catch (err) { setError((err as Error).message); }
  }
  const ejemplo = { cedula: '8-123-4567', nombre: 'JUAN PEREZ', ruta: '000000071', cuenta: '041234567890', tipo_cuenta: d.codigo_ahorro, monto: d.formato_monto === 'centavos' ? '75000' : '750.00',
    referencia: 'PLANILLA 1Q NOV', fecha_pago: '20261115', secuencia: '1', tipo_transaccion: 'C', correo: 'juan@correo.com', codigo_empleado: 'E001' } as Record<string, string>;
  const sep = d.separador === 'tab' ? '\t' : d.separador;
  const muestra = d.columnas.map((c) => {
    const v = ejemplo[c.campo] ?? '';
    if (!fijo) return v;
    const w = Number(c.ancho) || v.length; const r = c.relleno || ' ';
    return c.alinear === 'der' ? v.slice(0, w).padStart(w, r) : v.slice(0, w).padEnd(w, r);
  }).join(fijo ? '' : sep);
  return (
    <Modal abierto ancho="lg" titulo={f.id ? `Editar ${f.nombre}` : 'Nuevo formato bancario'} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo etiqueta="Nombre" className="sm:col-span-2"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} placeholder="Banco General · pagos ACH" /></Campo>
          <Campo etiqueta="Extensión"><Selector value={d.extension} onChange={(e) => setD({ ...d, extension: e.target.value })}><option value="txt">.txt</option><option value="csv">.csv</option></Selector></Campo>
          <Campo etiqueta="Separador"><Selector value={d.separador} onChange={(e) => setD({ ...d, separador: e.target.value })}>
            <option value=",">Coma (,)</option><option value=";">Punto y coma (;)</option><option value="|">Barra (|)</option><option value="tab">Tabulador</option><option value="fijo">Ancho fijo</option></Selector></Campo>
          <Campo etiqueta="Monto"><Selector value={d.formato_monto} onChange={(e) => setD({ ...d, formato_monto: e.target.value })}>
            <option value="decimal">750.00</option><option value="centavos">75000 (centavos)</option></Selector></Campo>
          <div className="grid grid-cols-2 gap-2">
            <Campo etiqueta="Cód. ahorro"><Entrada value={d.codigo_ahorro} onChange={(e) => setD({ ...d, codigo_ahorro: e.target.value })} /></Campo>
            <Campo etiqueta="Cód. corriente"><Entrada value={d.codigo_corriente} onChange={(e) => setD({ ...d, codigo_corriente: e.target.value })} /></Campo>
          </div>
        </div>
        {!fijo && <Casilla etiqueta="Primera fila con los títulos de las columnas" checked={d.encabezado} onChange={(v) => setD({ ...d, encabezado: v })} />}
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">Columnas, en orden</p>
          <div className="space-y-2">
            {d.columnas.map((c, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <span className="w-6 text-right text-xs text-slate-400">{i + 1}</span>
                <Selector value={c.campo} onChange={(e) => col(i, 'campo', e.target.value)} className="w-56">{Object.entries(CAMPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector>
                {fijo ? <>
                  <Entrada type="number" min={1} max={200} required placeholder="Ancho" value={c.ancho ?? ''} onChange={(e) => col(i, 'ancho', e.target.value)} className="w-24" />
                  <Selector value={c.alinear ?? 'izq'} onChange={(e) => col(i, 'alinear', e.target.value)} className="w-32"><option value="izq">Izquierda</option><option value="der">Derecha</option></Selector>
                  <Entrada maxLength={1} placeholder="Relleno" value={c.relleno ?? ''} onChange={(e) => col(i, 'relleno', e.target.value)} className="w-24" />
                </> : d.encabezado && <Entrada placeholder="Título" value={c.titulo ?? ''} onChange={(e) => col(i, 'titulo', e.target.value)} className="w-40" />}
                <button type="button" disabled={i === 0} onClick={() => mover(i, -1)} className="text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Subir"><ArrowUp className="size-4" /></button>
                <button type="button" disabled={i === d.columnas.length - 1} onClick={() => mover(i, 1)} className="text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Bajar"><ArrowDown className="size-4" /></button>
                <button type="button" onClick={() => setD({ ...d, columnas: d.columnas.filter((_, j) => j !== i) })} className="text-slate-400 hover:text-rose-600" aria-label="Quitar"><Trash2 className="size-4" /></button>
              </div>
            ))}
          </div>
          <Boton type="button" tam="sm" variante="secundario" className="mt-2" onClick={() => setD({ ...d, columnas: [...d.columnas, { campo: 'referencia' }] })}><Plus className="size-3.5" />Agregar columna</Boton>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-slate-500">Vista previa de una línea ({dinero(750)} a Juan Pérez)</p>
          <pre className="overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 text-xs text-emerald-200">{muestra.replace(/ /g, '·')}</pre>
        </div>
        <Campo etiqueta="Nota"><AreaTexto rows={2} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} /></Campo>
        {f.id && <Casilla etiqueta="Activo" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />}
        {error && <Aviso>{error}</Aviso>}
        <Boton>Guardar</Boton>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Modelos de cheque
const CAMPOS_VACIOS: FormatoCheque['campos'] = {
  numero: { x: 168, y: 7, ancho: 40, tam: 10, visible: true }, fecha: { x: 150, y: 19, ancho: 55, tam: 11, visible: true },
  beneficiario: { x: 46, y: 33, ancho: 110, tam: 12, visible: true }, monto: { x: 168, y: 33, ancho: 38, tam: 12, visible: true },
  letras: { x: 24, y: 45, ancho: 160, tam: 10, visible: true }, concepto: { x: 24, y: 70, ancho: 110, tam: 9, visible: true },
  cedula: { x: 24, y: 76, ancho: 70, tam: 9, visible: false },
};
function ModelosCheque() {
  const { puede } = useSesion();
  const [filas, setFilas] = useState<FormatoCheque[] | null>(null);
  const [editando, setEditando] = useState<FormatoCheque | null>(null);
  const cargar = () => api.get('/planilla/formatos-cheque').then(setFilas);
  useEffect(() => { cargar(); }, []);
  if (!filas) return <Cargando />;
  return (
    <>
      <Aviso tipo="info">
        Un modelo indica dónde se imprime cada dato del cheque (en milímetros). Adjunta una imagen escaneada del cheque de tu banco para ver cómo quedará
        y arrastra cada dato a su lugar. Al imprimir, puedes imprimir solo los datos (chequeras pre-impresas) o también la imagen o la plantilla (papel en blanco).
      </Aviso>
      <div className="my-3 flex justify-end">{puede('planilla.gestionar') && <Boton onClick={() => setEditando({ nombre: '', ancho_mm: 216, alto_mm: 89, campos: CAMPOS_VACIOS })}><Plus className="size-4" />Nuevo modelo</Boton>}</div>
      <Tarjeta>
        <Tabla columnas={['Modelo', 'Tamaño', 'Imagen del banco', '']} vacio={!filas.length}>
          {filas.map((f) => (
            <tr key={f.id} className={cn(!f.activo && 'opacity-50')}>
              <Td className="font-medium">{f.nombre}</Td>
              <Td>{f.ancho_mm} × {f.alto_mm} mm</Td>
              <Td>{f.tiene_fondo ? <Insignia color="verde">Sí</Insignia> : <span className="text-xs text-slate-400">Plantilla propia</span>}</Td>
              <Td>{puede('planilla.gestionar') && <Boton tam="sm" variante="fantasma" onClick={() => setEditando(f)}><Pencil className="size-3.5" /></Boton>}</Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      {editando && <EditorCheque f={editando} alCerrar={(c) => { setEditando(null); if (c) cargar(); }} />}
    </>
  );
}

function EditorCheque({ f, alCerrar }: { f: FormatoCheque; alCerrar: (cambio: boolean) => void }) {
  const [d, setD] = useState<FormatoCheque>({ ...f, campos: { ...CAMPOS_VACIOS, ...f.campos } });
  const [id, setId] = useState(f.id);
  const [fondo, setFondo] = useState<string | null>(null);
  const [sel, setSel] = useState<CampoCheque | null>('beneficiario');
  const [plantilla, setPlantilla] = useState(true);
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  const [cambio, setCambio] = useState(false);
  const cargarFondo = (fid: string) => blobUrl(`/planilla/formatos-cheque/${fid}/fondo`).then(setFondo).catch(() => setFondo(null));
  useEffect(() => { if (f.id && f.tiene_fondo) cargarFondo(f.id); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const campo = (k: CampoCheque, cambios: Partial<FormatoCheque['campos'][CampoCheque]>) => setD((x) => ({ ...x, campos: { ...x.campos, [k]: { ...x.campos[k], ...cambios } } }));

  async function guardar(e?: FormEvent): Promise<string | undefined> {
    e?.preventDefault(); setMsg(null);
    const datos = { nombre: d.nombre, ancho_mm: Number(d.ancho_mm), alto_mm: Number(d.alto_mm), campos: d.campos, activo: d.activo ?? true };
    try {
      if (id) await api.put(`/planilla/formatos-cheque/${id}`, datos);
      else { const r = await api.post('/planilla/formatos-cheque', datos); setId(r.id); setCambio(true); setMsg({ tipo: 'exito', texto: 'Modelo guardado.' }); return r.id; }
      setCambio(true); setMsg({ tipo: 'exito', texto: 'Modelo guardado.' });
      return id;
    } catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
  }
  async function subirFondo(archivo: File | undefined) {
    if (!archivo) return;
    setMsg(null);
    try {
      const fid = id ?? (await guardar());
      if (!fid) return;
      await api.post(`/planilla/formatos-cheque/${fid}/fondo`, { imagen: await imagenComoDataUrl(archivo, 2400) });
      await cargarFondo(fid); setCambio(true);
    } catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
  }
  async function quitarFondo() {
    if (!id || !confirm('¿Quitar la imagen del cheque?')) return;
    await api.del(`/planilla/formatos-cheque/${id}/fondo`); setFondo(null); setCambio(true);
  }
  const escala = Math.min(4, 900 / Number(d.ancho_mm || 216));
  const c = sel ? d.campos[sel] : null;
  const num = (v: string) => Number(v.replace(',', '.')) || 0;
  return (
    <Modal abierto ancho="xl" titulo={f.id ? `Modelo: ${f.nombre}` : 'Nuevo modelo de cheque'} alCerrar={() => alCerrar(cambio)}>
      <form onSubmit={guardar} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_120px_120px]">
          <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} placeholder="Banco General · cheque de planilla" /></Campo>
          <Campo etiqueta="Ancho (mm)"><Entrada type="number" step="0.5" min={80} max={300} required value={d.ancho_mm} onChange={(e) => setD({ ...d, ancho_mm: num(e.target.value) })} /></Campo>
          <Campo etiqueta="Alto (mm)"><Entrada type="number" step="0.5" min={40} max={300} required value={d.alto_mm} onChange={(e) => setD({ ...d, alto_mm: num(e.target.value) })} /></Campo>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
            <Upload className="size-4" />{fondo ? 'Cambiar imagen del cheque' : 'Adjuntar imagen del cheque (JPG o PNG)'}
            <input type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => subirFondo(e.target.files?.[0])} />
          </label>
          {fondo && <Boton type="button" tam="sm" variante="fantasma" onClick={quitarFondo}><Trash2 className="size-4" />Quitar imagen</Boton>}
          {!fondo && <Casilla etiqueta="Ver la plantilla propia (líneas y rótulos)" checked={plantilla} onChange={setPlantilla} />}
          <span className="text-xs text-slate-500">Escanea el cheque a tamaño real; la imagen se estira al tamaño indicado.</span>
        </div>
        <div className="overflow-x-auto rounded-xl bg-slate-100 p-4">
          <div className="mx-auto w-fit shadow-md ring-1 ring-slate-300">
            <Cheque formato={d} datos={EJEMPLO} fondo={fondo} plantilla={plantilla} escala={escala} seleccionado={sel}
              alArrastrar={(k, x, y) => { setSel(k); campo(k, { x, y }); }} />
          </div>
        </div>
        <p className="text-xs text-slate-500">Arrastra cada dato a su lugar o ajústalo con los números (milímetros desde la esquina superior izquierda).</p>
        <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
          <div className="flex flex-wrap gap-1">
            {(Object.keys(NOMBRE_CAMPO) as CampoCheque[]).map((k) => (
              <button type="button" key={k} onClick={() => setSel(k)}
                className={cn('rounded-lg border px-2.5 py-1 text-sm', sel === k ? 'border-amber-400 bg-amber-50 font-medium' : 'border-slate-200 hover:bg-slate-50', !d.campos[k].visible && 'text-slate-400 line-through')}>
                {NOMBRE_CAMPO[k]}
              </button>
            ))}
          </div>
          {sel && c && (
            <div className="grid grid-cols-4 gap-2">
              <Campo etiqueta="X (mm)"><Entrada type="number" step="0.5" value={c.x} onChange={(e) => campo(sel, { x: num(e.target.value) })} /></Campo>
              <Campo etiqueta="Y (mm)"><Entrada type="number" step="0.5" value={c.y} onChange={(e) => campo(sel, { y: num(e.target.value) })} /></Campo>
              <Campo etiqueta="Ancho"><Entrada type="number" step="1" value={c.ancho} onChange={(e) => campo(sel, { ancho: num(e.target.value) })} /></Campo>
              <Campo etiqueta="Letra (pt)"><Entrada type="number" step="0.5" min={6} max={24} value={c.tam} onChange={(e) => campo(sel, { tam: num(e.target.value) })} /></Campo>
              <div className="col-span-4"><Casilla etiqueta={`Imprimir "${NOMBRE_CAMPO[sel]}"`} checked={c.visible} onChange={(v) => campo(sel, { visible: v })} /></div>
            </div>
          )}
        </div>
        {f.id && <Casilla etiqueta="Activo" checked={d.activo ?? true} onChange={(v) => setD({ ...d, activo: v })} />}
        {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
        <Boton>Guardar modelo</Boton>
      </form>
    </Modal>
  );
}
