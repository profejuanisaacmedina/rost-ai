import { CalendarHeart, FileText, HeartPulse, Plus, Scale, Trash2, Upload, Users, Wallet } from 'lucide-react';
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

/** Tarjetas de saldos (R5). */
export function Saldos({ s }: { s: any }) {
  const v = s.vacaciones, c = s.compensatorio, i = s.incapacidad;
  const fila = (k: string, val: number | string) => <div className="flex justify-between text-sm"><span className="text-slate-500">{k}</span><span className="font-medium">{val}</span></div>;
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-700"><Wallet className="size-4 text-blue-700" />Vacaciones</p>
        <p className="my-2 text-3xl font-semibold text-blue-900">{v.disponibles} <span className="text-base font-normal text-slate-500">días disponibles</span></p>
        {fila('Acumuladas', `${v.acumuladas} (${v.meses_trabajados} meses)`)}{v.ajustes > 0 && fila('Ajustes', `+${v.ajustes}`)}{fila('Usadas', v.usadas)}
        {!s.fecha_ingreso && <p className="mt-2 text-xs text-amber-700">Falta la fecha de ingreso en el expediente.</p>}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-700"><CalendarHeart className="size-4 text-emerald-700" />Tiempo compensatorio</p>
        <p className="my-2 text-3xl font-semibold text-emerald-800">{c.disponible} <span className="text-base font-normal text-slate-500">horas disponibles</span></p>
        {fila('Por realizar (autorizado)', `${c.por_realizar} h`)}{fila('Realizado', `${c.realizado} h`)}{fila('Utilizado', `${c.utilizado} h`)}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-700"><HeartPulse className="size-4 text-rose-600" />Licencia por enfermedad</p>
        <p className="my-2 text-3xl font-semibold text-rose-700">{i.disponibles} <span className="text-base font-normal text-slate-500">días disponibles</span></p>
        {fila(`Asignados en ${i.anio}`, `${i.anual} días`)}{fila('Usados', -i.movimientos_anio)}
      </div>
      <p className="text-xs text-slate-500 md:col-span-3">
        Parámetros: {s.parametros.vacaciones_dias} días de vacaciones por cada {s.parametros.vacaciones_meses} meses · {s.parametros.incapacidad_dias_anuales} días de licencia por enfermedad por año calendario, no acumulables (a validar con Asesoría Legal).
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
      {modal === 'ajuste' && <FormAjuste empleadoId={empleadoId} alCerrar={cerrar} />}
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

function FormAjuste({ empleadoId, alCerrar }: { empleadoId: string; alCerrar: (ok: boolean) => void }) {
  const [d, setD] = useState({ concepto: 'vacaciones', cantidad: '', fecha: hoyISO(), nota: '' });
  return (
    <Formulario titulo="Ajuste manual de saldo" alCerrar={alCerrar} enviar={() => api.post(`/expediente/${empleadoId}/saldos`, { ...d, cantidad: Number(d.cantidad) })}>
      <Aviso tipo="info">Usa números negativos para restar. El ajuste queda registrado con tu nombre y el motivo.</Aviso>
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Saldo">
          <Selector value={d.concepto} onChange={(e) => setD({ ...d, concepto: e.target.value })}>
            <option value="vacaciones">Vacaciones (días)</option><option value="compensatorio">Compensatorio (horas)</option><option value="incapacidad">Incapacidad (días)</option>
          </Selector>
        </Campo>
        <Campo etiqueta="Cantidad"><Entrada type="number" step="0.25" required value={d.cantidad} onChange={(e) => setD({ ...d, cantidad: e.target.value })} /></Campo>
      </div>
      <Campo etiqueta="Fecha"><Entrada type="date" required value={d.fecha} onChange={(e) => setD({ ...d, fecha: e.target.value })} /></Campo>
      <Campo etiqueta="Motivo"><AreaTexto required rows={2} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} /></Campo>
    </Formulario>
  );
}
