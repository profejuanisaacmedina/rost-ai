import { ArrowLeft, Camera, FileText, KeyRound, ScanFace, Trash2, Wallet } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Human } from '@vladmandic/human';
import CapturaFacial, { type Capturas } from '../../components/CapturaFacial';
import { FotoProtegida, UbicacionCampos } from '../../components/Compartidos';
import FotoCaptura from '../../components/FotoCaptura';
import { SelectorPais, Telefono, usePaisEmpresa } from '../../components/Telefono';
import Expediente from '../../components/Expediente';
import { Evaluaciones } from '../../components/Evaluaciones';
import { DesempenoEmpleado } from './Desempeno';
import GenerarDocumento from '../../components/GenerarDocumento';
import PagoEmpleado from '../../components/PagoEmpleado';
import { AreaTexto, Aviso, Boton, Campo, Cargando, Casilla, ClaveTemporal, Encabezado, Entrada, Insignia, Modal, Selector, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaHora } from '../../lib/formato';
import { cargarMotor, type Paso } from '../../lib/rostro';
import { NOMBRE_ROL, useSesion, type Rol } from '../../lib/sesion';

const VACIO = {
  codigo: '', cedula: '', nombres: '', apellidos: '', sexo: '', fecha_nacimiento: '', correo: '', telefono: '', cargo: '',
  dependencia_id: '', unidad_id: '', jornada_id: '', jefe_id: '', fecha_ingreso: '', estado: 'activo',
  estado_civil: '', nacionalidad: '', seguro_social: '', cargo_id: '', posicion: '', objeto_gasto: '', condicion: '', res_pais: '', res_direccion: '', lugar_trabajo: '', nivel_academico: '', profesion: '', perfil_profesional: '',
};
type Form = typeof VACIO;
type Residencia = { provincia_id: number | null; distrito_id: number | null; corregimiento_id: number | null };

export default function Empleado() {
  const { id } = useParams();
  const nuevo = id === 'nuevo';
  const nav = useNavigate();
  const { puede, yo } = useSesion();
  const editable = puede('empleados.gestionar');
  const [emp, setEmp] = useState<any>(null);
  const [form, setForm] = useState<Form>(VACIO);
  const [catalogos, setCatalogos] = useState<{ deps: any[]; unis: any[]; jors: any[]; jefes: any[]; cargos: any[]; nacs: any[] }>({ deps: [], unis: [], jors: [], jefes: [], cargos: [], nacs: [] });
  const [ejemploCodigo, setEjemploCodigo] = useState('');
  const [tomarFoto, setTomarFoto] = useState(false);
  const paisEmpresa = usePaisEmpresa();
  const [error, setError] = useState('');
  const [guardado, setGuardado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [rostroAbierto, setRostroAbierto] = useState(false);
  const [accesoAbierto, setAccesoAbierto] = useState(false);
  const [version, setVersion] = useState(0);
  const [buscarParams] = useSearchParams();
  const [pestana, setPestana] = useState<'datos' | 'expediente' | 'pago'>(() => (buscarParams.get('pestana') as 'pago') || 'datos');
  const [documento, setDocumento] = useState<string | null>(null);
  const recienCreado = buscarParams.get('creado') === '1';
  const verPago = !!yo?.empresa?.modulos.includes('planilla') && puede('planilla.ver');
  const generaDocs = !!yo?.empresa?.modulos.includes('documentos') && puede('documentos.gestionar');
  const [residencia, setResidencia] = useState<Residencia>({ provincia_id: null, distrito_id: null, corregimiento_id: null });
  const [discapacidad, setDiscapacidad] = useState(false);
  const [vip, setVip] = useState(false);

  const cargar = () => {
    if (nuevo) return;
    api.get(`/empleados/${id}`).then((e) => {
      setEmp(e);
      setForm(Object.fromEntries(Object.keys(VACIO).map((k) => [k, e[k] ?? ''])) as Form);
      setResidencia({ provincia_id: e.res_provincia_id, distrito_id: e.res_distrito_id, corregimiento_id: e.res_corregimiento_id });
      setDiscapacidad(!!e.discapacidad);
      setVip(!!e.vip);
    }).catch((e) => setError(e.message));
  };
  useEffect(() => {
    cargar();
    Promise.all([api.get('/estructura/dependencias'), api.get('/estructura/unidades'), api.get('/estructura/jornadas'), api.get('/empleados?estado=activo'),
      api.get('/catalogos/items?tipo=cargo'), api.get('/catalogos/items?tipo=nacionalidad')])
      .then(([deps, unis, jors, jefes, cargos, nacs]) => setCatalogos({ deps, unis, jors, jefes, cargos, nacs }));
    if (nuevo) {
      api.get('/catalogos/secuencia').then((s) => setEjemploCodigo(s.ejemplo)).catch(() => {});
      setForm((f) => ({ ...f, res_pais: f.res_pais || paisEmpresa }));
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setError(''); setGuardado(false);
    const datos = {
      ...Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v === '' ? null : v])),
      res_provincia_id: residencia.provincia_id, res_distrito_id: residencia.distrito_id, res_corregimiento_id: residencia.corregimiento_id,
      res_pais: form.res_pais || paisEmpresa,
      discapacidad,
      vip,
    };
    try {
      if (nuevo) {
        const r = await api.post('/empleados', datos);
        nav(`/rrhh/empleados/${r.id}?creado=1`, { replace: true });
      } else {
        await api.put(`/empleados/${id}`, datos);
        setGuardado(true); cargar();
      }
    } catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }

  async function subirFoto(foto: string | null) {
    setTomarFoto(false);
    if (!foto) return;
    try { await api.post(`/empleados/${id}/foto`, { foto }); setVersion((v) => v + 1); cargar(); }
    catch (err) { setError((err as Error).message); }
  }

  if (!nuevo && !emp && !error) return <Cargando />;
  const campo = (k: keyof Form) => ({ value: form[k], disabled: !editable, onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <>
      <Encabezado titulo={nuevo ? 'Nuevo empleado' : `${emp?.nombres ?? ''} ${emp?.apellidos ?? ''}`}
        descripcion={nuevo ? 'Datos básicos. Después podrás registrar su rostro y darle acceso.' : `Cédula ${emp?.cedula}`}
        acciones={<>
          {!nuevo && generaDocs && <Boton variante="secundario" onClick={() => setDocumento('')}><FileText className="size-4" />Generar documento</Boton>}
          <Boton variante="secundario" onClick={() => nav('/rrhh/empleados')}><ArrowLeft className="size-4" />Volver</Boton>
        </>} />
      {!nuevo && recienCreado && (generaDocs || verPago) && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span className="flex-1">Persona registrada. Siguientes pasos:</span>
          {verPago && <Boton tam="sm" variante="secundario" onClick={() => setPestana('pago')}><Wallet className="size-4" />Registrar salario y cuenta</Boton>}
          {generaDocs && <Boton tam="sm" onClick={() => setDocumento('contrato')}><FileText className="size-4" />Generar contrato</Boton>}
        </div>
      )}
      {documento !== null && <GenerarDocumento empleadoId={id!} categoria={documento || undefined} alCerrar={() => setDocumento(null)} />}
      {!nuevo && (
        <div className="mb-5 flex gap-1 border-b border-slate-200">
          {([['datos', 'Datos y empleo'], ['expediente', 'Expediente, saldos y documentos'], ...(verPago ? [['pago', 'Pago']] as const : [])] as const).map(([k, t]) => (
            <button key={k} onClick={() => setPestana(k)} className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${pestana === k ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>{t}</button>
          ))}
        </div>
      )}
      {pestana === 'pago' && !nuevo && verPago ? (
        <PagoEmpleado empleadoId={id!} editable={puede('planilla.gestionar')} />
      ) : pestana === 'expediente' && !nuevo ? (
        <div className="space-y-6">
          <Expediente empleadoId={id!} editable={editable} puedeSalud={puede('salud.ver')} puedeAjustar={puede('saldos.ajustar')} />
          {yo?.empresa?.modulos.includes('desempeno') && puede('desempeno.gestionar') && <DesempenoEmpleado empleadoId={id!} />}
          {yo?.empresa?.modulos.includes('carnet') && puede('evaluaciones.ver') && <Evaluaciones empleadoId={id!} />}
          {yo?.empresa?.modulos.includes('carnet') && editable && (
            <Boton variante="secundario" onClick={async () => {
              if (!confirm('¿Generar un QR nuevo para el carné? El QR actual dejará de funcionar (útil si el carné se perdió).')) return;
              await api.post(`/carnet/${id}/regenerar`); alert('Listo: el empleado verá el QR nuevo en "Mi carné digital".');
            }}>Generar QR nuevo del carné</Boton>
          )}
        </div>
      ) : (
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <form onSubmit={guardar} className="space-y-6">
          <Tarjeta titulo="Datos personales">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Nombres"><Entrada required {...campo('nombres')} /></Campo>
              <Campo etiqueta="Apellidos"><Entrada required {...campo('apellidos')} /></Campo>
              <Campo etiqueta="Cédula"><Entrada required {...campo('cedula')} placeholder="8-123-4567" /></Campo>
              <Campo etiqueta="Sexo">
                <Selector {...campo('sexo')}><option value="">—</option><option value="F">Femenino</option><option value="M">Masculino</option><option value="X">Otro / prefiere no decir</option></Selector>
              </Campo>
              <Campo etiqueta="Fecha de nacimiento"><Entrada type="date" {...campo('fecha_nacimiento')} /></Campo>
              <Campo etiqueta="Estado civil">
                <Selector {...campo('estado_civil')}><option value="">—</option><option value="soltero">Soltero(a)</option><option value="casado">Casado(a)</option>
                  <option value="unido">Unido(a)</option><option value="divorciado">Divorciado(a)</option><option value="viudo">Viudo(a)</option></Selector>
              </Campo>
              <Campo etiqueta="Nacionalidad">
                <Selector {...campo('nacionalidad')}><option value="">—</option>
                  {catalogos.nacs.filter((n) => n.activo || n.nombre === form.nacionalidad).map((n) => <option key={n.id} value={n.nombre}>{n.nombre}</option>)}
                </Selector>
              </Campo>
              <Campo etiqueta="Número de Seguro Social"><Entrada {...campo('seguro_social')} /></Campo>
              <Campo etiqueta="Teléfono">
                {(nuevo || emp) && <Telefono key={emp?.id ?? 'nuevo'} valor={form.telefono} deshabilitado={!editable} onChange={(v) => setForm((f) => ({ ...f, telefono: v }))} />}
              </Campo>
              <Campo etiqueta="Correo"><Entrada type="email" {...campo('correo')} /></Campo>
              <div className="sm:col-span-2"><Casilla etiqueta="Persona con discapacidad (el detalle va en Salud, en el expediente)" checked={discapacidad} onChange={(v) => editable && setDiscapacidad(v)} /></div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 sm:col-span-2">
                <Casilla etiqueta="Empleado VIP: no registra asistencia" checked={vip} onChange={(v) => editable && setVip(v)} />
                <p className="mt-1 text-xs text-slate-600">No se le cuentan ausencias ni tardanzas y no aparece como "sin marcar" en el panel. Puede marcar si lo desea, pero no se le exige.</p>
              </div>
            </div>
          </Tarjeta>
          <Tarjeta titulo="Residencia">
            <div className="grid gap-4 sm:grid-cols-3">
              <Campo etiqueta="País">
                <SelectorPais valor={form.res_pais || paisEmpresa} deshabilitado={!editable} onChange={(p) => setForm({ ...form, res_pais: p })} />
              </Campo>
              {(form.res_pais || paisEmpresa) === 'PA' ? <UbicacionCampos valor={residencia} onChange={setResidencia} /> : <div className="sm:col-span-2" />}
              <Campo etiqueta="Dirección (barriada, calle, casa)" className="sm:col-span-3"><Entrada {...campo('res_direccion')} /></Campo>
            </div>
          </Tarjeta>
          <Tarjeta titulo="Perfil profesional">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Nivel académico">
                <Selector {...campo('nivel_academico')}><option value="">—</option>
                  {['Primaria', 'Secundaria', 'Técnico', 'Licenciatura', 'Postgrado', 'Maestría', 'Doctorado'].map((n) => <option key={n} value={n}>{n}</option>)}
                </Selector>
              </Campo>
              <Campo etiqueta="Profesión"><Entrada {...campo('profesion')} /></Campo>
              <Campo etiqueta="Resumen del perfil" className="sm:col-span-2" ayuda="La hoja de vida se adjunta en Expediente → Documentos.">
                <AreaTexto rows={3} {...campo('perfil_profesional')} />
              </Campo>
            </div>
          </Tarjeta>
          <Tarjeta titulo="Datos del empleo">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Código de empleado" ayuda={nuevo ? 'Déjalo vacío para asignarlo automáticamente.' : undefined}>
                <Entrada {...campo('codigo')} placeholder={nuevo && ejemploCodigo ? `Automático: ${ejemploCodigo}` : ''} />
              </Campo>
              <Campo etiqueta="Cargo" ayuda={!catalogos.cargos.length ? 'Crea los cargos en Catálogos → Cargos.' : undefined}>
                <Selector {...campo('cargo_id')}><option value="">—</option>
                  {catalogos.cargos.filter((c) => c.activo || c.id === form.cargo_id).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </Selector>
              </Campo>
              <Campo etiqueta="Dependencia (sede donde labora)">
                <Selector {...campo('dependencia_id')}><option value="">—</option>{catalogos.deps.filter((d) => d.activo || d.id === form.dependencia_id).map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</Selector>
              </Campo>
              <Campo etiqueta="Lugar dentro de la dependencia" ayuda="Piso, oficina o puesto."><Entrada {...campo('lugar_trabajo')} /></Campo>
              <Campo etiqueta="Unidad (dirección / departamento / sección)">
                <Selector {...campo('unidad_id')}><option value="">—</option>{catalogos.unis.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</Selector>
              </Campo>
              <Campo etiqueta="Jornada laboral">
                <Selector {...campo('jornada_id')}><option value="">—</option>{catalogos.jors.map((j) => <option key={j.id} value={j.id}>{j.nombre}</option>)}</Selector>
              </Campo>
              <Campo etiqueta="Jefe inmediato">
                <Selector {...campo('jefe_id')}><option value="">—</option>{catalogos.jefes.filter((j) => j.id !== id).map((j) => <option key={j.id} value={j.id}>{j.apellidos}, {j.nombres}</option>)}</Selector>
              </Campo>
              <Campo etiqueta="Fecha de ingreso"><Entrada type="date" {...campo('fecha_ingreso')} /></Campo>
              <Campo etiqueta="Condición del nombramiento" ayuda="Permanente, Transitorio, Contingente…">
                <Entrada {...campo('condicion')} list="condiciones-nombramiento" />
                <datalist id="condiciones-nombramiento">{['Permanente', 'Transitorio', 'Contingente', 'Eventual', 'Interino'].map((x) => <option key={x} value={x} />)}</datalist>
              </Campo>
              <Campo etiqueta="Número de posición" ayuda="Sector público."><Entrada {...campo('posicion')} /></Campo>
              <Campo etiqueta="Objeto de gasto" ayuda="Sector público, p. ej. 001."><Entrada {...campo('objeto_gasto')} /></Campo>
              <Campo etiqueta="Estado">
                <Selector {...campo('estado')}><option value="activo">Activo</option><option value="licencia">En licencia</option><option value="suspendido">Suspendido</option><option value="inactivo">Inactivo</option></Selector>
              </Campo>
            </div>
          </Tarjeta>
          {error && <Aviso>{error}</Aviso>}
          {guardado && <Aviso tipo="exito">Cambios guardados.</Aviso>}
          {editable && <Boton cargando={enviando}>{nuevo ? 'Crear empleado' : 'Guardar cambios'}</Boton>}
        </form>

        {!nuevo && emp && (
          <div className="space-y-6">
            <Tarjeta titulo="Foto">
              <FotoProtegida key={version} ruta={emp.tiene_foto ? `/empleados/${id}/foto` : null} alt="Foto del empleado" className="aspect-square w-full rounded-lg" />
              {editable && (
                <button type="button" onClick={() => setTomarFoto(true)} className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-blue-700 hover:underline">
                  <Camera className="size-4" />Tomar o cargar foto
                </button>
              )}
              {tomarFoto && <FotoCaptura titulo={`Foto de ${emp.nombres} ${emp.apellidos}`} alCerrar={subirFoto} />}
            </Tarjeta>
            <Tarjeta titulo="Rostro para marcar">
              {emp.tiene_rostro ? (
                <div className="space-y-1 text-sm">
                  <Insignia color="verde"><ScanFace className="mr-1 size-3" />Registrado</Insignia>
                  <p className="text-slate-500">Actualizado: {fechaHora(emp.rostro_actualizado)}</p>
                  <p className="text-slate-500">Calidad de las muestras: {Math.round(emp.rostro_calidad * 100)} %</p>
                </div>
              ) : <Aviso tipo="info">Aún no tiene rostro registrado: no puede marcar ni entrar con el rostro.</Aviso>}
              {puede('rostros.gestionar') && emp.estado === 'activo' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Boton tam="sm" onClick={() => setRostroAbierto(true)}><ScanFace className="size-4" />{emp.tiene_rostro ? 'Volver a registrar' : 'Registrar rostro'}</Boton>
                  {emp.tiene_rostro && <Boton tam="sm" variante="secundario" onClick={async () => {
                    if (!confirm('¿Borrar el rostro registrado? El empleado no podrá marcar hasta registrarlo de nuevo.')) return;
                    await api.del(`/empleados/${id}/rostro`); cargar();
                  }}><Trash2 className="size-4" />Borrar</Boton>}
                </div>
              )}
              <p className="mt-3 text-xs text-slate-500">El empleado debe estar presente. Se guarda solo una plantilla numérica cifrada, no fotos.</p>
            </Tarjeta>
            <Tarjeta titulo="Acceso al portal">
              {emp.usuario_id ? (
                <div className="space-y-1 text-sm">
                  <p>{emp.usuario_email}</p>
                  <p className="text-slate-500">Rol: {emp.usuario_rol} · {emp.usuario_activo ? 'activo' : 'desactivado'}</p>
                </div>
              ) : <p className="text-sm text-slate-500">Sin cuenta. Puede entrar con su rostro (se crea su cuenta al primer ingreso), puedes crearle una contraseña o vincular la cuenta que ya tenga (por ejemplo, la de un administrador).</p>}
              {puede('usuarios.gestionar') && (
                <Boton tam="sm" variante="secundario" className="mt-3" onClick={() => setAccesoAbierto(true)}>
                  <KeyRound className="size-4" />{emp.usuario_id ? 'Restablecer contraseña' : 'Crear o vincular acceso'}
                </Boton>
              )}
            </Tarjeta>
          </div>
        )}
      </div>
      )}
      {rostroAbierto && <RegistroRostro empleadoId={id!} nombre={`${emp.nombres} ${emp.apellidos}`} alCerrar={(ok) => { setRostroAbierto(false); if (ok) { cargar(); setVersion((v) => v + 1); } }} />}
      {accesoAbierto && <Acceso emp={emp} alCerrar={() => { setAccesoAbierto(false); cargar(); }} />}
    </>
  );
}

function RegistroRostro({ empleadoId, nombre, alCerrar }: { empleadoId: string; nombre: string; alCerrar: (ok: boolean) => void }) {
  const [fase, setFase] = useState<'preparando' | 'camara' | 'guardando' | 'listo' | 'error'>('preparando');
  const [msg, setMsg] = useState('Preparando…');
  const [reto, setReto] = useState<{ nonce: string; pasos: Paso[] } | null>(null);
  const [human, setHuman] = useState<Human | null>(null);

  const iniciar = async () => {
    setFase('preparando');
    try {
      const [r, h] = await Promise.all([api.post(`/empleados/${empleadoId}/rostro/reto`), cargarMotor(setMsg)]);
      setReto(r); setHuman(h); setFase('camara');
    } catch (e) { setMsg((e as Error).message); setFase('error'); }
  };
  useEffect(() => { iniciar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function completo(capturas: Capturas) {
    setFase('guardando');
    try {
      const r = await api.post(`/empleados/${empleadoId}/rostro`, { nonce: reto!.nonce, capturas });
      setMsg(`Rostro registrado (calidad ${Math.round(r.calidad * 100)} %).`); setFase('listo');
    } catch (e) { setMsg((e as Error).message); setFase('error'); }
  }

  return (
    <Modal abierto titulo={`Registrar rostro de ${nombre}`} alCerrar={() => alCerrar(fase === 'listo')}>
      {fase === 'preparando' && <Cargando texto={msg} />}
      {fase === 'guardando' && <Cargando texto="Verificando y guardando…" />}
      {fase === 'camara' && human && reto && (
        <CapturaFacial human={human} pasos={reto.pasos} cuadrosFrente={3} tiempoMax={90} onCompleto={completo} onError={(m) => { setMsg(m); setFase('error'); }} />
      )}
      {fase === 'listo' && <div className="space-y-3"><Aviso tipo="exito">{msg}</Aviso><Boton onClick={() => alCerrar(true)}>Listo</Boton></div>}
      {fase === 'error' && <div className="space-y-3"><Aviso>{msg}</Aviso><Boton onClick={iniciar}>Intentar de nuevo</Boton></div>}
    </Modal>
  );
}

function Acceso({ emp, alCerrar }: { emp: any; alCerrar: () => void }) {
  const [email, setEmail] = useState(emp.usuario_email && !emp.usuario_email.endsWith('.rostai') ? emp.usuario_email : emp.correo ?? '');
  const [rol, setRol] = useState(emp.usuario_rol ?? 'empleado');
  const [res, setRes] = useState<{ email: string; clave_temporal?: string; correo?: string | null; vinculado?: boolean; rol?: string } | null>(null);
  const [porCorreo, setPorCorreo] = useState(true);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setError('');
    try { setRes(await api.post(`/empleados/${emp.id}/acceso`, { email, rol, enviar_correo: porCorreo })); }
    catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }
  return (
    <Modal abierto titulo="Acceso al portal" alCerrar={alCerrar}>
      {res?.vinculado ? (
        <div className="space-y-3">
          <Aviso tipo="exito">La cuenta {res.email} ({NOMBRE_ROL[res.rol as Rol] ?? res.rol}) quedó vinculada a este empleado. Conserva su rol y su contraseña,
            y ahora también puede marcar asistencia, hacer solicitudes y ver sus pagos en «Mi espacio».</Aviso>
          <Boton onClick={alCerrar}>Listo</Boton>
        </div>
      ) : res ? (
        <div className="space-y-3">
          {res.correo === 'enviado' && <Aviso tipo="exito">Se envió la contraseña temporal a {res.email}.</Aviso>}
          {res.correo && res.correo !== 'enviado' && <Aviso>No se pudo enviar el correo: {res.correo}</Aviso>}
          <ClaveTemporal email={res.email} clave={res.clave_temporal!} />
          <Boton onClick={alCerrar}>Listo</Boton>
        </div>
      ) : (
        <form onSubmit={enviar} className="space-y-4">
          {!emp.usuario_id && <p className="text-sm text-slate-600">Si esta persona ya tiene una cuenta en Rost-AI (por ejemplo, es administrador o de RRHH), escribe ese mismo correo:
            su cuenta se vinculará a este empleado sin cambiar su rol ni su contraseña.</p>}
          <Campo etiqueta="Correo para entrar"><Entrada type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Campo>
          <Campo etiqueta="Rol">
            <Selector value={rol} onChange={(e) => setRol(e.target.value)}>
              <option value="empleado">Empleado</option><option value="recepcion">Recepción</option><option value="supervisor">Supervisor</option><option value="planilla">Analista de planilla</option><option value="rrhh">Recursos Humanos</option><option value="admin">Administrador</option>
            </Selector>
          </Campo>
          {error && <Aviso>{error}</Aviso>}
          <Casilla etiqueta="Enviar la contraseña temporal a este correo" checked={porCorreo} onChange={setPorCorreo} />
          <Boton cargando={enviando}>{emp.usuario_id ? 'Generar contraseña temporal' : 'Crear o vincular acceso'}</Boton>
        </form>
      )}
    </Modal>
  );
}
