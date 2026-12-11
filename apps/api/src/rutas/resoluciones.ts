// Resolución de vacaciones: cuando un empleado pide vacaciones, el analista de RRHH genera la resolución
// administrativa con el modelo Word de la empresa (o el predeterminado), la revisa y la valida.
// Al validarla queda numerada, adjunta a la solicitud (el empleado la ve) y guardada en su expediente.
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import { z } from 'zod';
import { auditar, empresaDe, filtroAlcance, puede, requiereModulo, requierePermiso, requiereSesion, type Usuario, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { almacen } from '../lib/almacen.js';
import { cuerpo, error, fecha, texto, textoOpc } from '../lib/http.js';
import { calcularSaldos } from '../lib/saldos.js';
import { cantidadLetras, fechaLetras, fechaTexto, sumarDias, sumarMeses } from '../lib/letras.js';
import { datosEmpleado } from './documentos.js';
import { PAGINA, pdfUnaPagina } from '../lib/pdf.js';
import { anularFirmas, aplicarFirma, modoFirma, nuevoCodigo, prepararFirma, registrarFirma, textoVerificacion, valoresFirma } from '../lib/firma.js';

export const resoluciones = new Hono<Vars>();
resoluciones.use('*', requiereSesion, requiereModulo('solicitudes'), requierePermiso('empleados.gestionar'));

const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MIME_PDF = 'application/pdf';
const MODELO_PREDETERMINADO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'recursos', 'modelos', 'resolucion_vacaciones.docx');

/** Campos que el analista revisa antes de validar (los demás datos salen del expediente). */
const camposEsquema = z.object({
  numero: texto(30).min(1, 'Indica el número de la resolución'),
  fecha: fecha,
  fecha_solicitud: fecha,
  dias: z.number().positive().max(365),
  fecha_inicio: fecha,
  fecha_fin: fecha,
  periodo_laborado: texto(400).min(3, 'Indica el periodo laborado al que corresponden'),
  funciones: texto(300).min(2, 'Indica las funciones o el cargo'),
  posicion: textoOpc(30),
  seguro_social: textoOpc(30),
  firmante_nombre: texto(120).min(3, 'Indica quién firma la resolución'),
  firmante_cargo: texto(200).min(3, 'Indica el cargo de quien firma'),
  firmante_genero: z.enum(['F', 'M']),
  unidad_emisora: textoOpc(200),
  fundamento: texto(1000).min(5, 'Indica el fundamento de derecho'),
  copias: textoOpc(1000),
  iniciales: textoOpc(30),
  ciudad: texto(80).min(2),
  firma: modoFirma,   // ninguna · imagen (firma manuscrita de quien valida) · digital (QR verificable)
}).refine((x) => x.fecha_fin >= x.fecha_inicio, { message: 'La fecha final no puede ser anterior a la inicial.' });
type Campos = z.infer<typeof camposEsquema>;

interface Contexto {
  s: { id: string; numero: number; empleado_id: string; estado: string; cantidad: number | null; fecha_inicio: string | null; fecha_fin: string | null; creado: string };
  existente: { id: string; numero: string; fecha: string; datos: { campos?: Campos }; documento_id: string | null; validado: string; validado_por: string | null;
    estado: 'por_firmar' | 'validada'; preparado: string | null; preparado_por: string | null } | null;
}

/** Solicitud de vacaciones dentro del alcance de quien la atiende. */
async function cargar(tx: Tx, u: Usuario, solicitudId: string): Promise<Contexto> {
  const p: unknown[] = [solicitudId];
  const s = await una<Contexto['s'] & { saldo_concepto: string | null; saldo_signo: number | null }>(tx, `
    select s.id, s.numero, s.empleado_id, s.estado, s.cantidad, s.fecha_inicio::text, s.fecha_fin::text, s.creado::date::text as creado,
           pr.saldo_concepto, pr.saldo_signo
      from solicitudes s join procesos pr on pr.id = s.proceso_id join empleados e on e.id = s.empleado_id
     where s.id = $1 ${filtroAlcance(u, p)}`, p);
  if (!s) throw error(404, 'Solicitud no encontrada.');
  if (s.saldo_concepto !== 'vacaciones' || s.saldo_signo !== -1) throw error(400, 'La resolución de vacaciones solo aplica a solicitudes de vacaciones.');
  const existente = await una<Contexto['existente'] & object>(tx, `select r.id, r.numero, r.fecha::text, r.datos, r.documento_id, r.validado, us.nombre as validado_por,
         r.estado, r.preparado, pr.nombre as preparado_por
    from resoluciones r left join usuarios us on us.id = r.validado_por left join usuarios pr on pr.id = r.preparado_por where r.solicitud_id = $1`, [s.id]);
  return { s, existente };
}

const iniciales = (nombre: string) => nombre.split(/\s+/).filter((w) => w.length > 2 || /^[A-ZÁÉÍÓÚÑ]/.test(w)).map((w) => w[0]).join('').slice(0, 3);

/** Periodo(s) de 11 meses a los que corresponden los días pedidos, consumiendo los periodos del más antiguo al más reciente. */
function periodos(ingreso: string | null, diasPorPeriodo: number, meses: number, consumidos: number, pedidos: number): string {
  if (!ingreso || pedidos <= 0) return '';
  const partes: string[] = [];
  let k = Math.floor(consumidos / diasPorPeriodo);
  let libres = diasPorPeriodo - (consumidos % diasPorPeriodo);
  let faltan = pedidos;
  while (faltan > 0 && partes.length < 6) {
    const toma = Math.min(libres, faltan);
    const desde = sumarMeses(ingreso, k * meses), hasta = sumarDias(sumarMeses(ingreso, (k + 1) * meses), -1);
    partes.push(`del ${fechaTexto(desde)} al ${fechaTexto(hasta)}, ${cantidadLetras(Math.round(toma * 100) / 100)} días`);
    faltan -= toma; k++; libres = diasPorPeriodo;
  }
  return partes.join(', y ');
}

/** Campos sugeridos: datos de la solicitud y del expediente, y los valores que la empresa usó la última vez. */
async function propuesta(tx: Tx, u: Usuario, x: Contexto): Promise<Campos> {
  const { s } = x;
  const e = await una<{ fecha_ingreso: string | null; posicion: string | null; seguro_social: string | null; cedula: string; cargo: string | null; unidad: string | null;
    sector: string; config: Record<string, unknown> }>(tx, `
    select e.fecha_ingreso::text, e.posicion, e.seguro_social, e.cedula, coalesce(ci.nombre, e.cargo) as cargo, coalesce(un.nombre, d.nombre) as unidad,
           em.sector, coalesce(em.config->'resolucion_vacaciones', '{}') as config
      from empleados e join empresas em on em.id = e.empresa_id left join catalogo_items ci on ci.id = e.cargo_id
      left join unidades un on un.id = e.unidad_id left join dependencias d on d.id = e.dependencia_id where e.id = $1`, [s.empleado_id]);
  const cfg = (e!.config ?? {}) as Partial<Campos>;
  const publico = e!.sector === 'publico';
  const saldos = await calcularSaldos(tx, u.empresa_id!, s.empleado_id);
  // Días ya tomados antes de esta solicitud (si ya se aplicó al saldo, no se cuenta dos veces)
  const propia = await una<{ n: number }>(tx, "select coalesce(sum(-cantidad), 0)::float as n from saldo_movimientos where solicitud_id = $1 and concepto = 'vacaciones'", [s.id]);
  // Las acumuladas son proporcionales (con decimales): se redondea a días enteros para ubicar el periodo
  const consumidos = Math.max(0, Math.round(saldos.vacaciones.acumuladas - saldos.vacaciones.disponibles - (propia?.n ?? 0)));
  const dias = Number(s.cantidad ?? 0);
  // Quien firma: el Jefe de Recursos Humanos (si hay uno activo), salvo que la empresa haya usado otro firmante antes
  const jefe = await una<{ nombre: string }>(tx, "select nombre from usuarios where empresa_id = app_empresa() and activo and rol = 'jefe_rrhh' order by creado limit 1");
  const firmanteCargo = cfg.firmante_cargo ?? (publico ? 'Jefa de la Oficina Institucional de Recursos Humanos' : 'Jefe de Recursos Humanos');
  return {
    numero: await siguienteNumero(tx),
    fecha: (await una<{ hoy: string }>(tx, 'select current_date::text as hoy'))!.hoy,
    fecha_solicitud: s.creado,
    dias,
    fecha_inicio: s.fecha_inicio ?? s.creado,
    fecha_fin: s.fecha_fin ?? s.fecha_inicio ?? s.creado,
    periodo_laborado: periodos(e!.fecha_ingreso, saldos.parametros.vacaciones_dias, saldos.parametros.vacaciones_meses, consumidos, dias),
    funciones: [e!.cargo, e!.unidad ? `en ${e!.unidad}` : ''].filter(Boolean).join(' '),
    posicion: e!.posicion ?? null,
    seguro_social: e!.seguro_social ?? null,
    firmante_nombre: cfg.firmante_nombre ?? jefe?.nombre ?? '',
    firmante_cargo: firmanteCargo,
    firmante_genero: cfg.firmante_genero ?? 'F',
    firma: cfg.firma ?? 'ninguna',
    unidad_emisora: cfg.unidad_emisora ?? (publico ? 'Oficina Institucional de Recursos Humanos' : 'Departamento de Recursos Humanos'),
    fundamento: cfg.fundamento ?? (publico
      ? 'Artículo 96 del Texto Único de la Ley No.9 de 20 de junio de 1994, que establece y regula la Carrera Administrativa, y el Artículo 796 del Código Administrativo, reformado por la Ley 121 de 6 de abril de 1943'
      : 'Artículo 54 del Código de Trabajo'),
    copias: cfg.copias ?? (publico ? 'c. Servidor Público\nc. Expediente' : 'c. Colaborador\nc. Expediente'),
    iniciales: (cfg.firmante_nombre ?? jefe?.nombre) ? `${iniciales((cfg.firmante_nombre ?? jefe?.nombre)!)}/ ${iniciales(u.nombre).toLowerCase()}` : `${iniciales(u.nombre)}`,
    ciudad: cfg.ciudad ?? 'Panamá',
  };
}

async function siguienteNumero(tx: Tx): Promise<string> {
  const r = await una<{ siguiente: string }>(tx, "select siguiente::text from secuencias where nombre = 'resolucion_vacaciones'");
  return r?.siguiente ?? '1';
}

/** Validaciones comunes al validar y al enviar a firma. */
async function revisar(tx: Tx, x: Contexto, c: Campos) {
  if (['rechazada', 'anulada'].includes(x.s.estado)) throw error(400, `La solicitud está ${x.s.estado}: no se puede emitir la resolución.`);
  const otra = await una(tx, "select 1 from resoluciones where tipo = 'vacaciones' and numero = $1 and solicitud_id <> $2", [c.numero, x.s.id]);
  if (otra) throw error(409, `Ya existe una resolución de vacaciones con el número ${c.numero}.`);
}

/** Avanza la numeración y recuerda el firmante y el formato para la próxima resolución. */
async function recordarDatos(tx: Tx, u: Usuario, c: Campos) {
  // Numeración: si se usó un número igual o mayor que el siguiente, la secuencia avanza
  if (/^\d+$/.test(c.numero)) {
    await tx.query(`insert into secuencias (empresa_id, nombre, prefijo, digitos, siguiente) values (app_empresa(), 'resolucion_vacaciones', '', 1, $1::bigint + 1)
      on conflict (empresa_id, nombre) do update set siguiente = greatest(secuencias.siguiente, excluded.siguiente)`, [c.numero]);
  }
  const recordar = { firmante_nombre: c.firmante_nombre, firmante_cargo: c.firmante_cargo, firmante_genero: c.firmante_genero,
    unidad_emisora: c.unidad_emisora, fundamento: c.fundamento, firma: c.firma, copias: c.copias, ciudad: c.ciudad };
  await tx.query("select set_config('app.bypass', 'on', true)"); // empresas solo se modifica en modo sistema
  await tx.query("update empresas set config = jsonb_set(coalesce(config, '{}'), '{resolucion_vacaciones}', $2::jsonb) where id = $1", [u.empresa_id, JSON.stringify(recordar)]);
  await tx.query("select set_config('app.bypass', 'off', true)");
}

/** Llena el modelo (el de la empresa marcado como "Resolución de vacaciones", o el predeterminado). */
async function generar(tx: Tx, u: Usuario, x: Contexto, cc: Campos, codigoFirma = 'BORRADOR'): Promise<{ salida: Buffer; nombre: string; modelo: string }> {
  // Quien no firma (el analista) ve el borrador sin firma: la pone el Jefe de RRHH al validarla
  const c: Campos = puede(u, 'documentos.firmar') ? cc : { ...cc, firma: 'ninguna' };
  const firma = await prepararFirma(tx, u, c.firma);
  const verificacion = textoVerificacion({ firmante: u.nombre, cargo: c.firmante_cargo, fecha: c.fecha, codigo: codigoFirma });
  const m = await una<{ nombre: string; archivo: string }>(tx, "select nombre, archivo from plantillas_documento where uso = 'resolucion_vacaciones' and activo");
  const modelo = m ? await almacen.leer(m.archivo) : await readFile(MODELO_PREDETERMINADO);
  if (!modelo) throw error(404, 'No se encontró el archivo del modelo de resolución.');
  const emp = await datosEmpleado(tx, u, x.s.empleado_id);
  const sector = await una<{ sector: string }>(tx, 'select sector from empresas where id = $1', [u.empresa_id]);
  const publico = sector?.sector === 'publico';
  const mujer = emp.sexo === 'Femenino';
  const servidor = publico ? (mujer ? 'servidora pública' : 'servidor público') : (mujer ? 'colaboradora' : 'colaborador');
  const p = await calcularSaldos(tx, u.empresa_id!, x.s.empleado_id);
  const fundamento = c.fundamento.replace(/\.$/, '');
  const valores: Record<string, string> = {
    ...emp,
    empresa_mayus: emp.empresa.toUpperCase(), unidad_emisora: c.unidad_emisora ?? '',
    numero_resolucion: c.numero, fecha_resolucion: fechaTexto(c.fecha), fecha_resolucion_letras: fechaLetras(c.fecha),
    firmante_titulo: `${c.firmante_genero === 'F' ? 'LA' : 'EL'} ${c.firmante_cargo.toUpperCase()}`,
    firmante_nombre: c.firmante_nombre, firmante_nombre_mayus: c.firmante_nombre.toUpperCase(), firmante_cargo: c.firmante_cargo,
    fecha_solicitud: fechaTexto(c.fecha_solicitud),
    el_servidor: `${mujer ? 'la' : 'el'} ${servidor}`, al_servidor: `${mujer ? 'a la' : 'al'} ${servidor}`,
    todo_servidor: publico ? 'todo servidor público' : 'todo trabajador',
    nombre_mayus: emp.nombre_completo.toUpperCase(),
    seguro_social: c.seguro_social || emp.seguro_social || emp.cedula,
    posicion: c.posicion ?? '', texto_posicion: c.posicion ? ` y posición No.${c.posicion}` : ',',
    funciones: c.funciones, dias_texto: cantidadLetras(c.dias), dias: String(c.dias),
    fecha_inicio: fechaTexto(c.fecha_inicio), fecha_fin: fechaTexto(c.fecha_fin), periodo_laborado: c.periodo_laborado,
    fundamento_legal: fundamento,
    fundamento_legal_mayus: fundamento.charAt(0).toUpperCase() + fundamento.slice(1),
    meses_derecho: cantidadLetras(p.parametros.vacaciones_meses), dias_derecho: cantidadLetras(p.parametros.vacaciones_dias),
    ciudad: c.ciudad, copias: c.copias ?? '', iniciales: c.iniciales ?? '',
    ...valoresFirma(c.firma, verificacion, codigoFirma),
  };
  let salida: Buffer;
  try {
    const doc = new Docxtemplater(new PizZip(modelo), { paragraphLoop: true, linebreaks: true, delimiters: { start: '{{', end: '}}' }, nullGetter: () => '' });
    doc.render(valores);
    salida = doc.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
  } catch { throw error(400, 'No se pudo llenar el modelo de resolución: revisa sus variables en Modelos de documentos.'); }
  if (firma && c.firma && c.firma !== 'ninguna') {
    salida = await aplicarFirma(salida, { modo: c.firma, imagen: firma.imagen, codigo: codigoFirma, texto: verificacion, ancla: c.firmante_nombre });
  }
  return { salida, nombre: `Resolución No.${c.numero} - Vacaciones - ${emp.nombre_completo}`, modelo: m?.nombre ?? 'Modelo predeterminado de Rost-AI' };
}

const descarga = (c: { body: (b: Uint8Array, s: 200, h: Record<string, string>) => Response }, r: { salida: Buffer; nombre: string }, pdf = false) =>
  c.body(new Uint8Array(r.salida), 200, {
    'Content-Type': pdf ? MIME_PDF : MIME_DOCX,
    'Content-Disposition': `${pdf ? 'inline' : 'attachment'}; filename="${encodeURIComponent(r.nombre)}.${pdf ? 'pdf' : 'docx'}"`,
    'Cache-Control': 'private, no-store',
  });

resoluciones.get('/solicitud/:id', async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const x = await cargar(tx, u, c.req.param('id'));
    const m = await una<{ id: string; nombre: string }>(tx, "select id, nombre from plantillas_documento where uso = 'resolucion_vacaciones' and activo");
    return {
      campos: x.existente?.datos?.campos ?? await propuesta(tx, u, x),
      existente: x.existente ? { id: x.existente.id, numero: x.existente.numero, fecha: x.existente.fecha, documento_id: x.existente.documento_id,
        validado: x.existente.validado, validado_por: x.existente.validado_por, estado: x.existente.estado,
        preparado: x.existente.preparado, preparado_por: x.existente.preparado_por } : null,
      puedo_firmar: puede(u, 'documentos.firmar'),
      modelo: m ?? null,
      solicitud: { estado: x.s.estado, numero: x.s.numero },
    };
  }));
});

/**
 * Borrador antes de validar (no se guarda ni consume número): ?formato=pdf da el PDF de una página legal, tal como
 * lo recibirá el empleado; si no, el Word (también en tamaño legal) para revisarlo o ajustarlo.
 */
resoluciones.post('/solicitud/:id/vista-previa', async (c) => {
  const u = c.get('usuario');
  const d = { campos: await cuerpo(c, camposEsquema) };
  const r = await conEmpresa(empresaDe(u), async (tx) => generar(tx, u, await cargar(tx, u, c.req.param('id')), d.campos));
  const pdf = c.req.query('formato') === 'pdf';
  const final = await pdfUnaPagina(r.salida, PAGINA.legal);
  return descarga(c, { salida: pdf ? final.pdf : final.docx, nombre: `BORRADOR - ${r.nombre}` }, pdf);
});

/** Valida la resolución: la numera, la adjunta a la solicitud y al expediente, y recuerda los datos del firmante. */
resoluciones.post('/solicitud/:id/validar', async (c) => {
  const u = c.get('usuario');
  const d = { campos: await cuerpo(c, camposEsquema) };
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const x = await cargar(tx, u, c.req.param('id'));
    await revisar(tx, x, d.campos);
    if (d.campos.firma !== 'ninguna' && !puede(u, 'documentos.firmar')) {
      throw error(403, 'Solo el Jefe de Recursos Humanos puede firmar la resolución: envíala a firma, o valídala sin firma.');
    }
    const codigo = nuevoCodigo();
    const g = await generar(tx, u, x, d.campos, codigo);
    // El documento oficial es un PDF de una sola página tamaño legal: el empleado solo recibe el PDF
    const { pdf } = await pdfUnaPagina(g.salida, PAGINA.legal);
    const clave = await almacen.guardar(`${u.empresa_id}/documentos/${x.s.empleado_id}`, pdf, 'pdf');
    const doc = await una<{ id: string }>(tx, `insert into documentos (empresa_id, empleado_id, solicitud_id, categoria, nombre, archivo, tipo_mime, tamano, subido_por)
      values ($1, $2, $3, 'respuesta', $4, $5, $6, $7, $8) returning id`, [u.empresa_id, x.s.empleado_id, x.s.id, `${g.nombre}.pdf`.slice(0, 200), clave, MIME_PDF, pdf.length, u.id]);
    let anterior: string | null = null;
    if (x.existente) {
      // Se reemplaza la versión anterior (corrección): su documento se elimina
      if (x.existente.documento_id) {
        await anularFirmas(tx, x.existente.documento_id, `Reemplazada por la resolución corregida No.${d.campos.numero}`);
        anterior = (await una<{ archivo: string }>(tx, 'delete from documentos where id = $1 returning archivo', [x.existente.documento_id]))?.archivo ?? null;
      }
      await tx.query("update resoluciones set numero = $2, fecha = $3, datos = $4, documento_id = $5, validado_por = $6, validado = now(), estado = 'validada' where id = $1",
        [x.existente.id, d.campos.numero, d.campos.fecha, JSON.stringify({ campos: d.campos, modelo: g.modelo }), doc!.id, u.id]);
    } else {
      await tx.query(`insert into resoluciones (empresa_id, tipo, solicitud_id, empleado_id, numero, fecha, datos, documento_id, validado_por)
        values ($1, 'vacaciones', $2, $3, $4, $5, $6, $7, $8)`,
        [u.empresa_id, x.s.id, x.s.empleado_id, d.campos.numero, d.campos.fecha, JSON.stringify({ campos: d.campos, modelo: g.modelo }), doc!.id, u.id]);
    }
    if (d.campos.firma && d.campos.firma !== 'ninguna') {
      await registrarFirma(tx, { codigo, modo: d.campos.firma, documentoId: doc!.id, solicitudId: x.s.id, empleadoId: x.s.empleado_id,
        titulo: g.nombre, firmanteId: u.id, firmanteNombre: u.nombre, firmanteCargo: d.campos.firmante_cargo, archivo: pdf });
    }
    await recordarDatos(tx, u, d.campos);
    const firmada = d.campos.firma !== 'ninguna' ? ' y la firmó' : '';
    await tx.query(`insert into solicitud_eventos (empresa_id, solicitud_id, paso, paso_nombre, usuario_id, accion, comentario)
      values (app_empresa(), $1, null, null, $2, 'documento', $3)`,
      [x.s.id, u.id, `${x.existente?.estado === 'validada' ? 'Corrigió' : 'Validó'} la resolución de vacaciones No.${d.campos.numero}${firmada}`]);
    await auditar(tx, c, u, x.existente?.estado === 'validada' ? 'corregir_resolucion' : 'validar_resolucion', 'solicitud', x.s.id, { numero: d.campos.numero, firma: d.campos.firma });
    return { numero: d.campos.numero, documento_id: doc!.id, anterior };
  });
  if (r.anterior) await almacen.borrar(r.anterior);
  return c.json({ ok: true, numero: r.numero, documento_id: r.documento_id });
});

/**
 * El analista prepara la resolución y la envía a firma: queda "por firmar" (con su número reservado) hasta que el
 * Jefe de Recursos Humanos la revisa y la valida con su firma. Si ya había una resolución emitida, sigue vigente hasta entonces.
 */
resoluciones.post('/solicitud/:id/enviar-firma', async (c) => {
  const u = c.get('usuario');
  const d = { campos: await cuerpo(c, camposEsquema) };
  if (d.campos.firma === 'ninguna') throw error(400, 'Elige cómo se firmará (manuscrita o digital con QR) antes de enviarla a firma.');
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    const x = await cargar(tx, u, c.req.param('id'));
    await revisar(tx, x, d.campos);
    const firmantes = await una<{ n: number }>(tx, "select count(*)::int as n from usuarios where empresa_id = app_empresa() and activo and rol in ('jefe_rrhh', 'admin')");
    if (!firmantes?.n) throw error(400, 'No hay ningún Jefe de Recursos Humanos activo para firmarla: créalo en Usuarios.');
    const datos = JSON.stringify({ campos: d.campos });
    if (x.existente) {
      await tx.query(`update resoluciones set numero = $2, fecha = $3, datos = $4, estado = 'por_firmar', preparado_por = $5, preparado = now() where id = $1`,
        [x.existente.id, d.campos.numero, d.campos.fecha, datos, u.id]);
    } else {
      await tx.query(`insert into resoluciones (empresa_id, tipo, solicitud_id, empleado_id, numero, fecha, datos, estado, preparado_por, preparado)
        values ($1, 'vacaciones', $2, $3, $4, $5, $6, 'por_firmar', $7, now())`,
        [u.empresa_id, x.s.id, x.s.empleado_id, d.campos.numero, d.campos.fecha, datos, u.id]);
    }
    await recordarDatos(tx, u, d.campos);
    await tx.query(`insert into solicitud_eventos (empresa_id, solicitud_id, paso, paso_nombre, usuario_id, accion, comentario)
      values (app_empresa(), $1, null, null, $2, 'documento', $3)`,
      [x.s.id, u.id, `Preparó la resolución de vacaciones No.${d.campos.numero} y la envió a firma del Jefe de Recursos Humanos`]);
    await auditar(tx, c, u, 'enviar_firma_resolucion', 'solicitud', x.s.id, { numero: d.campos.numero });
    return { numero: d.campos.numero };
  });
  return c.json({ ok: true, ...r });
});

/** Resoluciones que esperan la firma del Jefe de Recursos Humanos. */
resoluciones.get('/por-firmar', requierePermiso('documentos.firmar'), async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const p: unknown[] = [];
    return varias(tx, `select r.solicitud_id, r.numero, r.fecha::text, r.preparado, pr.nombre as preparado_por, s.numero as solicitud_numero,
        e.nombres || ' ' || e.apellidos as empleado
      from resoluciones r join solicitudes s on s.id = r.solicitud_id join empleados e on e.id = r.empleado_id
      left join usuarios pr on pr.id = r.preparado_por
      where r.estado = 'por_firmar' ${filtroAlcance(u, p)} order by r.preparado`, p);
  }));
});
