import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DetalleSolicitud, NuevaSolicitud, TablaSolicitudes } from '../../components/Solicitudes';
import { Boton, Cargando, Encabezado, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';

export default function MisSolicitudes() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [nueva, setNueva] = useState(false);
  const [abierta, setAbierta] = useState<string | null>(null);
  const cargar = () => api.get('/solicitudes/mias').then(setFilas);
  useEffect(() => { cargar(); }, []);
  return (
    <>
      <Encabezado titulo="Mis solicitudes" descripcion="Tardanzas, permisos, vacaciones, licencias, compensatorio, misiones y certificaciones."
        acciones={<Boton onClick={() => setNueva(true)}><Plus className="size-4" />Nueva solicitud</Boton>} />
      <Tarjeta>{!filas ? <Cargando /> : <TablaSolicitudes filas={filas} alAbrir={setAbierta} />}</Tarjeta>
      {nueva && <NuevaSolicitud alCerrar={(ok) => { setNueva(false); if (ok) cargar(); }} />}
      {abierta && <DetalleSolicitud id={abierta} alCerrar={(c) => { setAbierta(null); if (c) cargar(); }} />}
    </>
  );
}
