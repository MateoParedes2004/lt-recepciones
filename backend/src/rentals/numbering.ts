import type { Prisma } from '@prisma/client';

/** Series de números de Rental: Alquiler Nº y Presupuesto Nº. */
export type NumberSeries = 'rental' | 'quote';

/**
 * El siguiente número de la serie. Llamarla dentro de la transacción que crea
 * o confirma el alquiler, como último bloqueo antes de escribir: la fila del
 * contador queda tomada hasta el final, así dos confirmaciones a la vez esperan
 * su turno, y si la transacción falla el número no se gasta (no quedan huecos).
 */
export async function nextNumber(
  tx: Prisma.TransactionClient,
  series: NumberSeries,
): Promise<number> {
  const counter = await tx.counter.upsert({
    where: { name: series },
    create: { name: series, last: 1 },
    update: { last: { increment: 1 } },
  });
  return counter.last;
}
