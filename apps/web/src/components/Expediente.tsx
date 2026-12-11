import { CalendarHeart, Clock, FileText, HeartPulse, Plus, Scale, Trash2, Upload, Users, Wallet } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { abrirDocumento, api, archivoComoDataUrl, TIPOS_DOCUMENTO } from '../lib/api';
import { Telefono } from './Telefono';
import AsistenciaAnual from './AsistenciaAnual';
import { fechaCorta, fechaHora, hoyISO } from '../lib/formato';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from './ui';

const TIPO_CONTACTO: Record<string, string> = { urgencia: 'Contacto de urgencia', familiar: 'Familiar', dependiente: 'Dependiente' };
const TIPO_FUERO: Record<string, string> = {
  maternidad: 'Fuero de maternidad', paternidad: 'Licencia / fuero de paternidad', discapacidad: 'Discapacidad',
  enfermedad_cronica: 'Enfermedad crónica', sindical: 'Fuero sindical', otro: 'Otra ley especial',
};
const CATEGORIA_DOC: Record<string, string> = {
  contratacion: 'Contratación', personal: 'Documento personal', salud: 'Salud', academico: 'Académico', hoja_vida: 'Hoja de vida',
  evidencia: 'Evidencia de solicitud', respuesta: 'Respuesta de RRHH', otro: 'Otro',
};

const conSigno = (x: number) => (x > 0 ? `+${x}` : `${x}`);

/** Tarjetas de saldos (R5). */
export function Saldos({ s }: { s: any }) {
  const v = s.vacaciones, c = s.compensatorio, i = s.incapacidad, p = s.permisos;
  const fila = (k: string, val: number | string) => <div className="flex justify-between text-sm"><span className="text-slate-500">{k}</span><span className="font-medium">{val}</span></div>;
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-700"><Wallet className="size-4 text-blue-700" />Vacaciones</p>
        <p className="my-2 text-3xl font-semibold text-blue-900">{v.disponibles} <span className="text-base font-normal text-slate-500">días disponibles</span></p>
        {fila('Acumuladas', `${v.acumuladas} (${v.meses_trabajados} meses)`)}{v.ajustes !== 0 && fila('Ajustes de RRHH', conSigno(v.ajustes))}{fila('Usadas', v.usadas)}
        {!s.fecha_ingreso && <p className="mt-2 text-xs text-amber-700">Falta la fecha de ingreso en el expediente.</p>}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-700"><CalendarHeart className="size-4 text-emerald-700" />Tiempo compensatorio</p>
        <p className="my-2 text-3xl font-semibold text-emerald-800">{c.disponible} <span className="text-base font-normal text-slate-500">horas disponibles</span></p>
        {fila('Por realizar (autorizado)', `${c.por_realizar} h`)}{fila('Realizado', `${c.realizado} h`)}{fila('Utilizado', `${c.utilizado} h`)}{!!c.ajustes && fila('Ajustes de RRHH', `${conSigno(c.ajustes)} h`)}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-700"><HeartPulse className="size-4 text-rose-600" />Licencia por enfermedad</p>
        <p className="my-2 text-3xl font-semibold text-rose-700">{i.disponibles} <span className="text-base font-normal text-slate-500">días disponibles</span></p>
        {fila(`Asignados en ${i.anio}`, `${i.anual} días`)}{fila('Usados', i.usados ?? -i.movimientos_anio)}{!!i.ajustes && fila('Ajustes de RRHH', conSigno(i.ajustes))}
      </div>
      {p && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-700"><Clock className="size-4 text-amber-600" />Permisos y tardanzas</p>
          <p className={`my-2 text-3xl font-semibold ${p.disponibles < 0 ? 'text-rose-700' : 'text-amber-700'}`}>{p.disponibles} <span className="text-base font-normal text-slate-500">horas disponibles</span></p>
          {fila(`Asignadas en ${p.anio}`, `${p.anual} h`)}{fila('Permisos', `${p.usados_permisos} h`)}
          {fila(`Tardanzas justificadas (${p.tardanzas_justificadas})`, `${p.usados_tardanzas} h`)}
          {!!p.tardanzas_descontadas && fila('Tardanzas descontadas del salario', p.tardanzas_descontadas)}
          {!!p.ajustes && fila('Ajustes de RRHH', `${conSigno(p.ajustes)} h`)}
        </div>
      )}
      <p className="text-xs text-slate-500 md:col-span-2 xl:col-span-4">
        Parámetros: {s.parametros.vacaciones_dias} días de vacaciones por cada {s.parametros.vacaciones_meses} meses · {s.parametros.incapacidad_dias_anuales} días de licencia por enfermedad
        y {s.parametros.permisos_horas_anuales} horas de permisos (incluye tardanzas justificadas) por año calendario, no acumulables (a validar con Asesoría Legal).
      </p>
    </div>
  );
}

/** Expediente completo. `empleadoId` + `editable` para RRHH; sin `editable` para el portal. */
export default function Expediente({ empleadoId, editable, puedeSalud, puedeAjustar }: { empleadoId: string; editable?: boolean; puedeSalud?: boolean; puedeAjustar?: boolean }) {
  const [x, setX] = useState<any>(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState<null | 'contacto' | 'fuero' | 'documento' | 'salud' | 'ajuste'>(null);
  const cargar = () => api.get(`/expediente/${empleadoId}`).then(setX).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, [empleadoId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Aviso>{error}</Aviso>;
  if (!x) return <Cargando />;
  const cerrar = (ok: boolean) => { setModal(null); if (ok) cargar(); };
  const borrar = async (ruta: string, que: string) => { if (confirm(`¿Eliminar ${que}?`)) { await api.del(ruta); cargar(); } };

  return (
    <div className="space-y-6">
      <AsistenciaAnual empleadoId={empleadoId} />
      <Tarjeta titulo="Saldos" acciones={editable && puedeAjustar && <Boton tam="sm" variante="secundario" onClick={() => setModal('ajuste')}>Ajustar saldo</Boton>}>
        <Saldos s={x.saldos} />
        {editable && puedeAjustar && <Movimientos empleadoId={empleadoId} version={x} />}
      </Tarjeta>

      {x.salud && (
        <Tarjeta titulo={<span className="inline-flex items-center gap-2"><HeartPulse className="size-4 text-rose-600" />Salud <Insignia color="rojo">Confidencial</Insignia></span>}
          acciones={editable && puedeSalud && <Boton tam="sm" variante="secundario" onClick={() => setModal('salud')}>Editar</Boton>}>
          {Object.keys(x.salud).filter((k) => k !== 'actualizado' && x.salud[k]).length === 0 ? <p className="text-sm text-slate-500">Sin datos de salud registrados.</p> : (
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {[['tipo_sangre', 'Tipo de sangre'], ['alergias', 'Alergias'], ['condiciones', 'Enfermedades o condiciones'], ['medicamentos', 'Medicamentos'],
                ['discapacidad_detalle', 'Discapacidad'], ['observaciones', 'Observaciones']].filter(([k]) => x.salud[k]).map(([k, t]) => (
                <div key={k}><dt className="text-slate-500">{t}</dt><dd className="whitespace-pre-wrap">{x.salud[k]}</dd></div>
              ))}
            </dl>
          )}
        </Tarjeta>
      )}

      <Tarjeta titulo={<span className="inline-flex items-center gap-2"><Users className="size-4" />Contactos, familiares y dependientes</span>}
        acciones={editable && <Boton tam="sm" variante="secundario" onClick={() => setModal('contacto')}><Plus className="size-3.5" />Agregar</Boton>}>
        <Tabla columnas={['Tipo', 'Nombre', 'Parentesco', 'Teléfono', 'Cédula / nacimiento', ...(editable ? [''] : [])]} vacio={!x.contactos.length}>
          {x.contactos.map((c: any) => (
            <tr key={c.id}>
              <Td><Insignia color={c.tipo === 'urgencia' ? 'rojo' : c.tipo === 'dependiente' ? 'azul' : 'gris'}>{TIPO_CONTACTO[c.tipo]}</Insignia></Td>
              <Td className="font-medium">{c.nombre}</Td><Td>{c.parentesco ?? '—'}</Td><Td>{c.telefono ?? c.correo ?? '—'}</Td>
              <Td className="text-xs">{[c.cedula, c.fecha_nacimiento && fechaCorta(c.fecha_nacimiento)].filter(Boolean).join(' · ') || '—'}</Td>
              {editable && <Td><Boton tam="sm" variante="fantasma" onClick={() => borrar(`/expediente/contactos/${c.id}`, c.nombre)}><Trash2 className="size-3.5" /></Boton></Td>}
            </tr>
          ))}
        </Tabla>
      </Tarjeta>

      <Tarjeta titulo={<span className="inline-flex items-center gap-2"><Scale className="size-4" />Fueros y leyes especiales</span>}
        acciones={editable && <Boton tam="sm" variante="secundario" onClick={() => setModal('fuero')}><Plus className="size-3.5" />Agregar</Boton>}>
        <Tabla columnas={['Tipo', 'Vigencia', 'Base legal', 'Nota', ...(editable ? [''] : [])]} vacio={!x.fueros.length}>
          {x.fueros.map((f: any) => (
            <tr key={f.id}>
              <Td>{TIPO_FUERO[f.tipo]} {f.vigente ? <Insignia color="verde">Vigente</Insignia> : <Insignia>Vencido</Insignia>}</Td>
              <Td>{fechaCorta(f.desde)} – {f.hasta ? fechaCorta(f.hasta) : 'indefinido'}</Td><Td>{f.base_legal ?? '—'}</Td>
              <Td className="whitespace-normal text-xs">{f.nota ?? ''}</Td>
              {editable && <Td><Boton tam="sm" variante="fantasma" onClick={() => borrar(`/expediente/fueros/${f.id}`, 'este registro')}><Trash2 className="size-3.5" /></Boton></Td>}
            </tr>
          ))}
        </Tabla>
      </Tarjeta>

      <Tarjeta titulo={<span className="inline-flex items-center gap-2"><FileText className="size-4" />Documentos</span>}
        acciones={editable && <Boton tam="sm" variante="secundario" onClick={() => setModal('documento')}><Upload className="size-3.5" />Subir</Boton>}>
        <Tabla columnas={['Documento', 'Categoría', 'Vence', 'Subido', ...(editable ? [''] : [])]} vacio={!x.documentos.length}>
          {x.documentos.map((d: any) => (
            <tr key={d.id}>
              <Td><button onClick={() => abrirDocumento(d.id)} className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:underline"><FileText className="size-4" />{d.nombre}</button></Td>
              <Td>{CATEGORIA_DOC[d.categoria]}</Td>
              <Td>{d.vencimiento ? (d.vencimiento < hoyISO() ? <Insignia color="rojo">{fechaCorta(d.vencimiento)}</Insignia> : fechaCorta(d.vencimiento)) : '—'}</Td>
              <Td className="text-xs text-slate-500">{fechaHora(d.creado)} · {d.subido_por}</Td>
              {editable && <Td><Boton tam="sm" variante="fantasma" onClick={() => borrar(`/expediente/documentos/${d.id}`, d.nombre)}><Trash2 className="size-3.5" /></Boton></Td>}
            </tr>
          ))}
        </Tabla>
      </Tarjeta>

      {modal === 'contacto' && <FormContacto empleadoId={empleadoId} alCerrar={cerrar} />}
      {modal === 'fuero' && <FormFuero empleadoId={empleadoId} alCerrar={cerrar} />}
      {modal === 'documento' && <FormDocumento empleadoId={empleadoId} puedeSalud={puedeSalud} alCerrar={cerrar} />}
      {modal === 'salud' && <FormSalud empleadoId={empleadoId} salud={x.salud} alCerrar={cerrar} />}
      {modal === 'ajuste' && <FormAjuste empleadoId={empleadoId} saldos={x.saldos} alCerrar={cerrar} />}
    </div>
  );
}

function Formulario({ titulo, alCerrar, enviar, children }: { titulo: string; alCerrar: (ok: boolean) => void; enviar: () => Promise<unknown>; children: React.ReactNode }) {
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  async function alEnviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setError('');
    try { await enviar(); alCerrar(true); } catch (err) { setError((err as Error).message); } finally { setEnviando(false); }
  }
  return (
    <Modal abierto titulo={titulo} alCerrar={() => alCerrar(false)}>
      <form onSubmit={alEnviar} className="space-y-4">{children}{error && <Aviso>{error}</Aviso>}<Boton cargando={enviando}>Guardar</Boton></form>
    </Modal>
  );
}

function FormContacto({ empleadoId, alCerrar }: { empleadoId: string; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({ tipo: 'urgencia', nombre: '', parentesco: '', cedula: '', telefono: '', correo: '', fecha_nacimiento: '', observacion: '' });
  const s = (k: keyof typeof d) => ({ value: d[k], onChange: (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value }) });
  return (
    <Formulario titulo="Agregar contacto o familiar" alCerrar={alCerrar} enviar={() => api.post(`/expediente/${empleadoId}/contactos`, d)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Tipo"><Selector {...s('tipo')}>{Object.entries(TIPO_CONTACTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector></Campo>
        <Campo etiqueta="Parentesco"><Entrada {...s('parentesco')} placeholder="Esposa, hijo, madre…" /></Campo>
        <Campo etiqueta="Nombre completo" className="sm:col-span-2"><Entrada required {...s('nombre')} /></Campo>
        <Campo etiqueta="Teléfono"><Telefono valor={d.telefono} onChange={(v) => setD((x) => ({ ...x, telefono: v }))} /></Campo>
        <Campo etiqueta="Correo"><Entrada type="email" {...s('correo')} /></Campo>
        <Campo etiqueta="Cédula"><Entrada {...s('cedula')} /></Campo>
        <Campo etiqueta="Fecha de nacimiento"><Entrada type="date" {...s('fecha_nacimiento')} /></Campo>
        <Campo etiqueta="Observación" className="sm:col-span-2"><Entrada {...s('observacion')} /></Campo>
      </div>
    </Formulario>
  );
}

function FormFuero({ empleadoId, alCerrar }: { empleadoId: string; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({ tipo: 'maternidad', desde: hoyISO(), hasta: '', base_legal: '', nota: '' });
  const [meses, setMeses] = useState<Record<string, number>>({});
  useEffect(() => {
    api.get('/empresa/parametros').then((p) => setMeses({ maternidad: p.fuero_maternidad_meses, paternidad: p.fuero_paternidad_meses, sindical: p.fuero_sindical_meses })).catch(() => {});
  }, []);
  // Propone la fecha final según la duración del fuero en Parámetros laborales
  const proponer = (tipo: string, desde: string) => {
    const m = meses[tipo];
    if (!m || !desde) return '';
    const f = new Date(`${desde}T12:00:00`); f.setMonth(f.getMonth() + m); f.setDate(f.getDate() - 1);
    return hoyISO(f);
  };
  const s = (k: keyof typeof d) => ({ value: d[k], onChange: (e: { target: { value: string } }) => {
    const v = { ...d, [k]: e.target.value };
    if (k === 'tipo' || k === 'desde') v.hasta = proponer(v.tipo, v.desde) || v.hasta;
    setD(v);
  } });
  return (
    <Formulario titulo="Agregar fuero o ley especial" alCerrar={alCerrar} enviar={() => api.post(`/expediente/${empleadoId}/fueros`, d)}>
      <Campo etiqueta="Tipo"><Selector {...s('tipo')}>{Object.entries(TIPO_FUERO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector></Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Desde"><Entrada type="date" required {...s('desde')} /></Campo>
        <Campo etiqueta="Hasta" ayuda="Vacío = indefinido"><Entrada type="date" {...s('hasta')} /></Campo>
      </div>
      <Campo etiqueta="Base legal"><Entrada {...s('base_legal')} placeholder="Ej.: Código de Trabajo art. 106" /></Campo>
      <Campo etiqueta="Nota"><AreaTexto rows={2} {...s('nota')} /></Campo>
    </Formulario>
  );
}

function FormDocumento({ empleadoId, puedeSalud, alCerrar }: { empleadoId: string; puedeSalud?: boolean; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({ categoria: 'contratacion', vencimiento: '' });
  const [archivo, setArchivo] = useState<File | null>(null);
  return (
    <Formulario titulo="Subir documento al expediente" alCerrar={alCerrar} enviar={async () => {
      if (!archivo) throw new Error('Elige un archivo.');
      const a = await archivoComoDataUrl(archivo);
      await api.post(`/expediente/${empleadoId}/documentos`, { ...d, ...a, vencimiento: d.vencimiento || null });
    }}>
      <Campo etiqueta="Categoría">
        <Selector value={d.categoria} onChange={(e) => setD({ ...d, categoria: e.target.value })}>
          {Object.entries(CATEGORIA_DOC).filter(([k]) => !['evidencia', 'respuesta'].includes(k) && (k !== 'salud' || puedeSalud)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Selector>
      </Campo>
      <Campo etiqueta="Archivo (PDF, JPG, PNG o Word; máx. 10 MB)"><Entrada type="file" required accept={TIPOS_DOCUMENTO} onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} /></Campo>
      <Campo etiqueta="Vence (opcional)" ayuda="Por ejemplo, carné de salud o permiso de trabajo."><Entrada type="date" value={d.vencimiento} onChange={(e) => setD({ ...d, vencimiento: e.target.value })} /></Campo>
    </Formulario>
  );
}

function FormSalud({ empleadoId, salud, alCerrar }: { empleadoId: string; salud: any; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({
    tipo_sangre: salud?.tipo_sangre ?? '', alergias: salud?.alergias ?? '', condiciones: salud?.condiciones ?? '', medicamentos: salud?.medicamentos ?? '',
    discapacidad_detalle: salud?.discapacidad_detalle ?? '', observaciones: salud?.observaciones ?? '',
  });
  const s = (k: keyof typeof d) => ({ value: d[k], onChange: (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value }) });
  const [tipos, setTipos] = useState<string[]>([]);
  useEffect(() => { api.get('/catalogos/items?tipo=tipo_sangre').then((l) => setTipos(l.filter((x: any) => x.activo).map((x: any) => x.nombre))).catch(() => {}); }, []);
  return (
    <Formulario titulo="Datos de salud (confidencial)" alCerrar={alCerrar} enviar={() => api.put(`/expediente/${empleadoId}/salud`, d)}>
      <Aviso tipo="info">Se guardan cifrados. Solo los ven el empleado y quien tiene permiso de salud. Cada consulta queda en la auditoría.</Aviso>
      <Campo etiqueta="Tipo de sangre">
        <Selector {...s('tipo_sangre')}>
          <option value="">—</option>
          {[...new Set([...tipos, ...(d.tipo_sangre ? [d.tipo_sangre] : [])])].map((t) => <option key={t} value={t}>{t}</option>)}
        </Selector>
      </Campo>
      <Campo etiqueta="Alergias"><AreaTexto rows={2} {...s('alergias')} /></Campo>
      <Campo etiqueta="Enfermedades o condiciones especiales"><AreaTexto rows={2} {...s('condiciones')} /></Campo>
      <Campo etiqueta="Medicamentos"><AreaTexto rows={2} {...s('medicamentos')} /></Campo>
      <Campo etiqueta="Discapacidad (detalle)"><AreaTexto rows={2} {...s('discapacidad_detalle')} /></Campo>
      <Campo etiqueta="Observaciones"><AreaTexto rows={2} {...s('observaciones')} /></Campo>
    </Formulario>
  );
}

const SALDOS: Record<string, { nombre: string; unidad: string; valor: (s: any) => number }> = {
  vacaciones: { nombre: 'Vacaciones', unidad: 'días', valor: (s) => s.vacaciones.disponibles },
  compensatorio: { nombre: 'Tiempo compensatorio', unidad: 'horas', valor: (s) => s.compensatorio.disponible },
  incapacidad: { nombre: 'Licencia por enfermedad / incapacidad', unidad: 'días', valor: (s) => s.incapacidad.disponibles },
  permisos: { nombre: 'Permisos y tardanzas', unidad: 'horas', valor: (s) => s.permisos.disponibles },
};
const OPERACIONES = { sumar: 'Sumar', restar: 'Restar', fijar: 'Fijar un valor' } as const;

function FormAjuste({ empleadoId, saldos, alCerrar }: { empleadoId: string; saldos: any; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({ concepto: 'vacaciones', operacion: 'sumar' as keyof typeof OPERACIONES, cantidad: '', fecha: hoyISO(), nota: '' });
  const info = SALDOS[d.concepto];
  const actual = Number(info.valor(saldos));
  const n = Number(d.cantidad);
  const resultado = d.cantidad === '' || !Number.isFinite(n) ? null
    : Math.round((d.operacion === 'fijar' ? n : d.operacion === 'sumar' ? actual + n : actual - n) * 100) / 100;
  return (
    <Formulario titulo="Ajustar saldo" alCerrar={alCerrar}
      enviar={() => api.post(`/expediente/${empleadoId}/saldos`, { ...d, cantidad: n })}>
      <Campo etiqueta="Saldo">
        <Selector value={d.concepto} onChange={(e) => setD({ ...d, concepto: e.target.value })}>
          {Object.entries(SALDOS).map(([k, x]) => <option key={k} value={k}>{x.nombre} ({x.unidad})</option>)}
        </Selector>
      </Campo>
      <div>
        <p className="mb-1 text-sm font-medium text-slate-700">Operación</p>
        <div className="grid grid-cols-3 gap-2" role="radiogroup">
          {(Object.keys(OPERACIONES) as (keyof typeof OPERACIONES)[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={d.operacion === k} onClick={() => setD({ ...d, operacion: k })}
              className={`rounded-lg border px-3 py-2 text-sm font-medium ${d.operacion === k ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
              {OPERACIONES[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta={d.operacion === 'fijar' ? `Nuevo saldo (${info.unidad})` : `Cantidad (${info.unidad})`}>
          <Entrada type="number" step="0.25" min={d.operacion === 'fijar' ? undefined : '0.25'} required value={d.cantidad} onChange={(e) => setD({ ...d, cantidad: e.target.value })} />
        </Campo>
        <Campo etiqueta="Fecha" ayuda={['incapacidad', 'permisos'].includes(d.concepto) ? 'Del año en curso: este saldo se reinicia cada 1 de enero.' : undefined}>
          <Entrada type="date" required value={d.fecha} onChange={(e) => setD({ ...d, fecha: e.target.value })} disabled={d.operacion === 'fijar' && ['incapacidad', 'permisos'].includes(d.concepto)} />
        </Campo>
      </div>
      <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 text-sm">
        <span className="text-slate-600">Saldo actual: <b className="text-slate-900">{actual} {info.unidad}</b></span>
        {resultado !== null && <span className="text-slate-600">Quedará en: <b className={resultado < 0 ? 'text-rose-700' : 'text-blue-800'}>{resultado} {info.unidad}</b></span>}
      </div>
      {resultado !== null && resultado < 0 && <Aviso>El saldo quedará negativo.</Aviso>}
      <Campo etiqueta="Motivo"><AreaTexto required rows={2} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} placeholder="Ej.: saldo inicial al migrar al sistema, corrección, resolución n.º…" /></Campo>
      <p className="text-xs text-slate-500">El ajuste queda registrado en el historial con tu nombre y el motivo.</p>
    </Formulario>
  );
}

/** Historial de movimientos de saldo (usos por solicitudes y ajustes de RRHH). */
function Movimientos({ empleadoId, version }: { empleadoId: string; version: unknown }) {
  const [abierto, setAbierto] = useState(false);
  const [filas, setFilas] = useState<any[] | null>(null);
  useEffect(() => { if (abierto) api.get(`/expediente/${empleadoId}/saldos/movimientos`).then(setFilas); }, [abierto, empleadoId, version]);
  return (
    <div className="mt-4">
      <button type="button" className="text-sm font-medium text-blue-700 hover:underline" onClick={() => setAbierto(!abierto)}>
        {abierto ? 'Ocultar historial de movimientos' : 'Ver historial de movimientos'}
      </button>
      {abierto && (!filas ? <Cargando /> : (
        <div className="mt-2">
          <Tabla columnas={['Fecha', 'Saldo', 'Movimiento', 'Origen', 'Motivo', 'Registró']} vacio={!filas.length}>
            {filas.map((m) => (
              <tr key={m.id}>
                <Td>{fechaCorta(m.fecha)}</Td>
                <Td>{SALDOS[m.concepto]?.nombre ?? m.concepto}</Td>
                <Td className={`tabular-nums font-medium ${Number(m.cantidad) < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{conSigno(Number(m.cantidad))} {SALDOS[m.concepto]?.unidad}</Td>
                <Td>{m.origen === 'ajuste' ? 'Ajuste de RRHH' : `Solicitud${m.numero ? ` ${m.numero}` : ''}`}</Td>
                <Td className="whitespace-normal text-xs">{m.nota ?? '—'}</Td>
                <Td className="text-xs text-slate-500">{m.registrado_por ?? '—'}</Td>
              </tr>
            ))}
          </Tabla>
        </div>
      ))}
    </div>
  );
}
