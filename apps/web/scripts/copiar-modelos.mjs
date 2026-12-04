// Copia a public/ los modelos que usa el navegador sin depender de internet:
//  · public/models: guía facial (detección y malla; la identidad se valida en el servidor)
//  · public/ocr: lectura de la MRZ del pasaporte (Tesseract: worker, motor y datos de inglés)
//  · public/zxing: WebAssembly de zxing (QR y códigos de barras del documento)
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const raiz = resolve(import.meta.dirname, '..');
const candidatos = [join(raiz, 'node_modules/@vladmandic/human/models'), join(raiz, '../../node_modules/@vladmandic/human/models')];
const src = candidatos.find(existsSync);
const dst = join(raiz, 'public/models');

// OCR del pasaporte
const nm = [join(raiz, 'node_modules'), join(raiz, '../../node_modules')];
const buscar = (rel) => nm.map((d) => join(d, rel)).find(existsSync);
const ocr = join(raiz, 'public/ocr');
const archivosOcr = [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ...['', '-simd', '-relaxedsimd'].map((v) => [`tesseract.js-core/tesseract-core${v}-lstm.wasm.js`, `core/tesseract-core${v}-lstm.wasm.js`]),
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'lang/eng.traineddata.gz'],
];
for (const [de, a] of archivosOcr) {
  const origen = buscar(de), destino = join(ocr, a);
  if (!origen) { console.log(`OCR: falta ${de}; ejecuta npm install.`); continue; }
  mkdirSync(join(destino, '..'), { recursive: true });
  if (!existsSync(destino)) copyFileSync(origen, destino);
}

// zxing-wasm: lectura rápida de QR y PDF417 (cédula, licencia y etiqueta de visita)
{
  const origen = buscar('zxing-wasm/dist/reader/zxing_reader.wasm'), destino = join(raiz, 'public/zxing/zxing_reader.wasm');
  if (!origen) console.log('Falta zxing-wasm; ejecuta npm install.');
  else { mkdirSync(join(destino, '..'), { recursive: true }); if (!existsSync(destino)) copyFileSync(origen, destino); }
}

if (!src) { console.log('Modelos de Human no encontrados; ejecuta npm install.'); process.exit(0); }
mkdirSync(dst, { recursive: true });
for (const m of ['blazeface', 'facemesh']) for (const ext of ['json', 'bin']) {
  const destino = join(dst, `${m}.${ext}`);
  if (!existsSync(destino)) copyFileSync(join(src, `${m}.${ext}`), destino);
}
