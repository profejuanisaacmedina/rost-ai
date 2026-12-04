import { useEffect, useState } from 'react';
import { DetalleSolicitud, TablaSolicitudes } from '../components/Solicitudes';
import { Cargando, Encabezado, Tarjeta } from '../components/ui';
import { api } from '../lib/api';

/** Bandeja: solicitudes que me tocan atender (como jefe, director o analista de RRHH). */
export default function Aprobaciones() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const cargar = () => api.get('/solicitudes/bandeja').then(setFilas);
  useEffect(() => { cargar(); }, []);
  return (
    <>
      <Encabezado titulo="Por atender" descripcion="Solicitudes pendientes de tu aprobación. Las vencidas superaron el tiempo máximo del paso." />
      <Tarjeta>{!filas ? <Cargando /> : <TablaSolicitudes filas={filas} conEmpleado alAbrir={setAbierta} />}</Tarjeta>
      {abierta && <DetalleSolicitud id={abierta} alCerrar={(c) => { setAbierta(null); if (c) { cargar(); window.dispatchEvent(new Event('rostai:bandeja')); } }} />}
    </>
  );
}
