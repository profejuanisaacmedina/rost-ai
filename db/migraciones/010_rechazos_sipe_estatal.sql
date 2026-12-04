-- =============================================================================
-- Rost-AI · Rechazos de ACH, cheques vencidos o no entregados, archivo SIPE (CSS),
-- entidades estatales centralizadas o descentralizadas (Contraloría), correo por
-- Resend o Gmail y catálogo de entidades (financieras, cooperativas, juzgados…)
-- =============================================================================

-- ----------------------------------------------------------------- Correo: Resend (API) o Gmail (contraseña de aplicación)
alter table config_correo add column proveedor text not null default 'gmail' check (proveedor in ('resend', 'gmail'));
alter table config_correo alter column host drop not null;

-- ----------------------------------------------------------------- Empresa estatal: centralizada o descentralizada
-- Descentralizada: la planilla llega hasta los descuentos de ley (CSS, SE, ISR); el archivo se envía a la
-- Contraloría, que paga o refrenda y devuelve el libro y el archivo con los pagos realizados.
alter table empresas add column tipo_estatal text check (tipo_estatal in ('centralizada', 'descentralizada'));

-- ----------------------------------------------------------------- Pagos: referencia, entrega de cheques e incidencias
alter table planilla_empleados
  add column pago_referencia      text,          -- n.° de transferencia o cheque informado por el banco o la Contraloría
  add column pagado_en            date,
  add column cheque_estado        text check (cheque_estado in ('emitido', 'entregado', 'cobrado', 'anulado')),
  add column cheque_entregado_en  date,
  add column cheque_entregado_a   text;
-- (planilla_empleados tiene seguridad por fila: se actualiza como sistema)
select set_config('app.bypass', 'on', true);
update planilla_empleados set cheque_estado = 'emitido' where numero_cheque is not null and cheque_estado is null;
select set_config('app.bypass', 'off', true);

create table pagos_incidencias (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references empresas(id),
  planilla_id       uuid not null references planillas(id),
  renglon_id        uuid not null references planilla_empleados(id),
  empleado_id       uuid not null references empleados(id),
  tipo              text not null check (tipo in ('rechazo_ach', 'cheque_vencido', 'cheque_anulado')),
  monto             numeric(12,2) not null,
  motivo            text not null,
  fecha             date not null default current_date,
  estado            text not null default 'pendiente' check (estado in ('pendiente', 'reenviado_ach', 'pagado_cheque', 'pagado', 'anulado')),
  numero_cheque     text,                         -- cheque de reposición
  resuelto_en       date,
  nota              text,
  registrado_por    uuid references usuarios(id) on delete set null,
  creado            timestamptz not null default now()
);
create index on pagos_incidencias (empresa_id, estado);
alter table pagos_incidencias enable row level security;
alter table pagos_incidencias force row level security;
create policy por_empresa on pagos_incidencias using (app_bypass() or empresa_id = app_empresa())
  with check (app_bypass() or empresa_id = app_empresa());

-- ----------------------------------------------------------------- SIPE: a qué columna del archivo va cada concepto
alter table conceptos_planilla add column sipe text check (sipe in (
  'sueldo', 'horas_extras', 'decimo', 'vacaciones', 'comisiones', 'bonificaciones', 'combustible', 'dieta', 'especie', 'viaticos',
  'gasto_representacion', 'decimo_gasto_representacion', 'primas_produccion', 'dividendo', 'participacion', 'gratificacion', 'preaviso', 'indemnizacion'));
alter table conceptos_planilla drop constraint conceptos_planilla_clase_check;
alter table conceptos_planilla add constraint conceptos_planilla_clase_check check (clase in ('salario', 'horas', 'extra', 'bono', 'comision', 'vale', 'viatico',
  'otro_ingreso', 'ausencia', 'adelanto', 'prestamo', 'pension', 'otro_descuento', 'vacaciones', 'combustible', 'dieta', 'especie',
  'gasto_representacion', 'prima', 'gratificacion', 'preaviso', 'indemnizacion', 'dividendo', 'participacion'));

create or replace function crear_predeterminados_010(p_empresa uuid) returns void
language plpgsql as $$
begin
  -- Columna SIPE de los conceptos existentes
  update conceptos_planilla set sipe = case
      when codigo in ('SAL', 'HOR') or clase = 'ausencia' then 'sueldo'
      when clase = 'extra' then 'horas_extras'
      when clase = 'comision' then 'comisiones'
      when clase = 'bono' then 'bonificaciones'
      when clase = 'viatico' then 'viaticos'
      else sipe end
   where empresa_id = p_empresa and sipe is null;

  -- Conceptos que pide el SIPE (validar con el contador si pagan CSS, SE e ISR)
  insert into conceptos_planilla (empresa_id, codigo, nombre, tipo, clase, afecta_css, afecta_se, afecta_isr, orden, sipe, nota) values
    (p_empresa, 'VAC', 'Vacaciones', 'ingreso', 'vacaciones', true, true, true, 24, 'vacaciones', null),
    (p_empresa, 'CMB', 'Combustible', 'ingreso', 'combustible', false, false, false, 25, 'combustible', 'Validar su tratamiento.'),
    (p_empresa, 'DIE', 'Dieta', 'ingreso', 'dieta', false, false, false, 26, 'dieta', 'Validar su tratamiento.'),
    (p_empresa, 'ESP', 'Salario en especie', 'ingreso', 'especie', true, false, true, 27, 'especie', 'Validar su tratamiento.'),
    (p_empresa, 'GRE', 'Gasto de representación', 'ingreso', 'gasto_representacion', true, false, true, 28, 'gasto_representacion', 'Validar las tasas propias del gasto de representación.'),
    (p_empresa, 'PRI', 'Prima de producción', 'ingreso', 'prima', true, true, true, 30, 'primas_produccion', null),
    (p_empresa, 'GRA', 'Gratificación o aguinaldo', 'ingreso', 'gratificacion', true, true, true, 31, 'gratificacion', null),
    (p_empresa, 'PRV', 'Preaviso', 'ingreso', 'preaviso', false, false, true, 32, 'preaviso', 'Validar su tratamiento.'),
    (p_empresa, 'IND', 'Indemnización', 'ingreso', 'indemnizacion', false, false, false, 33, 'indemnizacion', 'Validar su tratamiento.'),
    (p_empresa, 'DIV', 'Dividendo', 'ingreso', 'dividendo', false, false, false, 34, 'dividendo', null),
    (p_empresa, 'PAR', 'Participación en beneficios', 'ingreso', 'participacion', true, true, true, 35, 'participacion', null)
  on conflict (empresa_id, codigo) do nothing;

  -- Catálogo de entidades (nombres a verificar con cada entidad; la empresa puede editarlos)
  insert into entidades (empresa_id, tipo, nombre, nota)
  select p_empresa, t, n, 'Verificar el nombre legal y la cuenta para pagos.' from (values
    ('financiera', 'Financomer'), ('financiera', 'Financiera Familiar'), ('financiera', 'Financiera Govimar'),
    ('cooperativa', 'Cooperativa de Servicios Múltiples de Profesionales (COOPROFESIONALES)'),
    ('cooperativa', 'Cooperativa de Educadores (COOPEDUC)'),
    ('cooperativa', 'Cooperativa de Educadores Veragüenses (COOPEVE)'),
    ('cooperativa', 'Cooperativa El Educador Chiricano (CACECHI)'),
    ('cooperativa', 'Cooperativa Juan XXIII'), ('cooperativa', 'Cooperativa Cristo Rey'), ('cooperativa', 'Cooperativa San Antonio'),
    ('juzgado', 'Juzgado de Niñez y Adolescencia · Primer Circuito Judicial de Panamá'),
    ('juzgado', 'Juzgado Seccional de Familia · Primer Circuito Judicial de Panamá'),
    ('juzgado', 'Juzgado Municipal de Familia · Distrito de Panamá'),
    ('juzgado', 'Juzgado Municipal de Familia · Distrito de San Miguelito'),
    ('juzgado', 'Juzgado de Niñez y Adolescencia · Colón'),
    ('juzgado', 'Juzgado de Niñez y Adolescencia · Chiriquí'),
    ('juzgado', 'Juzgado de Niñez y Adolescencia · Panamá Oeste'),
    ('aseguradora', 'ASSA Compañía de Seguros'), ('aseguradora', 'General de Seguros'), ('aseguradora', 'MAPFRE Panamá'),
    ('aseguradora', 'Mercantil Seguros y Reaseguros'), ('aseguradora', 'Pan American Life Insurance de Panamá'),
    ('aseguradora', 'Multibank Seguros'), ('aseguradora', 'Vivir Compañía de Seguros'), ('aseguradora', 'Internacional de Seguros'),
    ('aseguradora', 'Seguros SURA'), ('aseguradora', 'Aseguradora Ancón'), ('aseguradora', 'Acerta Seguros'),
    ('sindicato', 'Sindicato de trabajadores de la empresa (cuota sindical)'), ('sindicato', 'Asociación de empleados'),
    ('sindicato', 'SUNTRACS (Sindicato Único Nacional de Trabajadores de la Construcción y Similares)'),
    ('gobierno', 'Caja de Seguro Social (CSS)'), ('gobierno', 'Dirección General de Ingresos (DGI)'),
    ('gobierno', 'SIACAP (servidores públicos)'), ('gobierno', 'IFARHU'), ('gobierno', 'Banco Hipotecario Nacional'),
    ('gobierno', 'Ministerio de Vivienda y Ordenamiento Territorial (MIVIOT)'), ('gobierno', 'Contraloría General de la República')
  ) v(t, n)
  on conflict (empresa_id, tipo, nombre) do nothing;
end $$;

select set_config('app.bypass', 'on', true);
select crear_predeterminados_010(id) from empresas;
update config_correo set proveedor = 'gmail';
select set_config('app.bypass', 'off', true);
