// Lectura de documentos de identidad de Panamá:
//  · Cédula (Tribunal Electoral): el QR del reverso trae los datos separados por "|":
//    cédula | nombres | apellidos | nombre usual | sexo | lugar de nacimiento | nacimiento (dd-mm-aaaa) | nacionalidad |
//    … | donante | expedida | expira | serie
//  · Licencia de conducir (ATTT): el código PDF417 del reverso trae los datos separados por "|":
//    cédula | n.º de licencia | nombres | apellidos | trámite | residencia | oficina | nacionalidad |
//    nacimiento (dd/mm/aaaa) | vence (dd/mm/aaaa) | expedida (dd/mm/aaaa) | clase | funcionario
//  · Pasaporte: zona de lectura mecánica (MRZ, formato TD3 de 2 líneas × 44), leída con un lector o por OCR.
//    La 2.ª línea se valida con sus dígitos de control y trae el número personal (la cédula en los pasaportes panameños).

export interface DatosDocumento {
  tipo: 'cedula' | 'pasaporte' | 'otro';
  numero: string;                 // cédula o número de pasaporte
  nombres?: string;
  apellidos?: string;
  cedula?: string;                // del pasaporte (número personal)
  sexo?: 'M' | 'F';
  nacimiento?: string;            // AAAA-MM-DD
  nacionalidad?: string;
  lugar_nacimiento?: string;
  vence?: string;                 // AAAA-MM-DD
  revisar_nombres?: boolean;      // nombres leídos por OCR: conviene confirmarlos
  texto: string;
}

export const CEDULA = /\b(?:[1-9]|1[0-3]|PE|E|N)(?:AV|PI)?-\d{1,4}-\d{1,6}\b/i;

const iso = (d: string, m: string, a: string) => `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
const nombrePropio = (s: string) => s.trim().toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());

/** QR de la cédula panameña (Tribunal Electoral). */
function cedulaTE(t: string): DatosDocumento | null {
  const p = t.split('|');
  if (p.length < 8 || !CEDULA.test(p[0].trim())) return null;
  const fecha = (s?: string) => { const m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec((s ?? '').trim()); return m ? iso(m[1], m[2], m[3]) : undefined; };
  const sexo = p[4]?.trim().toUpperCase();
  return {
    tipo: 'cedula', numero: p[0].trim().toUpperCase(), nombres: nombrePropio(p[1]), apellidos: nombrePropio(p[2]),
    sexo: sexo === 'M' || sexo === 'F' ? sexo : undefined, lugar_nacimiento: p[5]?.trim() || undefined,
    nacimiento: fecha(p[6]), nacionalidad: p[7]?.trim() || undefined, vence: fecha(p[15]), texto: t,
  };
}

/**
 * QR nuevo del reverso de la cédula (Dirección Nacional de Cedulación): texto con "|", fechas en AAAAMMDD.
 * Ej.: 8-853-1879|Jose Alexis|Galvez Palacio||M|PANAMÁ|19911205|PANAMEÑA|20250306|20290325|A11003523
 */
function cedulaDNC(t: string): DatosDocumento | null {
  const p = t.split('|');
  if (p.length < 10 || !CEDULA.test(p[0].trim())) return null;
  const f = (s?: string) => { const m = /^(\d{4})(\d{2})(\d{2})$/.exec((s ?? '').trim()); return m && +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${m[2]}-${m[3]}` : undefined; };
  const nacimiento = f(p[6]);
  if (!nacimiento) return null;                          // distingue del formato viejo (fechas DD-MM-AAAA)
  const sexo = p[4]?.trim().toUpperCase();
  const nal = (p[7] ?? '').trim();
  const vence = [f(p[8]), f(p[9])].filter(Boolean).sort().at(-1); // la más tardía (vencimiento, no expedición)
  return {
    tipo: 'cedula', numero: p[0].trim().toUpperCase(), nombres: nombrePropio(p[1]), apellidos: nombrePropio(p[2]),
    sexo: sexo === 'M' || sexo === 'F' ? sexo : undefined, lugar_nacimiento: p[5]?.trim() || undefined,
    nacimiento, nacionalidad: /PANAME/i.test(nal) ? 'Panameña' : (nal || undefined), vence, texto: t,
  };
}

/**
 * PDF417 del reverso de la licencia de conducir panameña (ATTT). Los datos vienen exactos (no es OCR).
 * El número que identifica a la persona es su cédula, por eso se registra como cédula.
 */
function licenciaConducir(t: string): DatosDocumento | null {
  const p = t.split('|');
  if (p.length < 11) return null;
  const ced = p[0].trim();
  const serie = (p[1] ?? '').trim();                         // n.º de licencia: distingue este formato del QR de la cédula
  const fecha = (s?: string) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((s ?? '').trim()); return m ? iso(m[1], m[2], m[3]) : undefined; };
  const nacimiento = fecha(p[8]);
  if (!CEDULA.test(ced) || !/^\d{5,}$/.test(serie) || !nacimiento) return null;
  const limpiar = (s?: string) => nombrePropio((s ?? '').replace(/_/g, ' '));
  const nal = (p[7] ?? '').replace(/_/g, ' ').trim();        // "PANAME?A"/"PANAMEÑA"/"PANAMENA" según cómo se decodifique la ñ
  const nacionalidad = /PANAME/i.test(nal) ? 'Panameña' : nal ? nombrePropio(nal.replace(/[^\p{L} ]/gu, '')) : undefined;
  const vence = [fecha(p[9]), fecha(p[10])].filter(Boolean).sort().at(-1); // la más tardía (vencimiento, no expedición)
  return {
    tipo: 'cedula', numero: ced.toUpperCase(), nombres: limpiar(p[2]), apellidos: limpiar(p[3]),
    nacimiento, nacionalidad, vence, texto: t,
  };
}

// ----------------------------------------------------------------- MRZ (pasaporte)
const valor = (c: string) => (c === '<' ? 0 : c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 : c.charCodeAt(0) - 55);
export const digitoControl = (s: string) => String([...s].reduce((t, c, i) => t + valor(c) * [7, 3, 1][i % 3], 0) % 10);

const A_DIGITO: Record<string, string> = { O: '0', D: '0', Q: '0', U: '0', I: '1', L: '1', Z: '2', S: '5', G: '6', B: '8', T: '7' };
const A_LETRA: Record<string, string> = { '0': 'O', '1': 'I', '2': 'Z', '5': 'S', '6': 'G', '8': 'B' };
const digitos = (s: string) => [...s].map((c) => A_DIGITO[c] ?? c).join('');
const letras = (s: string) => [...s].map((c) => A_LETRA[c] ?? c).join('');
/** Dígitos que el OCR confunde entre sí. */
const CONFUSIONES: Record<string, string> = { '0': '689', '1': '74', '2': '7', '3': '85', '4': '19', '5': '63', '6': '508', '7': '12', '8': '3069', '9': '804' };
const fechaValida = (s: string) => /^\d{6}$/.test(s) && +s.slice(2, 4) >= 1 && +s.slice(2, 4) <= 12 && +s.slice(4, 6) >= 1 && +s.slice(4, 6) <= 31;

/** Variantes del número de documento intercambiando letras y dígitos que el OCR confunde. */
function variantesNumero(s: string): string[] {
  const opciones = [...s].map((c) => [...new Set([c, A_DIGITO[c] ?? c, A_LETRA[c] ?? c, c === 'D' || c === 'Q' ? 'O' : c])]);
  let r = [''];
  for (const o of opciones) { r = r.flatMap((p) => o.map((c) => p + c)); if (r.length > 4096) break; }
  // Primero los que parecen "letras y luego dígitos" (PA0735566)
  const forma = (x: string) => (/^[A-Z]{1,3}\d+$/.test(x) ? 0 : /^[A-Z0-9]+$/.test(x) ? 1 : 2);
  return r.sort((a, b) => forma(a) - forma(b));
}

interface Linea2 { numero: string; nacionalidad: string; nacimiento: string; sexo: string; vence: string; personal: string }

/** Valida una 2.ª línea de exactamente 44 caracteres; corrige confusiones típicas del OCR. */
function validarLinea2(l: string): Linea2 | null {
  if (l.length !== 44) return null;
  const nac = letras(l.slice(10, 13));
  let nacim = digitos(l.slice(13, 19)), cdNac = digitos(l[19]);
  const sexo = l[20] === 'M' || l[20] === 'F' ? l[20] : '<';
  let vence = digitos(l.slice(21, 27)), cdVence = digitos(l[27]);
  const personal = l.slice(28, 42).replace(/[KL]/g, '<');
  const cdPers = digitos(l[42]), cdFinal = digitos(l[43]);
  const cdNum = digitos(l[9]);
  const numero = variantesNumero(l.slice(0, 9)).find((n) => digitoControl(n) === cdNum);
  if (!numero) return null;
  const compuesto = () => digitoControl(numero + cdNum + nacim + cdNac + vence + cdVence + personal + cdPers) === cdFinal;
  // Una fecha con un dígito mal leído: se corrige solo si queda una única opción que cumple su control, el control final,
  // es plausible y cambia un dígito que el OCR suele confundir (5↔6, 3↔8, 1↔7…)
  const hoy = new Date(), aa = hoy.getFullYear() % 100;
  const plausible = (f: string, esVence: boolean) => esVence
    ? Math.abs(2000 + +f.slice(0, 2) - hoy.getFullYear()) <= 11
    : !(+f.slice(0, 2) <= aa && new Date(`20${f.slice(0, 2)}-${f.slice(2, 4)}-${f.slice(4, 6)}`) > hoy);
  const corregir = (f: string, cd: string, esVence: boolean, poner: (x: string) => void) => {
    if (digitoControl(f) === cd && fechaValida(f) && plausible(f, esVence)) return true;
    const ok: [string, boolean][] = [];
    for (let i = 0; i < 6; i++) for (let d = 0; d <= 9; d++) {
      const x = f.slice(0, i) + d + f.slice(i + 1);
      if (x !== f && fechaValida(x) && plausible(x, esVence) && digitoControl(x) === cd) {
        poner(x);
        if (compuesto()) ok.push([x, (CONFUSIONES[f[i]] ?? '').includes(String(d))]);
      }
    }
    const elegidos = ok.length === 1 ? ok : ok.filter(([, c]) => c);
    poner(elegidos.length === 1 ? elegidos[0][0] : f);
    return elegidos.length === 1;
  };
  if (!corregir(nacim, cdNac, false, (x) => { nacim = x; })) return null;
  if (!corregir(vence, cdVence, true, (x) => { vence = x; })) return null;
  if (digitoControl(personal) !== cdPers && personal.replace(/</g, '') !== '') return null;
  if (!compuesto()) return null;
  return { numero: numero.replace(/<+$/, ''), nacionalidad: nac, nacimiento: nacim, sexo, vence, personal };
}

/** Busca la 2.ª línea entre las líneas leídas; prueba a quitar o añadir un carácter si la longitud no cuadra. */
function buscarLinea2(lineas: string[]): Linea2 | null {
  for (const bruta of lineas) {
    const l = bruta.replace(/[^A-Z0-9<]/g, '');
    if (l.length < 42 || l.length > 47) continue;
    const r = validarLinea2(l);
    if (r) return r;
    // Solo se quitan caracteres que suelen ser ruido (K, L o < en la zona del número personal) o se agregan "<" ahí mismo
    const candidatas = new Set<string>();
    const quitables = [...l].map((c, i) => (i >= 27 && /[<KL]/.test(c) ? i : -1)).filter((i) => i >= 0);
    quitables.sort((i, j) => (l[i] === '<' ? 1 : 0) - (l[j] === '<' ? 1 : 0)); // primero las K y L
    if (l.length === 45) for (const i of quitables) candidatas.add(l.slice(0, i) + l.slice(i + 1));
    if (l.length === 46) for (const i of quitables) for (const j of quitables) if (j > i) candidatas.add(l.slice(0, i) + l.slice(i + 1, j) + l.slice(j + 1));
    if (l.length < 44) for (let i = 28; i <= Math.min(l.length, 42); i++) candidatas.add(l.slice(0, i) + '<'.repeat(44 - l.length) + l.slice(i));
    // Entre las que validan, la preferida es la que deja un número personal con forma de cédula (8<833<328)
    const validas = [...candidatas].filter((x) => x.length === 44).map(validarLinea2).filter((v): v is Linea2 => !!v);
    const conCedula = validas.find((v) => /^[0-9A-Z]{1,4}<\d{1,4}<\d{1,6}<*$/.test(v.personal));
    if (conCedula || validas[0]) return conCedula ?? validas[0];
  }
  return null;
}

const siglo = (aa: string, futuro: boolean) => {
  const a = +aa, actual = new Date().getFullYear() % 100;
  return (futuro ? a < 70 : a <= actual) ? 2000 + a : 1900 + a;
};
const fechaMrz = (s: string, futuro: boolean) => `${siglo(s.slice(0, 2), futuro)}-${s.slice(2, 4)}-${s.slice(4, 6)}`;

/**
 * Corrige una palabra del nombre: una K o L inicial seguida de consonante es un "<" mal leído (KJUAN → JUAN),
 * y una K en medio de una palabra larga suele separar dos nombres (JUANKISAAC → JUAN ISAAC).
 */
function palabra(w: string): string[] {
  if (w.length > 3 && /^[KL][^AEIOURHLYW]/.test(w)) w = w.slice(1);
  if (w.length >= 9) {
    for (let i = 3; i <= w.length - 3; i++) {
      if (w[i] === 'K' && /[AEIOUNLRSZ]$/.test(w.slice(0, i)) && /^[A-Z]{3,}$/.test(w.slice(i + 1))) return [w.slice(0, i), ...palabra(w.slice(i + 1))];
    }
  }
  return [w];
}

/** Nombres de la 1.ª línea (mejor esfuerzo: el OCR a veces lee "<" como K o L). */
function nombresLinea1(l1: string): { apellidos: string; nombres: string } | null {
  const m = /P[<KL]{1,2}([A-Z]{3})([A-Z<]+)/.exec(l1.replace(/[^A-Z<]/g, ''));
  if (!m) return null;
  let campo = m[2];
  // Si sobran caracteres (la línea mide 44), las K o L pegadas a un "<" son ruido del OCR
  let sobran = 5 + campo.length - 44;
  while (sobran > 0) {
    const i = campo.search(/<[KL](?=[A-Z])/);
    if (i < 0) break;
    campo = campo[i] === '<' ? campo.slice(0, i + 1) + campo.slice(i + 2) : campo.slice(0, i) + campo.slice(i + 1);
    sobran--;
  }
  // Relleno final: desde el primer "<" de la cola formada solo por <, K o L
  const cola = /[<KL]*$/.exec(campo)![0];
  const corte = cola.indexOf('<');
  if (corte >= 0) campo = campo.slice(0, campo.length - cola.length + corte);
  else if (cola.length >= 4) {
    // Conserva la L final de nombres como Yitzel, Isabel, Daniel (vocal + L)
    const conservar = cola[0] === 'L' && /[AEIOU]$/.test(campo.slice(0, campo.length - cola.length)) ? 1 : 0;
    campo = campo.slice(0, campo.length - cola.length + conservar);
  }
  const [ap, ...resto] = campo.split('<<');
  const limpio = (s: string) => nombrePropio(s.split('<').filter(Boolean).flatMap(palabra).join(' '));
  return { apellidos: limpio(ap), nombres: limpio(resto.join('<')) };
}

/** Interpreta texto MRZ (de un lector o del OCR). */
export function interpretarMrz(texto: string): DatosDocumento | null {
  const lineas = texto.toUpperCase().replace(/\r/g, '').split('\n').map((l) => l.replace(/\s/g, '')).filter((l) => l.length >= 20);
  const l2 = buscarLinea2(lineas);
  if (!l2) return null;
  const l1 = lineas.find((l) => /^P[<KL]/.test(l)) ?? '';
  const n = nombresLinea1(l1);
  const p = l2.personal.replace(/<+$/, '');
  // En los pasaportes panameños el número personal es la cédula: "8<833<328" → 8-833-328
  const cedula = /^[0-9A-Z]{1,4}<\d{1,4}<\d{1,6}$/.test(p) ? p.replace(/</g, '-') : undefined;
  return {
    tipo: 'pasaporte', numero: l2.numero, apellidos: n?.apellidos, nombres: n?.nombres, cedula, sexo: l2.sexo === '<' ? undefined : l2.sexo as 'M' | 'F',
    nacimiento: fechaMrz(l2.nacimiento, false), vence: fechaMrz(l2.vence, true), nacionalidad: l2.nacionalidad,
    revisar_nombres: true, texto,
  };
}

/** Interpreta lo leído de un código QR, de barras o de la MRZ de una cédula o un pasaporte. */
export function interpretarDocumento(texto: string): DatosDocumento {
  const t = texto.trim();
  const lic = licenciaConducir(t);           // licencia de conducir (PDF417): se prueba antes que la cédula (ambos empiezan por la cédula)
  if (lic) return lic;
  const dnc = cedulaDNC(t);                   // cédula nueva (QR de la DNC, fechas AAAAMMDD): antes del formato viejo
  if (dnc) return dnc;
  const te = cedulaTE(t);
  if (te) return te;
  if (/P[<KL][A-Z]{3}/.test(t.toUpperCase())) {
    const m = interpretarMrz(t);
    if (m) return { ...m, revisar_nombres: false }; // de un lector de MRZ los nombres vienen exactos
  }
  const ced = t.match(CEDULA);
  const partes = t.split(/[|;\n\t]+/).map((x) => x.trim()).filter((x) => /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' ]{3,}$/.test(x));
  if (ced) return { tipo: 'cedula', numero: ced[0].toUpperCase(), nombres: partes[0], apellidos: partes[1], texto: t };
  return { tipo: 'otro', numero: t.length <= 30 ? t.toUpperCase() : '', texto: t };
}
