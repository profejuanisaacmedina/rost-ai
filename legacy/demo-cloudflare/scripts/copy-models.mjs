// Copia los modelos de IA que usa Rost-AI desde node_modules a public/models
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const src = 'node_modules/@vladmandic/human/models';
const dst = 'public/models';
const modelos = ['blazeface', 'facemesh', 'faceres', 'antispoof', 'liveness'];

if (!existsSync(src)) { console.log('Modelos no encontrados, omitiendo copia.'); process.exit(0); }
mkdirSync(dst, { recursive: true });
for (const m of modelos) for (const ext of ['json', 'bin']) copyFileSync(join(src, `${m}.${ext}`), join(dst, `${m}.${ext}`));
console.log(`Modelos copiados a ${dst}`);
