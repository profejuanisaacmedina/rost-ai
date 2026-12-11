-- =============================================================================
-- Rost-AI · 018 · Saldo de permisos y tardanzas · Rol Jefe de Recursos Humanos
--
-- 1. Nuevo saldo "permisos" (en horas, por año calendario): los permisos y las tardanzas justificadas que RRHH
--    aplica al saldo se descuentan de una asignación anual configurable (empresas.config.permisos_horas_anuales;
--    por omisión 144 h = 18 días de 8 h; validar con Asesoría Legal). Si RRHH cierra una tardanza como
--    "descontada" (del salario), no toca el saldo.
-- 2. Rol jefe_rrhh: lo mismo que RRHH y, además, firma documentos (resoluciones y certificaciones).
--    Las resoluciones preparadas por un analista quedan "por firmar" hasta que las firma el jefe.
-- =============================================================================

-- ----------------------------------------------------------------- Saldo de permisos
alter table procesos drop constraint if exists procesos_saldo_concepto_check;
alter table procesos add constraint procesos_saldo_concepto_check
  check (saldo_concepto in ('vacaciones', 'compensatorio', 'incapacidad', 'permisos'));
alter table saldo_movimientos drop constraint if exists saldo_movimientos_concepto_check;
alter table saldo_movimientos add constraint saldo_movimientos_concepto_check
  check (concepto in ('vacaciones', 'compensatorio', 'incapacidad', 'permisos'));

select set_config('app.bypass', 'on', true);

-- Permisos y tardanzas (en horas) restan del saldo de permisos
update procesos set saldo_concepto = 'permisos', saldo_signo = -1
 where codigo in ('permiso', 'tardanza') and unidad = 'horas' and saldo_concepto is null;

-- Los permisos y tardanzas aprobados este año (antes se archivaban sin mover saldo) se descuentan del saldo
insert into saldo_movimientos (empresa_id, empleado_id, concepto, cantidad, fecha, origen, solicitud_id, nota)
select s.empresa_id, s.empleado_id, 'permisos', -s.cantidad, coalesce(s.fecha_inicio, s.creado::date), 'solicitud', s.id, p.nombre || ' #' || s.numero
  from solicitudes s join procesos p on p.id = s.proceso_id
 where p.saldo_concepto = 'permisos' and s.estado = 'aprobada' and coalesce(s.resultado, 'archivada') in ('aplicada', 'archivada')
   and s.cantidad > 0 and date_trunc('year', coalesce(s.fecha_inicio, s.creado::date)) = date_trunc('year', current_date)
   and not exists (select 1 from saldo_movimientos m where m.solicitud_id = s.id);
update solicitudes s set resultado = 'aplicada'
  from procesos p where p.id = s.proceso_id and p.saldo_concepto = 'permisos' and s.estado = 'aprobada' and s.resultado = 'archivada'
   and exists (select 1 from saldo_movimientos m where m.solicitud_id = s.id and m.concepto = 'permisos');

-- Empresas nuevas: los procesos predeterminados ya nacen con el saldo de permisos
create or replace function procesos_permisos_saldo() returns trigger language plpgsql as $$
begin
  if new.codigo in ('permiso', 'tardanza') and new.unidad = 'horas' and new.saldo_concepto is null then
    new.saldo_concepto := 'permisos'; new.saldo_signo := -1;
  end if;
  return new;
end $$;
drop trigger if exists procesos_permisos_saldo on procesos;
create trigger procesos_permisos_saldo before insert on procesos for each row execute function procesos_permisos_saldo();

-- ----------------------------------------------------------------- Rol Jefe de Recursos Humanos
alter table usuarios drop constraint if exists usuarios_rol_check;
alter table usuarios add constraint usuarios_rol_check
  check (rol in ('superadmin', 'admin', 'jefe_rrhh', 'rrhh', 'planilla', 'supervisor', 'recepcion', 'empleado'));

-- ----------------------------------------------------------------- Resoluciones por firmar
alter table resoluciones add column estado text not null default 'validada' check (estado in ('por_firmar', 'validada'));
alter table resoluciones add column preparado_por uuid references usuarios(id) on delete set null;
alter table resoluciones add column preparado timestamptz;
