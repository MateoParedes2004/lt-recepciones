-- CreateTable
CREATE TABLE "Payment" (
    "id" SERIAL NOT NULL,
    "rentalId" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" TEXT,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Payment_rentalId_idx" ON "Payment"("rentalId");

-- CreateIndex
CREATE INDEX "Payment_paidAt_idx" ON "Payment"("paidAt");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "Rental"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Cada seña cargada hasta hoy pasa a ser el primer pago de su alquiler. No se
-- sabe cómo se pagó (method queda vacío) ni el día exacto: se toma el día en
-- que se cargó el alquiler, en hora de Paraguay (UTC-3). La columna
-- "depositAmount" no se toca: se borra en una migración posterior, que antes
-- vuelve a copiar las señas que se hayan cargado mientras convivían las dos
-- versiones del backend durante este deploy.
INSERT INTO "Payment" ("rentalId", "amount", "method", "paidAt", "note", "createdAt")
SELECT "id",
       ROUND("depositAmount")::INTEGER,
       NULL,
       date_trunc('day', "createdAt" - INTERVAL '3 hours'),
       'Seña cargada antes del registro de pagos',
       "createdAt"
FROM "Rental"
WHERE "depositAmount" IS NOT NULL AND ROUND("depositAmount") >= 1;
