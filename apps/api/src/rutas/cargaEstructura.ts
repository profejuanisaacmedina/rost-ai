// Carga desde Excel de las dependencias (sedes, sucursales…) y del organigrama (direcciones, departamentos, secciones).
// Igual que la carga de empleados: las columnas se reconocen por su título, primero se muestra una vista previa con los
// errores de cada fila y luego se confirma. Se reconoce si ya existe (por código y si no, por nombre) para actualizarla,
// y la jerarquía se arma con la columna "superior" (nombre o código de otra fila del archivo o de una ya creada).
import ExcelJS from 'exceljs';
import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { abrirLibro, darFormatoEncabezado, leerTabla, normalizar, numeroCelda, siNo, texto, TIPO_XLSX, type Valor } from '../lib/excel.js';
import { cuerpo, error } from '../lib/http.js';

export const cargaEstructura = new Hono<Vars>();
cargaEstructura.use('*', requiereSesion, requierePermiso('estructura.gestionar'));

const MAX_FILAS = 2000;
type Entidad = 'dependencias' | 'unidades';
const entidadValida = (e: string) => {
  if (e !== 'dependencias' && e !== 'unidades') throw error(404, 'Ruta no encontrada');
  return e as Entidad;
};

// ------------------------------------------------------------------ Columnas
type Clave = 'nombre' | 'codigo' | 'tipo' | 'superior' | 'activo'
  | 'provincia' | 'distrito' | 'corregimiento' | 'lugar' | 'edificio' | 'piso' | 'local' | 'direccion'
  | 'telefonos' | 'correos' | 'ruc' | 'razon_comercial' | 'lat' | 'lng' | 'geocerca' | 'radio'
  | 'responsable' | 'secretaria';
interface Columna { clave: Clave; titulo: string; otros?: string[]; ancho: number; obligatoria?: boolean; texto?: boolean; ayuda: string }

const TIPOS_DEP: Record<string, string> = { sede: 'Sede', sucursal: 'Sucursal', instalacion: 'Instalación', oficina: 'Oficina', otro: 'Otro' };
const TIPOS_UNI: Record<string, string> = { direccion: 'Dirección', departamento: 'Departamento', seccion: 'Sección', otro: 'Otro' };

const COLUMNAS: Record<Entidad, Columna[]> = {
  dependencias: [
    { clave: 'nombre', titulo: 'Nombre', otros: ['dependencia', 'nombre de la dependencia', 'sede'], ancho: 32, obligatoria: true, ayuda: 'Nombre de la sede, sucursal o instalación.' },
    { clave: 'codigo', titulo: 'Código', otros: ['codigo', 'cod.'], ancho: 12, texto: true, ayuda: 'Opcional. Si coincide con una dependencia ya creada (o, sin código, el nombre), se actualiza esa.' },
    { clave: 'tipo', titulo: 'Tipo', ancho: 13, ayuda: 'Sede, Sucursal, Instalación, Oficina u Otro. Si se deja vacío: Sede (u Oficina si tiene superior).' },
    { clave: 'superior', titulo: 'Depende de', otros: ['dependencia superior', 'superior', 'padre'], ancho: 26,
      ayuda: 'Opcional. Nombre o código de la dependencia de la que depende (de este archivo o ya creada).' },
    { clave: 'provincia', titulo: 'Provincia', ancho: 16, ayuda: 'Provincia o comarca de Panamá (ver hoja "Ubicaciones").' },
    { clave: 'distrito', titulo: 'Distrito', ancho: 18, ayuda: 'Distrito de esa provincia.' },
    { clave: 'corregimiento', titulo: 'Corregimiento', ancho: 20, ayuda: 'Corregimiento de ese distrito.' },
    { clave: 'lugar', titulo: 'Lugar o barriada', otros: ['lugar', 'barriada', 'urbanizacion'], ancho: 22, ayuda: 'Opcional.' },
    { clave: 'edificio', titulo: 'Edificio', ancho: 20, ayuda: 'Opcional.' },
    { clave: 'piso', titulo: 'Piso', ancho: 8, texto: true, ayuda: 'Opcional.' },
    { clave: 'local', titulo: 'Local', otros: ['oficina no.', 'local no.'], ancho: 9, texto: true, ayuda: 'Opcional.' },
    { clave: 'direccion', titulo: 'Dirección', otros: ['direccion exacta', 'direccion completa'], ancho: 36, ayuda: 'Opcional. Referencias para llegar.' },
    { clave: 'telefonos', titulo: 'Teléfonos', otros: ['telefono', 'telefonos'], ancho: 20, texto: true, ayuda: 'Opcional. Varios separados por coma.' },
    { clave: 'correos', titulo: 'Correos', otros: ['correo', 'correo electronico', 'email'], ancho: 26, ayuda: 'Opcional. Varios separados por coma.' },
    { clave: 'ruc', titulo: 'RUC', ancho: 16, texto: true, ayuda: 'Opcional.' },
    { clave: 'razon_comercial', titulo: 'Razón comercial', otros: ['razon social', 'nombre comercial'], ancho: 24, ayuda: 'Opcional.' },
    { clave: 'lat', titulo: 'Latitud', otros: ['lat'], ancho: 11, ayuda: 'Opcional. Grados decimales, p. ej. 8.9824.' },
    { clave: 'lng', titulo: 'Longitud', otros: ['lng', 'lon', 'long'], ancho: 11, ayuda: 'Opcional. Grados decimales, p. ej. -79.5199.' },
    { clave: 'geocerca', titulo: 'Geocerca', otros: ['geocerca activa'], ancho: 10, ayuda: 'Sí o No. Para activarla se necesitan latitud y longitud.' },
    { clave: 'radio', titulo: 'Radio (m)', otros: ['radio', 'radio m', 'radio metros', 'radio de la geocerca'], ancho: 10, ayuda: 'Radio de la geocerca en metros (20 a 5000). Por defecto 200.' },
    { clave: 'activo', titulo: 'Estado', otros: ['activa', 'activo'], ancho: 10, ayuda: 'Activa o Inactiva. Por defecto, Activa.' },
  ],
  unidades: [
    { clave: 'nombre', titulo: 'Nombre', otros: ['unidad', 'nombre de la unidad', 'unidad administrativa'], ancho: 38, obligatoria: true,
      ayuda: 'Nombre de la dirección, departamento o sección.' },
    { clave: 'codigo', titulo: 'Código', otros: ['codigo', 'cod.'], ancho: 12, texto: true, ayuda: 'Opcional. Si coincide con una unidad ya creada (o, sin código, el nombre), se actualiza esa.' },
    { clave: 'tipo', titulo: 'Tipo', otros: ['nivel'], ancho: 16,
      ayuda: 'Dirección, Departamento, Sección u Otro. Si se deja vacío: Dirección si no tiene superior, Departamento debajo de una dirección y Sección debajo de lo demás.' },
    { clave: 'superior', titulo: 'Unidad superior', otros: ['depende de', 'superior', 'padre', 'unidad padre'], ancho: 34,
      ayuda: 'Nombre o código de la unidad de la que depende (de este archivo o ya creada). Vacío = primer nivel.' },
    { clave: 'responsable', titulo: 'Cédula del responsable', otros: ['responsable', 'jefe', 'cedula responsable', 'cedula del jefe'], ancho: 20, texto: true,
      ayuda: 'Opcional. Cédula o código de empleado del jefe de la unidad (debe estar cargado en Empleados).' },
    { clave: 'secretaria', titulo: 'Cédula de la secretaría', otros: ['secretaria', 'secretaria o recepcion', 'cedula secretaria'], ancho: 20, texto: true,
      ayuda: 'Opcional. Cédula o código de empleado de la secretaria o recepción.' },
    { clave: 'activo', titulo: 'Estado', otros: ['activa', 'activo'], ancho: 10, ayuda: 'Activa o Inactiva. Por defecto, Activa.' },
  ],
};
const ALIAS: Record<Entidad, Map<string, Clave>> = { dependencias: new Map(), unidades: new Map() };
for (const e of ['dependencias', 'unidades'] as const) for (const c of COLUMNAS[e]) for (const n of [c.titulo, ...(c.otros ?? [])]) ALIAS[e].set(normalizar(n), c.clave);

const LARGO: Partial<Record<Clave, number>> = { nombre: 150, codigo: 40, lugar: 200, edificio: 150, piso: 40, local: 40, direccion: 400, ruc: 40, razon_comercial: 200 };

// ------------------------------------------------------------------ Plantillas
const EJEMPLOS: Record<Entidad, (string | number)[][]> = {
  dependencias: [
    ['Sede principal', 'SP', 'Sede', '', 'Panamá', 'Panamá', 'Bella Vista', 'Obarrio', 'Torre Ejemplo', '5', '5-A', 'Calle 50, frente al parque', '507-000-0000', 'recepcion@ejemplo.com', '', '', 8.9824, -79.5199, 'Sí', 150, 'Activa'],
    ['Sucursal Colón', 'SC', 'Sucursal', 'SP', 'Colón', 'Colón', 'Barrio Norte', '', '', '', '', 'Avenida Central', '', '', '', '', '', '', 'No', '', 'Activa'],
    ['Bodega Chiriquí', 'BCH', 'Instalación', 'SP', 'Chiriquí', 'David', 'David (Cabecera)', '', '', '', '', '', '', '', '', '', '', '', '', '', 'Activa'],
  ],
  unidades: [
    ['Despacho Superior', 'DS', 'Dirección', '', '', '', 'Activa'],
    ['Dirección de Recursos Humanos', 'DRH', 'Dirección', 'DS', '', '', 'Activa'],
    ['Departamento de Planilla', 'DRH-PL', 'Departamento', 'DRH', '', '', 'Activa'],
    ['Sección de Pagos', 'DRH-PL-PG', 'Sección', 'Departamento de Planilla', '', '', 'Activa'],
    ['Dirección de Administración y Finanzas', 'DAF', 'Dirección', 'DS', '', '', 'Activa'],
  ],
};

async function plantilla(tx: Tx, e: Entidad): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Rost-AI';
  const cols = COLUMNAS[e];
  const h = libro.addWorksheet(e === 'dependencias' ? 'Dependencias' : 'Organigrama', { views: [{ state: 'frozen', ySplit: 1 }] });
  h.columns = cols.map((c) => ({ header: c.titulo, key: c.clave, width: c.ancho }));
  cols.forEach((c, i) => { if (c.texto) h.getColumn(i + 1).numFmt = '@'; });
  darFormatoEncabezado(h, cols);
  for (const x of EJEMPLOS[e]) h.addRow(x.map((v) => (v === '' ? null : v))).font = { color: { argb: 'FF64748B' }, italic: true };
  h.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  const col = (k: Clave) => cols.findIndex((c) => c.clave === k) + 1;
  const tipos = Object.values(e === 'dependencias' ? TIPOS_DEP : TIPOS_UNI).join(',');
  for (let fila = 2; fila <= 1000; fila++) {
    h.getCell(fila, col('tipo')).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${tipos}"`], showErrorMessage: false };
    h.getCell(fila, col('activo')).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Activa,Inactiva"'], showErrorMessage: false };
    if (e === 'dependencias') h.getCell(fila, col('geocerca')).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Sí,No"'], showErrorMessage: false };
  }

  const ins = libro.addWorksheet('Instrucciones');
  ins.columns = [{ header: 'Columna', key: 'col', width: 24 }, { header: '¿Obligatoria?', key: 'ob', width: 14 }, { header: 'Qué escribir', key: 'ay', width: 100 }];
  ins.getRow(1).font = { bold: true };
  for (const c of cols) ins.addRow({ col: c.titulo, ob: c.obligatoria ? 'Sí' : 'No', ay: c.ayuda });
  ins.addRow({});
  for (const t of [
    'Las filas en gris son ejemplos ficticios: bórralas (o cámbialas) antes de cargar el archivo.',
    'Cada columna se reconoce por su título, en cualquier orden. Puedes quitar las columnas que no uses.',
    e === 'dependencias' ? 'La jerarquía se arma con "Depende de": escribe el nombre o el código de otra dependencia.'
      : 'La jerarquía se arma con "Unidad superior": escribe el nombre o el código de otra unidad. El orden de las filas no importa.',
    'Si la fila coincide con una ya creada (por código o, si no tiene código, por nombre), se actualizan solo las columnas que traen dato.',
    'Antes de guardar, Rost-AI muestra una vista previa con los errores de cada fila.',
  ]) ins.addRow({ col: '', ob: '', ay: t });
  ins.getColumn(3).alignment = { wrapText: true, vertical: 'top' };

  if (e === 'dependencias') {
    // Lista de provincias, distritos y corregimientos tal como los reconoce Rost-AI
    const ub = libro.addWorksheet('Ubicaciones', { views: [{ state: 'frozen', ySplit: 1 }] });
    ub.columns = [{ header: 'Provincia', key: 'p', width: 24 }, { header: 'Distrito', key: 'd', width: 26 }, { header: 'Corregimiento', key: 'c', width: 32 }];
    ub.getRow(1).font = { bold: true };
    const filas = await varias<{ p: string; d: string; c: string }>(tx, `
      select p.nombre p, d.nombre d, c.nombre c from corregimientos c join distritos d on d.id = c.distrito_id join provincias p on p.id = d.provincia_id
       where p.pais = 'PA' order by p.codigo, d.nombre, c.nombre`);
    for (const f of filas) ub.addRow(f);
    ub.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 3 } };
  }
  return Buffer.from(await libro.xlsx.writeBuffer());
}

cargaEstructura.get('/:entidad/plantilla', async (c) => {
  const e = entidadValida(c.req.param('entidad'));
  const datos = await conEmpresa(empresaDe(c.get('usuario')), (tx) => plantilla(tx, e));
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': TIPO_XLSX, 'Content-Disposition': `attachment; filename="plantilla_${e === 'dependencias' ? 'dependencias' : 'organigrama'}.xlsx"` });
});

// ------------------------------------------------------------------ Validación
interface Fila {
  fila: number;
  d: Partial<Record<Clave, string>>;
  errores: string[];
  avisos: string[];
  // Resultado del análisis
  nodo: string;                  // id existente o "fila:N"
  existente?: Existente;
  superior?: string | null;      // nodo superior (undefined = no se cambia)
  tipo?: string;
  activo?: boolean;
  valores: Record<string, unknown>;
}
interface Existente { id: string; nombre: string; codigo: string | null; padre_id: string | null; tipo: string; lat: number | null; lng: number | null }

const separar = (s: string) => s.split(/[,;\n]|\s\/\s/).map((x) => x.trim()).filter(Boolean);

async function analizar(tx: Tx, e: Entidad, filas: Fila[]) {
  const existentes = await varias<Existente>(tx, e === 'dependencias'
    ? 'select id, nombre, codigo, padre_id, tipo, lat::float8 as lat, lng::float8 as lng from dependencias'
    : 'select id, nombre, codigo, padre_id, tipo, null::float8 as lat, null::float8 as lng from unidades');
  const exPorCodigo = new Map<string, Existente>(); const exPorNombre = new Map<string, Existente>();
  for (const x of existentes) {
    if (x.codigo && !exPorCodigo.has(normalizar(x.codigo))) exPorCodigo.set(normalizar(x.codigo), x);
    if (!exPorNombre.has(normalizar(x.nombre))) exPorNombre.set(normalizar(x.nombre), x);
  }
  // Geografía de Panamá (para dependencias)
  const geo = e === 'dependencias' ? {
    provincias: await varias<{ id: number; nombre: string }>(tx, "select id, nombre from provincias where pais = 'PA'"),
    distritos: await varias<{ id: number; nombre: string; provincia_id: number }>(tx, 'select id, nombre, provincia_id from distritos'),
    corregimientos: await varias<{ id: number; nombre: string; distrito_id: number }>(tx, 'select id, nombre, distrito_id from corregimientos'),
  } : null;

  // 1) Cada fila por separado
  const usados = new Map<string, number>();
  for (const f of filas) {
    const d = f.d;
    for (const [k, max] of Object.entries(LARGO)) if ((d[k as Clave] ?? '').length > max!) f.errores.push(`${COLUMNAS[e].find((c) => c.clave === k)?.titulo ?? k}: máximo ${max} caracteres.`);
    if (!d.nombre) f.errores.push('Falta el nombre.');
    f.existente = (d.codigo && exPorCodigo.get(normalizar(d.codigo))) || (d.nombre && !d.codigo ? exPorNombre.get(normalizar(d.nombre)) : undefined)
      || (d.nombre && d.codigo ? (() => { const x = exPorNombre.get(normalizar(d.nombre!)); return x && !x.codigo ? x : undefined; })() : undefined);
    f.nodo = f.existente?.id ?? `fila:${f.fila}`;
    const clave = f.existente ? `id:${f.existente.id}` : d.codigo ? `codigo:${normalizar(d.codigo)}` : `nombre:${normalizar(d.nombre ?? '')}`;
    if (d.nombre && usados.has(clave)) f.errores.push(`Repetida en el archivo (fila ${usados.get(clave)}).`);
    else usados.set(clave, f.fila);

    // Tipo
    if (d.tipo) {
      const t = normalizar(d.tipo);
      const tipos = e === 'dependencias' ? TIPOS_DEP : TIPOS_UNI;
      const x = Object.keys(tipos).find((k) => t === k || t.startsWith(k.slice(0, 5)));
      if (x) f.tipo = x; else { f.tipo = 'otro'; f.avisos.push(`Tipo "${d.tipo}" no reconocido: se guarda como Otro.`); }
    }
    if (d.activo) {
      const a = siNo(d.activo);
      if (a === 'error') f.errores.push('Estado: escribe Activa o Inactiva.'); else if (a !== null) f.activo = a;
    }
    const v = f.valores;
    if (d.nombre) v.nombre = d.nombre;
    if (d.codigo) v.codigo = d.codigo;

    if (e === 'dependencias' && geo) {
      for (const k of ['lugar', 'edificio', 'piso', 'local', 'direccion', 'ruc', 'razon_comercial'] as const) if (d[k]) v[k] = d[k];
      // Provincia → distrito → corregimiento (por nombre, sin tildes)
      const prov = d.provincia ? geo.provincias.find((p) => normalizar(p.nombre) === normalizar(d.provincia!)) : undefined;
      if (d.provincia && !prov) f.errores.push(`No existe la provincia "${d.provincia}" (ver hoja "Ubicaciones" de la plantilla).`);
      let dis: { id: number; provincia_id: number } | undefined;
      if (d.distrito) {
        const cands = geo.distritos.filter((x) => normalizar(x.nombre) === normalizar(d.distrito!) && (!prov || x.provincia_id === prov.id));
        if (cands.length === 1) dis = cands[0];
        else f.errores.push(cands.length ? `Hay varios distritos "${d.distrito}": indica la provincia.` : `No existe el distrito "${d.distrito}"${prov ? ` en ${d.provincia}` : ''}.`);
      }
      let cor: { id: number } | undefined;
      if (d.corregimiento) {
        if (!dis) { if (!d.distrito) f.errores.push('Para el corregimiento indica también el distrito.'); }
        else {
          const propios = geo.corregimientos.filter((x) => x.distrito_id === dis!.id);
          const buscado = normalizar(d.corregimiento);
          // Exacto, o sin lo que va entre paréntesis ("David" = "David (Cabecera)") si no hay dudas
          cor = propios.find((x) => normalizar(x.nombre) === buscado);
          if (!cor) { const c = propios.filter((x) => normalizar(x.nombre.replace(/\(.*?\)/g, '')) === buscado); if (c.length === 1) cor = c[0]; }
          if (!cor) f.errores.push(`No existe el corregimiento "${d.corregimiento}" en el distrito ${d.distrito}.`);
        }
      }
      if (prov || dis) { v.provincia_id = prov?.id ?? dis!.provincia_id; v.distrito_id = dis?.id ?? null; v.corregimiento_id = cor?.id ?? null; }
      if (d.telefonos) {
        const t = separar(d.telefonos);
        if (t.length > 10 || t.some((x) => x.length > 40)) f.errores.push('Teléfonos: máximo 10, de hasta 40 caracteres.'); else v.telefonos = t;
      }
      if (d.correos) {
        const t = separar(d.correos).map((x) => x.toLowerCase());
        const malo = t.find((x) => !z.string().email().max(150).safeParse(x).success);
        if (malo) f.errores.push(`Correo no válido: ${malo}.`); else if (t.length > 10) f.errores.push('Correos: máximo 10.'); else v.correos = t;
      }
      for (const [k, min, max, nombre] of [['lat', -90, 90, 'Latitud'], ['lng', -180, 180, 'Longitud']] as const) {
        if (!d[k]) continue;
        const n = numeroCelda(d[k]!);
        if (n === 'error' || n === null || n < min || n > max) f.errores.push(`${nombre} no válida (entre ${min} y ${max}).`); else v[k] = n;
      }
      if (!d.lat !== !d.lng) f.errores.push('Escribe latitud y longitud juntas.');
      if (d.radio) {
        const n = numeroCelda(d.radio);
        if (n === 'error' || n === null || !Number.isInteger(n) || n < 20 || n > 5000) f.errores.push('Radio (m): número entero entre 20 y 5000.'); else v.radio_m = n;
      }
      if (d.geocerca) {
        const g = siNo(d.geocerca);
        if (g === 'error') f.errores.push('Geocerca: escribe Sí o No.');
        else if (g !== null) {
          v.geocerca_activa = g;
          const lat = v.lat ?? f.existente?.lat ?? null;
          if (g && lat === null) f.errores.push('Para activar la geocerca indica latitud y longitud.');
        }
      }
    }
  }

  // Empleados (responsable / secretaría): por cédula o por código de empleado
  if (e === 'unidades') {
    for (const f of filas) for (const [k, titulo] of [['responsable', 'responsable'], ['secretaria', 'secretaría']] as const) {
      const x = f.d[k];
      if (!x) continue;
      const emp = await varias<{ id: string }>(tx, `select id from empleados where normalizar_documento('cedula', cedula) = normalizar_documento('cedula', $1) or codigo = $1 limit 2`, [x]);
      if (emp.length === 1) f.valores[`${k}_id`] = emp[0].id;
      else f.avisos.push(`No encontré al empleado de ${titulo} "${x}": se deja como está.`);
    }
  }

  // 2) Jerarquía: la superior puede estar en el archivo (por código o nombre) o ya creada.
  //    Se repite hasta que no aparezcan errores nuevos (una fila con errores invalida a las que dependen de ella).
  const enArchivoCodigo = new Map<string, Fila>(); const enArchivoNombre = new Map<string, Fila>();
  for (const f of filas) {
    if (f.d.codigo && !enArchivoCodigo.has(normalizar(f.d.codigo))) enArchivoCodigo.set(normalizar(f.d.codigo), f);
    if (f.d.nombre && !enArchivoNombre.has(normalizar(f.d.nombre))) enArchivoNombre.set(normalizar(f.d.nombre), f);
  }
  const porNodo = new Map(filas.map((f) => [f.nodo, f]));
  const conError = (f: Fila) => f.errores.length > 0;
  for (const f of filas) {
    const s = f.d.superior;
    if (!s) { f.superior = f.existente ? undefined : null; continue; }
    const n = normalizar(s);
    const ref = enArchivoCodigo.get(n) ?? enArchivoNombre.get(n);
    const ex = exPorCodigo.get(n) ?? exPorNombre.get(n);
    const nodo = ref?.nodo ?? ex?.id;
    if (!nodo) f.errores.push(`No existe la ${e === 'dependencias' ? 'dependencia' : 'unidad'} superior "${s}".`);
    else if (nodo === f.nodo) f.errores.push('No puede depender de sí misma.');
    else f.superior = nodo;
  }
  const padreFinal = (nodo: string): string | null => {
    const f = porNodo.get(nodo);
    if (f && !conError(f) && f.superior !== undefined) return f.superior;
    return existentes.find((x) => x.id === nodo)?.padre_id ?? null;
  };
  for (let cambio = true; cambio;) {
    cambio = false;
    for (const f of filas) {
      if (conError(f) || !f.superior) continue;
      const sup = porNodo.get(f.superior);
      if (sup && conError(sup) && !existentes.some((x) => x.id === sup.nodo)) {
        f.errores.push(`Su superior (fila ${sup.fila}) tiene errores.`); cambio = true; continue;
      }
      // Ciclo: subir desde la superior y volver a llegar a esta fila
      const vistos = new Set<string>();
      for (let n: string | null = f.superior; n; n = padreFinal(n)) {
        if (n === f.nodo) { f.errores.push('La jerarquía forma un ciclo (una unidad termina dependiendo de sí misma).'); cambio = true; break; }
        if (vistos.has(n)) break;
        vistos.add(n);
      }
    }
  }

  // 3) Tipo por defecto al crear (las unidades se deducen del nivel)
  const tipoDe = (nodo: string | null | undefined, prof = 0): string | null => {
    if (!nodo || prof > 50) return null;
    const f = porNodo.get(nodo);
    if (f) return f.tipo ?? f.existente?.tipo ?? tipoPorDefecto(f, prof + 1);
    return existentes.find((x) => x.id === nodo)?.tipo ?? null;
  };
  const tipoPorDefecto = (f: Fila, prof = 0): string => {
    if (e === 'dependencias') return f.superior ? 'oficina' : 'sede';
    if (!f.superior) return 'direccion';
    return tipoDe(f.superior, prof) === 'direccion' ? 'departamento' : 'seccion';
  };
  for (const f of filas) if (!f.tipo && !f.existente) f.tipo = tipoPorDefecto(f);
  for (const f of filas) { if (f.tipo) f.valores.tipo = f.tipo; if (f.activo !== undefined) f.valores.activo = f.activo; }
  return existentes;
}

/** Escribe las filas válidas: primero crea/actualiza cada una y después enlaza la jerarquía (ya con los ids nuevos). */
async function guardar(tx: Tx, e: Entidad, filas: Fila[]) {
  const ids = new Map<string, string>();
  for (const f of filas) {
    if (f.errores.length) continue;
    const cols = Object.entries(f.valores).filter(([, v]) => v !== undefined);
    if (f.existente) {
      if (cols.length) await tx.query(`update ${e} set ${cols.map(([k], i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [f.existente.id, ...cols.map(([, v]) => v)]);
      ids.set(f.nodo, f.existente.id);
    } else {
      const r = await una<{ id: string }>(tx, `insert into ${e} (empresa_id, ${cols.map(([k]) => k).join(', ')})
        values (app_empresa(), ${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, cols.map(([, v]) => v));
      ids.set(f.nodo, r!.id);
    }
  }
  for (const f of filas) {
    if (f.errores.length || f.superior === undefined) continue;
    await tx.query(`update ${e} set padre_id = $2 where id = $1`, [ids.get(f.nodo), f.superior ? (ids.get(f.superior) ?? f.superior) : null]);
  }
}

cargaEstructura.post('/:entidad/importar', async (c) => {
  const u = c.get('usuario');
  const e = entidadValida(c.req.param('entidad'));
  const { archivo, confirmar } = await cuerpo(c, z.object({ archivo: z.string().max(14_000_000), confirmar: z.boolean().default(false) }));
  const { filas: crudas, columnas } = leerTabla(await abrirLibro(archivo), ALIAS[e], ['nombre'], MAX_FILAS,
    `No encontré el encabezado. La primera fila debe tener al menos la columna "Nombre" (descarga la plantilla).`);
  if (!crudas.length) throw error(400, 'El archivo no tiene filas debajo del encabezado.');
  const filas: Fila[] = crudas.map(({ fila, celdas }) => {
    const d: Fila['d'] = {};
    for (const [k, v] of celdas) { const t = texto(v as Valor); if (t) d[k] = t; }
    return { fila, d, errores: [], avisos: [], nodo: '', valores: {} };
  });
  const resumen = await conEmpresa(empresaDe(u), async (tx) => {
    await analizar(tx, e, filas);
    const r = { crear: 0, actualizar: 0, con_errores: 0 };
    for (const f of filas) r[f.errores.length ? 'con_errores' : f.existente ? 'actualizar' : 'crear']++;
    if (confirmar) {
      if (!r.crear && !r.actualizar) throw error(400, 'No hay filas válidas para cargar.');
      await guardar(tx, e, filas);
      await auditar(tx, c, u, 'importar', e === 'dependencias' ? 'dependencia' : 'unidad', null, { creadas: r.crear, actualizadas: r.actualizar, omitidas: r.con_errores });
    }
    return r;
  });
  const tipos = e === 'dependencias' ? TIPOS_DEP : TIPOS_UNI;
  return c.json({
    guardado: confirmar, resumen, columnas,
    filas: filas.map((f) => ({
      fila: f.fila, nombre: f.d.nombre ?? '', codigo: f.d.codigo ?? '', tipo: tipos[f.tipo ?? f.existente?.tipo ?? ''] ?? '', superior: f.d.superior ?? '',
      accion: f.errores.length ? 'error' : f.existente ? 'actualizar' : 'crear', errores: f.errores, avisos: f.avisos,
    })),
  });
});
