-- Link para que el cliente vea y acepte su presupuesto (ver Rental.quoteToken en schema.prisma).
-- Solo agrega columnas opcionales: no toca datos existentes.

-- AlterTable
ALTER TABLE "Rental" ADD COLUMN     "quoteAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "quoteAcceptedVersion" TEXT,
ADD COLUMN     "quoteToken" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Rental_quoteToken_key" ON "Rental"("quoteToken");
