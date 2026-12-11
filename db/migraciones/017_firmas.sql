-- Firmas en los documentos (resoluciones, certificaciones...).
--   firmas_usuario:   la imagen de la firma manuscrita de cada usuario (la sube él mismo; cifrada en el almacén).
--   firmas_documento: registro de cada documento firmado. El código va en el QR y permite a cualquiera
--                     verificar en /v/<código> quién firmó, cuándo y si el archivo es el original (huella SHA-256).

create table firmas_usuario (
  usuario_id   uuid primary key references usuarios(id) on delete cascade,
  empresa_id   uuid not null references empresas(id),
  archivo      text not null,                 -- clave en el almacén (PNG cifrado)
  actualizado  timestamptz not null default now()
);
alter table firmas_usuario enable row level security;
alter table firmas_usuario force row level security;
create policy por_empresa on firmas_usuario using (app_bypass() or empresa_id = app_empresa())
  with check (app_bypass() or empresa_id = app_empresa());

create table firmas_documento (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references empresas(id),
  codigo           text not null unique,        -- código de verificación (va en el QR)
  tipo             text not null check (tipo in ('imagen', 'digital')),
  documento_id     uuid references documentos(id) on delete set null,
  solicitud_id     uuid references solicitudes(id) on delete set null,
  empleado_id      uuid references empleados(id) on delete set null,
  titulo           text not null,               -- p. ej. "Resolución No.12 - Vacaciones"
  firmante_id      uuid references usuarios(id) on delete set null,
  firmante_nombre  text not null,
  firmante_cargo   text,
  huella           text not null,               -- SHA-256 (hex) del archivo firmado
  firmado          timestamptz not null default now(),
  anulado          timestamptz,
  motivo_anulacion text
);
create index on firmas_documento (empresa_id, documento_id);
alter table firmas_documento enable row level security;
alter table firmas_documento force row level security;
create policy por_empresa on firmas_documento using (app_bypass() or empresa_id = app_empresa())
  with check (app_bypass() or empresa_id = app_empresa());
