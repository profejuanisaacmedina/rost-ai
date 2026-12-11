import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, hashClave, requiereSesion, validarClaveNueva, verificarClave, type Vars } from '../lib/auth.js';
import { comoSistema, conEmpresa, una } from '../lib/db.js';
import { almacen } from '../lib/almacen.js';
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

// ------------------------------------------------------------------ Mi firma (imagen para firmar documentos)
cuenta.get('/firma', async (c) => {
  const u = c.get('usuario');
  if (!u.empresa_id) return c.json({ error: 'Sin firma' }, 404);
  const f = await conEmpresa(u.empresa_id, (tx) => una<{ archivo: string }>(tx, 'select archivo from firmas_usuario where usuario_id = $1', [u.id]));
  const datos = f ? await almacen.leer(f.archivo) : null;
  if (!datos) return c.json({ error: 'Sin firma' }, 404);
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' });
});

cuenta.put('/firma', async (c) => {
  const u = c.get('usuario');
  if (!u.empresa_id) throw error(400, 'Solo los usuarios de una empresa firman documentos.');
  const { imagen } = await cuerpo(c, z.object({ imagen: z.string().max(700_000) }));
  const m = imagen.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw error(400, 'La firma debe ser una imagen PNG.');
  const png = Buffer.from(m[1], 'base64');
  if (png.length < 24 || png.readUInt32BE(0) !== 0x89504e47 || png.readUInt32BE(12) !== 0x49484452) throw error(400, 'La firma debe ser una imagen PNG.');
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  if (w < 40 || h < 15 || w > 2400 || h > 1200) throw error(400, 'La imagen de la firma tiene un tamaño no válido.');
  const clave = await almacen.guardar(`${u.empresa_id}/firmas`, png, 'png');
  const anterior = await conEmpresa(u.empresa_id, async (tx) => {
    const a = await una<{ archivo: string }>(tx, 'select archivo from firmas_usuario where usuario_id = $1', [u.id]);
    await tx.query(`insert into firmas_usuario (usuario_id, empresa_id, archivo) values ($1, $2, $3)
      on conflict (usuario_id) do update set archivo = excluded.archivo, actualizado = now()`, [u.id, u.empresa_id, clave]);
    await auditar(tx, c, u, 'guardar_firma', 'usuario', u.id);
    return a?.archivo ?? null;
  });
  if (anterior) await almacen.borrar(anterior);
  return c.json({ ok: true });
});

cuenta.delete('/firma', async (c) => {
  const u = c.get('usuario');
  if (!u.empresa_id) return c.json({ ok: true });
  const anterior = await conEmpresa(u.empresa_id, async (tx) => {
    const a = await una<{ archivo: string }>(tx, 'delete from firmas_usuario where usuario_id = $1 returning archivo', [u.id]);
    if (a) await auditar(tx, c, u, 'quitar_firma', 'usuario', u.id);
    return a?.archivo ?? null;
  });
  if (anterior) await almacen.borrar(anterior);
  return c.json({ ok: true });
});
