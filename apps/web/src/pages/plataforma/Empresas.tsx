import { ImageUp, KeyRound, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { FotoProtegida } from '../../components/Compartidos';
import { Aviso, Boton, Campo, Cargando, Casilla, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api, imagenComoDataUrl } from '../../lib/api';
import { fechaHora } from '../../lib/formato';
import { NOMBRE_ROL, type Rol } from '../../lib/sesion';
import { AvisoClave } from './Usuarios';

export const MODULOS: [string, string, string][] = [
  ['kiosco', 'Kioscos de marcación', 'Equipos fijos que solo registran asistencia biométrica.'],
  ['solicitudes', 'Solicitudes y flujos', 'Permisos, vacaciones, licencias, certificaciones y aprobaciones.'],
  ['asistente', 'Asistente Rost-AI (chatbot)', 'Chat con IA, atención humana y base de conocimiento.'],
  ['consulta_ia', 'Consulta con IA', 'Preguntas en lenguaje natural sobre los datos.'],
  ['visitas', 'Recepción de visitas', 'Registro de visitantes con avisos al área.'],
  ['carnet', 'Carné digital y evaluaciones', 'Carné con QR y calificación de la atención.'],
  ['planilla', 'Planilla (nómina)', 'Salarios, horas extra, descuentos, décimo, ACH y cheques.'],
  ['documentos', 'Modelos de documentos', 'Contratos, certificaciones y constancias en Word.'],
  ['desempeno', 'Evaluación del desempeño', 'Plantillas con criterios y pesos, períodos parametrizables y acuse del trabajador.'],
];
type Clave = { email: string; clave: string; correo?: string | null };

export default function Empresas() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const [usuariosDe, setUsuariosDe] = useState<any | null>(null);
  const [clave, setClave] = useState<Clave | null>(null);
  const [version, setVersion] = useState(0);
  const cargar = () => api.get('/plataforma/empresas').then(setFilas);
  useEffect(() => { cargar(); }, []);
  if (!filas) return <Cargando />;
  return (
    <>
      <Encabezado titulo="Empresas" descripcion="Clientes de la plataforma (privados o estatales): módulos contratados, logo y usuarios administrativos."
        acciones={<Boton onClick={() => setEditando({})}><Plus className="size-4" />Nueva empresa</Boton>} />
      {clave && <div className="mb-4"><AvisoClave c={clave} /></div>}
      <Tarjeta>
        <Tabla columnas={['Empresa', 'Código', 'Sector', 'Módulos', 'Empleados', 'Usuarios', 'Estado', '']} vacio={!filas.length}>
          {filas.map((e) => (
            <tr key={e.id}>
              <Td>
                <span className="flex items-center gap-3">
                  {e.tiene_logo ? <FotoProtegida key={version} ruta={`/plataforma/empresas/${e.id}/logo`} alt="" className="h-9 w-14 rounded object-contain" /> : <span className="h-9 w-14 rounded bg-slate-100" />}
                  <span><span className="block font-medium">{e.nombre}</span><span className="text-xs text-slate-500">{e.razon_social}{e.ruc ? ` · RUC ${e.ruc}` : ''}</span></span>
                </span>
              </Td>
              <Td><code>{e.codigo}</code></Td>
              <Td><Insignia color={e.sector === 'publico' ? 'ambar' : 'azul'}>{e.sector === 'publico' ? (e.tipo_estatal === 'descentralizada' ? 'Estatal · descentralizada' : 'Estatal · centralizada') : 'Privado'}</Insignia></Td>
              <Td className="text-xs">{e.modulos.length} de {MODULOS.length}</Td>
              <Td>{e.empleados}</Td><Td>{e.usuarios}</Td>
              <Td>{e.activo ? <Insignia color="verde">Activa</Insignia> : <Insignia>Suspendida</Insignia>}</Td>
              <Td><div className="flex gap-1">
                <Boton tam="sm" variante="fantasma" onClick={() => setEditando(e)} title="Editar"><Pencil className="size-3.5" /></Boton>
                <Boton tam="sm" variante="fantasma" onClick={() => setUsuariosDe(e)} title="Usuarios administrativos"><Users className="size-3.5" /></Boton>
              </div></Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      {editando && <FormEmpresa e={editando} alCerrar={(r) => { setEditando(null); if (r?.clave) setClave(r.clave); if (r) { cargar(); setVersion((v) => v + 1); } }} />}
      {usuariosDe && <UsuariosEmpresa e={usuariosDe} alCerrar={() => { setUsuariosDe(null); cargar(); }} />}
    </>
  );
}

function FormEmpresa({ e, alCerrar }: { e: any; alCerrar: (r: null | { clave?: Clave }) => void }) {
  const [d, setD] = useState({
    codigo: e.codigo ?? '', nombre: e.nombre ?? '', razon_social: e.razon_social ?? '', ruc: e.ruc ?? '', dv: e.dv ?? '',
    sector: e.sector ?? 'privado', tipo_estatal: e.tipo_estatal ?? 'centralizada', zona_horaria: e.zona_horaria ?? 'America/Panama', activo: e.activo ?? true, admin_email: '', admin_nombre: '', enviar_correo: true,
    modulos: (e.modulos ?? MODULOS.map(([k]) => k)) as string[],
  });
  const [logo, setLogo] = useState<string | null>(null);
  const [quitarLogo, setQuitarLogo] = useState(false);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const set = (k: keyof typeof d) => (ev: { target: { value: string } }) => setD({ ...d, [k]: ev.target.value });
  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setEnviando(true); setError('');
    try {
      let id = e.id, r: any = null;
      if (e.id) await api.put(`/plataforma/empresas/${e.id}`, d);
      else { r = await api.post('/plataforma/empresas', d); id = r.id; }
      if (logo) await api.post(`/plataforma/empresas/${id}/logo`, { logo });
      else if (quitarLogo) await api.del(`/plataforma/empresas/${id}/logo`);
      alCerrar(r ? { clave: { email: r.admin_email, clave: r.clave_temporal, correo: r.correo } } : {});
    } catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }
  return (
    <Modal abierto ancho="lg" titulo={e.id ? `Editar ${e.nombre}` : 'Nueva empresa'} alCerrar={() => alCerrar(null)}>
      <form onSubmit={enviar} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Nombre comercial"><Entrada required value={d.nombre} onChange={set('nombre')} /></Campo>
          <Campo etiqueta="Código" ayuda="Lo usan los empleados para entrar con su rostro."><Entrada required value={d.codigo} onChange={set('codigo')} placeholder="mi-empresa" /></Campo>
          <Campo etiqueta="Razón social" className="sm:col-span-2"><Entrada value={d.razon_social} onChange={set('razon_social')} /></Campo>
          <Campo etiqueta="RUC"><Entrada value={d.ruc} onChange={set('ruc')} /></Campo>
          <Campo etiqueta="DV"><Entrada value={d.dv} onChange={set('dv')} /></Campo>
          <Campo etiqueta="Sector"><Selector value={d.sector} onChange={set('sector')}><option value="privado">Privado</option><option value="publico">Estatal (sector público)</option></Selector></Campo>
          {d.sector === 'publico' && (
            <Campo etiqueta="Tipo de entidad estatal" ayuda={d.tipo_estatal === 'descentralizada'
              ? 'La planilla llega hasta CSS, Seguro Educativo e ISR; se genera el archivo para la Contraloría, que paga o refrenda y devuelve los pagos.'
              : 'La planilla completa se paga con el archivo para Caja de Ahorros.'}>
              <Selector value={d.tipo_estatal} onChange={set('tipo_estatal')}>
                <option value="centralizada">Centralizada al Gobierno</option><option value="descentralizada">Descentralizada</option>
              </Selector>
            </Campo>
          )}
          <Campo etiqueta="Zona horaria"><Entrada value={d.zona_horaria} onChange={set('zona_horaria')} /></Campo>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-slate-800">Logo</p>
          <div className="flex items-center gap-4">
            <div className="grid h-16 w-28 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-white">
              {logo ? <img src={logo} alt="Logo" className="max-h-14 object-contain" />
                : e.tiene_logo && !quitarLogo ? <FotoProtegida ruta={`/plataforma/empresas/${e.id}/logo`} alt="Logo" className="h-14 w-24 object-contain" />
                : <span className="text-xs text-slate-400">Sin logo</span>}
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              <ImageUp className="size-4" />Cargar logo (PNG o JPG)
              <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={async (ev) => { const f = ev.target.files?.[0]; if (f) { setLogo(await imagenComoDataUrl(f, 600)); setQuitarLogo(false); } }} />
            </label>
            {(logo || (e.tiene_logo && !quitarLogo)) && <Boton type="button" tam="sm" variante="fantasma" onClick={() => { setLogo(null); setQuitarLogo(true); }}><Trash2 className="size-3.5" />Quitar</Boton>}
          </div>
          <p className="mt-1 text-xs text-slate-500">Aparece en el menú, en el carné digital y en la página pública de evaluación. Mejor con fondo transparente (PNG).</p>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-slate-800">Módulos disponibles</p>
          <p className="mb-2 text-xs text-slate-500">Asistencia, empleados, marcaciones, dependencias, organigrama y catálogos están siempre incluidos.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {MODULOS.map(([k, t, desc]) => (
              <label key={k} className="flex cursor-pointer gap-2 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                <input type="checkbox" className="mt-0.5 size-4 accent-blue-700" checked={d.modulos.includes(k)}
                  onChange={(ev) => setD({ ...d, modulos: ev.target.checked ? [...d.modulos, k] : d.modulos.filter((x) => x !== k) })} />
                <span><span className="block text-sm font-medium text-slate-800">{t}</span><span className="text-xs text-slate-500">{desc}</span></span>
              </label>
            ))}
          </div>
        </div>
        {!e.id ? (
          <div className="grid gap-4 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
            <p className="text-sm font-medium text-slate-700 sm:col-span-2">Administrador de la empresa</p>
            <Campo etiqueta="Nombre"><Entrada required value={d.admin_nombre} onChange={set('admin_nombre')} /></Campo>
            <Campo etiqueta="Correo"><Entrada type="email" required value={d.admin_email} onChange={set('admin_email')} /></Campo>
            <div className="sm:col-span-2"><Casilla etiqueta="Enviar la contraseña temporal por correo" checked={d.enviar_correo} onChange={(v) => setD({ ...d, enviar_correo: v })} /></div>
          </div>
        ) : <Casilla etiqueta="Empresa activa (si la desactivas, nadie de la empresa puede entrar)" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />}
        {error && <Aviso>{error}</Aviso>}
        <Boton cargando={enviando}>{e.id ? 'Guardar cambios' : 'Crear empresa'}</Boton>
      </form>
    </Modal>
  );
}

/** Usuarios administrativos de una empresa: crear, activar, cambiar rol, restablecer contraseña. */
function UsuariosEmpresa({ e, alCerrar }: { e: any; alCerrar: () => void }) {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [nuevo, setNuevo] = useState({ nombre: '', email: '', rol: 'admin', enviar_correo: true });
  const [clave, setClave] = useState<Clave | null>(null);
  const [error, setError] = useState('');
  const cargar = () => api.get(`/plataforma/empresas/${e.id}/usuarios`).then(setFilas);
  useEffect(() => { cargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function crear(ev: FormEvent) {
    ev.preventDefault(); setError('');
    try {
      const r = await api.post(`/plataforma/empresas/${e.id}/usuarios`, nuevo);
      setClave({ email: nuevo.email, clave: r.clave_temporal, correo: r.correo });
      setNuevo({ nombre: '', email: '', rol: 'admin', enviar_correo: true }); cargar();
    } catch (err) { setError((err as Error).message); }
  }
  async function cambiar(u: any, cambio: { activo?: boolean; rol?: string }) {
    try { await api.put(`/plataforma/usuarios-empresa/${u.id}`, { activo: u.activo, rol: u.rol, ...cambio }); cargar(); }
    catch (err) { setError((err as Error).message); }
  }
  async function restablecer(u: any) {
    if (!confirm(`¿Generar una contraseña temporal nueva para ${u.nombre}? También desbloquea la cuenta.`)) return;
    const r = await api.post(`/plataforma/usuarios/${u.id}/restablecer`, { enviar_correo: !u.email.endsWith('.rostai') && confirm(`¿Enviarla por correo a ${u.email}?`) });
    setClave({ email: r.email, clave: r.clave_temporal, correo: r.correo }); cargar();
  }
  return (
    <Modal abierto ancho="xl" titulo={`Usuarios de ${e.nombre}`} alCerrar={alCerrar}>
      <div className="space-y-4">
        {clave && <AvisoClave c={clave} />}
        {!filas ? <Cargando /> : (
          <div className="px-5"><Tabla columnas={['Usuario', 'Rol', 'Estado', 'Último acceso', '']} vacio={!filas.length}>
            {filas.map((u) => (
              <tr key={u.id}>
                <Td><span className="font-medium">{u.nombre}</span><span className="block text-xs text-slate-500">{u.email}</span></Td>
                <Td>
                  <select value={u.rol} onChange={(ev) => cambiar(u, { rol: ev.target.value })} className="rounded-lg border border-slate-300 px-2 py-1 text-sm">
                    {['admin', 'jefe_rrhh', 'rrhh', 'planilla', 'supervisor', 'recepcion', 'empleado'].map((r) => <option key={r} value={r}>{NOMBRE_ROL[r as Rol]}</option>)}
                  </select>
                </Td>
                <Td>
                  <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-blue-700" checked={u.activo} onChange={(ev) => cambiar(u, { activo: ev.target.checked })} />{u.activo ? 'Activo' : 'Inactivo'}</label>
                  {u.bloqueado && <Insignia color="rojo">Bloqueado</Insignia>}
                </Td>
                <Td className="text-xs text-slate-500">{fechaHora(u.ultimo_acceso)}</Td>
                <Td><Boton tam="sm" variante="fantasma" onClick={() => restablecer(u)} title="Restablecer contraseña y desbloquear"><KeyRound className="size-3.5" /></Boton></Td>
              </tr>
            ))}
          </Tabla></div>
        )}
        <form onSubmit={crear} className="grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-[1fr_1fr_160px_auto] sm:items-end">
          <Campo etiqueta="Nombre"><Entrada required value={nuevo.nombre} onChange={(ev) => setNuevo({ ...nuevo, nombre: ev.target.value })} /></Campo>
          <Campo etiqueta="Correo"><Entrada type="email" required value={nuevo.email} onChange={(ev) => setNuevo({ ...nuevo, email: ev.target.value })} /></Campo>
          <Campo etiqueta="Rol"><Selector value={nuevo.rol} onChange={(ev) => setNuevo({ ...nuevo, rol: ev.target.value })}><option value="admin">Administrador</option><option value="jefe_rrhh">Jefe de Recursos Humanos</option><option value="rrhh">Recursos Humanos</option><option value="planilla">Analista de planilla</option></Selector></Campo>
          <Boton><Plus className="size-4" />Agregar</Boton>
          <div className="sm:col-span-4"><Casilla etiqueta="Enviar la contraseña temporal por correo" checked={nuevo.enviar_correo} onChange={(v) => setNuevo({ ...nuevo, enviar_correo: v })} /></div>
        </form>
        {error && <Aviso>{error}</Aviso>}
      </div>
    </Modal>
  );
}
