-- =============================================================================
-- Rost-AI · Empleado VIP (no registra asistencia), catálogo de tipos de sangre,
-- archivo de planilla para Caja de Ahorros (entidades públicas) y modelos de cheque
-- =============================================================================

-- ----------------------------------------------------------------- Empleado VIP: no se le exige marcar asistencia
alter table empleados add column vip boolean not null default false;

-- ----------------------------------------------------------------- Catálogo de tipos de sangre
alter table catalogo_items drop constraint catalogo_items_tipo_check;
alter table catalogo_items add constraint catalogo_items_tipo_check check (tipo in ('cargo', 'nacionalidad', 'tipo_sangre'));

-- ----------------------------------------------------------------- Modelos de cheque
-- Medidas y posiciones en milímetros desde la esquina superior izquierda.
create table formatos_cheque (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references empresas(id),
  nombre        text not null,
  ancho_mm      numeric(6,1) not null default 216 check (ancho_mm between 80 and 300),
  alto_mm       numeric(6,1) not null default 89 check (alto_mm between 40 and 300),
  fondo         text,                     -- imagen del cheque del banco (escaneo), cifrada en el almacén
  fondo_tipo    text,
  campos        jsonb not null,           -- {"beneficiario": {"x": 30, "y": 35, "ancho": 120, "tam": 11, "visible": true}, ...}
  activo        boolean not null default true,
  creado        timestamptz not null default now(),
  unique (empresa_id, nombre)
);
alter table formatos_cheque enable row level security;
alter table formatos_cheque force row level security;
create policy por_empresa on formatos_cheque using (app_bypass() or empresa_id = app_empresa())
  with check (app_bypass() or empresa_id = app_empresa());

-- ----------------------------------------------------------------- Datos iniciales
create or replace function crear_predeterminados_009(p_empresa uuid) returns void
language sql as $$
  insert into catalogo_items (empresa_id, tipo, nombre)
  select p_empresa, 'tipo_sangre', t from unnest(array['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']) t
  on conflict do nothing;

  -- Entidades públicas: la planilla se carga en la plataforma de Caja de Ahorros, que transfiere a los demás bancos
  insert into formatos_banco (empresa_id, nombre, separador, encabezado, columnas, formato_monto, extension, nota) values
    (p_empresa, 'Caja de Ahorros · entidades públicas', ',', false,
     '[{"campo":"cedula"},{"campo":"nombre"},{"campo":"ruta"},{"campo":"cuenta"},{"campo":"tipo_cuenta"},{"campo":"monto"},{"campo":"referencia"}]',
     'decimal', 'txt', 'Archivo de texto separado por comas para cargar manualmente en la plataforma de Caja de Ahorros. Confirma con Caja de Ahorros el orden de las columnas y los códigos de tipo de cuenta.')
  on conflict (empresa_id, nombre) do nothing;

  -- Cheque estándar de 8.5 × 3.5 pulgadas (216 × 89 mm)
  insert into formatos_cheque (empresa_id, nombre, ancho_mm, alto_mm, campos) values
    (p_empresa, 'Cheque estándar (216 × 89 mm)', 216, 89,
     '{"numero": {"x": 168, "y": 7, "ancho": 40, "tam": 10, "visible": true},
       "fecha": {"x": 150, "y": 19, "ancho": 55, "tam": 11, "visible": true},
       "beneficiario": {"x": 46, "y": 33, "ancho": 110, "tam": 12, "visible": true},
       "monto": {"x": 168, "y": 33, "ancho": 38, "tam": 12, "visible": true},
       "letras": {"x": 24, "y": 45, "ancho": 160, "tam": 10, "visible": true},
       "concepto": {"x": 24, "y": 70, "ancho": 110, "tam": 9, "visible": true},
       "cedula": {"x": 24, "y": 76, "ancho": 70, "tam": 9, "visible": false}}')
  on conflict (empresa_id, nombre) do nothing;
$$;

select set_config('app.bypass', 'on', true);
select crear_predeterminados_009(id) from empresas;
select set_config('app.bypass', 'off', true);
