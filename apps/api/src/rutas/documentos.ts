// Modelos de documentos: la empresa sube sus modelos en Word (.docx) con {{variables}} y Rost-AI los llena con
// los datos del empleado (contratos, certificaciones laborales, constancias de horario, cartas...).
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import { z } from 'zod';
import { auditar, empresaDe, filtroAlcance, puede, requiereModulo, requierePermiso, requiereSesion, type Usuario, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { almacen, decodificarDocumento } from '../lib/almacen.js';
import { cuerpo, error, texto, textoOpc } from '../lib/http.js';
import { enLetras } from '../lib/planilla.js';
import { aplicarFirma, modoFirma, prepararFirma, registrarFirma, textoVerificacion, valoresFirma } from '../lib/firma.js';

export const documentos = new Hono<Vars>();
documentos.use('*', requiereSesion, requiereModulo('documentos'), requierePermiso('documentos.gestionar'));

const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const CATEGORIAS = ['contrato', 'certificacion', 'horario', 'carta', 'otro'] as const;

/** Variables disponibles en los modelos. Se escriben entre llaves dobles: {{nombre_completo}}. */
export const VARIABLES: Record<string, string> = {
  empresa: 'Nombre comercial de la empresa', empresa_razon_social: 'Razón social', empresa_ruc: 'RUC con dígito verificador',
  nombre_completo: 'Nombres y apellidos', nombres: 'Nombres', apellidos: 'Apellidos', cedula: 'Cédula o pasaporte',
  seguro_social: 'Número de Seguro Social', sexo: 'Sexo', fecha_nacimiento: 'Fecha de nacimiento', edad: 'Edad',
  nacionalidad: 'Nacionalidad', estado_civil: 'Estado civil', direccion: 'Dirección de residencia', correo: 'Correo', telefono: 'Teléfono',
  codigo: 'Código de empleado', cargo: 'Cargo', unidad: 'Departamento o unidad', dependencia: 'Dependencia o sede', lugar_trabajo: 'Lugar de trabajo',
  jefe: 'Jefe inmediato', fecha_ingreso: 'Fecha de ingreso (texto)', antiguedad: 'Tiempo de servicio',
  jornada: 'Nombre de la jornada', horario: 'Horario (entrada a salida)', dias_laborables: 'Días de trabajo', almuerzo: 'Horario de almuerzo',
  salario: 'Salario mensual (B/. 0.00)', salario_letras: 'Salario en letras', frecuencia_pago: 'Frecuencia de pago', forma_pago: 'Forma de pago',
  tipo_trabajador: 'Planilla o servicios profesionales',
  fecha_hoy: 'Fecha de hoy (texto)', fecha_hoy_corta: 'Fecha de hoy (dd/mm/aaaa)', ciudad: 'Ciudad (Panamá)',
  firma: 'Imagen de la firma de quien firma (si se firma el documento; sin esta variable va antes del nombre del firmante)',
  firma_qr: 'Código QR de la firma digital (sin esta variable va al final del documento)',
  firma_verificacion: 'Texto de la firma digital: quién firmó, código y dirección para verificar',
  firma_codigo: 'Código de verificación de la firma digital',
};
const DIAS = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

const fechaLarga = (s: string | null) => s ? new Date(`${s}T12:00:00`).toLocaleDateString('es-PA', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
const hora12 = (h: string | null) => {
  if (!h) return '';
  const [H, M] = h.split(':').map(Number);
  return `${((H + 11) % 12) + 1}:${String(M).padStart(2, '0')} ${H < 12 ? 'a. m.' : 'p. m.'}`;
};
function antiguedad(desde: string | null): string {
  if (!desde) return '';
  const a = new Date(`${desde}T12:00:00`), h = new Date();
  let meses = (h.getFullYear() - a.getFullYear()) * 12 + h.getMonth() - a.getMonth() - (h.getDate() < a.getDate() ? 1 : 0);
  if (meses < 0) meses = 0;
  const anios = Math.floor(meses / 12), m = meses % 12;
  return [anios ? `${anios} año${anios > 1 ? 's' : ''}` : '', m ? `${m} mes${m > 1 ? 'es' : ''}` : ''].filter(Boolean).join(' y ') || 'menos de un mes';
}

/** Datos del empleado para llenar el modelo. El salario solo se incluye si quien genera puede ver la planilla. */
export async function datosEmpleado(tx: Tx, u: Usuario, empleadoId: string): Promise<Record<string, string>> {
  const p: unknown[] = [empleadoId];
  const e = await una<Record<string, string | number | null> & { dias: number[] | null }>(tx, `
    select e.*, em.nombre as empresa, em.razon_social, em.ruc, em.dv, un.nombre as unidad, d.nombre as dependencia,
           j.nombre as jornada, to_char(j.entrada, 'HH24:MI') as j_entrada, to_char(j.salida, 'HH24:MI') as j_salida,
           to_char(j.almuerzo_inicio, 'HH24:MI') as a_inicio, to_char(j.almuerzo_fin, 'HH24:MI') as a_fin, j.dias,
           jf.nombres || ' ' || jf.apellidos as jefe, coalesce(ci.nombre, e.cargo) as cargo_nombre, pa.nombre as pais_res,
           pr.nombre as provincia, di.nombre as distrito, co.nombre as corregimiento,
           extract(year from age(current_date, e.fecha_nacimiento))::int as edad,
           ep.salario, ep.frecuencia, ep.forma_pago, ep.tipo_trabajador, ep.tipo_salario
      from empleados e join empresas em on em.id = e.empresa_id
      left join unidades un on un.id = e.unidad_id left join dependencias d on d.id = e.dependencia_id
      left join jornadas j on j.id = e.jornada_id left join empleados jf on jf.id = e.jefe_id
      left join catalogo_items ci on ci.id = e.cargo_id left join paises pa on pa.codigo = e.res_pais
      left join provincias pr on pr.id = e.res_provincia_id left join distritos di on di.id = e.res_distrito_id
      left join corregimientos co on co.id = e.res_corregimiento_id
      left join empleado_pago ep on ep.empleado_id = e.id
     where e.id = $1 ${filtroAlcance(u, p)}`, p);
  if (!e) throw error(404, 'Empleado no encontrado.');
  const s = (k: string) => (e[k] === null || e[k] === undefined ? '' : String(e[k]));
  const verSalario = puede(u, 'planilla.ver');
  const salario = verSalario && e.salario !== null ? Number(e.salario) : null;
  const hoy = new Date().toISOString().slice(0, 10);
  return {
    empresa: s('empresa'), empresa_razon_social: s('razon_social') || s('empresa'), empresa_ruc: e.ruc ? `${e.ruc}${e.dv ? ` DV ${e.dv}` : ''}` : '',
    nombre_completo: `${s('nombres')} ${s('apellidos')}`.trim(), nombres: s('nombres'), apellidos: s('apellidos'), cedula: s('cedula'),
    seguro_social: s('seguro_social'), sexo: { F: 'Femenino', M: 'Masculino', X: 'Otro' }[s('sexo')] ?? '',
    fecha_nacimiento: fechaLarga(e.fecha_nacimiento as string | null), edad: s('edad'), nacionalidad: s('nacionalidad'),
    estado_civil: { soltero: 'soltero(a)', casado: 'casado(a)', unido: 'unido(a)', divorciado: 'divorciado(a)', viudo: 'viudo(a)' }[s('estado_civil')] ?? '',
    direccion: [s('res_direccion'), s('corregimiento'), s('distrito'), s('provincia'), s('pais_res')].filter(Boolean).join(', '),
    correo: s('correo'), telefono: s('telefono'), codigo: s('codigo'), cargo: s('cargo_nombre'), unidad: s('unidad'), dependencia: s('dependencia'),
    lugar_trabajo: s('lugar_trabajo') || s('dependencia'), jefe: s('jefe'),
    fecha_ingreso: fechaLarga(e.fecha_ingreso as string | null), antiguedad: antiguedad(e.fecha_ingreso as string | null),
    jornada: s('jornada'), horario: e.j_entrada ? `${hora12(s('j_entrada'))} a ${hora12(s('j_salida'))}` : '',
    dias_laborables: e.dias?.length ? (e.dias.length === 5 && e.dias.join() === '1,2,3,4,5' ? 'lunes a viernes' : e.dias.map((d) => DIAS[d]).join(', ')) : '',
    almuerzo: e.a_inicio ? `${hora12(s('a_inicio'))} a ${hora12(s('a_fin'))}` : '',
    salario: salario !== null ? `B/. ${salario.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '',
    salario_letras: salario !== null ? enLetras(salario) : '',
    frecuencia_pago: { semanal: 'semanal', quincenal: 'quincenal', mensual: 'mensual' }[s('frecuencia')] ?? '',
    forma_pago: { ach: 'transferencia bancaria (ACH)', cheque: 'cheque', efectivo: 'efectivo' }[s('forma_pago')] ?? '',
    tipo_trabajador: s('tipo_trabajador') === 'servicios_profesionales' ? 'servicios profesionales' : s('tipo_trabajador') ? 'planilla' : '',
    fecha_hoy: fechaLarga(hoy), fecha_hoy_corta: hoy.split('-').reverse().join('/'), ciudad: 'Panamá',
  };
}

/** Abre el .docx y devuelve las variables que usa (valida que el modelo esté bien escrito). */
function etiquetas(archivo: Buffer): string[] {
  const usadas = new Set<string>();
  try {
    // Un "parser" que anota cada variable al llenar el documento con valores vacíos
    const doc = new Docxtemplater(new PizZip(archivo), {
      paragraphLoop: true, linebreaks: true, delimiters: { start: '{{', end: '}}' },
      parser: (tag: string) => { usadas.add(tag.trim()); return { get: () => '' }; },
    });
    doc.render({});
    return [...usadas];
  } catch (e) {
    const det = (e as { properties?: { errors?: Array<{ properties?: { explanation?: string } }> } }).properties?.errors?.[0]?.properties?.explanation;
    throw error(400, `El modelo tiene un error: ${det ?? 'revisa que cada variable abra con {{ y cierre con }}'}.`);
  }
}

/** Variables que solo existen en el modelo de resolución de vacaciones (las llena Rost-AI con la solicitud y lo que valida el analista). */
export const VARIABLES_RESOLUCION: Record<string, string> = {
  numero_resolucion: 'Número de la resolución', fecha_resolucion: 'Fecha de la resolución (10 de diciembre de 2026)',
  fecha_resolucion_letras: 'Fecha en letras (a los diez días del mes de diciembre del año 2026)', empresa_mayus: 'Empresa en mayúsculas',
  unidad_emisora: 'Oficina que emite', firmante_titulo: 'Encabezado del firmante (LA JEFA DE LA OFICINA…)', firmante_nombre: 'Quien firma',
  firmante_nombre_mayus: 'Quien firma, en mayúsculas', firmante_cargo: 'Cargo de quien firma', fecha_solicitud: 'Fecha de la solicitud',
  el_servidor: '«el servidor público» / «la servidora pública»', al_servidor: '«al servidor público» / «a la servidora pública»',
  todo_servidor: '«todo servidor público» o «todo trabajador»', nombre_mayus: 'Nombre completo en mayúsculas', posicion: 'Número de posición',
  texto_posicion: '« y posición No.…» (vacío si no tiene)', funciones: 'Funciones o cargo y unidad', dias_texto: 'Días en letras y número: quince (15)',
  dias: 'Días (número)', fecha_inicio: 'Desde (texto)', fecha_fin: 'Hasta (texto)', periodo_laborado: 'Periodo(s) laborado(s) al que corresponden',
  fundamento_legal: 'Fundamento de derecho', fundamento_legal_mayus: 'Fundamento de derecho con mayúscula inicial',
  meses_derecho: 'once (11)', dias_derecho: 'treinta (30)', copias: 'Copias (una por línea)', iniciales: 'Iniciales (JS/ if)',
};

documentos.get('/variables', (c) => c.json([
  ...Object.entries(VARIABLES).map(([nombre, descripcion]) => ({ nombre, descripcion })),
  ...Object.entries(VARIABLES_RESOLUCION).map(([nombre, descripcion]) => ({ nombre, descripcion, grupo: 'Solo en la resolución de vacaciones' })),
]));

documentos.get('/plantillas', async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), (tx) => varias(tx, `select p.id, p.nombre, p.categoria, p.descripcion, p.tamano, p.activo, p.uso, p.creado, us.nombre as subido_por
    from plantillas_documento p left join usuarios us on us.id = p.subido_por order by p.activo desc, p.categoria, p.nombre`)));
});

const plantillaEsquema = z.object({ nombre: texto(120).min(3), categoria: z.enum(CATEGORIAS), descripcion: textoOpc(300), activo: z.boolean().default(true), archivo: z.string().max(14_000_000).nullish(),
  uso: z.enum(['resolucion_vacaciones']).nullish().transform((v) => v ?? null) });

async function guardarModelo(u: Usuario, archivo: string) {
  const doc = decodificarDocumento(archivo);
  if (!doc || doc.mime !== MIME_DOCX) throw error(400, 'Sube el modelo en formato Word (.docx).');
  const usadas = etiquetas(doc.datos);
  const clave = await almacen.guardar(`${u.empresa_id}/modelos`, doc.datos, 'docx');
  return { clave, tamano: doc.datos.length, usadas };
}

documentos.post('/plantillas', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, plantillaEsquema);
  if (!d.archivo) throw error(400, 'Adjunta el modelo en Word (.docx).');
  const m = await guardarModelo(u, d.archivo);
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    // Un solo modelo por uso: el nuevo reemplaza al anterior en ese uso
    if (d.uso) await tx.query('update plantillas_documento set uso = null where uso = $1', [d.uso]);
    const x = await una<{ id: string }>(tx, `insert into plantillas_documento (empresa_id, nombre, categoria, descripcion, archivo, tamano, activo, subido_por, uso)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (empresa_id, nombre) do nothing returning id`,
      [u.empresa_id, d.nombre, d.categoria, d.descripcion, m.clave, m.tamano, d.activo, u.id, d.uso]);
    if (!x) { await almacen.borrar(m.clave); throw error(409, 'Ya existe un modelo con ese nombre.'); }
    await auditar(tx, c, u, 'crear', 'plantilla_documento', x.id, { nombre: d.nombre, variables: m.usadas });
    return { id: x.id, variables: m.usadas, desconocidas: m.usadas.filter((v) => !VARIABLES[v] && !(d.uso && VARIABLES_RESOLUCION[v])) };
  }));
});

documentos.put('/plantillas/:id', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, plantillaEsquema);
  const m = d.archivo ? await guardarModelo(u, d.archivo) : null;
  const anterior = await conEmpresa(empresaDe(u), async (tx) => {
    const p = await una<{ archivo: string }>(tx, 'select archivo from plantillas_documento where id = $1', [c.req.param('id')]);
    if (!p) throw error(404, 'Modelo no encontrado.');
    if (d.uso) await tx.query('update plantillas_documento set uso = null where uso = $1 and id <> $2', [d.uso, c.req.param('id')]);
    await tx.query(`update plantillas_documento set nombre = $2, categoria = $3, descripcion = $4, activo = $5,
      archivo = coalesce($6, archivo), tamano = coalesce($7, tamano), uso = $8 where id = $1`,
      [c.req.param('id'), d.nombre, d.categoria, d.descripcion, d.activo, m?.clave ?? null, m?.tamano ?? null, d.uso]);
    await auditar(tx, c, u, 'editar', 'plantilla_documento', c.req.param('id'), { nombre: d.nombre, nuevo_archivo: !!m });
    return p.archivo;
  });
  if (m) await almacen.borrar(anterior);
  return c.json({ ok: true, variables: m?.usadas, desconocidas: m?.usadas.filter((v) => !VARIABLES[v] && !(d.uso && VARIABLES_RESOLUCION[v])) });
});

documentos.get('/plantillas/:id/archivo', async (c) => {
  const u = c.get('usuario');
  const p = await conEmpresa(empresaDe(u), (tx) => una<{ nombre: string; archivo: string }>(tx, 'select nombre, archivo from plantillas_documento where id = $1', [c.req.param('id')]));
  if (!p) throw error(404, 'Modelo no encontrado.');
  const datos = await almacen.leer(p.archivo);
  if (!datos) throw error(404, 'No se encontró el archivo.');
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': MIME_DOCX, 'Content-Disposition': `attachment; filename="${encodeURIComponent(p.nombre)}.docx"` });
});

/** Variables que usa el modelo: las del sistema se llenan solas; las demás las escribe quien genera el documento. */
documentos.get('/plantillas/:id/campos', async (c) => {
  const u = c.get('usuario');
  const p = await conEmpresa(empresaDe(u), (tx) => una<{ archivo: string }>(tx, 'select archivo from plantillas_documento where id = $1', [c.req.param('id')]));
  if (!p) throw error(404, 'Modelo no encontrado.');
  const datos = await almacen.leer(p.archivo);
  if (!datos) throw error(404, 'No se encontró el archivo.');
  const usadas = etiquetas(datos);
  return c.json({ automaticas: usadas.filter((v) => VARIABLES[v]), extras: usadas.filter((v) => !VARIABLES[v]) });
});

/** Genera el documento para un empleado; opcionalmente lo guarda en su expediente. */
documentos.post('/plantillas/:id/generar', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    empleado_id: z.string().uuid(), extras: z.record(z.string().max(60), z.string().max(2000)).default({}), guardar: z.boolean().default(false),
    firma: modoFirma,
    // Respuesta a una solicitud (p. ej. certificación de trabajo): queda adjunta a la solicitud y en el expediente
    solicitud_id: z.string().uuid().nullish(),
  }));
  if (d.solicitud_id) d.guardar = true;
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const p = await una<{ nombre: string; categoria: string; archivo: string }>(tx, 'select nombre, categoria, archivo from plantillas_documento where id = $1 and activo', [c.req.param('id')]);
    if (!p) throw error(404, 'Modelo no encontrado.');
    const modelo = await almacen.leer(p.archivo);
    if (!modelo) throw error(404, 'No se encontró el archivo del modelo.');
    const valores: Record<string, string> = { ...d.extras, ...(await datosEmpleado(tx, u, d.empleado_id)) };
    let sol: { id: string; numero: number } | null = null;
    if (d.solicitud_id) {
      sol = await una<{ id: string; numero: number }>(tx, `select s.id, s.numero from solicitudes s join procesos p on p.id = s.proceso_id
        where s.id = $1 and s.empleado_id = $2 and p.categoria = 'documento' and s.estado not in ('rechazada', 'anulada')`, [d.solicitud_id, d.empleado_id]);
      if (!sol) throw error(400, 'La solicitud no es de un documento o ya no está vigente.');
    }
    const firma = await prepararFirma(tx, u.id, d.firma);
    const hoy = (await una<{ hoy: string }>(tx, 'select current_date::text as hoy'))!.hoy;
    const cargoFirmante = d.extras.firma_cargo || null;
    const verificacion = firma ? textoVerificacion({ firmante: u.nombre, cargo: cargoFirmante, fecha: hoy, codigo: firma.codigo }) : '';
    Object.assign(valores, valoresFirma(d.firma, verificacion, firma?.codigo ?? ''));
    let salida: Buffer;
    try {
      const doc = new Docxtemplater(new PizZip(modelo), { paragraphLoop: true, linebreaks: true, delimiters: { start: '{{', end: '}}' }, nullGetter: () => '' });
      doc.render(valores);
      salida = doc.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
    } catch { throw error(400, 'No se pudo llenar el modelo: revisa sus variables.'); }
    if (firma && d.firma && d.firma !== 'ninguna') {
      salida = await aplicarFirma(salida, { modo: d.firma, imagen: firma.imagen, codigo: firma.codigo, texto: verificacion, ancla: d.extras.firma_nombre || u.nombre });
    }
    const persona = valores.nombre_completo;
    const nombre = `${p.nombre} - ${persona}`;
    let documentoId: string | null = null;
    if (d.guardar) {
      const clave = await almacen.guardar(`${u.empresa_id}/documentos/${d.empleado_id}`, salida, 'docx');
      const x = await una<{ id: string }>(tx, `insert into documentos (empresa_id, empleado_id, solicitud_id, categoria, nombre, archivo, tipo_mime, tamano, subido_por)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [u.empresa_id, d.empleado_id, sol?.id ?? null, sol ? 'respuesta' : p.categoria === 'contrato' ? 'contratacion' : 'personal', nombre.slice(0, 200), clave, MIME_DOCX, salida.length, u.id]);
      documentoId = x!.id;
    }
    if (firma && d.firma && d.firma !== 'ninguna') {
      await registrarFirma(tx, { codigo: firma.codigo, modo: d.firma, documentoId, solicitudId: sol?.id ?? null, empleadoId: d.empleado_id,
        titulo: nombre, firmanteId: u.id, firmanteNombre: u.nombre, firmanteCargo: cargoFirmante, archivo: salida });
    }
    if (sol) {
      await tx.query(`insert into solicitud_eventos (empresa_id, solicitud_id, paso, paso_nombre, usuario_id, accion, comentario)
        values (app_empresa(), $1, null, null, $2, 'documento', $3)`, [sol.id, u.id, `Emitió el documento «${p.nombre}»${firma ? ' firmado' : ''}`]);
    }
    await auditar(tx, c, u, 'generar_documento', 'empleado', d.empleado_id, { modelo: p.nombre, guardado: d.guardar, firma: d.firma, solicitud: sol?.numero ?? null });
    return { salida, nombre, documentoId };
  });
  return c.body(new Uint8Array(r.salida), 200, {
    'Content-Type': MIME_DOCX,
    'Content-Disposition': `attachment; filename="${encodeURIComponent(r.nombre)}.docx"`,
    ...(r.documentoId ? { 'X-Documento': r.documentoId } : {}),
  });
});

/** Carga los modelos de ejemplo de Rost-AI (contrato, certificación laboral, constancia de horario). */
documentos.post('/ejemplos', async (c) => {
  const u = c.get('usuario');
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'recursos', 'modelos');
  const archivos = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.docx'));
  const EJEMPLOS: Record<string, [string, (typeof CATEGORIAS)[number]]> = {
    'contrato.docx': ['Contrato individual de trabajo', 'contrato'],
    'certificacion.docx': ['Certificación laboral', 'certificacion'],
    'constancia.docx': ['Constancia de horario', 'horario'],
    'resolucion_vacaciones.docx': ['Resolución de vacaciones', 'otro'],
  };
  let nuevos = 0;
  for (const f of archivos) {
    const [nombre, categoria] = EJEMPLOS[f] ?? [f.replace(/\.docx$/, ''), 'otro'];
    const datos = await readFile(join(dir, f));
    await conEmpresa(empresaDe(u), async (tx) => {
      if (await una(tx, 'select 1 from plantillas_documento where nombre = $1', [nombre])) return;
      const clave = await almacen.guardar(`${u.empresa_id}/modelos`, datos, 'docx');
      // El ejemplo de resolución queda como modelo de resolución de vacaciones si la empresa aún no tiene uno
      const uso = f === 'resolucion_vacaciones.docx' && !(await una(tx, "select 1 from plantillas_documento where uso = 'resolucion_vacaciones'")) ? 'resolucion_vacaciones' : null;
      await tx.query(`insert into plantillas_documento (empresa_id, nombre, categoria, descripcion, archivo, tamano, subido_por, uso)
        values ($1, $2, $3, 'Modelo de ejemplo de Rost-AI: revísalo con Asesoría Legal antes de usarlo.', $4, $5, $6, $7)`,
        [u.empresa_id, nombre, categoria, clave, datos.length, u.id, uso]);
      nuevos++;
    });
  }
  return c.json({ nuevos, total: archivos.length });
});
