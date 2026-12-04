import { resolve } from 'node:path';

function requerida(nombre: string): string {
  const v = process.env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre}. Revisa el archivo .env (ver .env.example).`);
  return v;
}
const num = (nombre: string, def: number) => {
  const n = Number(process.env[nombre]);
  return Number.isFinite(n) && process.env[nombre] !== '' ? n : def;
};

const raiz = resolve(import.meta.dirname, '../../../..');

export const config = {
  raiz,
  databaseUrl: requerida('DATABASE_URL'),
  llave: requerida('APP_LLAVE'),
  puerto: num('PUERTO', 8787),
  // En Fly.io la API escucha en todas las interfaces (HOST=0.0.0.0); en el equipo local, solo en 127.0.0.1
  host: process.env.HOST || '127.0.0.1',
  // Si está definido, solo se aceptan peticiones que traigan este secreto (las reenvía el Worker de Cloudflare)
  proxySecreto: process.env.PROXY_SECRETO || '',
  db: {
    pool: num('DB_POOL', 10),
    // Certificado de la autoridad de Supabase (PEM o PEM en base64): activa SSL verificado
    ca: process.env.DATABASE_CA || '',
  },
  // Archivos en Cloudflare R2 (API S3). Sin R2_BUCKET se usa el disco (ALMACEN_DIR).
  r2: {
    bucket: process.env.R2_BUCKET || '',
    accountId: process.env.R2_ACCOUNT_ID || '',
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
    endpoint: process.env.R2_ENDPOINT || '', // solo para pruebas (simulador S3 local)
  },
  almacenDir: resolve(raiz, process.env.ALMACEN_DIR || './storage'),
  biometria: {
    url: process.env.BIOMETRIA_URL || 'http://127.0.0.1:8790',
    token: process.env.BIOMETRIA_TOKEN || '',
    coincidencia: num('BIO_COINCIDENCIA', 0.42),   // coseno mínimo vs. la plantilla del empleado
    margen: num('BIO_MARGEN', 0.08),               // ventaja mínima sobre cualquier otro empleado
    sesion: num('BIO_SESION', 0.45),               // coseno mínimo entre el frente inicial y el final
    continuidad: num('BIO_CONTINUIDAD', 0.2),      // coseno mínimo de cada posición vs. el frente
    giroMin: num('BIO_GIRO_MIN', 0.07),            // cambio mínimo de giro (izquierda/derecha), medido con los 5 puntos de YuNet
    inclinacionMin: num('BIO_INCLINACION_MIN', 0.02), // la inclinación (arriba/abajo) se mide con menos sensibilidad que el giro
  },
  sesionHoras: num('SESION_HORAS', 12),
  produccion: process.env.NODE_ENV === 'production',
};

if (!/^[0-9a-f]{64}$/i.test(config.llave)) throw new Error('APP_LLAVE debe tener 64 caracteres hexadecimales (32 bytes).');
