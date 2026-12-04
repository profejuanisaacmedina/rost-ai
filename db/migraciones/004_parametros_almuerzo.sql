-- =============================================================================
-- Rost-AI · Almuerzo por turno, límites por tipo de ausencia y regla de "dos marcaciones"
-- =============================================================================

-- ----------------------------------------------------------------- Almuerzo por turno (jornada)
alter table jornadas
  add column marcar_almuerzo  boolean not null default true,   -- si el turno exige marcar inicio y fin de almuerzo
  add column almuerzo_minutos int check (almuerzo_minutos between 0 and 240);   -- duración permitida
update jornadas set almuerzo_minutos = coalesce(extract(epoch from (almuerzo_fin - almuerzo_inicio))::int / 60, 60);
update jornadas set marcar_almuerzo = false where almuerzo_inicio is null;

-- ----------------------------------------------------------------- Límites por tipo de solicitud (parametrizables)
alter table procesos
  add column limite_cantidad numeric(8, 2) check (limite_cantidad > 0),          -- días u horas permitidos
  add column limite_periodo  text check (limite_periodo in ('anio', 'mes', 'evento')),
  add column remunerado      boolean not null default true,
  add column base_legal      text,
  add constraint procesos_limite_check check ((limite_cantidad is null) = (limite_periodo is null));

-- Licencias frecuentes con sus límites (valores de referencia para Panamá: validar con Asesoría Legal)
create or replace function crear_licencias_predeterminadas(p_empresa uuid) returns void
language sql as $$
  insert into procesos (empresa_id, codigo, nombre, categoria, descripcion, unidad, requiere_evidencia, flujo, tiempo_min_horas, tiempo_max_horas, orden,
                        limite_cantidad, limite_periodo, remunerado, base_legal)
  values
    (p_empresa, 'duelo', 'Licencia por duelo (fallecimiento de familiar)', 'incidencia', 'Adjunta el certificado de defunción.', 'dias', true,
     '[{"rol":"jefe","nombre":"Jefe inmediato"},{"rol":"rrhh","nombre":"Analista de RRHH"}]', 4, 24, 61, 3, 'evento', true, 'Validar con el reglamento interno'),
    (p_empresa, 'maternidad', 'Licencia de maternidad', 'incidencia', 'Adjunta el certificado médico con la fecha probable de parto.', 'dias', true,
     '[{"rol":"rrhh","nombre":"Analista de RRHH"}]', 24, 72, 62, 98, 'evento', true, 'Código de Trabajo, art. 107 (14 semanas; validar)'),
    (p_empresa, 'paternidad', 'Licencia de paternidad', 'incidencia', 'Adjunta el certificado de nacimiento.', 'dias', true,
     '[{"rol":"jefe","nombre":"Jefe inmediato"},{"rol":"rrhh","nombre":"Analista de RRHH"}]', 4, 48, 63, 3, 'evento', true, 'Ley 27 de 2017 (validar)')
  on conflict (empresa_id, codigo) do nothing;
$$;

select set_config('app.bypass', 'on', true);
select crear_licencias_predeterminadas(id) from empresas;
update procesos set base_legal = 'Código de Trabajo, art. 54 y reglamento interno (validar)' where codigo = 'permiso' and base_legal is null;
-- La incapacidad usa el saldo anual de Parámetros laborales (no un límite por proceso)
update procesos set base_legal = 'Código de Trabajo, art. 200 (validar)' where codigo = 'incapacidad' and base_legal is null;

-- ----------------------------------------------------------------- Regla: si en un día solo hay dos marcaciones, la segunda es la salida
-- (se aplica a días ya terminados; el registro original se conserva en "tipo")
create view marcaciones_v with (security_invoker = true) as
select w.*,
       case when w.n_dia = 2 and w.orden_dia = 2 and w.tipo <> 'salida'
             and w.fecha < (now() at time zone emp.zona_horaria)::date then 'salida' else w.tipo end as tipo_efectivo
  from (select m.*, count(*) over (partition by m.empleado_id, m.fecha) as n_dia,
               row_number() over (partition by m.empleado_id, m.fecha order by m.fecha_hora) as orden_dia
          from marcaciones m) w
  join empresas emp on emp.id = w.empresa_id;
