// Rost-AI · Servicio biométrico (Python)
//   node scripts/biometria.mjs --instalar   crea el entorno virtual, instala dependencias y descarga los modelos
//   node scripts/biometria.mjs              inicia el servicio en 127.0.0.1:8790
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, createWriteStream } from 'node:fs';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const raiz = resolve(import.meta.dirname, '..');
const dir = join(raiz, 'services', 'biometria');
const venv = join(dir, '.venv');
const win = process.platform === 'win32';
const py = join(venv, win ? 'Scripts' : 'bin', win ? 'python.exe' : 'python');

const MODELOS = [
  ['face_detection_yunet_2023mar.onnx', 'https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx'],
  ['face_recognition_sface_2021dec.onnx', 'https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx'],
];

function leerEnv() {
  const p = join(raiz, '.env');
  if (!existsSync(p)) return {};
  return Object.fromEntries(readFileSync(p, 'utf8').split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
}

function correr(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: dir });
  if (r.status !== 0) throw new Error(`Falló: ${cmd} ${args.join(' ')}`);
}

async function instalar() {
  if (!existsSync(py)) {
    console.log('Creando entorno virtual de Python…');
    correr(win ? 'python' : 'python3', ['-m', 'venv', '.venv']);
  }
  console.log('Instalando dependencias…');
  correr(py, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', '-r', 'requirements.txt']);
  mkdirSync(join(dir, 'modelos'), { recursive: true });
  for (const [nombre, url] of MODELOS) {
    const destino = join(dir, 'modelos', nombre);
    if (existsSync(destino)) continue;
    console.log(`Descargando ${nombre}…`);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`No se pudo descargar ${url} (${r.status})`);
    await pipeline(Readable.fromWeb(r.body), createWriteStream(destino));
  }
  console.log('Servicio biométrico listo. Inícialo con: npm run dev:bio');
}

function iniciar() {
  if (!existsSync(py)) { console.error('Primero ejecuta: npm run bio:instalar'); process.exit(1); }
  const env = { ...process.env, ...leerEnv() };
  const url = new URL(env.BIOMETRIA_URL || 'http://127.0.0.1:8790');
  const p = spawn(py, ['-m', 'uvicorn', 'servicio:app', '--host', url.hostname, '--port', url.port || '8790', '--log-level', 'warning'], {
    cwd: dir, env, stdio: 'inherit',
  });
  console.log(`Servicio biométrico en ${url.origin}`);
  p.on('exit', (c) => process.exit(c ?? 0));
}

if (process.argv.includes('--instalar')) instalar().catch((e) => { console.error(e.message); process.exit(1); });
else iniciar();
