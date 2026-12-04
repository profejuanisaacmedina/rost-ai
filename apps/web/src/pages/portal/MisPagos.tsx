import { Printer, Receipt } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Comprobante, dinero, imprimir, NOMBRE_TIPO_PLANILLA } from '../../components/Planilla';
import { Boton, Cargando, cn, Encabezado, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaCorta } from '../../lib/formato';

/** Portal: comprobantes de pago del empleado (planillas aprobadas o pagadas). */
export default function MisPagos() {
  const [lista, setLista] = useState<any[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [comp, setComp] = useState<any>(null);
  useEffect(() => { api.get('/mis-pagos').then((l) => { setLista(l); if (l[0]) setSel(l[0].planilla_id); }); }, []);
  useEffect(() => { if (sel) { setComp(null); api.get(`/mis-pagos/${sel}`).then(setComp); } }, [sel]);
  if (!lista) return <Cargando />;
  return (
    <>
      <Encabezado titulo="Mis pagos" descripcion="Tus comprobantes de pago: ingresos, descuentos de ley y otros descuentos."
        acciones={comp && <Boton variante="secundario" onClick={() => imprimir('Comprobante de pago', <Comprobante c={comp.comprobantes[0]} planilla={comp.planilla} empresa={comp.empresa} />)}>
          <Printer className="size-4" />Imprimir o guardar PDF</Boton>} />
      {!lista.length ? <Tarjeta><p className="py-6 text-center text-sm text-slate-500"><Receipt className="mx-auto mb-2 size-8 text-slate-300" />Aún no tienes comprobantes de pago.</p></Tarjeta> : (
        <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
          <Tarjeta>
            <ul className="-mx-2 space-y-1">
              {lista.map((p) => (
                <li key={p.planilla_id}>
                  <button onClick={() => setSel(p.planilla_id)} className={cn('w-full rounded-lg px-3 py-2 text-left text-sm', sel === p.planilla_id ? 'bg-blue-50 ring-1 ring-blue-200' : 'hover:bg-slate-50')}>
                    <span className="block font-medium text-slate-900">{p.descripcion}</span>
                    <span className="flex justify-between text-xs text-slate-500"><span>{NOMBRE_TIPO_PLANILLA[p.tipo]} · {fechaCorta(p.fecha_pago)}</span><b className="text-slate-700">{dinero(p.neto)}</b></span>
                  </button>
                </li>
              ))}
            </ul>
          </Tarjeta>
          {comp ? <Comprobante c={comp.comprobantes[0]} planilla={comp.planilla} empresa={comp.empresa} /> : <Cargando />}
        </div>
      )}
    </>
  );
}
