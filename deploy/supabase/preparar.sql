-- =============================================================================
-- Rost-AI · Preparar el proyecto de Supabase (correr UNA vez en el SQL Editor de Supabase)
--
-- Crea el usuario `rostai` con el que se conecta la API. NO es administrador: así la seguridad por empresa
-- (Row-Level Security) se aplica siempre. Las tablas las crea después `npm run db:migrar` (o Fly, al desplegar).
--
-- Antes de correrlo: reemplaza CAMBIA_ESTA_CLAVE por una contraseña larga y al azar (solo letras y números,
-- para no tener que codificarla en la URL). Guárdala en tu gestor de contraseñas, no en el chat.
-- =============================================================================

create role rostai login password 'CAMBIA_ESTA_CLAVE' nosuperuser nocreatedb nocreaterole noinherit;

-- Supabase instala las extensiones en el esquema `extensions`: la API debe verlas (citext, gen_random_bytes)
create extension if not exists citext with schema extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema extensions to rostai;
alter role rostai set search_path = public, extensions;

-- La API crea y es dueña de sus tablas en `public`
grant usage, create on schema public to rostai;

-- Rost-AI no usa la API REST de Supabase (Data API). Además de desactivarla en
-- Project Settings → Data API, se quita a sus usuarios el acceso al esquema de la aplicación.
revoke all on schema public from anon, authenticated;

-- Comprobación: debe mostrar rostai | f | f   (no superusuario, no se salta RLS)
select rolname, rolsuper, rolbypassrls from pg_roles where rolname = 'rostai';
