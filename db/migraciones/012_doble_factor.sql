-- =============================================================================
-- Rost-AI · 012 · Doble factor por correo para administradores (superadmin y admin)
--
-- Tras una contraseña correcta se envía un código de 6 dígitos al correo (10 min, 5 intentos, un solo uso).
-- El código se guarda como HMAC con APP_LLAVE: quien lea la base no puede probar el millón de combinaciones.
-- "Recordar este equipo" deja una cookie de 30 días; se invalida al cambiar la contraseña.
-- Se activa en Plataforma → Correo y solo si el correo pasó una prueba de envío.
-- =============================================================================

alter table config_correo
  add column doble_factor boolean not null default false,
  add column probado      timestamptz;   -- último envío de prueba correcto con la configuración actual

create table codigos_acceso (
  id           uuid primary key default gen_random_uuid(),
  usuario_id   uuid not null references usuarios(id) on delete cascade,
  desafio_hash bytea not null unique,           -- sha256 del identificador que recibe el navegador
  codigo_hmac  bytea not null,                  -- HMAC-SHA256(APP_LLAVE, id || código)
  intentos     int not null default 0,
  reenvios     int not null default 0,
  expira       timestamptz not null,
  usado        boolean not null default false,
  ip           text,
  creado       timestamptz not null default now()
);
create index on codigos_acceso (usuario_id, creado desc);

create table equipos_confiables (
  token_hash  bytea primary key,
  usuario_id  uuid not null references usuarios(id) on delete cascade,
  expira      timestamptz not null,
  ip          text,
  agente      text,
  creado      timestamptz not null default now()
);
create index on equipos_confiables (usuario_id);
create index on equipos_confiables (expira);

alter table codigos_acceso enable row level security;
alter table codigos_acceso force row level security;
create policy sistema on codigos_acceso using (app_bypass()) with check (app_bypass());
alter table equipos_confiables enable row level security;
alter table equipos_confiables force row level security;
create policy sistema on equipos_confiables using (app_bypass()) with check (app_bypass());

-- Al cambiar la contraseña (por cualquier vía) se olvidan los equipos recordados de ese usuario.
-- La tabla solo es visible en modo sistema: se activa un momento y se restaura el valor anterior.
create or replace function olvidar_equipos() returns trigger
language plpgsql as $$
declare antes text := coalesce(current_setting('app.bypass', true), '');
begin
  if new.hash is distinct from old.hash then
    perform set_config('app.bypass', 'on', true);
    delete from equipos_confiables where usuario_id = new.id;
    delete from codigos_acceso where usuario_id = new.id;
    perform set_config('app.bypass', antes, true);
  end if;
  return new;
end $$;
create trigger usuarios_olvidar_equipos after update of hash on usuarios for each row execute function olvidar_equipos();
