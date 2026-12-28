-- Producto "No disponible" (ver Product.isUnavailable en schema.prisma).
-- Solo agrega una columna: todos los productos existentes quedan disponibles.

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "isUnavailable" BOOLEAN NOT NULL DEFAULT false;
