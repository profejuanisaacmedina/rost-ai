import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, hashClave, requiereSesion, validarClaveNueva, verificarClave, type Vars } from '../lib/auth.js';
import { comoSistema, una } from '../lib/db.js';
import { conservarEquipo } from '../lib/dobleFactor.js';
import { cuerpo, error } from '../lib/http.js';

export const cuenta = new Hono<Vars>();
cuenta.use('*', requiereSesion);

cuenta.post('/clave', async (c) => {
  const u = c.get('usuario');
  const { actual, nueva } = await cuerpo(c, z.object({ actual: z.string().max(200).optional(), nueva: z.string().max(200) }));
  const problema = validarClaveNueva(nueva);
  if (problema) throw error(400, problema);
  await comoSistema(async (tx) => {
    const fila = await una<{ hash: string | null }>(tx, 'select hash from usuarios where id = $1', [u.id]);
    // Quien entró con el rostro y aún no tiene contraseña puede crearla sin la actual
    if (fila?.hash && !(await verificarClave(fila.hash, actual ?? ''))) throw error(400, 'La contraseña actual no es correcta.');
    if (fila?.hash && (await verificarClave(fila.hash, nueva))) throw error(400, 'La nueva contraseña debe ser distinta de la actual.');
    const restaurarEquipo = await conservarEquipo(c, tx, u.id);
    await tx.query('update usuarios set hash = $2, debe_cambiar = false where id = $1', [u.id, await hashClave(nueva)]);
    // La base olvida los equipos recordados del usuario; el actual se conserva
    await restaurarEquipo();
    // Cierra las demás sesiones abiertas
    await tx.query('delete from sesiones where usuario_id = $1 and id <> $2', [u.id, u.sesion_id]);
    await auditar(tx, c, u, 'cambiar_clave', 'usuario', u.id);
  });
  return c.json({ ok: true });
});

cuenta.get('/tiene-clave', async (c) => {
  const u = c.get('usuario');
  const fila = await comoSistema((tx) => una<{ tiene: boolean }>(tx, 'select hash is not null as tiene from usuarios where id = $1', [u.id]));
  return c.json({ tiene: !!fila?.tiene });
});
