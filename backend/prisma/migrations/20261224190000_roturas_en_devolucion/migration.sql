-- Roturas y faltantes de la devolución (ver RentalDamage en schema.prisma).
-- Solo agrega una tabla: no toca datos existentes.

-- CreateTable
CREATE TABLE "RentalDamage" (
    "id" SERIAL NOT NULL,
    "rentalId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "external" BOOLEAN NOT NULL DEFAULT false,
    "charge" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RentalDamage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RentalDamage_rentalId_idx" ON "RentalDamage"("rentalId");

-- CreateIndex
CREATE INDEX "RentalDamage_productId_idx" ON "RentalDamage"("productId");

-- AddForeignKey
ALTER TABLE "RentalDamage" ADD CONSTRAINT "RentalDamage_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "Rental"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalDamage" ADD CONSTRAINT "RentalDamage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalDamage" ADD CONSTRAINT "RentalDamage_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

