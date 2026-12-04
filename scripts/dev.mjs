// Rost-AI · inicia todo en desarrollo: servicio biométrico, API y web.
//   npm run dev   →  http://localhost:5173
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const raiz = resolve(import.meta.dirname, '..');
if (!existsSync(resolve(raiz, '.env'))) {
  console.error('Falta el archivo .env. Ejecuta primero: powershell -ExecutionPolicy Bypass -File scripts\\crear-bd.ps1');
  process.exit(1);
}

// Antes de arrancar, aplica las migraciones pendientes de la base de datos (si faltan, pantallas como Inicio o Empleados fallan)
{
  const { spawnSync } = await import('node:child_process');
  console.log('\x1b[33m[bd]\x1b[0m Revisando migraciones…');
  const m = spawnSync('npm run migrar -w apps/api', { cwd: raiz, shell: true, env: process.env, stdio: 'inherit' });
  if (m.status !== 0) {
    console.error('\x1b[31m[bd] No se pudieron aplicar las migraciones. Revisa el mensaje de arriba (¿PostgreSQL está encendido?).\x1b[0m');
    process.exit(1);
  }
}

const COLORES = { bio: '\x1b[35m', api: '\x1b[36m', web: '\x1b[32m' };
const procesos = [
  ['bio', 'node', ['scripts/biometria.mjs']],
  ['api', 'npm', ['run', 'dev', '-w', 'apps/api']],
  ['web', 'npm', ['run', 'dev', '-w', 'apps/web']],
].map(([nombre, cmd, args]) => {
  // stdin desconectado: con stdin como pipe, `tsx watch` se queda esperando y la API nunca arranca.
  // Un solo comando de texto con shell (en Windows, npm es npm.cmd) evita el aviso DEP0190.
  const p = spawn([cmd, ...args].join(' '), { cwd: raiz, shell: true, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  const pref = `${COLORES[nombre]}[${nombre}]\x1b[0m `;
  const salida = (d) => process.stdout.write(d.toString().split(/\r?\n/).filter(Boolean).map((l) => pref + l).join('\n') + '\n');
  p.stdout.on('data', salida);
  p.stderr.on('data', salida);
  p.on('exit', (c) => { console.log(`${pref}\x1b[31mSE DETUVO (código ${c}). Revisa los mensajes [${nombre}] de arriba.\x1b[0m`); });
  return p;
});

const cerrar = () => { for (const p of procesos) p.kill(); process.exit(0); };
process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
