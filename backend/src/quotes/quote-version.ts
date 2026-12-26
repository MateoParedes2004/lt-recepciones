import { createHash } from 'crypto';
import { toDayIndex } from '../common/timezone';

/** Lo que el cliente ve en su presupuesto y acepta. */
interface QuoteContent {
  eventDate: Date;
  returnDate: Date;
  cityId: number | null;
  shippingPrice: number;
  items: {
    productId: number;
    quantity: number;
    /** Decimal de Prisma (o número). */
    unitPrice: unknown;
    color: string | null;
  }[];
}

/**
 * Huella de lo que el cliente ve en su presupuesto: fechas, ciudad, envío y
 * productos con su cantidad, color y precio. Al aceptarlo se guarda esta huella:
 * si después cambia algo de eso, deja de coincidir y esa aceptación no vale para
 * lo nuevo. Corregir el teléfono, las notas o un costo interno no la cambia.
 */
export function quoteVersion(quote: QuoteContent): string {
  // Ordenados: da igual en qué orden devuelva la base los renglones.
  const items = quote.items
    .map((i) =>
      JSON.stringify([i.productId, i.color, i.quantity, Number(i.unitPrice)]),
    )
    .sort();
  const content = [
    toDayIndex(quote.eventDate),
    toDayIndex(quote.returnDate),
    quote.cityId,
    quote.shippingPrice,
    items,
  ];
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

/** ¿Cambió algo de lo que vio el cliente después de que lo aceptó? */
export function changedSinceAccepted(
  quote: QuoteContent & { quoteAcceptedVersion: string | null },
): boolean {
  return (
    quote.quoteAcceptedVersion !== null &&
    quote.quoteAcceptedVersion !== quoteVersion(quote)
  );
}
