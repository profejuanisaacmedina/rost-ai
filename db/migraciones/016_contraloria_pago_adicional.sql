-- =============================================================================
-- Rost-AI · 016 · Archivo de pago de planilla adicional de la Contraloría General de la República
--
-- Las entidades del Estado entregan a la Contraloría cuatro archivos de texto de ancho fijo:
--   AUDITO.TXT (cabecera, 99) · PLANILLA.TXT (por empleado, 118) · DESCUENT.TXT (descuentos voluntarios, 108)
--   PARTIDA.TXT (partidas presupuestarias, 35).
-- Los códigos de área y entidad van en empresas.config->'contraloria'.
-- =============================================================================

alter table empleado_pago
  add column unidad_planilla  text,              -- UNIDAD (planilla) de la Contraloría: 5 dígitos
  add column partida          text,              -- partida presupuestaria: tipo, programa, fuente, subprograma, actividad y objeto (12 dígitos)
  add column clave_renta      text not null default 'A' check (clave_renta ~ '^[A-Z]$'),   -- tipo de contribuyente
  add column dependientes     int not null default 0 check (dependientes between 0 and 99);

alter table entidades
  add column clave_descuento     text,   -- clave del acreedor en la Contraloría (8)
  add column subclave_descuento  text;   -- subclave (8)
