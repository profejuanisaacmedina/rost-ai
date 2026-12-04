// Base de conocimiento (políticas, reglamentos y procedimientos de la empresa) como contexto para la IA:
// la usan el chatbot de atención y la Consulta con IA.
// Si todo cabe, se envía completo. Si no, los documentos se parten en fragmentos (por artículo / capítulo / párrafos)
// y se envían los fragmentos más relacionados con la pregunta: así un reglamento largo no se queda fuera.
import { varias, type Tx } from './db.js';

export interface Articulo { titulo: string; contenido: string }

const plano = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const VACIAS = new Set(('para como cual cuales cuando donde desde entre esta este estos estas esos esas sobre segun tiene tienen hace hacer puedo puede '
  + 'debo debe deben dice dicen quien quienes cuanto cuantos cuanta cuantas porque pero tambien todo todos toda todas ante bajo hasta tras mismo misma '
  + 'cada otro otra otros otras sera seran hay esto eso aquel aquella ellos ellas usted nuestro nuestra empresa favor gracias informacion').split(' '));

/** Raíces de las palabras de la pregunta ("tardanzas" → "tardan", "justifican" → "justif"). */
export function raices(t: string): string[] {
  return [...new Set(plano(t).split(/[^a-z0-9ñ]+/).filter((w) => w.length > 3 && !VACIAS.has(w)).map((w) => w.slice(0, 6)))];
}

const ENCABEZADO = /^\s*(art[ií]culo|art\.|cap[ií]tulo|secci[oó]n|t[ií]tulo\s+[ivxlc\d]|par[aá]grafo|\d+(\.\d+)*[.)]\s+[A-ZÁÉÍÓÚÑ])/i;
const TAM_FRAGMENTO = 1500;

/** Parte un documento en fragmentos de ~1500 caracteres, cortando preferentemente donde empieza un artículo o capítulo. */
export function fragmentar(contenido: string): string[] {
  const lineas = contenido.split(/\r?\n/);
  const r: string[] = [];
  let actual = '';
  for (const l of lineas) {
    if (actual.length > 300 && (ENCABEZADO.test(l) || actual.length + l.length > TAM_FRAGMENTO)) { r.push(actual.trim()); actual = ''; }
    // Una línea larguísima (texto pegado sin saltos) se corta por frases
    if (l.length > TAM_FRAGMENTO) {
      for (const f of l.match(new RegExp(`[^]{1,${TAM_FRAGMENTO}}(?:[.;:](?=\\s)|$)`, 'g')) ?? [l]) {
        if (actual.length + f.length > TAM_FRAGMENTO && actual) { r.push(actual.trim()); actual = ''; }
        actual += f;
      }
      actual += '\n';
    } else actual += l + '\n';
  }
  if (actual.trim()) r.push(actual.trim());
  return r;
}

/** Artículos activos para responder `mensaje`, sin pasar de `max` caracteres. */
export async function politicasRelevantes(tx: Tx, mensaje: string, max = 25_000): Promise<Articulo[]> {
  const articulos = await varias<Articulo>(tx, 'select titulo, contenido from base_conocimiento where activo order by titulo');
  return elegirPoliticas(articulos, mensaje, max);
}

export function elegirPoliticas(articulos: Articulo[], mensaje: string, max: number): Articulo[] {
  if (articulos.reduce((s, x) => s + x.contenido.length, 0) <= max) return articulos;
  const buscadas = raices(mensaje);
  const frags = articulos.flatMap((a, ia) => fragmentar(a.contenido).map((texto, i) => ({ ia, i, texto, plano: plano(texto) })));
  // Peso de cada palabra: las raras (que aparecen en pocos fragmentos) valen más
  const peso = new Map(buscadas.map((w) => {
    const df = frags.filter((f) => f.plano.includes(w)).length;
    return [w, df ? Math.log(1 + frags.length / df) : 0];
  }));
  const enTitulo = articulos.map((a) => buscadas.filter((w) => plano(a.titulo).includes(w)));
  const puntuados = frags.map((f) => {
    let p = 0;
    for (const w of buscadas) {
      const veces = f.plano.split(w).length - 1;
      if (veces) p += peso.get(w)! * (1 + Math.min(veces, 4) * 0.5);
    }
    // Si la pregunta nombra el documento ("el reglamento"), sus fragmentos con coincidencias suben
    if (p > 0) p += enTitulo[f.ia].length * 0.5;
    return { ...f, p };
  }).filter((f) => f.p > 0).sort((x, y) => y.p - x.p);

  const elegidos: typeof puntuados = [];
  let total = 0;
  for (const f of puntuados) {
    if (total + f.texto.length > max) continue;
    elegidos.push(f); total += f.texto.length;
  }
  // Sin coincidencias (p. ej. "hola"): los documentos cortos completos, como antes
  if (!elegidos.length) {
    const r: Articulo[] = [];
    for (const a of [...articulos].sort((x, y) => x.contenido.length - y.contenido.length)) {
      if (total + a.contenido.length > max) continue;
      r.push(a); total += a.contenido.length;
    }
    return r;
  }
  // Se devuelven agrupados por documento y en el orden original del texto
  return articulos.flatMap((a, ia) => {
    const de = elegidos.filter((f) => f.ia === ia).sort((x, y) => x.i - y.i);
    if (!de.length) return [];
    const partes = de.map((f, k) => (k > 0 && f.i !== de[k - 1].i + 1 ? '[…]\n' : '') + f.texto);
    return [{ titulo: a.titulo, contenido: (de[0].i > 0 ? '[…]\n' : '') + partes.join('\n') }];
  });
}

/** Bloque <politicas> para el prompt. */
export const textoPoliticas = (p: Articulo[]) =>
  `<politicas>${!p.length ? 'La empresa aún no cargó políticas en la base de conocimiento.'
    : (p.some((x) => x.contenido.includes('[…]')) ? 'De los documentos largos se incluyen solo los fragmentos relacionados con la pregunta ([…] marca texto omitido).\n\n' : '')
      + p.map((x) => `## ${x.titulo}\n${x.contenido}`).join('\n\n')}</politicas>`;
