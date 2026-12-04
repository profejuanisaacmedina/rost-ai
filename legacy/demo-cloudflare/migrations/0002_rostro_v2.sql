-- Rost-AI: reconocimiento v2
-- rostro_v = 1: registro antiguo (frente + perfiles). Solo se usa su muestra frontal; se recomienda recapturar.
-- rostro_v = 2: registro nuevo (solo muestras frontales, tomadas al inicio y al final de la captura).
ALTER TABLE empleados ADD COLUMN rostro_v INTEGER NOT NULL DEFAULT 1;
ALTER TABLE empleados ADD COLUMN plantilla TEXT;      -- JSON: vector promedio normalizado de las muestras frontales
ALTER TABLE empleados ADD COLUMN actualizado TEXT;

ALTER TABLE intentos_fallidos ADD COLUMN detalle TEXT; -- información solo para RRHH (p. ej., a quién se parecía)
