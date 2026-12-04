import { Hono } from 'hono';
import { z } from 'zod';
import { requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una, varias } from '../lib/db.js';
import { cuerpo } from '../lib/http.js';

export const notificaciones = new Hono<Vars>();
notificaciones.use('*', requiereSesion);

notificaciones.get('/', async (c) => {
  const u = c.get('usuario');
  if (!u.empresa_id) return c.json({ no_leidas: 0, lista: [] });
  return c.json(await conEmpresa(u.empresa_id, async (tx) => ({
    no_leidas: (await una<{ n: number }>(tx, 'select count(*)::int as n from notificaciones where usuario_id = $1 and not leida', [u.id]))?.n ?? 0,
    lista: await varias(tx, 'select id, titulo, texto, enlace, leida, fecha from notificaciones where usuario_id = $1 order by fecha desc limit 30', [u.id]),
  })));
});

notificaciones.post('/leer', async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({ ids: z.array(z.number().int()).max(100).optional() }));
  if (u.empresa_id) {
    await conEmpresa(u.empresa_id, (tx) => d.ids?.length
      ? tx.query('update notificaciones set leida = true where usuario_id = $1 and id = any($2)', [u.id, d.ids])
      : tx.query('update notificaciones set leida = true where usuario_id = $1 and not leida', [u.id]));
  }
  return c.json({ ok: true });
});
