-- Rost-AI: esquema inicial
CREATE TABLE IF NOT EXISTS empleados (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  cedula        TEXT NOT NULL UNIQUE,
  nombre        TEXT NOT NULL,
  departamento  TEXT,
  embeddings    TEXT NOT NULL,          -- JSON: arreglo de vectores faciales (no se guardan fotos)
  activo        INTEGER NOT NULL DEFAULT 1,
  creado        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS retos (
  nonce         TEXT PRIMARY KEY,
  empleado_id   INTEGER NOT NULL,
  pasos         TEXT NOT NULL,          -- JSON: ["izquierda","arriba","derecha"]
  expira        INTEGER NOT NULL,       -- epoch ms
  usado         INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS marcaciones (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  empleado_id   INTEGER NOT NULL,
  tipo          TEXT NOT NULL,          -- entrada | salida
  fecha_hora    TEXT NOT NULL,          -- hora del servidor, Panamá (UTC-5)
  fecha         TEXT NOT NULL,          -- YYYY-MM-DD Panamá
  similitud     REAL,
  real          REAL,
  vivo          REAL,
  lat           REAL,
  lng           REAL,
  agente        TEXT
);
CREATE INDEX IF NOT EXISTS idx_marc_emp_fecha ON marcaciones (empleado_id, fecha);

CREATE TABLE IF NOT EXISTS intentos_fallidos (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  empleado_id   INTEGER,
  cedula        TEXT,
  motivo        TEXT NOT NULL,
  fecha_hora    TEXT NOT NULL,
  similitud     REAL,
  agente        TEXT
);
