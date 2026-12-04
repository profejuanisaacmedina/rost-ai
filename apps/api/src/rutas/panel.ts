// Tablero de inicio para RRHH, administradores y supervisores
import { Hono } from 'hono';
import { empresaDe, filtroAlcance, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias } from '../lib/db.js';
import { ahoraLocal } from './comun.js';

export const panel = new Hono<Vars>();
panel.use('*', requiereSesion, requierePermiso('empleados.ver'));

panel.get('/', async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const { fecha, zona } = await ahoraLocal(tx, u.empresa_id!);
    const p: unknown[] = [fecha, zona];
    const alc = filtroAlcance(u, p);
    // Estado de hoy por empleado activo: última marcación y si su entrada fue tarde
    const hoy = `
      select e.id, e.dependencia_id, e.jornada_id,
             (select m.tipo from marcaciones m where m.empleado_id = e.id and m.fecha = $1 order by m.fecha_hora desc limit 1) as ultima,
             (select (m.fecha_hora at time zone $2)::time from marcaciones m where m.empleado_id = e.id and m.fecha = $1 and m.tipo = 'entrada'
               order by m.fecha_hora limit 1) as entrada
        from empleados e where e.estado = 'activo' and not e.vip ${alc}`;
    const k = await una(tx, `
      select count(*)::int as activos,
             count(*) filter (where h.ultima in ('entrada', 'fin_almuerzo'))::int as presentes,
             count(*) filter (where h.ultima = 'inicio_almuerzo')::int as almuerzo,
             count(*) filter (where h.ultima = 'salida')::int as salieron,
             count(*) filter (where h.ultima is null)::int as sin_marcar,
             count(*) filter (where h.entrada > j.entrada + make_interval(mins => j.tolerancia_min))::int as tardanzas,
             (select count(*) from rostros r join empleados e on e.id = r.empleado_id where e.estado = 'activo' ${alc})::int as con_rostro
        from (${hoy}) h left join jornadas j on j.id = h.jornada_id`, p);
    const porDependencia = await varias(tx, `
      select coalesce(d.nombre, 'Sin dependencia') as nombre, count(*)::int as trabajadores,
             count(*) filter (where h.ultima in ('entrada', 'fin_almuerzo', 'inicio_almuerzo'))::int as presentes
        from (${hoy}) h left join dependencias d on d.id = h.dependencia_id
       group by 1 order by 2 desc limit 12`, p);
    const p2: unknown[] = [fecha];
    const semana = await varias(tx, `
      select to_char(g.dia, 'YYYY-MM-DD') as fecha,
             (select count(*) from marcaciones m join empleados e on e.id = m.empleado_id where m.fecha = g.dia and m.tipo = 'entrada' ${filtroAlcance(u, p2)})::int as entradas
        from generate_series($1::date - 13, $1::date, interval '1 day') g(dia) order by 1`, p2);
    const intentos = await una(tx, `select count(*)::int as n from intentos_marcacion where fecha_hora > now() - interval '24 hours'`);
    return { fecha, indicadores: { ...k, intentos_24h: intentos?.n ?? 0 }, porDependencia, semana };
  }));
});
