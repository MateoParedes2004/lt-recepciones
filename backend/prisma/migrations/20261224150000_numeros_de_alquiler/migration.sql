-- Alquiler Nº y Presupuesto Nº (series aparte) con su contador.
-- Solo la estructura: los números de lo que ya está cargado los pone el backend
-- al arrancar (rentals/rental-numbers-backfill.service.ts), por orden de carga y
-- con la misma regla que usa al crear o confirmar: no se repite esa lógica en SQL.

-- AlterTable
ALTER TABLE "Rental" ADD COLUMN     "quoteNumber" INTEGER,
ADD COLUMN     "rentalNumber" INTEGER;

-- CreateTable
CREATE TABLE "Counter" (
    "name" TEXT NOT NULL,
    "last" INTEGER NOT NULL,

    CONSTRAINT "Counter_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE UNIQUE INDEX "Rental_rentalNumber_key" ON "Rental"("rentalNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Rental_quoteNumber_key" ON "Rental"("quoteNumber");
