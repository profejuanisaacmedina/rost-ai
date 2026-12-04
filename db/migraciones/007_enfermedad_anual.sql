-- 007: licencia por enfermedad anual y marcación rápida desde el inicio de sesión.

-- La licencia por enfermedad se reinicia cada año calendario: se elimina la acumulación.
-- (empresas tiene seguridad por fila: se actualiza como sistema)
select set_config('app.bypass', 'on', true);
update empresas set config = config - 'enfermedad_acumulable_anios' where config ? 'enfermedad_acumulable_anios';
select set_config('app.bypass', 'off', true);

-- Marcación rápida (cédula + rostro desde el inicio de sesión, sin abrir sesión)
alter table retos drop constraint retos_proposito_check;
alter table retos add constraint retos_proposito_check check (proposito in ('marcar', 'enrolar', 'entrar', 'kiosco', 'rapida'));
