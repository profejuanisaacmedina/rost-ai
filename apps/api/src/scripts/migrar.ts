// Aplica las migraciones pendientes de db/migraciones y carga los catálogos geográficos.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../lib/config.js';
import { pool } from '../lib/db.js';
import { getCountries } from 'libphonenumber-js';
import { cargarFeriados } from '../lib/feriados.js';

const dir = join(config.raiz, 'db', 'migraciones');

async function main() {
  const c = await pool.connect();
  try {
    const { rows: [su] } = await c.query('select rolsuper from pg_roles where rolname = current_user');
    if (su?.rolsuper) {
      console.warn('AVISO: el usuario de DATABASE_URL es superusuario. La seguridad por empresa (RLS) NO aplica a superusuarios. Usa un usuario normal (scripts/crear-bd.ps1).');
    }
    await c.query('create table if not exists schema_migraciones (nombre text primary key, aplicado timestamptz not null default now())');
    const hechas = new Set((await c.query('select nombre from schema_migraciones')).rows.map((r) => r.nombre));
    const archivos = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    for (const f of archivos) {
      if (hechas.has(f)) continue;
      const sql = await readFile(join(dir, f), 'utf8');
      console.log(`Aplicando ${f}…`);
      await c.query('begin');
      try {
        await c.query(sql);
        await c.query('insert into schema_migraciones (nombre) values ($1)', [f]);
        await c.query('commit');
      } catch (e) {
        await c.query('rollback');
        throw new Error(`${f}: ${(e as Error).message}`);
      }
    }
    await cargarCatalogos(c);
    console.log('Base de datos al día.');
  } finally {
    c.release();
    await pool.end();
  }
}

/** División político-administrativa de Panamá (INEC, Censo 2023). Idempotente. */
async function cargarCatalogos(c: import('pg').PoolClient) {
  const div = JSON.parse(await readFile(join(config.raiz, 'db', 'datos', 'panama_division.json'), 'utf8')) as {
    provincias: [string, string][];
    distritos: Record<string, [string, string][]>;
    corregimientos: Record<string, [string, string][]>;
  };
  await c.query('begin');
  await c.query("select set_config('app.bypass', 'on', true)");
  // Todos los países (nombres en español), para residencia, nacionalidad y teléfonos
  const nombres = new Intl.DisplayNames(['es'], { type: 'region' });
  for (const codigo of getCountries()) {
    await c.query('insert into paises (codigo, nombre) values ($1, $2) on conflict (codigo) do update set nombre = excluded.nombre',
      [codigo, nombres.of(codigo) ?? codigo]);
  }
  const { rows: [{ n }] } = await c.query("select count(*)::int as n from provincias where pais = 'PA'");
  if (n === 0) {
    for (const [cp, np] of div.provincias) {
      const { rows: [p] } = await c.query("insert into provincias (pais, codigo, nombre) values ('PA', $1, $2) returning id", [cp, np]);
      for (const [cd, nd] of div.distritos[cp] ?? []) {
        const { rows: [d] } = await c.query('insert into distritos (provincia_id, codigo, nombre) values ($1, $2, $3) returning id', [p.id, cd, nd]);
        for (const [cc, nc] of div.corregimientos[`${cp}${cd}`] ?? div.corregimientos[`${cp}-${cd}`] ?? []) {
          await c.query('insert into corregimientos (distrito_id, codigo, nombre) values ($1, $2, $3)', [d.id, cc, nc]);
        }
      }
    }
    const { rows: [t] } = await c.query(`select (select count(*) from provincias)::int p, (select count(*) from distritos)::int d, (select count(*) from corregimientos)::int c`);
    console.log(`Catálogo de Panamá: ${t.p} provincias, ${t.d} distritos, ${t.c} corregimientos.`);
  }
  // Feriados de Panamá del año actual y el siguiente para las empresas que aún no los tienen
  const anio = new Date().getFullYear();
  const { rows: empresas } = await c.query('select id from empresas');
  for (const e of empresas) {
    for (const a of [anio, anio + 1]) {
      const { rows: [x] } = await c.query("select count(*)::int as n from feriados where empresa_id = $1 and extract(year from fecha) = $2", [e.id, a]);
      if (x.n === 0) await cargarFeriados(c, e.id, a);
    }
  }
  await c.query('commit');
}

main().catch((e) => { console.error('Error:', e.message); process.exit(1); });
