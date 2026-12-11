// Números y fechas en letras para documentos oficiales ("quince (15) días", "a los diez días del mes de diciembre del año 2026").

const UNIDADES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce',
  'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro',
  'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

/** Entero de 0 a 9999 en letras minúsculas. `apocope` para antes de un sustantivo masculino: "veintiún días", "treinta y un días". */
export function numeroLetras(n: number, apocope = false): string {
  n = Math.trunc(n);
  if (n < 0 || n > 9999) return String(n);
  let t: string;
  if (n < 30) t = UNIDADES[n];
  else if (n < 100) t = DECENAS[Math.floor(n / 10)] + (n % 10 ? ` y ${UNIDADES[n % 10]}` : '');
  else if (n === 100) t = 'cien';
  else if (n < 1000) t = `${CENTENAS[Math.floor(n / 100)]}${n % 100 ? ` ${numeroLetras(n % 100)}` : ''}`;
  else t = `${n < 2000 ? 'mil' : `${numeroLetras(Math.floor(n / 1000), true)} mil`}${n % 1000 ? ` ${numeroLetras(n % 1000)}` : ''}`;
  if (apocope) t = t.replace(/veintiuno$/, 'veintiún').replace(/(^| )uno$/, '$1un');
  return t;
}

/** Cantidad con letras y número: "quince (15)". Con decimales (p. ej. 2.5) se deja solo el número. */
export const cantidadLetras = (n: number) => (Number.isInteger(n) ? `${numeroLetras(n, true)} (${n})` : String(n));

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "2026-12-10" → "10 de diciembre de 2026". */
export function fechaTexto(iso: string | null | undefined): string {
  if (!iso) return '';
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${a}`;
}

/** "2026-12-10" → "a los diez días del mes de diciembre del año 2026" ("al primer día" para el 1). */
export function fechaLetras(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d === 1 ? 'al primer día' : `a los ${numeroLetras(d, true)} días`} del mes de ${MESES[m - 1]} del año ${a}`;
}

/** Suma meses a una fecha ISO (sin pasarse de fin de mes) y devuelve ISO. */
export function sumarMeses(iso: string, meses: number): string {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12), mes = total % 12;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

export const sumarDias = (iso: string, dias: number) => new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + dias * 86400000).toISOString().slice(0, 10);
