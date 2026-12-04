import { FileSpreadsheet, Plus, ScanFace, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FotoProtegida } from '../../components/Compartidos';
import { Boton, Cargando, Encabezado, Entrada, Insignia, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import { useSesion } from '../../lib/sesion';
import CargaEmpleados from './CargaEmpleados';

const ESTADO_COLOR = { activo: 'verde', inactivo: 'gris', suspendido: 'rojo', licencia: 'ambar' } as const;

export default function Empleados() {
  const { puede } = useSesion();
  const nav = useNavigate();
  const [filas, setFilas] = useState<any[] | null>(null);
  const [buscar, setBuscar] = useState('');
  const [dependencia, setDependencia] = useState('');
  const [estado, setEstado] = useState('activo');
  const [deps, setDeps] = useState<any[]>([]);
  const [cargar, setCargar] = useState(false);
  const [recargar, setRecargar] = useState(0);

  useEffect(() => { api.get('/estructura/dependencias').then(setDeps); }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({ ...(buscar && { buscar }), ...(dependencia && { dependencia }), ...(estado && { estado }) });
      api.get(`/empleados?${q}`).then(setFilas);
    }, 250);
    return () => clearTimeout(t);
  }, [buscar, dependencia, estado, recargar]);

  return (
    <>
      <Encabezado titulo="Empleados" descripcion="Expedientes, registro del rostro y acceso al portal."
        acciones={puede('empleados.gestionar') && (
          <>
            <Boton variante="secundario" onClick={() => setCargar(true)}><FileSpreadsheet className="size-4" />Cargar desde Excel</Boton>
            <Boton onClick={() => nav('/rrhh/empleados/nuevo')}><Plus className="size-4" />Nuevo empleado</Boton>
          </>
        )} />
      <CargaEmpleados abierto={cargar} alCerrar={() => setCargar(false)} alTerminar={() => setRecargar((n) => n + 1)} />
      <Tarjeta>
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_220px_160px]">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 size-4 text-slate-400" />
            <Entrada className="pl-9" placeholder="Buscar por nombre, cédula o código" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          </div>
          <Selector value={dependencia} onChange={(e) => setDependencia(e.target.value)}>
            <option value="">Todas las dependencias</option>{deps.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
          </Selector>
          <Selector value={estado} onChange={(e) => setEstado(e.target.value)}>
            <option value="">Todos los estados</option><option value="activo">Activos</option><option value="licencia">En licencia</option>
            <option value="suspendido">Suspendidos</option><option value="inactivo">Inactivos</option>
          </Selector>
        </div>
        {!filas ? <Cargando /> : (
          <Tabla columnas={['Empleado', 'Cédula', 'Cargo', 'Dependencia', 'Unidad', 'Rostro', 'Estado']} vacio={!filas.length}>
            {filas.map((e) => (
              <tr key={e.id} className="cursor-pointer hover:bg-blue-50/50" onClick={() => nav(`/rrhh/empleados/${e.id}`)}>
                <Td>
                  <Link to={`/rrhh/empleados/${e.id}`} className="flex items-center gap-3">
                    <FotoProtegida ruta={e.tiene_foto ? `/empleados/${e.id}/foto` : null} alt="" className="size-9 rounded-full" />
                    <span><span className="block font-medium text-slate-900">{e.apellidos}, {e.nombres}{e.vip && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">VIP</span>}</span><span className="text-xs text-slate-500">{e.codigo ?? ''}</span></span>
                  </Link>
                </Td>
                <Td>{e.cedula}</Td><Td>{e.cargo ?? '—'}</Td><Td>{e.dependencia ?? '—'}</Td><Td>{e.unidad ?? '—'}</Td>
                <Td>{e.tiene_rostro ? <Insignia color="verde"><ScanFace className="mr-1 size-3" />Registrado</Insignia> : <Insignia color="rojo">Pendiente</Insignia>}</Td>
                <Td><Insignia color={ESTADO_COLOR[e.estado as keyof typeof ESTADO_COLOR]}>{e.estado}</Insignia></Td>
              </tr>
            ))}
          </Tabla>
        )}
      </Tarjeta>
    </>
  );
}
