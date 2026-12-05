-- =============================================================================
-- Rost-AI · 014 · El sobresueldo entra en la planilla y en el SIPE
--
-- El sobresueldo mensual (empleado_pago.sobresueldo) se paga en cada planilla regular como el concepto
-- de sistema SSU, proporcional igual que el salario, y paga CSS, Seguro Educativo e ISR. En el archivo
-- SIPE se suma a la columna Sueldo (la empresa puede cambiar la columna en Configuración → Conceptos).
-- El décimo tercer mes ya lo incluye, porque se calcula sobre lo devengado con CSS.
-- =============================================================================

alter table planilla_empleados add column sobresueldo numeric(12,2) not null default 0;

create or replace function crear_predeterminados_014(p_empresa uuid) returns void
language sql as $$
  insert into conceptos_planilla (empresa_id, codigo, nombre, tipo, clase, factor, afecta_css, afecta_se, afecta_isr, sistema, orden, sipe, nota) values
    (p_empresa, 'SSU', 'Sobresueldo', 'ingreso', 'salario', null, true, true, true, true, 3, 'sueldo',
     'Sobresueldo mensual del empleado (antigüedad, jefatura...). Proporcional igual que el salario.')
  on conflict (empresa_id, codigo) do nothing;
$$;

select set_config('app.bypass', 'on', true);
select crear_predeterminados_014(id) from empresas;
select set_config('app.bypass', 'off', true);
