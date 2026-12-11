import { KeyRound, Pencil, Plus, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Aviso, Boton, Campo, Cargando, Casilla, ClaveTemporal, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaHora } from '../../lib/formato';
import { NOMBRE_ROL, useSesion, type Rol } from '../../lib/sesion';

const DESCRIPCION_ROL: Record<string, string> = {
  admin: 'Todo en la empresa, incluidos usuarios y auditoría.',
  jefe_rrhh: 'Lo mismo que Recursos Humanos y, además, firma las resoluciones y certificaciones (firma manuscrita o digital con QR).',
  rrhh: 'Empleados, rostros, estructura, marcaciones y modelos de documentos (sin ver salarios).',
  planilla: 'Salarios, descuentos, planillas, ACH, cheques y contratos; además, su portal de empleado.',
  supervisor: 'Consulta a su equipo (o a las dependencias asignadas) y sus marcaciones.',
  recepcion: 'Registra visitas y recibe avisos; además, su portal de empleado.',
  empleado: 'Solo su portal: marcar y ver lo propio.',
};

export default function Usuarios() {
  const { yo } = useSesion();
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const [clave, setClave] = useState<{ email: string; clave: string; correo?: string | null } | null>(null);
  const cargar = () => api.get('/usuarios').then(setFilas);
  useEffect(() => { cargar(); }, []);

  async function restablecer(u: any) {
    if (!confirm(`¿Generar una contraseña temporal nueva para ${u.nombre}? Se cerrarán sus sesiones.`)) return;
    const enviar_correo = !u.email.endsWith('.rostai') && confirm(`¿Enviar también la nueva contraseña a ${u.email}?`);
    const r = await api.post(`/usuarios/${u.id}/restablecer`, { enviar_correo });
    setClave({ email: u.email, clave: r.clave_temporal, correo: r.correo }); cargar();
  }

  if (!filas) return <Cargando />;
  return (
    <>
      <Encabezado titulo="Usuarios y roles" descripcion="Quién entra a Rost-AI y qué puede ver cada persona."
        acciones={<Boton onClick={() => setEditando({})}><Plus className="size-4" />Nuevo usuario</Boton>} />
      {clave && <div className="mb-4 space-y-2">{clave.correo === 'enviado' ? <Aviso tipo="exito">Se envió la contraseña a {clave.email}.</Aviso> : clave.correo ? <Aviso>No se pudo enviar el correo: {clave.correo}</Aviso> : null}<ClaveTemporal email={clave.email} clave={clave.clave} /></div>}
      <Tarjeta>
        <Tabla columnas={['Usuario', 'Rol', 'Alcance', 'Estado', 'Último acceso', '']} vacio={!filas.length}>
          {filas.map((u) => (
            <tr key={u.id}>
              <Td><span className="font-medium text-slate-900">{u.nombre}</span><span className="block text-xs text-slate-500">{u.email}{u.cedula ? ` · empleado ${u.cedula}` : ''}</span></Td>
              <Td><Insignia color="azul">{NOMBRE_ROL[u.rol as Rol]}</Insignia></Td>
              <Td className="whitespace-normal text-xs">{u.alcance.length ? u.alcance.map((a: any) => a.nombre).join(', ') : <span className="text-slate-400">Toda la empresa{u.rol === 'supervisor' ? ' (sin alcance: solo su equipo)' : ''}</span>}</Td>
              <Td>
                {!u.activo ? <Insignia>Inactivo</Insignia> : u.bloqueado ? <Insignia color="rojo">Bloqueado</Insignia> : u.debe_cambiar ? <Insignia color="ambar">Clave temporal</Insignia> : <Insignia color="verde">Activo</Insignia>}
              </Td>
              <Td className="text-xs text-slate-500">{fechaHora(u.ultimo_acceso)}</Td>
              <Td>
                <div className="flex gap-1">
                  <Boton tam="sm" variante="fantasma" onClick={() => setEditando(u)}><Pencil className="size-3.5" /></Boton>
                  {u.id !== yo?.id && <Boton tam="sm" variante="fantasma" onClick={() => restablecer(u)} title="Restablecer contraseña"><KeyRound className="size-3.5" /></Boton>}
                </div>
              </Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      {editando && <FormUsuario u={editando} alCerrar={(r) => { setEditando(null); if (r?.clave) setClave(r.clave); if (r) cargar(); }} />}
    </>
  );
}

function FormUsuario({ u, alCerrar }: { u: any; alCerrar: (r: null | { clave?: { email: string; clave: string; correo?: string | null } }) => void }) {
  const [d, setD] = useState({ email: u.email ?? '', nombre: u.nombre ?? '', rol: u.rol ?? 'rrhh', empleado_id: u.empleado_id ?? '', activo: u.activo ?? true, enviar_correo: true });
  const [alcance, setAlcance] = useState<{ dependencia_id: string | null; unidad_id: string | null; nombre: string }[]>(u.alcance ?? []);
  const [cat, setCat] = useState<{ deps: any[]; unis: any[]; emps: any[] }>({ deps: [], unis: [], emps: [] });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    Promise.all([api.get('/estructura/dependencias'), api.get('/estructura/unidades'), api.get('/empleados?estado=activo')])
      .then(([deps, unis, emps]) => setCat({ deps, unis, emps }));
  }, []);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setError('');
    const datos = { ...d, empleado_id: d.empleado_id || null, alcance: alcance.map(({ dependencia_id, unidad_id }) => ({ dependencia_id, unidad_id })) };
    try {
      if (u.id) { await api.put(`/usuarios/${u.id}`, datos); alCerrar({}); }
      else { const r = await api.post('/usuarios', datos); alCerrar({ clave: { email: d.email, clave: r.clave_temporal, correo: r.correo } }); }
    } catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }
  const agregar = (tipo: 'dep' | 'uni', id: string) => {
    if (!id) return;
    const x = (tipo === 'dep' ? cat.deps : cat.unis).find((y) => y.id === id);
    if (!x || alcance.some((a) => a.dependencia_id === id || a.unidad_id === id)) return;
    setAlcance([...alcance, { dependencia_id: tipo === 'dep' ? id : null, unidad_id: tipo === 'uni' ? id : null, nombre: x.nombre }]);
  };

  return (
    <Modal abierto ancho="lg" titulo={u.id ? `Editar ${u.nombre}` : 'Nuevo usuario'} alCerrar={() => alCerrar(null)}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
          <Campo etiqueta="Correo"><Entrada type="email" required value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /></Campo>
          <Campo etiqueta="Rol" ayuda={DESCRIPCION_ROL[d.rol]}>
            <Selector value={d.rol} onChange={(e) => setD({ ...d, rol: e.target.value })}>
              {['admin', 'jefe_rrhh', 'rrhh', 'planilla', 'supervisor', 'recepcion', 'empleado'].map((r) => <option key={r} value={r}>{NOMBRE_ROL[r as Rol]}</option>)}
            </Selector>
          </Campo>
          <Campo etiqueta="Empleado vinculado" ayuda="Cualquier rol, también el administrador, puede ser empleado: vincúlalo para que marque asistencia, haga solicitudes y vea sus pagos en «Mi espacio». Necesario para supervisar a su equipo.">
            <Selector value={d.empleado_id} onChange={(e) => setD({ ...d, empleado_id: e.target.value })}>
              <option value="">— Ninguno —</option>{cat.emps.map((x) => <option key={x.id} value={x.id}>{x.apellidos}, {x.nombres}</option>)}
            </Selector>
          </Campo>
        </div>
        {d.rol !== 'admin' && d.rol !== 'empleado' && (
          <div>
            <p className="mb-1 text-sm font-medium text-slate-700">Alcance (qué dependencias o unidades puede ver)</p>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {alcance.length === 0 && <span className="text-sm text-slate-500">{d.rol === 'supervisor' ? 'Sin alcance: solo ve a su equipo directo.' : 'Sin alcance: ve toda la empresa.'}</span>}
              {alcance.map((a, i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs text-blue-800">
                  {a.nombre}<button type="button" onClick={() => setAlcance(alcance.filter((_, j) => j !== i))}><X className="size-3" /></button>
                </span>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Selector value="" onChange={(e) => agregar('dep', e.target.value)}><option value="">+ Agregar dependencia…</option>{cat.deps.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</Selector>
              <Selector value="" onChange={(e) => agregar('uni', e.target.value)}><option value="">+ Agregar unidad…</option>{cat.unis.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</Selector>
            </div>
          </div>
        )}
        {u.id ? <Casilla etiqueta="Usuario activo" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />
          : <Casilla etiqueta="Enviar la contraseña temporal por correo" checked={d.enviar_correo} onChange={(v) => setD({ ...d, enviar_correo: v })} />}
        {error && <Aviso>{error}</Aviso>}
        <Boton cargando={enviando}>{u.id ? 'Guardar cambios' : 'Crear y generar contraseña temporal'}</Boton>
      </form>
    </Modal>
  );
}
