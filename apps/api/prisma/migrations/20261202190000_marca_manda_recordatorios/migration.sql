-- «Manda recordatorios a clientes» (2026-12-02, Daniel): marca por persona que
-- deja registrar que se mandó un recordatorio por WhatsApp. La prenden o apagan
-- solo Laura, Lili y Daniel (dirección). Falsa para todos al crearse.
--
-- Solo agrega una columna con valor por defecto: no cambia ninguna fila existente
-- más que para darle `false`.

ALTER TABLE "usuario" ADD COLUMN "envia_recordatorios" BOOLEAN NOT NULL DEFAULT false;
