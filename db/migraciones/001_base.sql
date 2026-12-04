-- =============================================================================
-- Rost-AI · Esquema base (Fase 0)
--
-- Multiempresa: toda tabla con datos de una empresa lleva empresa_id y tiene
-- Row-Level Security FORZADA. La API abre cada transacción con
--   set_config('app.empresa_id', '<uuid>', true)
-- y PostgreSQL solo deja ver y escribir filas de esa empresa, aunque el código
-- olvide un WHERE. Las tareas de sistema (login, migraciones, superadmin) usan
--   set_config('app.bypass', 'on', true).
-- =============================================================================

create extension if not exists pgcrypto;
create extension if not exists citext;

create or replace function app_empresa() returns uuid
language sql stable as $$ select nullif(current_setting('app.empresa_id', true), '')::uuid $$;

create or replace function app_bypass() returns boolean
language sql stable as $$ select coalesce(current_setting('app.bypass', true), '') = 'on' $$;

create or replace function tocar_actualizado() returns trigger
language plpgsql as $$ begin new.actualizado := now(); return new; end $$;

-- ----------------------------------------------------------------- Catálogos geográficos (globales)
create table paises (
  codigo  char(2) primary key,
  nombre  text not null
);
create table provincias (
  id      serial primary key,
  pais    char(2) not null references paises(codigo),
  codigo  text not null,
  nombre  text not null,
  unique (pais, codigo)
);
create table distritos (
  id           serial primary key,
  provincia_id int not null references provincias(id),
  codigo       text not null,
  nombre       text not null,
  unique (provincia_id, codigo)
);
create table corregimientos (
  id          serial primary key,
  distrito_id int not null references distritos(id),
  codigo      text not null,
  nombre      text not null,
  unique (distrito_id, codigo)
);

-- ----------------------------------------------------------------- Empresas
create table empresas (
  id            uuid primary key default gen_random_uuid(),
  codigo        citext not null unique,            -- se usa para entrar con el rostro (ej. "demo")
  nombre        text not null,                     -- nombre comercial
  razon_social  text,
  ruc           text,
  dv            text,
  sector        text not null default 'privado' check (sector in ('privado', 'publico')),
  pais          char(2) not null default 'PA' references paises(codigo),
  zona_horaria  text not null default 'America/Panama',
  activo        boolean not null default true,
  config        jsonb not null default '{}',
  creado        timestamptz not null default now(),
  actualizado   timestamptz not null default now()
);
create trigger empresas_act before update on empresas for each row execute function tocar_actualizado();

-- ----------------------------------------------------------------- Estructura organizacional
-- Dirección ejecutiva → departamento → sección (árbol libre)
create table unidades (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references empresas(id),
  padre_id    uuid references unidades(id),
  tipo        text not null default 'departamento' check (tipo in ('direccion', 'departamento', 'seccion', 'otro')),
  codigo      text,
  nombre      text not null,
  activo      boolean not null default true,
  creado      timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index on unidades (empresa_id, padre_id);
create trigger unidades_act before update on unidades for each row execute function tocar_actualizado();

-- Dependencias: sedes, sucursales, instalaciones
create table dependencias (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references empresas(id),
  padre_id          uuid references dependencias(id),
  tipo              text not null default 'sede' check (tipo in ('sede', 'sucursal', 'instalacion', 'oficina', 'otro')),
  codigo            text,
  nombre            text not null,
  pais              char(2) not null default 'PA' references paises(codigo),
  provincia_id      int references provincias(id),
  distrito_id       int references distritos(id),
  corregimiento_id  int references corregimientos(id),
  lugar             text,                 -- lugar, barriada o calle
  edificio          text,
  piso              text,
  local             text,
  direccion         text,                 -- referencias adicionales
  lat               double precision,
  lng               double precision,
  geocerca_activa   boolean not null default false,
  radio_m           int not null default 200 check (radio_m between 20 and 5000),
  telefonos         text[] not null default '{}',
  correos           text[] not null default '{}',
  ruc               text,
  razon_comercial   text,
  foto              text,                 -- clave del archivo en el almacén
  activo            boolean not null default true,
  creado            timestamptz not null default now(),
  actualizado       timestamptz not null default now()
);
create index on dependencias (empresa_id);
create trigger dependencias_act before update on dependencias for each row execute function tocar_actualizado();

-- ----------------------------------------------------------------- Jornadas
create table jornadas (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references empresas(id),
  nombre            text not null,
  entrada           time not null,
  salida            time not null,
  almuerzo_inicio   time,
  almuerzo_fin      time,
  tolerancia_min    int not null default 5 check (tolerancia_min between 0 and 120),
  dias              int[] not null default '{1,2,3,4,5}',   -- 1 = lunes ... 7 = domingo
  activo            boolean not null default true,
  creado            timestamptz not null default now(),
  actualizado       timestamptz not null default now()
);
create trigger jornadas_act before update on jornadas for each row execute function tocar_actualizado();

-- ----------------------------------------------------------------- Empleados (expediente básico; se amplía en Fase 1)
create table empleados (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references empresas(id),
  codigo            text,
  cedula            text not null,
  nombres           text not null,
  apellidos         text not null,
  sexo              text check (sexo in ('F', 'M', 'X')),
  fecha_nacimiento  date,
  correo            citext,
  telefono          text,
  foto              text,
  cargo             text,
  dependencia_id    uuid references dependencias(id),
  unidad_id         uuid references unidades(id),
  jornada_id        uuid references jornadas(id),
  jefe_id           uuid references empleados(id),
  fecha_ingreso     date,
  estado            text not null default 'activo' check (estado in ('activo', 'inactivo', 'suspendido', 'licencia')),
  datos             jsonb not null default '{}',     -- campos ampliados del expediente (R9)
  creado            timestamptz not null default now(),
  actualizado       timestamptz not null default now(),
  unique (empresa_id, cedula),
  unique (empresa_id, codigo)
);
create index on empleados (empresa_id, dependencia_id);
create index on empleados (empresa_id, unidad_id);
create trigger empleados_act before update on empleados for each row execute function tocar_actualizado();

-- Plantilla biométrica CIFRADA (AES-256-GCM con la llave de la aplicación). No se guardan fotos aquí.
create table rostros (
  empleado_id  uuid primary key references empleados(id) on delete cascade,
  empresa_id   uuid not null references empresas(id),
  modelo       text not null,              -- ej. sface-2021dec
  plantilla    bytea not null,             -- vector promedio normalizado, cifrado
  muestras     int not null,
  calidad      real,                       -- similitud mínima entre muestras al registrar
  creado       timestamptz not null default now(),
  actualizado  timestamptz not null default now()
);
create trigger rostros_act before update on rostros for each row execute function tocar_actualizado();

-- ----------------------------------------------------------------- Seguridad
create table usuarios (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid references empresas(id),   -- null = superadministrador de la plataforma
  email             citext not null unique,
  nombre            text not null,
  hash              text,                            -- Argon2id; null = solo entra por rostro o directorio
  rol               text not null check (rol in ('superadmin', 'admin', 'rrhh', 'supervisor', 'empleado')),
  empleado_id       uuid references empleados(id) on delete set null,
  activo            boolean not null default true,
  debe_cambiar      boolean not null default false,  -- obliga a cambiar la contraseña al entrar
  intentos_fallidos int not null default 0,
  bloqueado_hasta   timestamptz,
  ultimo_acceso     timestamptz,
  creado            timestamptz not null default now(),
  actualizado       timestamptz not null default now(),
  check ((rol = 'superadmin') = (empresa_id is null))
);
create unique index usuarios_empleado_unico on usuarios (empleado_id) where empleado_id is not null;
create trigger usuarios_act before update on usuarios for each row execute function tocar_actualizado();

-- Alcance: qué dependencias o unidades ve un supervisor o analista (sin filas = toda la empresa)
create table usuario_alcances (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references empresas(id),
  usuario_id      uuid not null references usuarios(id) on delete cascade,
  dependencia_id  uuid references dependencias(id) on delete cascade,
  unidad_id       uuid references unidades(id) on delete cascade,
  check (num_nonnulls(dependencia_id, unidad_id) = 1)
);

create table sesiones (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references usuarios(id) on delete cascade,
  token_hash  bytea not null unique,
  metodo      text not null check (metodo in ('clave', 'rostro', 'directorio')),
  creado      timestamptz not null default now(),
  expira      timestamptz not null,
  ip          text,
  agente      text
);
create index on sesiones (expira);

create table auditoria (
  id          bigserial primary key,
  empresa_id  uuid references empresas(id),
  usuario_id  uuid references usuarios(id) on delete set null,
  accion      text not null,             -- crear, editar, eliminar, ver_foto, login...
  entidad     text not null,
  entidad_id  text,
  detalle     jsonb,
  ip          text,
  fecha       timestamptz not null default now()
);
create index on auditoria (empresa_id, fecha desc);

-- ----------------------------------------------------------------- Marcaciones
create table retos (
  nonce        uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references empresas(id),
  empleado_id  uuid not null references empleados(id) on delete cascade,
  proposito    text not null check (proposito in ('marcar', 'enrolar', 'entrar')),
  pasos        jsonb not null,
  datos        jsonb not null default '{}',
  expira       timestamptz not null,
  usado        boolean not null default false
);

create table marcaciones (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references empresas(id),
  empleado_id     uuid not null references empleados(id),
  tipo            text not null check (tipo in ('entrada', 'inicio_almuerzo', 'fin_almuerzo', 'salida')),
  fecha_hora      timestamptz not null default now(),   -- SIEMPRE la hora del servidor
  fecha           date not null,                        -- fecha local de la empresa
  dependencia_id  uuid references dependencias(id),     -- dependencia donde marcó (por geocerca) o la asignada
  lat             double precision,
  lng             double precision,
  precision_m     real,
  foto            text,                                 -- clave del archivo en el almacén
  similitud       real,
  metodo          text not null default 'rostro' check (metodo in ('rostro', 'manual')),
  registrado_por  uuid references usuarios(id),         -- marcación manual
  observacion     text,
  ip              text,
  agente          text
);
create index on marcaciones (empresa_id, fecha);
create index on marcaciones (empleado_id, fecha);

create table intentos_marcacion (
  id           bigserial primary key,
  empresa_id   uuid not null references empresas(id),
  empleado_id  uuid references empleados(id) on delete set null,
  proposito    text not null,
  motivo       text not null,
  detalle      jsonb,
  fecha_hora   timestamptz not null default now(),
  ip           text,
  agente       text
);
create index on intentos_marcacion (empresa_id, fecha_hora desc);

-- ----------------------------------------------------------------- IA: proveedores y consumo (nivel plataforma)
create table ia_proveedores (
  id               uuid primary key default gen_random_uuid(),
  etiqueta         text not null,
  proveedor        text not null check (proveedor in ('gemini', 'anthropic', 'openai', 'openai_compatible')),
  modelo           text not null,
  base_url         text,
  llave_cifrada    bytea,                 -- AES-256-GCM
  llave_pista      text,                  -- últimos 4 caracteres
  prioridad        int not null default 100,
  activo           boolean not null default true,
  tope_tokens_mes  bigint,
  precio_entrada   numeric(10, 4),        -- USD por millón de tokens
  precio_salida    numeric(10, 4),
  estado           text not null default 'sin_probar'
                   check (estado in ('sin_probar', 'ok', 'sin_saldo', 'llave_invalida', 'limite', 'error')),
  ultimo_error     text,
  pausado_hasta    timestamptz,
  ultimo_uso       timestamptz,
  creado           timestamptz not null default now(),
  actualizado      timestamptz not null default now()
);
create trigger ia_proveedores_act before update on ia_proveedores for each row execute function tocar_actualizado();

create table ia_uso (
  id               bigserial primary key,
  empresa_id       uuid references empresas(id),
  usuario_id       uuid references usuarios(id) on delete set null,
  proveedor_id     uuid references ia_proveedores(id) on delete set null,
  modelo           text,
  tipo             text not null check (tipo in ('consulta', 'chat', 'prueba')),
  tokens_entrada   int not null default 0,
  tokens_salida    int not null default 0,
  fecha            timestamptz not null default now()
);
create index on ia_uso (proveedor_id, fecha);

-- ----------------------------------------------------------------- Row-Level Security
do $$
declare t text;
begin
  foreach t in array array['unidades', 'dependencias', 'jornadas', 'empleados', 'rostros', 'usuario_alcances',
                           'retos', 'marcaciones', 'intentos_marcacion'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy por_empresa on %I using (app_bypass() or empresa_id = app_empresa()) '
                   'with check (app_bypass() or empresa_id = app_empresa())', t);
  end loop;
end $$;

-- Usuarios, auditoría y consumo de IA: la empresa ve los suyos; los de plataforma (empresa_id null) solo con bypass
do $$
declare t text;
begin
  foreach t in array array['usuarios', 'auditoria', 'ia_uso'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy por_empresa on %I using (app_bypass() or empresa_id = app_empresa()) '
                   'with check (app_bypass() or empresa_id = app_empresa())', t);
  end loop;
end $$;

-- Empresas: cada una se ve a sí misma
alter table empresas enable row level security;
alter table empresas force row level security;
create policy por_empresa on empresas using (app_bypass() or id = app_empresa()) with check (app_bypass());

-- Sesiones y proveedores de IA: solo el sistema
alter table sesiones enable row level security;
alter table sesiones force row level security;
create policy sistema on sesiones using (app_bypass()) with check (app_bypass());
alter table ia_proveedores enable row level security;
alter table ia_proveedores force row level security;
create policy sistema on ia_proveedores using (app_bypass()) with check (app_bypass());
