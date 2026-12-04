-- =============================================================================
-- Rost-AI · 013 · Datos del sector público y carga masiva de empleados
--
-- Campos de la planilla pública (formato MITRADEL / Transparencia de la ANTAI):
--   Posición, Objeto de gasto, Condición (Permanente, Transitorio, Contingente...) y Sobresueldo.
-- El cargo y su código van al catálogo de cargos (catalogo_items.codigo).
-- =============================================================================

alter table empleados
  add column posicion      text,   -- número de posición en la estructura de personal
  add column objeto_gasto  text,   -- objeto del gasto presupuestario (001, 002...): texto para conservar los ceros
  add column condicion     text;   -- condición del nombramiento: Permanente, Transitorio, Contingente, Eventual...

create index on empleados (empresa_id, posicion);

-- Sobresueldo mensual (antigüedad, jefatura, etc.). Informativo: aún no entra en el cálculo de la planilla.
alter table empleado_pago add column sobresueldo numeric(12,2) not null default 0 check (sobresueldo >= 0);
