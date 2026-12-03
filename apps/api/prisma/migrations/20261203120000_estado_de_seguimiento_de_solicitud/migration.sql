-- «Estado» del seguimiento de una solicitud de documentación (Pendientes, 2026-12-03):
-- en qué quedó con el cliente («En espera», «Va a traer», «Retirar», «No contesta»),
-- quién lo puso y cuándo. Solo agrega columnas nulas: no toca ninguna fila existente.
ALTER TABLE "solicitud_documentacion"
  ADD COLUMN "situacion" VARCHAR(12),
  ADD COLUMN "situacion_en" TIMESTAMPTZ(3),
  ADD COLUMN "situacion_por_usuario_id" UUID;
