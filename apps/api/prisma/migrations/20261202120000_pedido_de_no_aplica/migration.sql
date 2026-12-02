-- «Pedir No aplica» (2026-12-02, Daniel): un colaborador pide que una obligación
-- quede como «No aplica» y dirección lo aprueba. El pedido es una consulta común
-- (`pedido_del_equipo`) que además dice de qué vencimiento se trata.
--
-- Solo agrega una columna nula: no toca ni reescribe ninguna fila existente.

ALTER TABLE "pedido_del_equipo" ADD COLUMN "vencimiento_id" UUID;

ALTER TABLE "pedido_del_equipo"
  ADD CONSTRAINT "pedido_del_equipo_vencimiento_id_fkey"
  FOREIGN KEY ("vencimiento_id") REFERENCES "vencimiento" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "pedido_del_equipo_vencimiento_id_idx" ON "pedido_del_equipo" ("vencimiento_id");
