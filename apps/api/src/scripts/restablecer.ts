// Restablece la contraseña de una cuenta desde la terminal (cuando nadie puede entrar y el correo no está configurado).
//   npm run cuenta:restablecer -- correo@empresa.com
// Genera una contraseña temporal, la muestra UNA vez, desbloquea la cuenta y cierra sus sesiones.
import { claveTemporal, hashClave } from '../lib/auth.js';
import { comoSistema, pool, una } from '../lib/db.js';

const email = (process.argv[2] || '').trim().toLowerCase();
if (!email) {
  console.error('Uso: npm run cuenta:restablecer -- correo@empresa.com');
  process.exit(1);
}
const clave = claveTemporal();
const u = await comoSistema(async (tx) => {
  const r = await una<{ id: string; nombre: string }>(tx, `update usuarios set hash = $2, debe_cambiar = true, intentos_fallidos = 0,
    bloqueado_hasta = null, activo = true where email = $1 returning id, nombre`, [email, await hashClave(clave)]);
  if (r) {
    await tx.query('delete from sesiones where usuario_id = $1', [r.id]);
    await tx.query(`insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
      select empresa_id, id, 'restablecer_clave_terminal', 'usuario', id::text, '{}' from usuarios where id = $1`, [r.id]);
  }
  return r;
});
await pool.end();
if (!u) { console.error(`No existe una cuenta con el correo ${email}.`); process.exit(1); }
console.log(`\nCuenta: ${u.nombre} <${email}>\nContraseña temporal: ${clave}\n(Al entrar se pedirá crear una nueva. Esta clave no se vuelve a mostrar.)\n`);
