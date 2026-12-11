-- =============================================================================
-- Rost-AI · 015 · Resolución de vacaciones
--
-- Cuando un empleado pide vacaciones, el analista de RRHH genera la resolución administrativa
-- (modelo Word con {{variables}}), la revisa y la valida: queda numerada, adjunta a la solicitud
-- y en el expediente. El número sale de la secuencia 'resolucion_vacaciones' (editable).
-- =============================================================================

-- Para qué se usa un modelo de documento: la empresa marca cuál es su modelo de resolución de vacaciones
alter table plantillas_documento add column uso text check (uso in ('resolucion_vacaciones'));
create unique index plantillas_documento_uso on plantillas_documento (empresa_id, uso) where uso is not null;

create table resoluciones (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references empresas(id),
  tipo          text not null default 'vacaciones' check (tipo in ('vacaciones')),
  solicitud_id  uuid not null references solicitudes(id) on delete cascade,
  empleado_id   uuid not null references empleados(id) on delete cascade,
  numero        text not null,
  fecha         date not null,
  datos         jsonb not null default '{}',    -- valores con que se llenó el modelo (para auditoría)
  documento_id  uuid references documentos(id) on delete set null,
  validado_por  uuid references usuarios(id) on delete set null,
  validado      timestamptz not null default now(),
  unique (solicitud_id),
  unique (empresa_id, tipo, numero)
);
create index on resoluciones (empresa_id, empleado_id);

alter table resoluciones enable row level security;
alter table resoluciones force row level security;
create policy por_empresa on resoluciones using (app_bypass() or empresa_id = app_empresa())
  with check (app_bypass() or empresa_id = app_empresa());
