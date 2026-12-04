-- =============================================================================
-- Rost-AI · Catálogos (cargos, nacionalidades, feriados, jornadas), código de empleado
-- automático, correo, recuperación de contraseña y Fase 3 (chatbot y Consulta con IA)
-- =============================================================================

-- ----------------------------------------------------------------- Catálogos simples por empresa
create table catalogo_items (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references empresas(id),
  tipo        text not null check (tipo in ('cargo', 'nacionalidad')),
  codigo      text,
  nombre      text not null,
  activo      boolean not null default true,
  creado      timestamptz not null default now(),
  unique (empresa_id, tipo, nombre)
);

-- ----------------------------------------------------------------- Código de empleado automático
create table secuencias (
  empresa_id  uuid not null references empresas(id),
  nombre      text not null,                      -- 'empleado'
  prefijo     text not null default 'EMP-',
  digitos     int not null default 5 check (digitos between 1 and 12),
  siguiente   bigint not null default 1 check (siguiente >= 1),
  primary key (empresa_id, nombre)
);

-- ----------------------------------------------------------------- Empleados: cargo de catálogo y país de residencia
alter table empleados
  add column cargo_id uuid references catalogo_items(id),
  add column res_pais char(2) references paises(codigo);
alter table empleado_contactos add column pais_telefono char(2);

-- ----------------------------------------------------------------- Jornadas: tipo legal (Código de Trabajo de Panamá, arts. 30-36)
alter table jornadas add column tipo text not null default 'diurna' check (tipo in ('diurna', 'nocturna', 'mixta', 'especial'));

-- ----------------------------------------------------------------- Feriados
create table feriados (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references empresas(id),
  fecha       date not null,
  nombre      text not null,
  tipo        text not null default 'nacional' check (tipo in ('nacional', 'duelo', 'puente', 'empresa')),
  creado      timestamptz not null default now(),
  unique (empresa_id, fecha, nombre)
);
create index on feriados (empresa_id, fecha);

-- ----------------------------------------------------------------- Correo saliente (SMTP de la plataforma)
create table config_correo (
  id             int primary key default 1 check (id = 1),
  host           text not null,
  puerto         int not null default 587,
  seguro         boolean not null default false,   -- true = TLS directo (465); false = STARTTLS (587)
  usuario        text,
  clave_cifrada  bytea,
  remitente      text not null,                    -- "Rost-AI <no-responder@empresa.com>"
  activo         boolean not null default true,
  actualizado    timestamptz not null default now()
);

-- Recuperación de contraseña por correo
create table recuperaciones (
  token_hash  bytea primary key,
  usuario_id  uuid not null references usuarios(id) on delete cascade,
  expira      timestamptz not null,
  usado       boolean not null default false,
  creado      timestamptz not null default now()
);

-- ----------------------------------------------------------------- Fase 3: base de conocimiento, chatbot y atención humana
create table base_conocimiento (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references empresas(id),
  titulo      text not null,
  contenido   text not null,
  activo      boolean not null default true,
  creado      timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create trigger base_conocimiento_act before update on base_conocimiento for each row execute function tocar_actualizado();

create table chat_conversaciones (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references empresas(id),
  empleado_id  uuid not null references empleados(id) on delete cascade,
  estado       text not null default 'bot' check (estado in ('bot', 'escalada', 'atendida', 'cerrada')),
  asunto       text,
  agente_id    uuid references usuarios(id) on delete set null,
  escalada_en  timestamptz,
  creado       timestamptz not null default now(),
  actualizado  timestamptz not null default now()
);
create index on chat_conversaciones (empresa_id, estado);
create trigger chat_conversaciones_act before update on chat_conversaciones for each row execute function tocar_actualizado();

create table chat_mensajes (
  id               bigserial primary key,
  empresa_id       uuid not null references empresas(id),
  conversacion_id  uuid not null references chat_conversaciones(id) on delete cascade,
  autor            text not null check (autor in ('empleado', 'bot', 'agente', 'sistema')),
  usuario_id       uuid references usuarios(id) on delete set null,
  texto            text not null,
  datos            jsonb,           -- acción sugerida por el bot (p. ej., abrir una solicitud)
  fecha            timestamptz not null default now()
);
create index on chat_mensajes (conversacion_id, id);

-- ----------------------------------------------------------------- Seguridad por empresa
do $$
declare t text;
begin
  foreach t in array array['catalogo_items', 'secuencias', 'feriados', 'base_conocimiento', 'chat_conversaciones', 'chat_mensajes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy por_empresa on %I using (app_bypass() or empresa_id = app_empresa()) '
                   'with check (app_bypass() or empresa_id = app_empresa())', t);
  end loop;
end $$;
alter table config_correo enable row level security;
alter table config_correo force row level security;
create policy sistema on config_correo using (app_bypass()) with check (app_bypass());
alter table recuperaciones enable row level security;
alter table recuperaciones force row level security;
create policy sistema on recuperaciones using (app_bypass()) with check (app_bypass());

-- ----------------------------------------------------------------- Datos predeterminados por empresa
create or replace function crear_catalogos_predeterminados(p_empresa uuid) returns void
language plpgsql as $$
begin
  insert into secuencias (empresa_id, nombre) values (p_empresa, 'empleado') on conflict do nothing;

  -- Jornadas según el Código de Trabajo (validar horarios con la empresa)
  if not exists (select 1 from jornadas where empresa_id = p_empresa and tipo = 'nocturna') then
    insert into jornadas (empresa_id, nombre, tipo, entrada, salida, almuerzo_inicio, almuerzo_fin, tolerancia_min, dias) values
      (p_empresa, 'Nocturna 18:00 a 01:00 (7 h)', 'nocturna', '18:00', '01:00', null, null, 5, '{1,2,3,4,5,6}'),
      (p_empresa, 'Mixta 14:00 a 22:00 (7.5 h)', 'mixta', '14:00', '22:00', '18:00', '18:30', 5, '{1,2,3,4,5,6}');
  end if;
  if not exists (select 1 from jornadas where empresa_id = p_empresa and tipo = 'diurna') then
    insert into jornadas (empresa_id, nombre, tipo, entrada, salida, almuerzo_inicio, almuerzo_fin, tolerancia_min)
    values (p_empresa, 'Diurna 8:00 a 17:00', 'diurna', '08:00', '17:00', '12:00', '13:00', 5);
  end if;

  -- Nacionalidades frecuentes (se pueden agregar más o importar desde Excel)
  insert into catalogo_items (empresa_id, tipo, codigo, nombre)
  select p_empresa, 'nacionalidad', c, n from (values
    ('PA', 'Panameña'), ('CO', 'Colombiana'), ('VE', 'Venezolana'), ('CR', 'Costarricense'), ('NI', 'Nicaragüense'),
    ('DO', 'Dominicana'), ('CU', 'Cubana'), ('SV', 'Salvadoreña'), ('HN', 'Hondureña'), ('GT', 'Guatemalteca'),
    ('MX', 'Mexicana'), ('EC', 'Ecuatoriana'), ('PE', 'Peruana'), ('AR', 'Argentina'), ('CL', 'Chilena'),
    ('BR', 'Brasileña'), ('US', 'Estadounidense'), ('ES', 'Española'), ('CN', 'China'), ('IN', 'India'), ('OT', 'Otra')
  ) as v(c, n)
  on conflict do nothing;
end $$;

select set_config('app.bypass', 'on', true);
select crear_catalogos_predeterminados(id) from empresas;

-- Los cargos ya escritos en los empleados pasan al catálogo
insert into catalogo_items (empresa_id, tipo, nombre)
select distinct empresa_id, 'cargo', trim(cargo) from empleados where coalesce(trim(cargo), '') <> ''
on conflict do nothing;
update empleados e set cargo_id = c.id from catalogo_items c
 where c.empresa_id = e.empresa_id and c.tipo = 'cargo' and c.nombre = trim(e.cargo);
update empleados set res_pais = 'PA' where res_provincia_id is not null and res_pais is null;
