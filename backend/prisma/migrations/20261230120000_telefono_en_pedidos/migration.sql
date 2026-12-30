-- WhatsApp del cliente en los pedidos del carrito (ver CheckoutIntent.clientPhone en schema.prisma).
-- Solo agrega una columna opcional: los pedidos que ya estaban quedan sin teléfono.

-- AlterTable
ALTER TABLE "CheckoutIntent" ADD COLUMN     "clientPhone" TEXT;
