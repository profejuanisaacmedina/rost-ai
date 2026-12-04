import { useEffect, useState } from 'react';
import { Cargando, Encabezado, Insignia, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaHora } from '../../lib/formato';

const ACCION: Record<string, string> = {
  crear: 'Creó', editar: 'Editó', eliminar: 'Eliminó', login: 'Entró', login_fallido: 'Intento de entrada fallido', ver_foto: 'Vio foto',
  exportar: 'Exportó', marcar: 'Marcó', marcacion_manual: 'Marcación manual', registrar_rostro: 'Registró rostro', borrar_rostro: 'Borró rostro',
  crear_acceso: 'Creó acceso', vincular_cuenta: 'Vinculó cuenta a empleado', restablecer_acceso: 'Restableció acceso', restablecer_clave: 'Restableció contraseña', cambiar_clave: 'Cambió su contraseña',
};

export default function Auditoria() {
  const [filas, setFilas] = useState<any[] | null>(null);
  useEffect(() => { api.get('/usuarios/auditoria').then(setFilas); }, []);
  if (!filas) return <Cargando />;
  return (
    <>
      <Encabezado titulo="Auditoría" descripcion="Últimas 500 acciones: quién hizo qué y cuándo (incluye quién vio fotos de marcaciones)." />
      <Tarjeta>
        <Tabla columnas={['Fecha', 'Usuario', 'Acción', 'Objeto', 'Detalle', 'IP']} vacio={!filas.length}>
          {filas.map((a) => (
            <tr key={a.id}>
              <Td className="text-xs">{fechaHora(a.fecha)}</Td>
              <Td>{a.usuario ?? '—'}</Td>
              <Td><Insignia color={a.accion.includes('fallido') ? 'rojo' : 'azul'}>{ACCION[a.accion] ?? a.accion}</Insignia></Td>
              <Td>{a.entidad}</Td>
              <Td className="max-w-md truncate text-xs text-slate-500">{a.detalle ? JSON.stringify(a.detalle) : ''}</Td>
              <Td className="text-xs text-slate-500">{a.ip}</Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
    </>
  );
}
