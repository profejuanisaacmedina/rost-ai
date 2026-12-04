// Cheque a escala real: datos posicionados en milímetros sobre la imagen del cheque del banco o sobre una plantilla propia.
import type { PointerEvent as EventoPuntero } from 'react';
import { cn } from './ui';

export type CampoCheque = 'numero' | 'fecha' | 'beneficiario' | 'monto' | 'letras' | 'concepto' | 'cedula';
export interface Posicion { x: number; y: number; ancho: number; tam: number; visible: boolean }
export interface FormatoCheque { id?: string; nombre: string; ancho_mm: number; alto_mm: number; campos: Record<CampoCheque, Posicion>; tiene_fondo?: boolean; activo?: boolean }
export interface DatosCheque { numero: string; fecha: string; beneficiario: string; monto: string; letras: string; concepto: string; cedula: string; empresa?: string }

export const NOMBRE_CAMPO: Record<CampoCheque, string> = {
  numero: 'Número', fecha: 'Fecha', beneficiario: 'Beneficiario', monto: 'Monto', letras: 'Monto en letras', concepto: 'Concepto', cedula: 'Cédula',
};
// Rótulos de la plantilla propia (cuando no hay imagen del banco)
const ROTULO: Partial<Record<CampoCheque, string>> = {
  numero: 'N.°', fecha: 'Fecha', beneficiario: 'Páguese a la orden de', monto: 'B/.', letras: 'La suma de', concepto: 'Concepto',
};

export const EJEMPLO: DatosCheque = {
  numero: '001024', fecha: '15/11/2026', beneficiario: 'JUAN ISAAC MEDINA DIAZ', monto: '***570.14',
  letras: 'QUINIENTOS SETENTA BALBOAS CON 14/100', concepto: 'Primera quincena de noviembre 2026', cedula: '8-833-328', empresa: 'Empresa Demo, S.A.',
};

/**
 * `escala` en píxeles por milímetro para la pantalla; sin escala se usan milímetros reales (impresión).
 * `fondo`: URL de la imagen del cheque del banco. `plantilla`: dibujar líneas y rótulos propios.
 */
export function Cheque({ formato, datos, fondo, plantilla, escala, seleccionado, alArrastrar }: {
  formato: FormatoCheque; datos: DatosCheque; fondo?: string | null; plantilla?: boolean; escala?: number;
  seleccionado?: CampoCheque | null; alArrastrar?: (campo: CampoCheque, x: number, y: number) => void;
}) {
  const u = (mm: number) => (escala ? `${mm * escala}px` : `${mm}mm`);
  const pt = (p: number) => (escala ? `${p * 0.3528 * escala}px` : `${p}pt`);
  // Ningún dato se sale del borde derecho del cheque
  const ancho = (c: Posicion) => Math.max(5, Math.min(c.ancho, formato.ancho_mm - c.x - 3));

  function arrastrar(campo: CampoCheque, e: EventoPuntero<HTMLDivElement>) {
    if (!alArrastrar || !escala) return;
    e.preventDefault();
    const inicio = { px: e.clientX, py: e.clientY, x: formato.campos[campo].x, y: formato.campos[campo].y };
    const mover = (ev: PointerEvent) => {
      const x = Math.max(0, Math.min(formato.ancho_mm - 5, inicio.x + (ev.clientX - inicio.px) / escala));
      const y = Math.max(0, Math.min(formato.alto_mm - 3, inicio.y + (ev.clientY - inicio.py) / escala));
      alArrastrar(campo, Math.round(x * 2) / 2, Math.round(y * 2) / 2);
    };
    const soltar = () => { window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); };
    window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar);
  }

  return (
    <div className="relative overflow-hidden bg-white text-black" style={{ width: u(formato.ancho_mm), height: u(formato.alto_mm), fontFamily: 'Courier New, monospace' }}>
      {fondo && <img src={fondo} alt="" className="absolute inset-0 h-full w-full object-fill" draggable={false} />}
      {!fondo && plantilla && (
        <>
          <div className="absolute rounded border border-slate-500" style={{ inset: u(2) }} />
          {datos.empresa && <div className="absolute font-bold" style={{ left: u(8), top: u(6), fontSize: pt(11), fontFamily: 'Arial, sans-serif' }}>{datos.empresa}</div>}
          <div className="absolute border-t border-slate-600 text-center" style={{ right: u(14), bottom: u(9), width: u(62), fontSize: pt(7), fontFamily: 'Arial, sans-serif' }}>Firma autorizada</div>
          {(Object.keys(formato.campos) as CampoCheque[]).filter((k) => formato.campos[k].visible && ROTULO[k]).map((k) => {
            const c = formato.campos[k];
            return (
              <div key={k}>
                <div className="absolute text-slate-600" style={{ left: u(c.x), top: u(Math.max(0, c.y - 3.6)), fontSize: pt(6.5), fontFamily: 'Arial, sans-serif' }}>{ROTULO[k]}</div>
                <div className="absolute border-b border-slate-500" style={{ left: u(c.x), top: u(c.y + c.tam * 0.3528 + 1), width: u(ancho(c)) }} />
              </div>
            );
          })}
        </>
      )}
      {(Object.keys(formato.campos) as CampoCheque[]).filter((k) => formato.campos[k].visible).map((k) => {
        const c = formato.campos[k];
        return (
          <div key={k} onPointerDown={(e) => arrastrar(k, e)}
            className={cn('absolute overflow-hidden whitespace-nowrap leading-none', alArrastrar && 'cursor-move rounded-sm outline-1 outline-dashed outline-blue-500/70 hover:bg-blue-100/40',
              seleccionado === k && 'bg-amber-100/60 outline-2 outline-amber-500')}
            style={{ left: u(c.x), top: u(c.y), width: u(ancho(c)), fontSize: pt(c.tam), fontWeight: k === 'monto' || k === 'beneficiario' ? 700 : 400 }}>
            {datos[k]}
          </div>
        );
      })}
    </div>
  );
}
