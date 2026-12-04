import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias } from '../lib/db.js';
import { almacen, decodificarImagen } from '../lib/almacen.js';
import { cuerpo, error, hora, horaOpc, texto, textoOpc, uuidOpc } from '../lib/http.js';

export const estructura = new Hono<Vars>();
estructura.use('*', requiereSesion);

const puedeVer = requierePermiso('empleados.ver');
const gestiona = requierePermiso('estructura.gestionar');

// ================================================================== Dependencias (R11)
const dependenciaEsquema = z.object({
  padre_id: uuidOpc,
  tipo: z.enum(['sede', 'sucursal', 'instalacion', 'oficina', 'otro']),
  codigo: textoOpc(40),
  nombre: texto(150).min(1, 'El nombre es obligatorio'),
  provincia_id: z.number().int().nullish().transform((v) => v ?? null),
  distrito_id: z.number().int().nullish().transform((v) => v ?? null),
  corregimiento_id: z.number().int().nullish().transform((v) => v ?? null),
  lugar: textoOpc(200), edificio: textoOpc(150), piso: textoOpc(40), local: textoOpc(40), direccion: textoOpc(400),
  lat: z.number().min(-90).max(90).nullish().transform((v) => v ?? null),
  lng: z.number().min(-180).max(180).nullish().transform((v) => v ?? null),
  geocerca_activa: z.boolean().default(false),
  radio_m: z.number().int().min(20).max(5000).default(200),
  telefonos: z.array(texto(40)).max(10).default([]),
  correos: z.array(z.string().trim().email('Correo inválido').max(150)).max(10).default([]),
  ruc: textoOpc(40), razon_comercial: textoOpc(200),
  activo: z.boolean().default(true),
}).refine((d) => !d.geocerca_activa || (d.lat !== null && d.lng !== null), { message: 'Para activar la geocerca indica latitud y longitud.' });

const COLS_DEP = ['padre_id', 'tipo', 'codigo', 'nombre', 'provincia_id', 'distrito_id', 'corregimiento_id', 'lugar', 'edificio', 'piso',
  'local', 'direccion', 'lat', 'lng', 'geocerca_activa', 'radio_m', 'telefonos', 'correos', 'ruc', 'razon_comercial', 'activo'] as const;

estructura.get('/dependencias', puedeVer, async (c) => {
  const emp = empresaDe(c.get('usuario'));
  return c.json(await conEmpresa(emp, (tx) => varias(tx, `
    select d.*, p.nombre as provincia, di.nombre as distrito, co.nombre as corregimiento, pa.nombre as padre,
           (select count(*) from empleados e where e.dependencia_id = d.id and e.estado <> 'inactivo')::int as trabajadores,
           (d.foto is not null) as tiene_foto
      from dependencias d
      left join provincias p on p.id = d.provincia_id
      left join distritos di on di.id = d.distrito_id
      left join corregimientos co on co.id = d.corregimiento_id
      left join dependencias pa on pa.id = d.padre_id
     order by d.activo desc, d.nombre`)));
});

estructura.post('/dependencias', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, dependenciaEsquema);
  const id = await conEmpresa(empresaDe(u), async (tx) => {
    const vals = COLS_DEP.map((k) => d[k]);
    const r = await una<{ id: string }>(tx, `insert into dependencias (empresa_id, ${COLS_DEP.join(', ')})
      values ($1, ${COLS_DEP.map((_, i) => `$${i + 2}`).join(', ')}) returning id`, [u.empresa_id, ...vals]);
    await auditar(tx, c, u, 'crear', 'dependencia', r!.id, { nombre: d.nombre });
    return r!.id;
  });
  return c.json({ id });
});

estructura.put('/dependencias/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, dependenciaEsquema);
  const id = c.req.param('id');
  if (d.padre_id === id) throw error(400, 'Una dependencia no puede depender de sí misma.');
  await conEmpresa(empresaDe(u), async (tx) => {
    const r = await tx.query(`update dependencias set ${COLS_DEP.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`,
      [id, ...COLS_DEP.map((k) => d[k])]);
    if (!r.rowCount) throw error(404, 'Dependencia no encontrada.');
    await auditar(tx, c, u, 'editar', 'dependencia', id, { nombre: d.nombre });
  });
  return c.json({ ok: true });
});

estructura.post('/dependencias/:id/foto', gestiona, async (c) => {
  const u = c.get('usuario');
  const { foto } = await cuerpo(c, z.object({ foto: z.string() }));
  const img = decodificarImagen(foto, 3_000_000);
  if (!img) throw error(400, 'La foto debe ser JPG o PNG de hasta 3 MB.');
  const emp = empresaDe(u);
  await conEmpresa(emp, async (tx) => {
    const ant = await una<{ foto: string | null }>(tx, 'select foto from dependencias where id = $1', [c.req.param('id')]);
    if (!ant) throw error(404, 'Dependencia no encontrada.');
    const clave = await almacen.guardar(`${emp}/dependencias`, img.datos, img.tipo);
    await tx.query('update dependencias set foto = $2 where id = $1', [c.req.param('id'), clave]);
    if (ant.foto) await almacen.borrar(ant.foto);
    await auditar(tx, c, u, 'editar', 'dependencia', c.req.param('id'), { foto: true });
  });
  return c.json({ ok: true });
});

estructura.get('/dependencias/:id/foto', puedeVer, async (c) => {
  const f = await conEmpresa(empresaDe(c.get('usuario')), (tx) => una<{ foto: string | null }>(tx, 'select foto from dependencias where id = $1', [c.req.param('id')]));
  const datos = f?.foto ? await almacen.leer(f.foto) : null;
  if (!datos) throw error(404, 'Sin foto.');
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': f!.foto!.includes('.png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, no-store' });
});

// ================================================================== Unidades organizacionales
const unidadEsquema = z.object({
  padre_id: uuidOpc,
  tipo: z.enum(['direccion', 'departamento', 'seccion', 'otro']),
  codigo: textoOpc(40),
  nombre: texto(150).min(1, 'El nombre es obligatorio'),
  activo: z.boolean().default(true),
  responsable_id: uuidOpc,
  secretaria_id: uuidOpc,
});

estructura.get('/unidades', puedeVer, async (c) => {
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, `
    select un.*, (select count(*) from empleados e where e.unidad_id = un.id and e.estado <> 'inactivo')::int as trabajadores,
           r.nombres || ' ' || r.apellidos as responsable, r.cargo as responsable_cargo, s.nombres || ' ' || s.apellidos as secretaria
      from unidades un left join empleados r on r.id = un.responsable_id left join empleados s on s.id = un.secretaria_id
     order by un.nombre`)));
});

estructura.post('/unidades', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, unidadEsquema);
  const id = await conEmpresa(empresaDe(u), async (tx) => {
    const r = await una<{ id: string }>(tx, `insert into unidades (empresa_id, padre_id, tipo, codigo, nombre, activo, responsable_id, secretaria_id)
      values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`, [u.empresa_id, d.padre_id, d.tipo, d.codigo, d.nombre, d.activo, d.responsable_id, d.secretaria_id]);
    await auditar(tx, c, u, 'crear', 'unidad', r!.id, { nombre: d.nombre });
    return r!.id;
  });
  return c.json({ id });
});

estructura.put('/unidades/:id', gestiona, async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, unidadEsquema);
  const id = c.req.param('id');
  await conEmpresa(empresaDe(u), async (tx) => {
    // Evita ciclos: el nuevo padre no puede estar debajo de esta unidad
    if (d.padre_id) {
      const ciclo = await una(tx, `with recursive sub as (select id from unidades where id = $1
        union all select un.id from unidades un join sub on un.padre_id = sub.id) select 1 from sub where id = $2`, [id, d.padre_id]);
      if (ciclo) throw error(400, 'La unidad superior no puede ser ella misma ni una de sus subunidades.');
    }
    const r = await tx.query('update unidades set padre_id = $2, tipo = $3, codigo = $4, nombre = $5, activo = $6, responsable_id = $7, secretaria_id = $8 where id = $1',
      [id, d.padre_id, d.tipo, d.codigo, d.nombre, d.activo, d.responsable_id, d.secretaria_id]);
    if (!r.rowCount) throw error(404, 'Unidad no encontrada.');
    await auditar(tx, c, u, 'editar', 'unidad', id, { nombre: d.nombre });
  });
  return c.json({ ok: true });
});

// ================================================================== Jornadas
const jornadaEsquema = z.object({
  nombre: texto(120).min(1, 'El nombre es obligatorio'),
  entrada: hora, salida: hora,
  almuerzo_inicio: horaOpc, almuerzo_fin: horaOpc,
  tolerancia_min: z.number().int().min(0).max(120).default(5),
  dias: z.array(z.number().int().min(1).max(7)).min(1, 'Elige al menos un día').max(7),
  activo: z.boolean().default(true),
  tipo: z.enum(['diurna', 'nocturna', 'mixta', 'especial']).default('diurna'),
  marcar_almuerzo: z.boolean().default(true),
  almuerzo_minutos: z.number().int().min(0).max(240).nullish().transform((v) => v ?? null),
});

estructura.get('/jornadas', puedeVer, async (c) => {
  return c.json(await conEmpresa(empresaDe(c.get('usuario')), (tx) => varias(tx, `
    select j.*, to_char(j.entrada, 'HH24:MI') as entrada, to_char(j.salida, 'HH24:MI') as salida,
           to_char(j.almuerzo_inicio, 'HH24:MI') as almuerzo_inicio, to_char(j.almuerzo_fin, 'HH24:MI') as almuerzo_fin,
           (select count(*) from empleados e where e.jornada_id = j.id and e.estado <> 'inactivo')::int as trabajadores
      from jornadas j order by j.nombre`)));
});

for (const metodo of ['post', 'put'] as const) {
  estructura[metodo](metodo === 'post' ? '/jornadas' : '/jornadas/:id', gestiona, async (c) => {
    const u = c.get('usuario');
    const d = await cuerpo(c, jornadaEsquema);
    if (d.marcar_almuerzo && (!d.almuerzo_inicio || !d.almuerzo_fin)) throw error(400, 'Indica el horario de almuerzo o desactiva "Marcar almuerzo".');
    if (d.almuerzo_inicio && d.almuerzo_fin && d.almuerzo_fin <= d.almuerzo_inicio) throw error(400, 'El fin del almuerzo debe ser después del inicio.');
    const minutos = d.almuerzo_minutos ?? (d.almuerzo_inicio && d.almuerzo_fin
      ? (Number(d.almuerzo_fin.slice(0, 2)) * 60 + Number(d.almuerzo_fin.slice(3, 5))) - (Number(d.almuerzo_inicio.slice(0, 2)) * 60 + Number(d.almuerzo_inicio.slice(3, 5))) : null);
    const vals = [d.nombre, d.entrada, d.salida, d.almuerzo_inicio, d.almuerzo_fin, d.tolerancia_min, d.dias, d.activo, d.tipo, d.marcar_almuerzo, minutos];
    const id = await conEmpresa(empresaDe(u), async (tx) => {
      if (metodo === 'post') {
        const r = await una<{ id: string }>(tx, `insert into jornadas (empresa_id, nombre, entrada, salida, almuerzo_inicio, almuerzo_fin, tolerancia_min, dias, activo, tipo, marcar_almuerzo, almuerzo_minutos)
          values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`, [u.empresa_id, ...vals]);
        await auditar(tx, c, u, 'crear', 'jornada', r!.id, { nombre: d.nombre });
        return r!.id;
      }
      const r = await tx.query(`update jornadas set nombre = $2, entrada = $3, salida = $4, almuerzo_inicio = $5, almuerzo_fin = $6,
        tolerancia_min = $7, dias = $8, activo = $9, tipo = $10, marcar_almuerzo = $11, almuerzo_minutos = $12 where id = $1`, [c.req.param('id'), ...vals]);
      if (!r.rowCount) throw error(404, 'Jornada no encontrada.');
      await auditar(tx, c, u, 'editar', 'jornada', c.req.param('id'), { nombre: d.nombre });
      return c.req.param('id');
    });
    return c.json({ id });
  });
}
