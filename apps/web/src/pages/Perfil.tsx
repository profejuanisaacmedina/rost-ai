import { Fragment, useEffect, useState } from 'react';
import { Encabezado, Tarjeta } from '../components/ui';
import { api, blobUrl } from '../lib/api';
import { NOMBRE_ROL, useSesion } from '../lib/sesion';
import CambiarClave from './CambiarClave';
import { MiFirma } from '../components/Firma';

export default function Perfil() {
  const { yo } = useSesion();
  const [estado, setEstado] = useState<any>(null);
  const [foto, setFoto] = useState<string | null>(null);

  useEffect(() => {
    if (!yo?.empleado_id) return;
    api.get('/portal/estado').then(setEstado).catch(() => {});
    let url: string | null = null;
    blobUrl(`/empleados/${yo.empleado_id}/foto`).then((u) => { url = u; setFoto(u); }).catch(() => {});
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [yo?.empleado_id]);

  const e = estado?.empleado;
  const filas: [string, string | null | undefined][] = [
    ['Correo', yo?.email], ['Rol', yo && NOMBRE_ROL[yo.rol]], ['Empresa', yo?.empresa?.nombre ?? 'Plataforma'],
    ...(e ? [['Cédula', e.cedula], ['Cargo', e.cargo], ['Dependencia', e.dependencia], ['Jornada', e.jornada],
      ['Rostro registrado', e.tiene_rostro ? 'Sí' : 'No (pide a Recursos Humanos que lo registre)']] as [string, string][] : []),
  ];

  return (
    <>
      <Encabezado titulo="Mi perfil" descripcion="Tus datos, tu contraseña y tu firma. Para corregir un dato, solicítalo a Recursos Humanos." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Tarjeta titulo="Mis datos">
          <div className="flex gap-5">
            {foto && <img src={foto} alt="Mi foto" className="size-28 rounded-xl object-cover ring-1 ring-slate-200" />}
            <dl className="grid flex-1 grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-slate-500">Nombre</dt><dd className="font-medium">{yo?.nombre}</dd>
              {filas.map(([k, v]) => <Fragment key={k}><dt className="text-slate-500">{k}</dt><dd>{v || '—'}</dd></Fragment>)}
            </dl>
          </div>
        </Tarjeta>
        <CambiarClave />
        {yo?.empresa && <MiFirma />}
      </div>
    </>
  );
}
