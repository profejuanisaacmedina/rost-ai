// Piezas compartidas de planilla: formato de dinero, comprobante de pago e impresión en una ventana aparte.
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { fechaCorta as fecha } from '../lib/formato';
import { cn } from './ui';

export const dinero = (n: number | string | null | undefined) =>
  `B/. ${Number(n ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const NOMBRE_ESTADO: Record<string, [string, 'gris' | 'azul' | 'verde' | 'rojo' | 'ambar']> = {
  borrador: ['Borrador', 'ambar'], aprobada: ['Aprobada', 'azul'], pagada: ['Pagada', 'verde'], anulada: ['Anulada', 'gris'],
};
export const NOMBRE_TIPO_PLANILLA: Record<string, string> = { regular: 'Regular', decimo: 'Décimo tercer mes', especial: 'Especial' };
export const NOMBRE_FRECUENCIA: Record<string, string> = { semanal: 'Semanal', quincenal: 'Quincenal', mensual: 'Mensual' };
export const NOMBRE_ENTIDAD: Record<string, string> = {
  banco: 'Banco', financiera: 'Financiera', cooperativa: 'Cooperativa', pension_alimenticia: 'Pensión alimenticia', juzgado: 'Juzgado',
  aseguradora: 'Aseguradora', sindicato: 'Sindicato', gobierno: 'Gobierno', otro: 'Otro',
};

/**
 * Imprime contenido de React en una ventana aparte con los mismos estilos de la aplicación
 * (así se imprimen varias páginas sin el menú ni las ventanas de la pantalla).
 */
export function imprimir(titulo: string, contenido: ReactNode, pagina = 'margin: 12mm') {
  const w = window.open('', '_blank', 'width=900,height=1000');
  if (!w) { alert('Permite las ventanas emergentes para imprimir.'); return; }
  const estilos = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map((n) => n.outerHTML).join('');
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${titulo}</title>${estilos}
    <style>@page { ${pagina} } body { background: white; margin: 0 } .salto { break-after: page }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact }</style></head><body><div id="r"></div></body></html>`);
  w.document.close();
  createRoot(w.document.getElementById('r')!).render(<>{contenido}</>);
  // Espera a que carguen estilos e imágenes
  setTimeout(() => { w.focus(); w.print(); }, 700);
}

type Linea = { codigo: string; nombre: string; tipo: string; cantidad: number | null; monto: number; nota?: string | null };
export interface DatosComprobante {
  nombre: string; cedula: string; codigo?: string | null; cargo?: string | null; seguro_social?: string | null; tipo_trabajador: string;
  salario_base: number; total_ingresos: number; total_descuentos: number; neto: number; forma_pago: string; banco?: string | null;
  numero_cheque?: string | null; lineas: Linea[];
}

/** Comprobante de pago (talonario) de un empleado. */
export function Comprobante({ c, planilla, empresa, className }: {
  c: DatosComprobante; planilla: { descripcion: string; desde: string; hasta: string; fecha_pago: string };
  empresa?: { nombre?: string; razon_social?: string | null; ruc?: string | null; dv?: string | null } | null; className?: string;
}) {
  const ingresos = c.lineas.filter((l) => l.tipo === 'ingreso');
  const descuentos = c.lineas.filter((l) => l.tipo !== 'ingreso');
  const fila = (l: Linea, i: number) => (
    <tr key={i} className="align-top">
      <td className="py-1 pr-2">{l.nombre}{l.cantidad ? <span className="text-slate-500"> ({l.cantidad} h)</span> : null}
        {l.nota ? <span className="block text-[11px] text-slate-500">{l.nota}</span> : null}</td>
      <td className="whitespace-nowrap py-1 pl-2 text-right tabular-nums">{dinero(l.monto)}</td>
    </tr>
  );
  return (
    <article className={cn('rounded-xl border border-slate-300 bg-white p-5 text-[13px] text-slate-800', className)}>
      <header className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
        <div>
          <p className="text-base font-bold text-slate-900">{empresa?.razon_social || empresa?.nombre}</p>
          {empresa?.ruc && <p className="text-xs text-slate-500">RUC {empresa.ruc}{empresa.dv ? ` DV ${empresa.dv}` : ''}</p>}
        </div>
        <div className="text-right">
          <p className="font-semibold text-blue-900">Comprobante de pago</p>
          <p className="text-xs text-slate-600">{planilla.descripcion}</p>
          <p className="text-xs text-slate-500">Del {fecha(planilla.desde)} al {fecha(planilla.hasta)} · pago {fecha(planilla.fecha_pago)}</p>
        </div>
      </header>
      <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 border-b border-slate-200 py-3 text-xs sm:grid-cols-4">
        <p><span className="text-slate-500">Nombre</span><br /><b>{c.nombre}</b></p>
        <p><span className="text-slate-500">Cédula</span><br />{c.cedula}</p>
        <p><span className="text-slate-500">Cargo</span><br />{c.cargo || '—'}</p>
        <p><span className="text-slate-500">{c.tipo_trabajador === 'servicios_profesionales' ? 'Honorarios' : 'Salario mensual'}</span><br />{dinero(c.salario_base)}</p>
      </div>
      <div className="grid gap-6 py-3 sm:grid-cols-2">
        <table className="h-fit w-full self-start"><thead><tr><th className="pb-1 text-left text-xs font-semibold uppercase text-emerald-700">Ingresos</th><th /></tr></thead>
          <tbody>{ingresos.map(fila)}</tbody>
          <tfoot><tr className="border-t border-slate-200 font-semibold"><td className="pt-1">Total ingresos</td><td className="whitespace-nowrap pt-1 pl-2 text-right tabular-nums">{dinero(c.total_ingresos)}</td></tr></tfoot>
        </table>
        <table className="h-fit w-full self-start"><thead><tr><th className="pb-1 text-left text-xs font-semibold uppercase text-rose-700">Descuentos</th><th /></tr></thead>
          <tbody>{descuentos.length ? descuentos.map(fila) : <tr><td className="py-1 text-slate-500">Sin descuentos</td><td /></tr>}</tbody>
          <tfoot><tr className="border-t border-slate-200 font-semibold"><td className="pt-1">Total descuentos</td><td className="whitespace-nowrap pt-1 pl-2 text-right tabular-nums">{dinero(c.total_descuentos)}</td></tr></tfoot>
        </table>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-blue-50 px-4 py-2.5">
        <span className="text-xs text-slate-600">
          {c.forma_pago === 'ach' ? `Depósito ACH${c.banco ? ` · ${c.banco}` : ''}` : c.forma_pago === 'cheque' ? `Cheque${c.numero_cheque ? ` N.° ${c.numero_cheque}` : ''}` : 'Efectivo'}
        </span>
        <span className="text-base font-bold text-blue-900">Neto a pagar: {dinero(c.neto)}</span>
      </footer>
    </article>
  );
}
