import { Prisma } from '@prisma/client';
import { balanceOf } from '../rentals/payments';

/**
 * Teléfono como clave del cliente: solo dígitos y con el 595 de Paraguay
 * adelante, para que "0981 123 456", "+595 981 123456" y "981123456" sean la
 * misma persona. Es la misma regla que usa el panel para abrir WhatsApp
 * (toWhatsappNumber en frontend/src/lib/site.ts): si cambia una, cambiar la otra.
 * Devuelve null si no es un teléfono de Paraguay reconocible: ese alquiler no
 * crea cliente y la pestaña Clientes lo avisa para que se corrija el número.
 */
export function customerPhoneKey(
  raw: string | null | undefined,
): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (digits.startsWith('595') && digits.length >= 11 && digits.length <= 12)
    return digits;
  if (digits.startsWith('0') && digits.length >= 9 && digits.length <= 10)
    return `595${digits.slice(1)}`;
  if (digits.startsWith('9') && digits.length === 9) return `595${digits}`;
  return null;
}

/**
 * Un alquiler está terminado (su cliente pasa a Clientes y recién ahí cuenta
 * como ingreso) cuando se confirmó, se devolvió y se pagó completo. DEVUELTO implica que fue
 * confirmado: un presupuesto o un anulado nunca llegan a ese estado.
 */
export function isFinishedRental(
  rental: { status: string; totalPrice: number },
  paid: number,
): boolean {
  return (
    rental.status === 'DEVUELTO' &&
    balanceOf(Number(rental.totalPrice), paid) === 0
  );
}

/**
 * Deja el alquiler enlazado al cliente que le corresponde según cómo está
 * AHORA. Se llama dentro de la misma transacción de cada cambio que puede
 * afectarlo (devolver, reabrir, pagar, borrar un pago, corregir el teléfono o
 * el total), con la fila del alquiler ya bloqueada.
 *  - Terminado y con teléfono: se enlaza (creando el cliente si es la primera vez).
 *  - Si no: se desenlaza. El cliente queda en la lista aunque se quede sin
 *    alquileres (decisión del dueño); solo deja de contarse este alquiler.
 * Devuelve el id del cliente enlazado o null.
 */
export async function syncCustomerLink(
  tx: Prisma.TransactionClient,
  rentalId: number,
): Promise<number | null> {
  const rental = await tx.rental.findUnique({
    where: { id: rentalId },
    select: {
      status: true,
      totalPrice: true,
      clientName: true,
      clientPhone: true,
      customerId: true,
    },
  });
  if (!rental) return null;

  const key = customerPhoneKey(rental.clientPhone);
  let customerId: number | null = null;
  if (key !== null && rental.status === 'DEVUELTO') {
    const paid =
      (
        await tx.payment.aggregate({
          where: { rentalId },
          _sum: { amount: true },
        })
      )._sum.amount ?? 0;
    if (isFinishedRental(rental, paid)) {
      // ON CONFLICT DO NOTHING: dos alquileres del mismo cliente que terminan a
      // la vez no chocan; el segundo encuentra el cliente que creó el primero.
      // El nombre sale del primer alquiler terminado y después no se pisa
      // (el dueño lo puede corregir en Clientes).
      await tx.customer.createMany({
        // En una sola línea: el nombre del alquiler puede traer saltos de línea.
        data: [
          {
            phone: key,
            name: rental.clientName.replace(/\s+/g, ' ').trim() || key,
          },
        ],
        skipDuplicates: true,
      });
      customerId = (
        await tx.customer.findUniqueOrThrow({
          where: { phone: key },
          select: { id: true },
        })
      ).id;
    }
  }

  if (rental.customerId !== customerId) {
    await tx.rental.update({ where: { id: rentalId }, data: { customerId } });
  }
  return customerId;
}
