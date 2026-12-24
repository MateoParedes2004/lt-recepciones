import type { Rental } from "../types";

// Alquiler Nº y Presupuesto Nº (los asigna el servidor; el id es interno y no se muestra).

type Numbered = Pick<Rental, "rentalNumber" | "quoteNumber">;

/**
 * "Alquiler Nº 31", "Presupuesto Nº 12" o, si un presupuesto se confirmó, los dos
 * (también se lo busca por el Presupuesto Nº que tiene el cliente en su PDF).
 * null si no tiene (backend viejo, durante el deploy).
 */
export function rentalNumberLabel(r: Numbered): string | null {
  const parts = [
    r.rentalNumber != null ? `Alquiler Nº ${r.rentalNumber}` : null,
    r.quoteNumber != null ? `Presupuesto Nº ${r.quoteNumber}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** El número buscado si la búsqueda es solo un número ("31", "#31", "Nº 31", "n° 31"); si no, null. */
export function searchedNumber(term: string): number | null {
  const match = term.trim().match(/^(?:n\s*[º°o.]?|#)?\s*(\d{1,9})$/i);
  return match ? Number(match[1]) : null;
}

/** ¿Es el alquiler o presupuesto con ese número? */
export const hasNumber = (r: Numbered, n: number) => r.rentalNumber === n || r.quoteNumber === n;
