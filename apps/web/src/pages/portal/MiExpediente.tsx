import Expediente from '../../components/Expediente';
import { Aviso, Encabezado } from '../../components/ui';
import { useSesion } from '../../lib/sesion';

export default function MiExpediente() {
  const { yo } = useSesion();
  return (
    <>
      <Encabezado titulo="Mis saldos y expediente" descripcion="Vacaciones, permisos y tardanzas, tiempo compensatorio, incapacidad, fueros, contactos y documentos. Para corregir algo, haz una solicitud a RRHH." />
      {yo?.empleado_id ? <Expediente empleadoId={yo.empleado_id} /> : <Aviso>Tu cuenta no está vinculada a un empleado.</Aviso>}
    </>
  );
}
