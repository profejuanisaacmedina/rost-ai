-- =============================================================================
-- Rost-AI · Módulos por empresa, logo, fondo de kiosco, organigrama, carné digital,
-- evaluaciones de atención, recepción de visitas y notificaciones
-- =============================================================================

-- ----------------------------------------------------------------- Empresa: logo, módulos contratados y fondo del kiosco
alter table empresas
  add column logo          text,     -- clave del archivo en el almacén
  add column logo_tipo     text,
  add column modulos       text[] not null default '{kiosco,solicitudes,asistente,consulta_ia,visitas,carnet}',
  add column kiosco_fondo  text,
  add column kiosco_fondo_tipo text;

-- ----------------------------------------------------------------- Organigrama: responsable y secretaría (recepción) de cada área
alter table unidades
  add column responsable_id uuid references empleados(id) on delete set null,
  add column secretaria_id  uuid references empleados(id) on delete set null;

-- ----------------------------------------------------------------- Rol de recepción
alter table usuarios drop constraint usuarios_rol_check;
alter table usuarios add constraint usuarios_rol_check check (rol in ('superadmin', 'admin', 'rrhh', 'supervisor', 'recepcion', 'empleado'));

-- ----------------------------------------------------------------- Carné digital y evaluaciones de atención
alter table empleados add column carnet_token text unique;

create table evaluaciones_atencion (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references empresas(id),
  empleado_id  uuid not null references empleados(id) on delete cascade,
  puntuacion   int not null check (puntuacion between 1 and 5),
  comentario   text,
  nombre       text,                 -- opcional: quién evalúa
  contacto     text,                 -- opcional: teléfono o correo para seguimiento
  ip_hash      bytea,                -- solo para limitar abusos (no se guarda la IP)
  fecha        timestamptz not null default now()
);
create index on evaluaciones_atencion (empleado_id, fecha desc);

-- ----------------------------------------------------------------- Visitas (recepción)
create table visitas (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references empresas(id),
  tipo_documento    text not null check (tipo_documento in ('cedula', 'pasaporte', 'otro')),
  numero_documento  text not null,
  nombres           text not null,
  apellidos         text,
  procedencia       text,               -- empresa o institución de la que viene
  telefono          text,
  motivo            text not null,
  unidad_id         uuid references unidades(id) on delete set null,        -- área a la que se dirige
  empleado_id       uuid references empleados(id) on delete set null,       -- persona que lo atenderá
  dependencia_id    uuid references dependencias(id) on delete set null,    -- sede donde se registró
  foto              text,
  datos_escaneados  text,               -- texto leído del código QR o de barras
  observacion       text,
  registrado_por    uuid references usuarios(id) on delete set null,
  entrada           timestamptz not null default now(),
  salida            timestamptz
);
create index on visitas (empresa_id, entrada desc);
create index on visitas (empresa_id, numero_documento);

-- ----------------------------------------------------------------- Notificaciones dentro de la aplicación
create table notificaciones (
  id          bigserial primary key,
  empresa_id  uuid references empresas(id),
  usuario_id  uuid not null references usuarios(id) on delete cascade,
  titulo      text not null,
  texto       text,
  enlace      text,
  leida       boolean not null default false,
  fecha       timestamptz not null default now()
);
create index on notificaciones (usuario_id, leida, fecha desc);

do $$
declare t text;
begin
  foreach t in array array['evaluaciones_atencion', 'visitas', 'notificaciones'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy por_empresa on %I using (app_bypass() or empresa_id = app_empresa()) '
                   'with check (app_bypass() or empresa_id = app_empresa())', t);
  end loop;
end $$;

-- ----------------------------------------------------------------- Nombres de las licencias de salud según Panamá
select set_config('app.bypass', 'on', true);
update procesos set nombre = 'Incapacidad por gravidez (maternidad)' where codigo = 'maternidad' and nombre = 'Licencia de maternidad';
update procesos set nombre = 'Licencia por enfermedad (incapacidad)' where codigo = 'incapacidad' and nombre = 'Incapacidad (certificado médico)';
