import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dinero, NOMBRE_ENTIDAD } from '../../components/Planilla';
import { Cargando, cn, Encabezado, Entrada, Insignia, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaCorta } from '../../lib/formato';

/** Todos los descuentos automáticos de la empresa (préstamos, pensiones, cooperativas...). Se editan en la ficha de cada persona. */
export default function Descuentos() {
  const [filas, setFilas] = useState<any[] | null>(null);
  const [buscar, setBuscar] = useState('');
  const [estado, setEstado] = useState('activos');
  useEffect(() => { api.get('/planilla/descuentos').then(setFilas); }, []);
  if (!filas) return <Cargando />;
  const lista = filas.filter((x) => (estado === 'todos' || x.activo === (estado === 'activos'))
    && (!buscar || `${x.empleado} ${x.cedula} ${x.entidad ?? ''} ${x.referencia ?? ''}`.toLowerCase().includes(buscar.toLowerCase())));
  const total = lista.filter((x) => x.activo && x.modo === 'monto').reduce((s, x) => s + Number(x.valor), 0);
  return (
    <>
      <Encabezado titulo="Descuentos automáticos" descripcion="Préstamos, pensiones alimenticias, cooperativas y otros descuentos que se aplican en cada planilla. Se agregan desde la pestaña Pago de cada persona." />
      <div className="mb-4 flex flex-wrap gap-3">
        <Entrada className="w-72" placeholder="Buscar persona, entidad o referencia" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <Selector className="w-40" value={estado} onChange={(e) => setEstado(e.target.value)}><option value="activos">Activos</option><option value="inactivos">Inactivos</option><option value="todos">Todos</option></Selector>
        <span className="ml-auto self-center text-sm text-slate-600">Montos fijos activos por pago: <b>{dinero(total)}</b></span>
      </div>
      <Tarjeta>
        <Tabla columnas={['Persona', 'Concepto', 'Entidad', 'Descuento', 'Saldo', 'Vigencia', '']} vacio={!lista.length}>
          {lista.map((x) => (
            <tr key={x.id} className={cn(!x.activo && 'opacity-50')}>
              <Td><Link to={`/rrhh/empleados/${x.empleado_id}?pestana=pago`} className="font-medium text-blue-800 hover:underline">{x.empleado}</Link><span className="block text-xs text-slate-500">{x.cedula}</span></Td>
              <Td>{x.concepto}{x.referencia && <span className="block text-xs text-slate-500">Ref. {x.referencia}</span>}</Td>
              <Td>{x.entidad ?? '—'}{x.entidad_tipo && <span className="block text-xs text-slate-500">{NOMBRE_ENTIDAD[x.entidad_tipo]}</span>}</Td>
              <Td className="tabular-nums">{x.modo === 'porcentaje' ? `${x.valor} %` : dinero(x.valor)}</Td>
              <Td className="tabular-nums">{x.monto_total !== null ? `${dinero(x.saldo)} de ${dinero(x.monto_total)}` : '—'}</Td>
              <Td className="text-xs">{fechaCorta(x.desde)}{x.hasta ? ` – ${fechaCorta(x.hasta)}` : ' en adelante'}</Td>
              <Td>{!x.activo ? <Insignia>Inactivo</Insignia> : x.saldo === 0 ? <Insignia color="verde">Pagado</Insignia> : null}</Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
    </>
  );
}
