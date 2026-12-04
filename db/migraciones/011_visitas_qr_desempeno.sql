-- =============================================================================
-- Rost-AI · Visitas (lo nuevo de Visitas-QR: registro de visitantes, motivos de catálogo, etiqueta con QR,
-- salida por QR y automática, panel, exportación y eliminación) y Evaluación del desempeño
-- =============================================================================

-- ----------------------------------------------------------------- Visitantes: una ficha por persona (por documento)
create table visitantes (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references empresas(id),
  tipo_documento    text not null check (tipo_documento in ('cedula', 'pasaporte', 'otro')),
  numero_documento  text not null,            -- normalizado: cédula sin ceros a la izquierda, pasaporte en mayúsculas
  nombres           text not null,
  apellidos         text,
  sexo              text check (sexo in ('M', 'F')),
  nacionalidad      text,
  fecha_nacimiento  date,
  telefono          text,
  creado            timestamptz not null default now(),
  actualizado       timestamptz not null default now(),
  unique (empresa_id, tipo_documento, numero_documento)
);
create index on visitantes (empresa_id, numero_documento);

alter table visitas
  add column visitante_id       uuid references visitantes(id),
  add column motivo_id          uuid references catalogo_items(id) on delete set null,
  add column salida_automatica  boolean not null default false,
  add column observacion_salida text,
  add column salida_por         uuid references usuarios(id) on delete set null;
create index on visitas (empresa_id, entrada desc);
create index on visitas (visitante_id, entrada desc);

-- Catálogo de motivos de visita
alter table catalogo_items drop constraint catalogo_items_tipo_check;
alter table catalogo_items add constraint catalogo_items_tipo_check check (tipo in ('cargo', 'nacionalidad', 'tipo_sangre', 'motivo_visita'));

-- ----------------------------------------------------------------- Evaluación del desempeño
-- Plantilla: criterios con peso (%) y una escala (1 a 5 por omisión). El puntaje final va de 0 a 100.
create table desempeno_plantillas (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references empresas(id),
  nombre       text not null,
  descripcion  text,
  escala       jsonb not null,          -- [{"valor": 1, "etiqueta": "Deficiente"}, …]
  rangos       jsonb not null,          -- calificación final: [{"desde": 90, "etiqueta": "Excepcional"}, …]
  activo       boolean not null default true,
  creado       timestamptz not null default now(),
  unique (empresa_id, nombre)
);
create table desempeno_criterios (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references empresas(id),
  plantilla_id  uuid not null references desempeno_plantillas(id) on delete cascade,
  nombre        text not null,
  descripcion   text,
  peso          numeric(5,2) not null check (peso > 0 and peso <= 100),
  tipo          text not null default 'manual' check (tipo in ('manual', 'asistencia')), -- asistencia: se sugiere con las marcaciones del período
  orden         int not null default 100
);
create index on desempeno_criterios (plantilla_id);

-- Período: a qué lapso corresponde la evaluación. La periodicidad es parametrizable.
create table desempeno_periodos (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references empresas(id),
  nombre        text not null,
  periodicidad  text not null check (periodicidad in ('mensual', 'bimestral', 'trimestral', 'cuatrimestral', 'semestral', 'anual', 'personalizado')),
  desde         date not null,
  hasta         date not null check (hasta >= desde),
  plantilla_id  uuid not null references desempeno_plantillas(id),
  estado        text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  creado_por    uuid references usuarios(id) on delete set null,
  creado        timestamptz not null default now(),
  unique (empresa_id, nombre)
);

create table desempeno_evaluaciones (
  id                   uuid primary key default gen_random_uuid(),
  empresa_id           uuid not null references empresas(id),
  periodo_id           uuid not null references desempeno_periodos(id) on delete cascade,
  empleado_id          uuid not null references empleados(id) on delete cascade,
  evaluador_id         uuid references usuarios(id) on delete set null,
  estado               text not null default 'borrador' check (estado in ('borrador', 'enviada', 'acusada')),
  puntaje              numeric(5,2),          -- 0 a 100
  calificacion         text,
  fortalezas           text,
  mejoras              text,                  -- áreas de mejora
  plan_accion          text,                  -- objetivos y plan para el próximo período
  comentario_evaluador text,
  comentario_empleado  text,
  enviada_en           timestamptz,
  acusada_en           timestamptz,
  creado               timestamptz not null default now(),
  actualizado          timestamptz not null default now(),
  unique (periodo_id, empleado_id)
);
create index on desempeno_evaluaciones (empleado_id);

create table desempeno_respuestas (
  evaluacion_id  uuid not null references desempeno_evaluaciones(id) on delete cascade,
  criterio_id    uuid not null references desempeno_criterios(id) on delete cascade,
  empresa_id     uuid not null references empresas(id),
  valor          numeric(4,2) not null,
  comentario     text,
  primary key (evaluacion_id, criterio_id)
);

do $$
declare t text;
begin
  foreach t in array array['visitantes', 'desempeno_plantillas', 'desempeno_criterios', 'desempeno_periodos', 'desempeno_evaluaciones', 'desempeno_respuestas'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy por_empresa on %I using (app_bypass() or empresa_id = app_empresa()) '
                   'with check (app_bypass() or empresa_id = app_empresa())', t);
  end loop;
end $$;

-- Misma normalización que normalizarDocumento() de la API ('08-0123-04567' → '8-123-4567'; 'ab 123<<' → 'AB123')
create or replace function normalizar_documento(p_tipo text, p_numero text) returns text
language sql immutable as $$
  select case
    when p_tipo = 'cedula' and upper(trim(p_numero)) ~ '^[0-9A-Z]{1,4}[\s\-–—]+[0-9]+[\s\-–—]+[0-9]+$' then
      (select string_agg(case when p ~ '^[0-9]+$' then ltrim(p, '0') || case when ltrim(p, '0') = '' then '0' else '' end else p end, '-' order by o)
         from regexp_split_to_table(upper(trim(p_numero)), '[\s\-–—]+') with ordinality t(p, o))
    when p_tipo = 'cedula' then regexp_replace(upper(trim(p_numero)), '\s+', '', 'g')
    else regexp_replace(upper(trim(p_numero)), '[\s<]+', '', 'g')
  end
$$;

-- ----------------------------------------------------------------- Datos iniciales por empresa
create or replace function crear_predeterminados_011(p_empresa uuid) returns void
language plpgsql as $$
declare pl uuid;
begin
  insert into catalogo_items (empresa_id, tipo, nombre)
  select p_empresa, 'motivo_visita', m from unnest(array['Reunión', 'Trámite', 'Entrega de documentos', 'Entrevista de trabajo', 'Proveedor',
    'Mantenimiento o servicio técnico', 'Visita personal', 'Otro']) m
  on conflict do nothing;

  if not exists (select 1 from desempeno_plantillas where empresa_id = p_empresa) then
    insert into desempeno_plantillas (empresa_id, nombre, descripcion, escala, rangos) values (p_empresa, 'Evaluación general del desempeño',
      'Modelo de ejemplo: ajusta los criterios y sus pesos a tu organización.',
      '[{"valor":1,"etiqueta":"Deficiente"},{"valor":2,"etiqueta":"Necesita mejorar"},{"valor":3,"etiqueta":"Cumple"},{"valor":4,"etiqueta":"Supera lo esperado"},{"valor":5,"etiqueta":"Excepcional"}]',
      '[{"desde":90,"etiqueta":"Excepcional"},{"desde":75,"etiqueta":"Supera lo esperado"},{"desde":60,"etiqueta":"Cumple"},{"desde":40,"etiqueta":"Necesita mejorar"},{"desde":0,"etiqueta":"Insatisfactorio"}]')
    returning id into pl;
    insert into desempeno_criterios (empresa_id, plantilla_id, nombre, descripcion, peso, tipo, orden) values
      (p_empresa, pl, 'Calidad del trabajo', 'Exactitud, orden y cuidado en lo que entrega.', 15, 'manual', 1),
      (p_empresa, pl, 'Productividad', 'Volumen de trabajo y cumplimiento de plazos.', 15, 'manual', 2),
      (p_empresa, pl, 'Conocimiento del puesto', 'Dominio de las funciones, procesos y herramientas.', 15, 'manual', 3),
      (p_empresa, pl, 'Responsabilidad', 'Cumple sus compromisos y responde por sus resultados.', 15, 'manual', 4),
      (p_empresa, pl, 'Trabajo en equipo', 'Colabora, comparte información y apoya a sus compañeros.', 10, 'manual', 5),
      (p_empresa, pl, 'Iniciativa', 'Propone mejoras y resuelve sin esperar instrucciones.', 10, 'manual', 6),
      (p_empresa, pl, 'Comunicación y atención', 'Se expresa con claridad y trata con respeto a compañeros y usuarios.', 10, 'manual', 7),
      (p_empresa, pl, 'Asistencia y puntualidad', 'Se sugiere con las marcaciones del período (asistencia y tardanzas).', 10, 'asistencia', 8);
  end if;
end $$;

select set_config('app.bypass', 'on', true);

-- Módulo de desempeño para todas las empresas
alter table empresas alter column modulos set default '{kiosco,solicitudes,asistente,consulta_ia,visitas,carnet,planilla,documentos,desempeno}';
update empresas set modulos = array(select distinct unnest(modulos || '{desempeno}'::text[]));
select crear_predeterminados_011(id) from empresas;

-- Visitantes a partir de las visitas existentes (la ficha toma los datos de la visita más reciente).
-- El número se normaliza igual que en la API (lib/documento.ts): cédula sin ceros a la izquierda, pasaporte sin espacios ni '<'.
insert into visitantes (empresa_id, tipo_documento, numero_documento, nombres, apellidos, telefono, creado, actualizado)
select distinct on (empresa_id, tipo_documento, normalizar_documento(tipo_documento, numero_documento))
       empresa_id, tipo_documento, normalizar_documento(tipo_documento, numero_documento), nombres, apellidos, telefono, entrada, entrada
  from visitas order by empresa_id, tipo_documento, normalizar_documento(tipo_documento, numero_documento), entrada desc
on conflict do nothing;
update visitas v set visitante_id = x.id, numero_documento = x.numero_documento from visitantes x
 where v.visitante_id is null and x.empresa_id = v.empresa_id and x.tipo_documento = v.tipo_documento
   and x.numero_documento = normalizar_documento(v.tipo_documento, v.numero_documento);

select set_config('app.bypass', 'off', true);
