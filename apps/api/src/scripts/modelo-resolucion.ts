// Genera el modelo predeterminado "Resolución de vacaciones" (recursos/modelos/resolucion_vacaciones.docx).
// Uso: npx tsx src/scripts/modelo-resolucion.ts
// La empresa puede descargarlo, ponerle su membrete (logos, pie de página) en Word y volver a subirlo con las mismas {{variables}}.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import PizZip from 'pizzip';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'recursos', 'modelos');
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type Trozo = string | { b: string };
const run = (x: Trozo, tam?: number) => {
  const b = typeof x !== 'string';
  const rpr = [b ? '<w:b/>' : '', tam ? `<w:sz w:val="${tam}"/><w:szCs w:val="${tam}"/>` : ''].join('');
  return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(b ? x.b : x)}</w:t></w:r>`;
};
const p = (trozos: Trozo[], o: { jc?: 'center' | 'both' | 'left'; antes?: number; despues?: number; tam?: number; interlineado?: number } = {}) =>
  `<w:p><w:pPr><w:spacing w:before="${o.antes ?? 0}" w:after="${o.despues ?? 200}" w:line="${o.interlineado ?? 360}" w:lineRule="auto"/>`
  + `<w:jc w:val="${o.jc ?? 'both'}"/></w:pPr>${trozos.map((t) => run(t, o.tam)).join('')}</w:p>`;

const cuerpo = [
  // Membrete: la empresa lo reemplaza por el suyo (logos) al personalizar el modelo
  p([{ b: '{{empresa_mayus}}' }], { jc: 'center', despues: 0, tam: 26 }),
  p(['{{unidad_emisora}}'], { jc: 'center', despues: 360, tam: 20 }),
  p([{ b: 'RESOLUCIÓN ADMINISTRATIVA No.{{numero_resolucion}}' }], { jc: 'center', despues: 0 }),
  p([{ b: '(Del {{fecha_resolucion}})' }], { jc: 'center', despues: 360 }),
  p([{ b: '{{firmante_titulo}}' }], { jc: 'center', despues: 0 }),
  p([{ b: 'En uso de sus facultades legales,' }], { jc: 'center', despues: 240 }),
  p([{ b: 'CONSIDERANDO:' }], { jc: 'center', despues: 240 }),
  p([{ b: 'PRIMERO' }, ': Que mediante solicitud de fecha {{fecha_solicitud}}, {{el_servidor}}, ', { b: '{{nombre_mayus}}' },
    ', con cédula de identidad personal ', { b: 'No.{{cedula}}' }, ', seguro social ', { b: 'No.{{seguro_social}}' },
    '{{texto_posicion}} con funciones de {{funciones}}, ha solicitado se le concedan {{dias_texto}} días de vacaciones.']),
  p([{ b: 'SEGUNDO' }, ': Que de conformidad con el {{fundamento_legal}}, se establece que, {{todo_servidor}} tiene derecho después de {{meses_derecho}} meses continuos de servicios, a {{dias_derecho}} días de descanso con sueldo.']),
  p([{ b: 'RESUELVE:' }], { jc: 'center', antes: 120, despues: 240 }),
  p([{ b: 'PRIMERO' }, ': Conceder {{al_servidor}} ', { b: '{{nombre_mayus}}' }, ', con cédula de identidad personal ', { b: 'No.{{cedula}}' },
    ', seguro social ', { b: 'No.{{seguro_social}}' }, ', {{dias_texto}} días de vacaciones.']),
  p([{ b: 'SEGUNDO' }, ': Las vacaciones concedidas serán efectivas a partir del {{fecha_inicio}} al {{fecha_fin}}.']),
  p([{ b: 'TERCERO' }, ': Estas vacaciones corresponden al periodo laborado {{periodo_laborado}}.']),
  p([{ b: 'FUNDAMENTO DE DERECHO' }, ': {{fundamento_legal_mayus}}.']),
  p(['Dado en la ciudad de {{ciudad}}, {{fecha_resolucion_letras}}.'], { antes: 120, despues: 960 }),
  p(['_________________________________'], { jc: 'center', despues: 0 }),
  p([{ b: '{{firmante_nombre_mayus}}' }], { jc: 'center', despues: 0 }),
  p(['{{firmante_cargo}}'], { jc: 'center', despues: 480 }),
  p(['{{copias}}'], { jc: 'left', despues: 120, tam: 18, interlineado: 240 }),
  p(['{{iniciales}}'], { jc: 'left', despues: 0, tam: 18 }),
].join('');

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
  + cuerpo
  + '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1300" w:right="1440" w:bottom="1200" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>'
  + '</w:body></w:document>';

// Se parte del modelo de certificación (estilos y relaciones mínimas) y se cambia el cuerpo
const zip = new PizZip(await readFile(join(dir, 'certificacion.docx')));
zip.file('word/document.xml', xml);
await writeFile(join(dir, 'resolucion_vacaciones.docx'), zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }));
console.log('Modelo generado:', join(dir, 'resolucion_vacaciones.docx'));
