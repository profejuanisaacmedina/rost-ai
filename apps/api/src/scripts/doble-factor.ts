// Apaga (o muestra) el doble factor de los administradores desde la terminal: para cuando el correo dejó de
// funcionar y ningún administrador puede recibir su código.
//   Local:      npm run doble-factor -- apagar
//   Producción: fly ssh console -a rost-api -C "/app/node_modules/.bin/tsx src/scripts/doble-factor.ts apagar"
// Sin argumento solo muestra el estado. Para volver a encenderlo: Plataforma → Correo (exige una prueba de envío).
import { comoSistema, pool, una } from '../lib/db.js';

const accion = (process.argv[2] || '').trim();
if (accion && accion !== 'apagar') {
  console.error('Uso: doble-factor.ts [apagar]');
  process.exit(1);
}
const f = await comoSistema(async (tx) => {
  if (accion === 'apagar') {
    await tx.query('update config_correo set doble_factor = false where id = 1');
    await tx.query(`insert into auditoria (accion, entidad, entidad_id, detalle) values ('editar', 'config_correo', '1', '{"doble_factor": false, "origen": "terminal"}')`);
  }
  return una<{ doble_factor: boolean; activo: boolean; probado: string | null }>(tx, 'select doble_factor, activo, probado from config_correo where id = 1');
});
console.log(f
  ? `Doble factor: ${f.doble_factor ? 'ENCENDIDO' : 'apagado'} · correo ${f.activo ? 'activo' : 'inactivo'} · última prueba: ${f.probado ?? 'nunca'}`
  : 'El correo no está configurado: el doble factor está apagado.');
await pool.end();
