// Feriados y días de duelo nacional de Panamá (Código de Trabajo, art. 46, y leyes posteriores).
// IMPORTANTE: validar cada año con Asesoría Legal y los decretos del Ejecutivo (p. ej., días puente).
// Regla aplicada: si un feriado nacional cae domingo, el lunes siguiente es día de descanso.
import type { Tx } from './db.js';

export interface Feriado { fecha: string; nombre: string; tipo: 'nacional' | 'duelo' | 'puente' }

/** Domingo de Pascua (algoritmo de Gauss / Meeus). */
function pascua(anio: number): Date {
  const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(anio, mes - 1, dia));
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const mas = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export function feriadosPanama(anio: number): Feriado[] {
  const p = pascua(anio);
  const fijos: [number, number, string, Feriado['tipo']][] = [
    [1, 1, 'Año Nuevo', 'nacional'],
    [1, 9, 'Día de los Mártires', 'duelo'],
    [5, 1, 'Día del Trabajo', 'nacional'],
    [11, 3, 'Separación de Panamá de Colombia', 'nacional'],
    [11, 4, 'Día de los Símbolos Patrios', 'nacional'],
    [11, 5, 'Día de la Consolidación de la Separación (Colón)', 'nacional'],
    [11, 10, 'Primer Grito de Independencia (Villa de Los Santos)', 'nacional'],
    [11, 28, 'Independencia de Panamá de España', 'nacional'],
    [12, 8, 'Día de las Madres', 'nacional'],
    [12, 20, 'Día de Duelo Nacional', 'duelo'],
    [12, 25, 'Navidad', 'nacional'],
  ];
  const lista: Feriado[] = fijos.map(([m, d, nombre, tipo]) => ({ fecha: iso(new Date(Date.UTC(anio, m - 1, d))), nombre, tipo }));
  lista.push(
    { fecha: iso(mas(p, -48)), nombre: 'Lunes de Carnaval', tipo: 'puente' },
    { fecha: iso(mas(p, -47)), nombre: 'Martes de Carnaval', tipo: 'nacional' },
    { fecha: iso(mas(p, -2)), nombre: 'Viernes Santo', tipo: 'duelo' },
  );
  // Feriado nacional en domingo: se descansa el lunes siguiente
  for (const f of [...lista]) {
    const d = new Date(`${f.fecha}T12:00:00Z`);
    if (f.tipo === 'nacional' && d.getUTCDay() === 0) lista.push({ fecha: iso(mas(d, 1)), nombre: `${f.nombre} (se descansa el lunes)`, tipo: 'nacional' });
  }
  return lista.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Carga los feriados de Panamá de un año para una empresa (no duplica). Devuelve cuántos agregó. */
export async function cargarFeriados(tx: Tx, empresaId: string, anio: number): Promise<number> {
  let n = 0;
  for (const f of feriadosPanama(anio)) {
    const r = await tx.query('insert into feriados (empresa_id, fecha, nombre, tipo) values ($1, $2, $3, $4) on conflict do nothing',
      [empresaId, f.fecha, f.nombre, f.tipo]);
    n += r.rowCount ?? 0;
  }
  return n;
}

/** Datos predeterminados de una empresa nueva: procesos, catálogos, jornadas, secuencia y feriados. */
export async function inicializarEmpresa(tx: Tx, empresaId: string) {
  await tx.query('select crear_procesos_predeterminados($1)', [empresaId]);
  await tx.query('select crear_catalogos_predeterminados($1)', [empresaId]);
  await tx.query('select crear_licencias_predeterminadas($1)', [empresaId]);
  await tx.query('select crear_planilla_predeterminada($1)', [empresaId]);
  await tx.query('select crear_predeterminados_009($1)', [empresaId]);
  await tx.query('select crear_predeterminados_010($1)', [empresaId]);
  await tx.query('select crear_predeterminados_011($1)', [empresaId]);
  await tx.query('select crear_predeterminados_014($1)', [empresaId]);
  const anio = new Date().getFullYear();
  await cargarFeriados(tx, empresaId, anio);
  await cargarFeriados(tx, empresaId, anio + 1);
}
