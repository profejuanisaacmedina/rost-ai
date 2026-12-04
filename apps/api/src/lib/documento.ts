// Forma única de escribir un número de documento, para que la misma persona no quede registrada dos veces
// (igual que en Visitas-QR).

export type TipoDocumento = 'cedula' | 'pasaporte' | 'otro';

/**
 * Cédula panameña: provincia-tomo-asiento sin ceros a la izquierda ('08-0123-04567' → '8-123-4567', 'pe 12 345' → 'PE-12-345').
 * Pasaporte y otros: mayúsculas, sin espacios ni rellenos '<' de la MRZ.
 */
export function normalizarDocumento(tipo: TipoDocumento, numero: string): string {
  const n = numero.trim().toUpperCase();
  if (tipo === 'cedula') {
    const partes = n.split(/[\s\-–—]+/).filter(Boolean);
    if (partes.length === 3 && /^[0-9A-Z]{1,4}$/.test(partes[0]) && /^\d+$/.test(partes[1]) && /^\d+$/.test(partes[2])) {
      const quitarCeros = (p: string) => (/^\d+$/.test(p) ? String(Number(p)) : p);
      return partes.map(quitarCeros).join('-');
    }
    return n.replace(/\s+/g, '');
  }
  return n.replace(/[\s<]+/g, '');
}

/** Formas posibles de un número escrito sin saber si es cédula o pasaporte (para buscar). */
export const variantesDocumento = (numero: string) =>
  [...new Set([normalizarDocumento('cedula', numero), normalizarDocumento('pasaporte', numero), numero.trim().toUpperCase()])].filter((x) => x.length >= 2);
