export const TIPO_MARCACION: Record<string, string> = {
  entrada: 'Entrada',
  inicio_almuerzo: 'Inicio de almuerzo',
  fin_almuerzo: 'Fin de almuerzo',
  salida: 'Salida',
};
export const TIPO_CORTO: Record<string, string> = {
  entrada: 'Entrada', inicio_almuerzo: 'Almuerzo', fin_almuerzo: 'Regreso', salida: 'Salida',
};
export const COLOR_TIPO: Record<string, 'azul' | 'ambar' | 'verde' | 'gris'> = {
  entrada: 'verde', inicio_almuerzo: 'ambar', fin_almuerzo: 'azul', salida: 'gris',
};

/** Fecha local AAAA-MM-DD. */
export function hoyISO(d = new Date()) {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function sumarDias(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return hoyISO(d);
}
export const fechaLarga = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('es-PA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fechaCorta = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('es-PA', { day: '2-digit', month: 'short', year: 'numeric' });
export const fechaHora = (v: string | null) => (v ? new Date(v).toLocaleString('es-PA', { dateStyle: 'medium', timeStyle: 'short', hour12: true }) : '—');
export const nombreCompleto = (e: { nombres: string; apellidos: string }) => `${e.nombres} ${e.apellidos}`;

/** "14:05", "14:05:33" o "2026-01-01 14:05:33" -> "2:05 p. m." */
export function hora12(h?: string | null): string {
  if (!h) return '—';
  const t = h.length > 8 ? h.slice(11, 16) : h;
  const [hh, mm] = t.split(':').map(Number);
  if (Number.isNaN(hh)) return h;
  return `${hh % 12 === 0 ? 12 : hh % 12}:${String(mm ?? 0).padStart(2, '0')} ${hh < 12 ? 'a. m.' : 'p. m.'}`;
}

/** Fecha y hora local de la empresa tal como la da la API ("2026-01-01 14:05:33") -> "01 ene 2026, 2:05 p. m." */
export const fechaHoraLocal = (v?: string | null) => (v ? `${fechaCorta(v)}, ${hora12(v)}` : '—');
export const fechaDiaMes = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('es-PA', { day: 'numeric', month: 'short' });

/** 95 -> "1 h 35 min" */
export function duracion(min?: number | null): string {
  if (min == null || Number.isNaN(min)) return '—';
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}
export const numero = (n?: number | null, dec = 0) => (n == null ? '—' : n.toLocaleString('es-PA', { maximumFractionDigits: dec, minimumFractionDigits: dec }));
export const porcentaje = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : '—');

export const TIPO_DOC: Record<string, string> = { cedula: 'Cédula', pasaporte: 'Pasaporte', otro: 'Otro' };
export const DIA_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
