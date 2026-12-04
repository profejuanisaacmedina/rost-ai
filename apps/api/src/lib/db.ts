import pg from 'pg';
import { config } from './config.js';

// Las columnas date se devuelven como texto 'YYYY-MM-DD' (sin conversión de zona horaria)
pg.types.setTypeParser(1082, (v) => v);
// numeric -> number
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
// bigint (count) -> number
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

/** SSL verificado con el certificado de Supabase (DATABASE_CA); sin él, la conexión es la de la URL (local). */
function opcionesConexion(): pg.PoolConfig {
  if (!config.db.ca) return { connectionString: config.databaseUrl, max: config.db.pool };
  const ca = config.db.ca.includes('BEGIN CERTIFICATE') ? config.db.ca : Buffer.from(config.db.ca, 'base64').toString('utf8');
  // sslmode en la URL tendría prioridad sobre `ssl`: se quita para usar el certificado indicado
  const url = new URL(config.databaseUrl);
  url.searchParams.delete('sslmode');
  return { connectionString: url.toString(), max: config.db.pool, ssl: { ca, rejectUnauthorized: true } };
}

export const pool = new pg.Pool(opcionesConexion());
// Si PostgreSQL corta una conexión ociosa (reinicio, suspensión del equipo), se descarta sin tumbar la API
pool.on('error', (e) => console.error('PostgreSQL (conexión ociosa):', e.message));

export type Tx = pg.PoolClient;

/**
 * Ejecuta `fn` en una transacción limitada a una empresa (Row-Level Security).
 * PostgreSQL solo deja ver y modificar filas de `empresaId`.
 */
export async function conEmpresa<T>(empresaId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return transaccion(fn, { empresa: empresaId });
}

/** Transacción del sistema (login, superadministrador, tareas internas): sin filtro por empresa. */
export async function comoSistema<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return transaccion(fn, { bypass: true });
}

async function transaccion<T>(fn: (tx: Tx) => Promise<T>, ctx: { empresa?: string; bypass?: boolean }): Promise<T> {
  const tx = await pool.connect();
  try {
    await tx.query('begin');
    await tx.query("select set_config('app.empresa_id', $1, true), set_config('app.bypass', $2, true)", [
      ctx.empresa ?? '',
      ctx.bypass ? 'on' : 'off',
    ]);
    const r = await fn(tx);
    await tx.query('commit');
    return r;
  } catch (e) {
    await tx.query('rollback').catch(() => {});
    throw e;
  } finally {
    tx.release();
  }
}

/** Primera fila o null. */
export async function una<T = Record<string, unknown>>(tx: Tx, sql: string, params: unknown[] = []): Promise<T | null> {
  const r = await tx.query(sql, params);
  return (r.rows[0] as T) ?? null;
}
export async function varias<T = Record<string, unknown>>(tx: Tx, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await tx.query(sql, params)).rows as T[];
}
