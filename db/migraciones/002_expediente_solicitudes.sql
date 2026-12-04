-- =============================================================================
-- Rost-AI · Expediente ampliado (R9) y solicitudes con flujos de aprobación (R3, R4, R5, R12)
-- =============================================================================

-- ----------------------------------------------------------------- Expediente ampliado
alter table empleados
  add column estado_civil        text check (estado_civil in ('soltero', 'casado', 'unido', 'divorciado', 'viudo')),
  add column nacionalidad        text,
  add column seguro_social       text,                 -- número de la CSS
  add column res_provincia_id    int references provincias(id),
  add column res_distrito_id     int references distritos(id),
  add column res_corregimiento_id int references corregimientos(id),
  add column res_direccion       text,
  add column lugar_trabajo       text,                 -- piso, oficina o puesto dentro de la dependencia
  add column nivel_academico     text,
  add column profesion           text,
  add column perfil_profesional  text,
  add column discapacidad        boolean not null default false;

-- Datos de salud CIFRADOS (alergias, condiciones, medicamentos, tipo de sangre, detalle de discapacidad)
create table empleado_salud (
  empleado_id  uuid primary key references empleados(id) on delete cascade,
  empresa_id   uuid not null references empresas(id),
  datos        bytea not null,
  actualizado  timestamptz not null default now()
);

-- Contactos de urgencia, familiares y dependientes
create table empleado_contactos (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references empresas(id),
  empleado_id      uuid not null references empleados(id) on delete cascade,
  tipo             text not null check (tipo in ('urgencia', 'familiar', 'dependiente')),
  nombre           text not null,
  parentesco       text,
  cedula           text,
  telefono         text,
  correo           text,
  fecha_nacimiento date,
  observacion      text,
  creado           timestamptz not null default now()
);
create index on empleado_contactos (empleado_id);

-- Fueros y leyes especiales (maternidad, paternidad, discapacidad, enfermedad crónica, sindical...)
create table empleado_fueros (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references empresas(id),
  empleado_id  uuid not null references empleados(id) on delete cascade,
  tipo         text not null check (tipo in ('maternidad', 'paternidad', 'discapacidad', 'enfermedad_cronica', 'sindical', 'otro')),
  desde        date not null,
  hasta        date,
  base_legal   text,
  nota         text,
  creado       timestamptz not null default now()
);
create index on empleado_fueros (empleado_id);

-- ----------------------------------------------------------------- Procesos (tipos de solicitud) y su flujo
create table procesos (
  id                 uuid primary key default gen_random_uuid(),
  empresa_id         uuid not null references empresas(id),
  codigo             text not null,
  nombre             text not null,
  categoria          text not null check (categoria in ('incidencia', 'documento', 'otro')),
  descripcion        text,
  unidad             text not null default 'dias' check (unidad in ('dias', 'horas', 'ninguna')),
  requiere_evidencia boolean not null default false,
  saldo_concepto     text check (saldo_concepto in ('vacaciones', 'compensatorio', 'incapacidad')),
  saldo_signo        int check (saldo_signo in (-1, 1)),
  -- Pasos en orden: [{"rol": "jefe" | "director" | "rrhh", "nombre": "Jefe inmediato"}]
  flujo              jsonb not null default '[{"rol": "rrhh", "nombre": "Analista de RRHH"}]',
  tiempo_min_horas   int not null default 4 check (tiempo_min_horas >= 0),
  tiempo_max_horas   int not null default 48 check (tiempo_max_horas > 0),
  activo             boolean not null default true,
  orden              int not null default 100,
  creado             timestamptz not null default now(),
  actualizado        timestamptz not null default now(),
  unique (empresa_id, codigo),
  check ((saldo_concepto is null) = (saldo_signo is null))
);
create trigger procesos_act before update on procesos for each row execute function tocar_actualizado();

-- Analistas asignados a un proceso (si no hay, atiende cualquier usuario de RRHH con alcance sobre el empleado)
create table proceso_analistas (
  empresa_id  uuid not null references empresas(id),
  proceso_id  uuid not null references procesos(id) on delete cascade,
  usuario_id  uuid not null references usuarios(id) on delete cascade,
  primary key (proceso_id, usuario_id)
);

-- ----------------------------------------------------------------- Solicitudes
create table solicitudes (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references empresas(id),
  numero        bigint generated always as identity,
  empleado_id   uuid not null references empleados(id),
  proceso_id    uuid not null references procesos(id),
  estado        text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'anulada')),
  paso_actual   int not null default 0,
  aprobadores   uuid[] not null default '{}',        -- usuarios que pueden atender el paso actual
  vence         timestamptz,                          -- tiempo máximo del paso actual
  fecha_inicio  date,
  fecha_fin     date,
  hora_inicio   time,
  hora_fin      time,
  cantidad      numeric(8, 2),                        -- días u horas
  motivo        text not null,
  resultado     text check (resultado in ('aplicada', 'descontada', 'archivada')),
  creado_por    uuid references usuarios(id),
  creado        timestamptz not null default now(),
  actualizado   timestamptz not null default now(),
  cerrado       timestamptz
);
create index on solicitudes (empresa_id, estado);
create index on solicitudes (empleado_id);
create index on solicitudes using gin (aprobadores);
create trigger solicitudes_act before update on solicitudes for each row execute function tocar_actualizado();

-- Historial de cada solicitud (quién hizo qué en cada paso)
create table solicitud_eventos (
  id            bigserial primary key,
  empresa_id    uuid not null references empresas(id),
  solicitud_id  uuid not null references solicitudes(id) on delete cascade,
  paso          int,
  paso_nombre   text,
  usuario_id    uuid references usuarios(id) on delete set null,
  accion        text not null check (accion in ('creada', 'aprobada', 'rechazada', 'omitido', 'comentario', 'anulada', 'aplicada', 'descontada', 'archivada', 'documento')),
  comentario    text,
  fecha         timestamptz not null default now()
);
create index on solicitud_eventos (solicitud_id);

-- ----------------------------------------------------------------- Documentos (expediente, evidencias y respuestas)
create table documentos (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references empresas(id),
  empleado_id   uuid not null references empleados(id) on delete cascade,
  solicitud_id  uuid references solicitudes(id) on delete set null,
  categoria     text not null check (categoria in ('contratacion', 'personal', 'salud', 'academico', 'hoja_vida', 'evidencia', 'respuesta', 'otro')),
  nombre        text not null,
  archivo       text not null,          -- clave en el almacén (cifrado)
  tipo_mime     text not null,
  tamano        int not null,
  vencimiento   date,
  subido_por    uuid references usuarios(id) on delete set null,
  creado        timestamptz not null default now()
);
create index on documentos (empleado_id);
create index on documentos (solicitud_id);

-- ----------------------------------------------------------------- Saldos (vacaciones, compensatorio, incapacidad)
-- Las vacaciones acumuladas se calculan desde la fecha de ingreso; aquí van los usos y ajustes.
create table saldo_movimientos (
  id             bigserial primary key,
  empresa_id     uuid not null references empresas(id),
  empleado_id    uuid not null references empleados(id) on delete cascade,
  concepto       text not null check (concepto in ('vacaciones', 'compensatorio', 'incapacidad')),
  cantidad       numeric(8, 2) not null,    -- positivo suma, negativo resta
  fecha          date not null,
  origen         text not null check (origen in ('solicitud', 'ajuste')),
  solicitud_id   uuid references solicitudes(id) on delete set null,
  nota           text,
  registrado_por uuid references usuarios(id) on delete set null,
  creado         timestamptz not null default now()
);
create index on saldo_movimientos (empleado_id, concepto);

-- ----------------------------------------------------------------- Seguridad por empresa
do $$
declare t text;
begin
  foreach t in array array['empleado_salud', 'empleado_contactos', 'empleado_fueros', 'procesos', 'proceso_analistas',
                           'solicitudes', 'solicitud_eventos', 'documentos', 'saldo_movimientos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy por_empresa on %I using (app_bypass() or empresa_id = app_empresa()) '
                   'with check (app_bypass() or empresa_id = app_empresa())', t);
  end loop;
end $$;

-- ----------------------------------------------------------------- Procesos predeterminados
create or replace function crear_procesos_predeterminados(p_empresa uuid) returns void
language sql as $$
  insert into procesos (empresa_id, codigo, nombre, categoria, descripcion, unidad, requiere_evidencia, saldo_concepto, saldo_signo, flujo, tiempo_min_horas, tiempo_max_horas, orden)
  values
    (p_empresa, 'tardanza', 'Justificación de tardanza', 'incidencia', 'Explica el motivo de una llegada tarde.', 'horas', false, null, null,
     '[{"rol":"jefe","nombre":"Jefe inmediato"},{"rol":"rrhh","nombre":"Analista de tardanzas"}]', 4, 48, 10),
    (p_empresa, 'permiso', 'Permiso', 'incidencia', 'Ausencia autorizada por horas o días.', 'horas', false, null, null,
     '[{"rol":"jefe","nombre":"Jefe inmediato"},{"rol":"rrhh","nombre":"Analista de permisos"}]', 4, 48, 20),
    (p_empresa, 'ausencia', 'Justificación de ausencia', 'incidencia', 'Explica una ausencia de uno o más días.', 'dias', true, null, null,
     '[{"rol":"jefe","nombre":"Jefe inmediato"},{"rol":"rrhh","nombre":"Analista de RRHH"}]', 4, 48, 30),
    (p_empresa, 'vacaciones', 'Vacaciones', 'incidencia', 'Solicitud de días de vacaciones.', 'dias', false, 'vacaciones', -1,
     '[{"rol":"jefe","nombre":"Jefe inmediato"},{"rol":"director","nombre":"Director"},{"rol":"rrhh","nombre":"Analista de vacaciones"}]', 24, 72, 40),
    (p_empresa, 'incapacidad', 'Incapacidad (certificado médico)', 'incidencia', 'Adjunta el certificado de incapacidad.', 'dias', true, 'incapacidad', -1,
     '[{"rol":"rrhh","nombre":"Analista de RRHH"}]', 4, 24, 50),
    (p_empresa, 'licencia', 'Licencia', 'incidencia', 'Maternidad, paternidad, duelo, matrimonio u otras licencias.', 'dias', true, null, null,
     '[{"rol":"jefe","nombre":"Jefe inmediato"},{"rol":"rrhh","nombre":"Analista de RRHH"}]', 24, 72, 60),
    (p_empresa, 'mision', 'Misión oficial', 'incidencia', 'Trabajo fuera de la sede asignada.', 'dias', false, null, null,
     '[{"rol":"jefe","nombre":"Jefe inmediato"},{"rol":"director","nombre":"Director"}]', 4, 48, 70),
    (p_empresa, 'comp_por_realizar', 'Tiempo compensatorio por realizar', 'incidencia', 'Autorización previa para trabajar horas adicionales.', 'horas', false, null, null,
     '[{"rol":"jefe","nombre":"Jefe inmediato"}]', 4, 24, 80),
    (p_empresa, 'comp_realizado', 'Tiempo compensatorio realizado', 'incidencia', 'Registra las horas adicionales trabajadas (suman a tu saldo).', 'horas', false, 'compensatorio', 1,
     '[{"rol":"jefe","nombre":"Jefe inmediato"},{"rol":"rrhh","nombre":"Analista de RRHH"}]', 4, 48, 90),
    (p_empresa, 'comp_utilizado', 'Uso de tiempo compensatorio', 'incidencia', 'Usa horas de tu saldo de compensatorio.', 'horas', false, 'compensatorio', -1,
     '[{"rol":"jefe","nombre":"Jefe inmediato"},{"rol":"rrhh","nombre":"Analista de RRHH"}]', 4, 48, 100),
    (p_empresa, 'cert_trabajo', 'Certificación de trabajo', 'documento', 'Constancia de que laboras en la empresa.', 'ninguna', false, null, null,
     '[{"rol":"rrhh","nombre":"Ventanilla de RRHH"}]', 24, 72, 110),
    (p_empresa, 'cert_horario', 'Certificación de horario', 'documento', 'Constancia de tu jornada y horario.', 'ninguna', false, null, null,
     '[{"rol":"rrhh","nombre":"Ventanilla de RRHH"}]', 24, 72, 120),
    (p_empresa, 'otra', 'Otra solicitud a RRHH', 'otro', 'Cualquier otra consulta o trámite.', 'ninguna', false, null, null,
     '[{"rol":"rrhh","nombre":"Ventanilla de RRHH"}]', 24, 72, 130)
  on conflict (empresa_id, codigo) do nothing;
$$;

select set_config('app.bypass', 'on', true);
select crear_procesos_predeterminados(id) from empresas;
