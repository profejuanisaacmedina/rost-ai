-- =============================================================================
-- Rost-AI · Kioscos de marcación (equipos fijos que solo registran asistencia biométrica)
-- =============================================================================
create table dispositivos (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references empresas(id),
  nombre          text not null,
  dependencia_id  uuid references dependencias(id),
  -- 'rostro': el sistema identifica a la persona solo con el rostro (1:N)
  -- 'cedula_rostro': la persona escribe su cédula y el rostro la confirma (1:1, más seguro)
  modo            text not null default 'cedula_rostro' check (modo in ('rostro', 'cedula_rostro')),
  token_hash      bytea unique,
  activo          boolean not null default true,
  ultimo_uso      timestamptz,
  creado_por      uuid references usuarios(id) on delete set null,
  creado          timestamptz not null default now(),
  actualizado     timestamptz not null default now()
);
create trigger dispositivos_act before update on dispositivos for each row execute function tocar_actualizado();
alter table dispositivos enable row level security;
alter table dispositivos force row level security;
create policy por_empresa on dispositivos using (app_bypass() or empresa_id = app_empresa()) with check (app_bypass() or empresa_id = app_empresa());

-- Retos de kiosco: en modo "solo rostro" aún no se sabe quién es la persona
alter table retos alter column empleado_id drop not null;
alter table retos add column dispositivo_id uuid references dispositivos(id) on delete cascade;
alter table retos drop constraint retos_proposito_check;
alter table retos add constraint retos_proposito_check check (proposito in ('marcar', 'enrolar', 'entrar', 'kiosco'));

alter table marcaciones add column dispositivo_id uuid references dispositivos(id) on delete set null;
alter table intentos_marcacion add column dispositivo_id uuid references dispositivos(id) on delete set null;
