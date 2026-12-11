// Expediente ampliado del empleado (R9): salud cifrada, contactos, familiares, dependientes,
// fueros, documentos y saldos. El propio empleado ve lo suyo (salvo editar) desde el portal.
import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, puede, requierePermiso, requiereSesion, type Usuario, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias, type Tx } from '../lib/db.js';
import { almacen, decodificarDocumento } from '../lib/almacen.js';
import { cifrar, descifrarTexto } from '../lib/cifrado.js';
import { cuerpo, error, fecha, fechaOpc, texto, textoOpc } from '../lib/http.js';
import { calcularSaldos, disponible } from '../lib/saldos.js';
import { anularFirmas } from '../lib/firma.js';
import { dentroDeAlcance } from './empleados.js';

export const expediente = new Hono<Vars>();
expediente.use('*', requiereSesion);

const gestiona = requierePermiso('empleados.gestionar');
const CATEGORIAS = ['contratacion', 'personal', 'salud', 'academico', 'hoja_vida', 'evidencia', 'respuesta', 'otro'] as const;

/** ¿Puede ver el expediente de `empleadoId`? El propio empleado, o quien tiene permiso y alcance. */
async function puedeVerExpediente(tx: Tx, u: Usuario, empleadoId: string) {
  if (u.empleado_id === empleadoId) return;
  if (!puede(u, 'empleados.ver')) throw error(403, 'No tienes permiso.');
  await dentroDeAlcance(tx, u, empleadoId);
}

/** Los documentos de salud solo los ven el propio empleado y quien tiene permiso de salud. */
const verCategoria = (u: Usuario, empleadoId: string, categoria: string) =>
  categoria !== 'salud' || u.empleado_id === empleadoId || puede(u, 'salud.ver');

// ------------------------------------------------------------------ Vista completa
expediente.get('/:id', async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    await puedeVerExpediente(tx, u, id);
    const verSalud = u.empleado_id === id || puede(u, 'salud.ver');
    const salud = verSalud ? await una<{ datos: Buffer; actualizado: string }>(tx, 'select datos, actualizado from empleado_salud where empleado_id = $1', [id]) : null;
    if (salud && u.empleado_id !== id) await auditar(tx, c, u, 'ver_salud', 'empleado', id);
    const documentos = (await varias<{ categoria: string }>(tx, `
      select d.id, d.categoria, d.nombre, d.tipo_mime, d.tamano, d.vencimiento, d.creado, d.solicitud_id, us.nombre as subido_por
        from documentos d left join usuarios us on us.id = d.subido_por where d.empleado_id = $1 order by d.creado desc`, [id]))
      .filter((d) => verCategoria(u, id, d.categoria));
    return {
      salud: verSalud ? (salud ? { ...JSON.parse(descifrarTexto(salud.datos)), actualizado: salud.actualizado } : {}) : null,
      contactos: await varias(tx, 'select * from empleado_contactos where empleado_id = $1 order by tipo, nombre', [id]),
      fueros: await varias(tx, `select *, (hasta is null or hasta >= current_date) as vigente from empleado_fueros
        where empleado_id = $1 order by desde desc`, [id]),
      documentos,
      saldos: await calcularSaldos(tx, u.empresa_id!, id),
    };
  }));
});

// ------------------------------------------------------------------ Salud (cifrada)
expediente.put('/:id/salud', gestiona, requierePermiso('salud.ver'), async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  const d = await cuerpo(c, z.object({
    tipo_sangre: textoOpc(10), alergias: textoOpc(1000), condiciones: textoOpc(2000), medicamentos: textoOpc(1000),
    discapacidad_detalle: textoOpc(1000), observaciones: textoOpc(2000),
  }));
  await conEmpresa(empresaDe(u), async (tx) => {
    await dentroDeAlcance(tx, u, id);
    await tx.query(`insert into empleado_salud (empleado_id, empresa_id, datos) values ($1, $2, $3)
      on conflict (empleado_id) do update set datos = excluded.datos, actualizado = now()`, [id, u.empresa_id, cifrar(JSON.stringify(d))]);
    await auditar(tx, c, u, 'editar_salud', 'empleado', id);
  });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Contactos, familiares y dependientes
const contactoEsquema = z.object({
  tipo: z.enum(['urgencia', 'familiar', 'dependiente']),
  nombre: texto(150).min(1, 'El nombre es obligatorio'),
  parentesco: textoOpc(60), cedula: textoOpc(30), telefono: textoOpc(40),
  correo: z.string().trim().email('Correo inválido').max(150).nullish().or(z.literal('')).transform((v) => (v ? v : null)),
  fecha_nacimiento: fechaOpc, observacion: textoOpc(500),
});
const COLS_CONTACTO = ['tipo', 'nombre', 'parentesco', 'cedula', 'telefono', 'correo', 'fecha_nacimiento', 'observacion'] as const;

expediente.post('/:id/contactos', gestiona, async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  const d = await cuerpo(c, contactoEsquema);
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    await dentroDeAlcance(tx, u, id);
    const f = await una<{ id: string }>(tx, `insert into empleado_contactos (empresa_id, empleado_id, ${COLS_CONTACTO.join(', ')})
      values ($1, $2, ${COLS_CONTACTO.map((_, i) => `$${i + 3}`).join(', ')}) returning id`, [u.empresa_id, id, ...COLS_CONTACTO.map((k) => d[k])]);
    await auditar(tx, c, u, 'crear', 'contacto', f!.id, { empleado_id: id, tipo: d.tipo });
    return f!.id;
  });
  return c.json({ id: r });
});

expediente.put('/contactos/:cid', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, contactoEsquema);
  await conEmpresa(empresaDe(u), async (tx) => {
    const f = await una<{ empleado_id: string }>(tx, 'select empleado_id from empleado_contactos where id = $1', [c.req.param('cid')]);
    if (!f) throw error(404, 'Contacto no encontrado.');
    await dentroDeAlcance(tx, u, f.empleado_id);
    await tx.query(`update empleado_contactos set ${COLS_CONTACTO.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`,
      [c.req.param('cid'), ...COLS_CONTACTO.map((k) => d[k])]);
    await auditar(tx, c, u, 'editar', 'contacto', c.req.param('cid'));
  });
  return c.json({ ok: true });
});

expediente.delete('/contactos/:cid', gestiona, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const f = await una<{ empleado_id: string }>(tx, 'select empleado_id from empleado_contactos where id = $1', [c.req.param('cid')]);
    if (!f) throw error(404, 'Contacto no encontrado.');
    await dentroDeAlcance(tx, u, f.empleado_id);
    await tx.query('delete from empleado_contactos where id = $1', [c.req.param('cid')]);
    await auditar(tx, c, u, 'eliminar', 'contacto', c.req.param('cid'));
  });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Fueros y leyes especiales
expediente.post('/:id/fueros', gestiona, async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  const d = await cuerpo(c, z.object({
    tipo: z.enum(['maternidad', 'paternidad', 'discapacidad', 'enfermedad_cronica', 'sindical', 'otro']),
    desde: fecha, hasta: fechaOpc, base_legal: textoOpc(200), nota: textoOpc(500),
  }).refine((x) => !x.hasta || x.hasta >= x.desde, { message: 'La fecha final no puede ser anterior a la inicial.' }));
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    await dentroDeAlcance(tx, u, id);
    const f = await una<{ id: string }>(tx, `insert into empleado_fueros (empresa_id, empleado_id, tipo, desde, hasta, base_legal, nota)
      values ($1, $2, $3, $4, $5, $6, $7) returning id`, [u.empresa_id, id, d.tipo, d.desde, d.hasta, d.base_legal, d.nota]);
    await auditar(tx, c, u, 'crear', 'fuero', f!.id, { empleado_id: id, tipo: d.tipo });
    return f!.id;
  });
  return c.json({ id: r });
});

expediente.delete('/fueros/:fid', gestiona, async (c) => {
  const u = c.get('usuario');
  await conEmpresa(empresaDe(u), async (tx) => {
    const f = await una<{ empleado_id: string }>(tx, 'select empleado_id from empleado_fueros where id = $1', [c.req.param('fid')]);
    if (!f) throw error(404, 'Registro no encontrado.');
    await dentroDeAlcance(tx, u, f.empleado_id);
    await tx.query('delete from empleado_fueros where id = $1', [c.req.param('fid')]);
    await auditar(tx, c, u, 'eliminar', 'fuero', c.req.param('fid'));
  });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Documentos
/** Guarda un documento del expediente (también lo usan las solicitudes para evidencias y respuestas). */
export async function guardarDocumento(tx: Tx, u: Usuario, empleadoId: string, d: {
  categoria: (typeof CATEGORIAS)[number]; nombre: string; archivo: string; vencimiento?: string | null; solicitud_id?: string | null;
}) {
  const doc = decodificarDocumento(d.archivo);
  if (!doc) throw error(400, `"${d.nombre}": solo se aceptan PDF, JPG, PNG o Word (.docx) de hasta 10 MB.`);
  const clave = await almacen.guardar(`${u.empresa_id}/documentos/${empleadoId}`, doc.datos, doc.extension);
  const f = await una<{ id: string }>(tx, `insert into documentos (empresa_id, empleado_id, solicitud_id, categoria, nombre, archivo, tipo_mime, tamano, vencimiento, subido_por)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [u.empresa_id, empleadoId, d.solicitud_id ?? null, d.categoria, d.nombre.slice(0, 200), clave, doc.mime, doc.datos.length, d.vencimiento ?? null, u.id]);
  return f!.id;
}

export const documentoEsquema = z.object({ nombre: texto(200).min(1, 'Nombre del archivo obligatorio'), archivo: z.string().max(14_000_000) });

expediente.post('/:id/documentos', gestiona, async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  const d = await cuerpo(c, documentoEsquema.extend({ categoria: z.enum(CATEGORIAS), vencimiento: fechaOpc }));
  if (d.categoria === 'salud' && !puede(u, 'salud.ver')) throw error(403, 'No tienes permiso para documentos de salud.');
  const docId = await conEmpresa(empresaDe(u), async (tx) => {
    await dentroDeAlcance(tx, u, id);
    const r = await guardarDocumento(tx, u, id, d);
    await auditar(tx, c, u, 'subir_documento', 'empleado', id, { categoria: d.categoria, nombre: d.nombre });
    return r;
  });
  return c.json({ id: docId });
});

expediente.get('/documentos/:did', async (c) => {
  const u = c.get('usuario');
  const doc = await conEmpresa(empresaDe(u), async (tx) => {
    const d = await una<{ empleado_id: string; categoria: string; archivo: string; tipo_mime: string; nombre: string; solicitud_id: string | null }>(tx,
      'select empleado_id, categoria, archivo, tipo_mime, nombre, solicitud_id from documentos where id = $1', [c.req.param('did')]);
    if (!d) throw error(404, 'Documento no encontrado.');
    // Quien atiende la solicitud vinculada también puede verlo
    const aprobador = d.solicitud_id && await una(tx, `select 1 from solicitudes s where s.id = $1 and ($2 = any(s.aprobadores)
      or exists (select 1 from solicitud_eventos ev where ev.solicitud_id = s.id and ev.usuario_id = $2))`, [d.solicitud_id, u.id]);
    if (!aprobador) await puedeVerExpediente(tx, u, d.empleado_id);
    if (!aprobador && !verCategoria(u, d.empleado_id, d.categoria)) throw error(403, 'No tienes permiso para este documento.');
    if (u.empleado_id !== d.empleado_id) await auditar(tx, c, u, 'ver_documento', 'documento', c.req.param('did'));
    return d;
  });
  const datos = await almacen.leer(doc.archivo);
  if (!datos) throw error(404, 'Archivo no disponible.');
  return c.body(new Uint8Array(datos), 200, {
    'Content-Type': doc.tipo_mime,
    'Content-Disposition': `inline; filename="${encodeURIComponent(doc.nombre)}"`,
    'Cache-Control': 'private, no-store',
  });
});

expediente.delete('/documentos/:did', gestiona, async (c) => {
  const u = c.get('usuario');
  const archivo = await conEmpresa(empresaDe(u), async (tx) => {
    const d = await una<{ empleado_id: string; archivo: string; categoria: string }>(tx, 'select empleado_id, archivo, categoria from documentos where id = $1', [c.req.param('did')]);
    if (!d) throw error(404, 'Documento no encontrado.');
    await dentroDeAlcance(tx, u, d.empleado_id);
    if (d.categoria === 'salud' && !puede(u, 'salud.ver')) throw error(403, 'No tienes permiso.');
    await anularFirmas(tx, c.req.param('did'), 'El documento fue eliminado del expediente');
    await tx.query('delete from documentos where id = $1', [c.req.param('did')]);
    await auditar(tx, c, u, 'eliminar', 'documento', c.req.param('did'));
    return d.archivo;
  });
  await almacen.borrar(archivo);
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Saldos: ajuste manual (sumar, restar o fijar un valor)
const r2 = (x: number) => Math.round(x * 100) / 100;
const NOMBRE_SALDO = { vacaciones: 'vacaciones', compensatorio: 'tiempo compensatorio', incapacidad: 'licencia por enfermedad', permisos: 'permisos' } as const;
const ANUALES = ['incapacidad', 'permisos'];   // saldos que se reinician cada 1 de enero
expediente.post('/:id/saldos', requierePermiso('saldos.ajustar'), async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  const d = await cuerpo(c, z.object({
    concepto: z.enum(['vacaciones', 'compensatorio', 'incapacidad', 'permisos']),
    // Sin operación: cantidad con signo (positivo suma, negativo resta), como antes
    operacion: z.enum(['sumar', 'restar', 'fijar']).optional(),
    cantidad: z.number().refine((x) => Number.isFinite(x) && Math.abs(x) <= 10000, 'Cantidad inválida'),
    fecha: fecha, nota: texto(500).min(3, 'Explica el motivo del ajuste'),
  }).superRefine((x, ctx) => {
    if (x.operacion === 'fijar' ? x.cantidad < -1000 : x.operacion ? x.cantidad <= 0 : x.cantidad === 0) {
      ctx.addIssue({ code: 'custom', path: ['cantidad'], message: x.operacion === 'fijar' ? 'Valor inválido' : 'La cantidad debe ser mayor que cero' });
    }
  }));
  const r = await conEmpresa(empresaDe(u), async (tx) => {
    await dentroDeAlcance(tx, u, id);
    const antes = disponible(await calcularSaldos(tx, u.empresa_id!, id), d.concepto);
    let delta = d.operacion === 'restar' ? -d.cantidad : d.cantidad;
    let fechaMov = d.fecha;
    const hoy = (await una<{ hoy: string }>(tx, 'select current_date::text as hoy'))!.hoy; // la misma fecha con que se calculan los saldos
    if (d.operacion === 'fijar') {
      delta = r2(d.cantidad - antes);
      // La licencia por enfermedad y los permisos son del año en curso: el valor fijado vale para este año
      if (ANUALES.includes(d.concepto)) fechaMov = hoy;
      if (delta === 0) throw error(400, `El saldo de ${NOMBRE_SALDO[d.concepto]} ya es ${antes}.`);
    } else if (ANUALES.includes(d.concepto) && d.fecha.slice(0, 4) !== hoy.slice(0, 4)) {
      throw error(400, `El saldo de ${NOMBRE_SALDO[d.concepto]} se reinicia cada año: el ajuste debe tener fecha de este año.`);
    }
    const nota = d.operacion === 'fijar' ? `Saldo fijado en ${d.cantidad} (antes ${antes}). ${d.nota}` : d.nota;
    await tx.query(`insert into saldo_movimientos (empresa_id, empleado_id, concepto, cantidad, fecha, origen, nota, registrado_por)
      values ($1, $2, $3, $4, $5, 'ajuste', $6, $7)`, [u.empresa_id, id, d.concepto, delta, fechaMov, nota, u.id]);
    const despues = disponible(await calcularSaldos(tx, u.empresa_id!, id), d.concepto);
    await auditar(tx, c, u, 'ajustar_saldo', 'empleado', id, { ...d, delta, antes, despues });
    return { antes, delta, despues };
  });
  return c.json({ ok: true, ...r });
});

expediente.get('/:id/saldos/movimientos', async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    await puedeVerExpediente(tx, u, id);
    return varias(tx, `select m.id, m.concepto, m.cantidad, m.fecha, m.origen, m.nota, m.solicitud_id, s.numero, us.nombre as registrado_por
      from saldo_movimientos m left join solicitudes s on s.id = m.solicitud_id left join usuarios us on us.id = m.registrado_por
      where m.empleado_id = $1 order by m.fecha desc, m.id desc`, [id]);
  }));
});

// ------------------------------------------------------------------ Asistencia mensual (porcentaje por mes del año)
// Días esperados = días laborables de su jornada, sin feriados, desde su ingreso y hasta hoy.
// Asistidos = días con entrada. Justificados = ausencias cubiertas por una solicitud aprobada (vacaciones, licencias, incapacidad...).
expediente.get('/:id/asistencia', async (c) => {
  const u = c.get('usuario');
  const id = c.req.param('id');
  const anio = Number(c.req.query('anio')) || new Date().getFullYear();
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    await puedeVerExpediente(tx, u, id);
    // Empleado VIP: no registra asistencia, no se le calculan días esperados
    if ((await una<{ vip: boolean }>(tx, 'select vip from empleados where id = $1', [id]))?.vip) return { anio, vip: true, meses: [], total: null };
    const filas = await varias<{ mes: number; esperados: number; asistidos: number; justificados: number }>(tx, `
      with emp as (
        select e.id, e.fecha_ingreso, coalesce(j.dias, '{1,2,3,4,5}') as dias, (now() at time zone em.zona_horaria)::date as hoy
          from empleados e join empresas em on em.id = e.empresa_id left join jornadas j on j.id = e.jornada_id where e.id = $1
      ), dias as (
        select g::date as d from emp, generate_series(make_date($2, 1, 1), least(make_date($2, 12, 31), emp.hoy), interval '1 day') g
      ), x as (
        select d,
          (extract(isodow from d)::int = any(emp.dias) and d >= coalesce(emp.fecha_ingreso, d)
            and not exists (select 1 from feriados f where f.fecha = d)) as laborable,
          exists (select 1 from marcaciones m where m.empleado_id = emp.id and m.fecha = d and m.tipo = 'entrada') as asistio,
          exists (select 1 from solicitudes s join procesos p on p.id = s.proceso_id
                   where s.empleado_id = emp.id and s.estado = 'aprobada' and p.categoria = 'incidencia'
                     and p.codigo not in ('tardanza', 'comp_realizado', 'comp_por_realizar')
                     and d between s.fecha_inicio and coalesce(s.fecha_fin, s.fecha_inicio)) as justificado
        from dias, emp
      )
      select extract(month from d)::int as mes,
             count(*) filter (where laborable)::int as esperados,
             count(*) filter (where laborable and asistio)::int as asistidos,
             count(*) filter (where laborable and not asistio and justificado)::int as justificados
        from x group by 1 order by 1`, [id, anio]);
    const meses = Array.from({ length: 12 }, (_, i) => {
      const f = filas.find((x) => x.mes === i + 1);
      const pct = (n: number) => (f && f.esperados ? Math.round((n / f.esperados) * 1000) / 10 : null);
      return { mes: i + 1, esperados: f?.esperados ?? 0, asistidos: f?.asistidos ?? 0, justificados: f?.justificados ?? 0,
        asistencia: f ? pct(f.asistidos) : null, con_justificadas: f ? pct(f.asistidos + f.justificados) : null };
    });
    const tot = meses.reduce((a, m) => ({ e: a.e + m.esperados, s: a.s + m.asistidos, j: a.j + m.justificados }), { e: 0, s: 0, j: 0 });
    return { anio, meses, total: { esperados: tot.e, asistidos: tot.s, justificados: tot.j,
      asistencia: tot.e ? Math.round((tot.s / tot.e) * 1000) / 10 : null, con_justificadas: tot.e ? Math.round(((tot.s + tot.j) / tot.e) * 1000) / 10 : null } };
  }));
});
