-- =============================================================================
-- Rost-AI · Planilla (nómina de Panamá), entidades que descuentan, archivo ACH,
-- cheques y modelos de documentos (contratos, certificaciones, constancias)
-- Las tasas legales son PARÁMETROS por empresa: validarlas con un contador.
-- =============================================================================

-- ----------------------------------------------------------------- Módulos y rol
alter table empresas alter column modulos set default '{kiosco,solicitudes,asistente,consulta_ia,visitas,carnet,planilla,documentos}';
select set_config('app.bypass', 'on', true);
update empresas set modulos = array(select distinct unnest(modulos || '{planilla,documentos}'::text[]));
select set_config('app.bypass', 'off', true);

alter table usuarios drop constraint usuarios_rol_check;
alter table usuarios add constraint usuarios_rol_check check (rol in ('superadmin', 'admin', 'rrhh', 'planilla', 'supervisor', 'recepcion', 'empleado'));

-- ----------------------------------------------------------------- Entidades: bancos, financieras, pensiones, etc.
create table entidades (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references empresas(id),
  tipo         text not null check (tipo in ('banco', 'financiera', 'cooperativa', 'pension_alimenticia', 'juzgado', 'aseguradora', 'sindicato', 'gobierno', 'otro')),
  nombre       text not null,
  ruc          text,
  ruta_ach     text,                       -- código de ruta del banco en la red ACH (solo bancos)
  banco_id     uuid references entidades(id), -- banco donde la entidad recibe sus pagos
  tipo_cuenta  text check (tipo_cuenta in ('ahorro', 'corriente')),
  cuenta       bytea,                      -- número de cuenta CIFRADO
  contacto     text,
  nota         text,
  activo       boolean not null default true,
  creado       timestamptz not null default now(),
  unique (empresa_id, tipo, nombre)
);

-- ----------------------------------------------------------------- Datos de pago del empleado (solo los ve planilla)
create table empleado_pago (
  empleado_id      uuid primary key references empleados(id) on delete cascade,
  empresa_id       uuid not null references empresas(id),
  tipo_trabajador  text not null default 'planilla' check (tipo_trabajador in ('planilla', 'servicios_profesionales')),
  tipo_salario     text not null default 'fijo' check (tipo_salario in ('fijo', 'por_hora')),
  salario          numeric(12,2) not null default 0 check (salario >= 0), -- mensual (fijo) o tarifa por hora
  horas_mes        numeric(6,2) not null default 208 check (horas_mes > 0), -- para la tarifa por hora del salario fijo
  frecuencia       text not null default 'quincenal' check (frecuencia in ('semanal', 'quincenal', 'mensual')),
  forma_pago       text not null default 'ach' check (forma_pago in ('ach', 'cheque', 'efectivo')),
  banco_id         uuid references entidades(id),
  tipo_cuenta      text check (tipo_cuenta in ('ahorro', 'corriente')),
  cuenta           bytea,                  -- CIFRADA
  exento_isr       boolean not null default false,
  retencion_pct    numeric(5,2) not null default 0 check (retencion_pct between 0 and 100), -- servicios profesionales
  actualizado      timestamptz not null default now()
);

-- ----------------------------------------------------------------- Conceptos de planilla
create table conceptos_planilla (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references empresas(id),
  codigo       text not null,
  nombre       text not null,
  tipo         text not null check (tipo in ('ingreso', 'descuento')),
  clase        text not null check (clase in ('salario', 'horas', 'extra', 'bono', 'comision', 'vale', 'viatico', 'otro_ingreso',
                                              'ausencia', 'adelanto', 'prestamo', 'pension', 'otro_descuento')),
  factor       numeric(6,3),               -- horas: monto = horas × tarifa por hora × factor
  afecta_css   boolean not null default true,
  afecta_se    boolean not null default true,
  afecta_isr   boolean not null default true,
  sistema      boolean not null default false,
  activo       boolean not null default true,
  orden        int not null default 100,
  nota         text,
  unique (empresa_id, codigo)
);

-- ----------------------------------------------------------------- Descuentos automáticos (préstamos, pensiones, cooperativas...)
create table descuentos_recurrentes (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references empresas(id),
  empleado_id  uuid not null references empleados(id) on delete cascade,
  concepto_id  uuid not null references conceptos_planilla(id),
  entidad_id   uuid references entidades(id),
  referencia   text,                       -- número de préstamo, expediente u oficio
  modo         text not null default 'monto' check (modo in ('monto', 'porcentaje')),
  valor        numeric(12,2) not null check (valor > 0),
  aplicar      text not null default 'cada_pago' check (aplicar in ('cada_pago', 'primera_quincena', 'segunda_quincena')),
  monto_total  numeric(12,2),              -- deuda total (null = indefinido, p. ej. pensión)
  saldo        numeric(12,2),
  desde        date not null default current_date,
  hasta        date,
  prioridad    int not null default 50,    -- menor primero (las pensiones alimenticias van primero)
  activo       boolean not null default true,
  creado       timestamptz not null default now()
);
create index on descuentos_recurrentes (empleado_id);

-- ----------------------------------------------------------------- Planillas
create table planillas (
  id             uuid primary key default gen_random_uuid(),
  empresa_id     uuid not null references empresas(id),
  tipo           text not null default 'regular' check (tipo in ('regular', 'decimo', 'especial')),
  frecuencia     text not null check (frecuencia in ('semanal', 'quincenal', 'mensual')),
  desde          date not null,
  hasta          date not null check (hasta >= desde),
  fecha_pago     date not null,
  descripcion    text not null,
  estado         text not null default 'borrador' check (estado in ('borrador', 'aprobada', 'pagada', 'anulada')),
  parametros     jsonb,                    -- tasas usadas al aprobar (para auditoría)
  creado_por     uuid references usuarios(id) on delete set null,
  aprobado_por   uuid references usuarios(id) on delete set null,
  aprobado_en    timestamptz,
  pagado_en      timestamptz,
  creado         timestamptz not null default now()
);
create index on planillas (empresa_id, desde desc);

create table planilla_empleados (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references empresas(id),
  planilla_id      uuid not null references planillas(id) on delete cascade,
  empleado_id      uuid not null references empleados(id),
  tipo_trabajador  text not null,
  salario_base     numeric(12,2) not null,
  tarifa_hora      numeric(12,4) not null,
  forma_pago       text not null,
  banco_id         uuid references entidades(id),
  tipo_cuenta      text,
  cuenta           bytea,
  total_ingresos   numeric(12,2) not null default 0,
  base_css         numeric(12,2) not null default 0,
  base_se          numeric(12,2) not null default 0,
  base_isr         numeric(12,2) not null default 0,
  css              numeric(12,2) not null default 0,
  se               numeric(12,2) not null default 0,
  isr              numeric(12,2) not null default 0,
  total_descuentos numeric(12,2) not null default 0,
  neto             numeric(12,2) not null default 0,
  patronal         jsonb not null default '{}',   -- {css, se, rp, total}
  alertas          text[] not null default '{}',
  numero_cheque    text,
  unique (planilla_id, empleado_id)
);
create index on planilla_empleados (empleado_id);

create table planilla_lineas (
  id                   bigserial primary key,
  empresa_id           uuid not null references empresas(id),
  planilla_id          uuid not null references planillas(id) on delete cascade,
  renglon_id           uuid not null references planilla_empleados(id) on delete cascade,
  concepto_id          uuid references conceptos_planilla(id),
  codigo               text not null,
  nombre               text not null,
  tipo                 text not null check (tipo in ('ingreso', 'descuento', 'legal')),
  cantidad             numeric(10,2),
  monto                numeric(12,2) not null,
  afecta_css           boolean not null default false,
  afecta_se            boolean not null default false,
  afecta_isr           boolean not null default false,
  entidad_id           uuid references entidades(id),
  descuento_id         uuid references descuentos_recurrentes(id) on delete set null,
  origen               text not null check (origen in ('sistema', 'manual', 'recurrente')),
  nota                 text
);
create index on planilla_lineas (renglon_id);

-- ----------------------------------------------------------------- Formatos del archivo bancario (ACH)
create table formatos_banco (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references empresas(id),
  nombre          text not null,
  separador       text not null default ',' check (separador in (',', ';', '|', 'tab', 'fijo')),
  encabezado      boolean not null default false,
  columnas        jsonb not null,          -- [{"campo": "cedula", "titulo": "Cédula", "ancho": 15, "relleno": " ", "alinear": "izq"}]
  formato_monto   text not null default 'decimal' check (formato_monto in ('decimal', 'centavos')),
  codigo_ahorro   text not null default '03',
  codigo_corriente text not null default '04',
  extension       text not null default 'txt' check (extension in ('txt', 'csv')),
  nota            text,
  activo          boolean not null default true,
  unique (empresa_id, nombre)
);

-- ----------------------------------------------------------------- Modelos de documentos (Word con {{variables}})
create table plantillas_documento (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references empresas(id),
  nombre       text not null,
  categoria    text not null check (categoria in ('contrato', 'certificacion', 'horario', 'carta', 'otro')),
  descripcion  text,
  archivo      text not null,             -- clave en el almacén (cifrado)
  tamano       int not null,
  activo       boolean not null default true,
  subido_por   uuid references usuarios(id) on delete set null,
  creado       timestamptz not null default now(),
  unique (empresa_id, nombre)
);

do $$
declare t text;
begin
  foreach t in array array['entidades', 'empleado_pago', 'conceptos_planilla', 'descuentos_recurrentes', 'planillas',
                           'planilla_empleados', 'planilla_lineas', 'formatos_banco', 'plantillas_documento'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy por_empresa on %I using (app_bypass() or empresa_id = app_empresa()) '
                   'with check (app_bypass() or empresa_id = app_empresa())', t);
  end loop;
end $$;

-- ----------------------------------------------------------------- Datos iniciales por empresa
-- Bancos de Panamá: el código de ruta ACH se deja vacío para que la empresa lo confirme con su banco.
create or replace function crear_planilla_predeterminada(p_empresa uuid) returns void
language sql as $$
  insert into entidades (empresa_id, tipo, nombre)
  select p_empresa, 'banco', b from unnest(array[
    'Banco General', 'Banco Nacional de Panamá', 'Caja de Ahorros', 'Banistmo', 'BAC Credomatic', 'Global Bank',
    'Banesco', 'Multibank', 'Davivienda', 'Credicorp Bank', 'St. Georges Bank', 'Banco Aliado', 'Towerbank',
    'MetroBank', 'Prival Bank', 'Unibank', 'Banisi', 'Banco Lafise', 'Mercantil Banco', 'Bicsa', 'Capital Bank']) b
  on conflict (empresa_id, tipo, nombre) do nothing;

  insert into conceptos_planilla (empresa_id, codigo, nombre, tipo, clase, factor, afecta_css, afecta_se, afecta_isr, sistema, orden, nota) values
    (p_empresa, 'SAL', 'Salario', 'ingreso', 'salario', null, true, true, true, true, 1, 'Salario del período (proporcional si ingresó dentro del período).'),
    (p_empresa, 'HOR', 'Horas ordinarias (pago por hora)', 'ingreso', 'horas', 1, true, true, true, true, 2, 'Para quienes cobran por hora.'),
    (p_empresa, 'HED', 'Horas extra diurnas', 'ingreso', 'extra', 1.25, true, true, true, false, 10, 'Recargo 25 % (validar).'),
    (p_empresa, 'HEN', 'Horas extra nocturnas', 'ingreso', 'extra', 1.50, true, true, true, false, 11, 'Recargo 50 % (validar).'),
    (p_empresa, 'HEM', 'Horas extra mixtas o en exceso', 'ingreso', 'extra', 1.75, true, true, true, false, 12, 'Recargo 75 % (validar).'),
    (p_empresa, 'HDO', 'Horas en domingo o día de descanso', 'ingreso', 'extra', 1.50, true, true, true, false, 13, 'Recargo 50 % (validar).'),
    (p_empresa, 'HFE', 'Horas en día feriado', 'ingreso', 'extra', 2.50, true, true, true, false, 14, 'Recargo 150 % (validar).'),
    (p_empresa, 'BON', 'Bonificación', 'ingreso', 'bono', null, true, true, true, false, 20, null),
    (p_empresa, 'COM', 'Comisión', 'ingreso', 'comision', null, true, true, true, false, 21, null),
    (p_empresa, 'VAL', 'Vale de alimentación', 'ingreso', 'vale', null, false, false, false, false, 22, 'Beneficio no salarial (validar su tratamiento).'),
    (p_empresa, 'VIA', 'Viático', 'ingreso', 'viatico', null, false, false, false, false, 23, null),
    (p_empresa, 'OIN', 'Otro ingreso', 'ingreso', 'otro_ingreso', null, true, true, true, false, 29, null),
    (p_empresa, 'AUS', 'Ausencias y tardanzas', 'descuento', 'ausencia', null, true, true, true, false, 40, 'Reduce la base de CSS, SE e ISR.'),
    (p_empresa, 'ADE', 'Adelanto o vale de caja', 'descuento', 'adelanto', null, false, false, false, false, 41, null),
    (p_empresa, 'PRE', 'Préstamo (banco, financiera o cooperativa)', 'descuento', 'prestamo', null, false, false, false, false, 42, null),
    (p_empresa, 'PEN', 'Pensión alimenticia', 'descuento', 'pension', null, false, false, false, false, 43, 'Por orden judicial; tiene prioridad.'),
    (p_empresa, 'ODE', 'Otro descuento', 'descuento', 'otro_descuento', null, false, false, false, false, 49, null)
  on conflict (empresa_id, codigo) do nothing;

  insert into formatos_banco (empresa_id, nombre, separador, encabezado, columnas, formato_monto, extension, nota) values
    (p_empresa, 'CSV genérico', ',', true,
     '[{"campo":"cedula","titulo":"Identificacion"},{"campo":"nombre","titulo":"Nombre"},{"campo":"ruta","titulo":"Ruta"},{"campo":"cuenta","titulo":"Cuenta"},{"campo":"tipo_cuenta","titulo":"Producto"},{"campo":"monto","titulo":"Monto"},{"campo":"referencia","titulo":"Referencia"}]',
     'decimal', 'csv', 'Formato de ejemplo: ajústalo a la especificación de tu banco.'),
    (p_empresa, 'Texto de ancho fijo', 'fijo', false,
     '[{"campo":"cedula","ancho":15},{"campo":"nombre","ancho":40},{"campo":"ruta","ancho":9,"relleno":"0","alinear":"der"},{"campo":"cuenta","ancho":17,"relleno":"0","alinear":"der"},{"campo":"tipo_cuenta","ancho":2},{"campo":"monto","ancho":11,"relleno":"0","alinear":"der"},{"campo":"referencia","ancho":30}]',
     'centavos', 'txt', 'Formato de ejemplo: ajústalo a la especificación de tu banco.')
  on conflict (empresa_id, nombre) do nothing;
$$;

select set_config('app.bypass', 'on', true);
select crear_planilla_predeterminada(id) from empresas;
select set_config('app.bypass', 'off', true);
