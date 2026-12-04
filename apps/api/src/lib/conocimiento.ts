// Base de conocimiento (políticas, reglamentos y procedimientos de la empresa) como contexto para la IA:
// la usan el chatbot de atención y la Consulta con IA.
import { varias, type Tx } from './db.js';

export interface Articulo { titulo: string; contenido: string }

const plano = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Artículos activos para responder `mensaje`: todos si caben en `max` caracteres;
 * si no, los más relacionados (por palabras en común con el título y el contenido).
 */
export async function politicasRelevantes(tx: Tx, mensaje: string, max = 25_000): Promise<Articulo[]> {
  const articulos = await varias<Articulo>(tx, 'select titulo, contenido from base_conocimiento where activo order by titulo');
  if (articulos.reduce((s, x) => s + x.contenido.length, 0) <= max) return articulos;
  const palabras = new Set(plano(mensaje).split(/\W+/).filter((w) => w.length > 3));
  const puntaje = (t: string) => { const x = plano(t); let n = 0; for (const w of palabras) if (x.includes(w)) n++; return n; };
  // El título pesa más que el contenido
  const ordenados = articulos.map((a) => ({ a, p: puntaje(a.titulo) * 3 + puntaje(a.contenido) })).sort((x, y) => y.p - x.p);
  const r: Articulo[] = [];
  let total = 0;
  for (const { a } of ordenados) {
    if (total + a.contenido.length > max) continue;
    total += a.contenido.length; r.push(a);
  }
  return r;
}

/** Bloque <politicas> para el prompt. */
export const textoPoliticas = (p: Articulo[]) =>
  `<politicas>${p.length ? p.map((x) => `## ${x.titulo}\n${x.contenido}`).join('\n\n') : 'La empresa aún no cargó políticas en la base de conocimiento.'}</politicas>`;
