import { KeyRound, Pencil, Plus } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Aviso, Boton, Campo, Cargando, Casilla, ClaveTemporal, Encabezado, Entrada, Insignia, Modal, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaHora } from '../../lib/formato';
import { useSesion } from '../../lib/sesion';

type Clave = { email: string; clave: string; correo?: string | null };

export function AvisoClave({ c }: { c: Clave }) {
  return (
    <div className="space-y-2">
      {c.correo === 'enviado' ? <Aviso tipo="exito">Se envió la contraseña a {c.email}.</Aviso> : c.correo ? <Aviso>No se pudo enviar el correo: {c.correo}</Aviso> : null}
      <ClaveTemporal email={c.email} clave={c.clave} />
    </div>
  );
}

/** Superusuarios de la plataforma: administran empresas, IA y correo. */
export default function SuperUsuarios() {
  const { yo } = useSesion();
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const [clave, setClave] = useState<Clave | null>(null);
  const cargar = () => api.get('/plataforma/usuarios').then(setFilas);
  useEffect(() => { cargar(); }, []);
  async function restablecer(u: any) {
    if (!confirm(`¿Generar una contraseña temporal nueva para ${u.nombre}?`)) return;
    const r = await api.post(`/plataforma/usuarios/${u.id}/restablecer`, { enviar_correo: confirm(`¿Enviarla también por correo a ${u.email}?`) });
    setClave({ email: r.email, clave: r.clave_temporal, correo: r.correo }); cargar();
  }
  if (!filas) return <Cargando />;
  return (
    <>
      <Encabezado titulo="Superusuarios" descripcion="Personas que administran la plataforma: empresas, módulos, IA y correo."
        acciones={<Boton onClick={() => setEditando({})}><Plus className="size-4" />Nuevo superusuario</Boton>} />
      {clave && <div className="mb-4"><AvisoClave c={clave} /></div>}
      <Tarjeta>
        <Tabla columnas={['Nombre', 'Correo', 'Estado', 'Último acceso', '']} vacio={!filas.length}>
          {filas.map((u) => (
            <tr key={u.id}>
              <Td className="font-medium">{u.nombre}{u.id === yo?.id && <span className="ml-2 text-xs text-slate-400">(tú)</span>}</Td>
              <Td>{u.email}</Td>
              <Td>{!u.activo ? <Insignia>Inactivo</Insignia> : u.bloqueado ? <Insignia color="rojo">Bloqueado</Insignia> : u.debe_cambiar ? <Insignia color="ambar">Clave temporal</Insignia> : <Insignia color="verde">Activo</Insignia>}</Td>
              <Td className="text-xs text-slate-500">{fechaHora(u.ultimo_acceso)}</Td>
              <Td><div className="flex gap-1">
                <Boton tam="sm" variante="fantasma" onClick={() => setEditando(u)}><Pencil className="size-3.5" /></Boton>
                <Boton tam="sm" variante="fantasma" onClick={() => restablecer(u)} title="Restablecer contraseña y desbloquear"><KeyRound className="size-3.5" /></Boton>
              </div></Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      {editando && <FormSuper u={editando} alCerrar={(r) => { setEditando(null); if (r) { if (r.clave) setClave(r.clave); cargar(); } }} />}
    </>
  );
}

function FormSuper({ u, alCerrar }: { u: any; alCerrar: (r: null | { clave?: Clave }) => void }) {
  const [d, setD] = useState({ nombre: u.nombre ?? '', email: u.email ?? '', activo: u.activo ?? true, enviar_correo: true });
  const [error, setError] = useState('');
  async function enviar(e: FormEvent) {
    e.preventDefault();
    try {
      if (u.id) { await api.put(`/plataforma/usuarios/${u.id}`, d); alCerrar({}); }
      else { const r = await api.post('/plataforma/usuarios', d); alCerrar({ clave: { email: d.email, clave: r.clave_temporal, correo: r.correo } }); }
    } catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal abierto titulo={u.id ? `Editar ${u.nombre}` : 'Nuevo superusuario'} alCerrar={() => alCerrar(null)}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Nombre"><Entrada required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
        <Campo etiqueta="Correo"><Entrada type="email" required value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /></Campo>
        {u.id ? <Casilla etiqueta="Activo" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />
          : <Casilla etiqueta="Enviar la contraseña temporal por correo" checked={d.enviar_correo} onChange={(v) => setD({ ...d, enviar_correo: v })} />}
        {error && <Aviso>{error}</Aviso>}
        <Boton>{u.id ? 'Guardar' : 'Crear y generar contraseña'}</Boton>
      </form>
    </Modal>
  );
}
