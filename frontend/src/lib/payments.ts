import type { PaymentMethod, Rental } from "../types";

// Pagos de los alquileres (seña, saldo…): lo pagado, lo que falta y los
// totales para Inicio. Las reglas de verdad las controla el servidor; esto es
// para mostrar.

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  EFECTIVO: "Efectivo",
  TRANSFERENCIA: "Transferencia",
};

/** Cómo se muestra la forma de pago (las señas viejas no la tienen). */
export const methodLabel = (method: PaymentMethod | null) => (method ? PAYMENT_METHOD_LABEL[method] : "Sin forma registrada");

/**
 * Lo que pagó el cliente. Si el servidor todavía no manda los pagos (el panel
 * nuevo publicado unos minutos antes que el backend), se usa la seña vieja.
 */
export function paidOf(rental: Rental): number {
  if (rental.payments) return rental.payments.reduce((sum, p) => sum + p.amount, 0);
  return rental.depositAmount ?? 0;
}

/**
 * Lo que falta pagar. El guaraní no tiene centavos: con un total que quedó con
 * decimales, pagar su parte entera ya es pagar todo.
 */
export function balanceOf(total: number, paid: number): number {
  return Math.max(0, Math.floor(total - paid));
}

/** Porcentaje pagado, sin redondear para arriba: 99,6 % no es "100 %" (falta plata). */
export function paidPercent(paid: number, total: number): number {
  if (total <= 0) return 0;
  return balanceOf(total, paid) === 0 ? 100 : Math.floor((paid / total) * 100);
}

/** ¿Tiene saldo por cobrar? Solo los alquileres confirmados (vigentes o devueltos). */
export function hasPendingBalance(rental: Rental): boolean {
  if (rental.status !== "ACTIVO" && rental.status !== "DEVUELTO") return false;
  return balanceOf(Number(rental.totalPrice) || 0, paidOf(rental)) > 0;
}

/** Lo que falta cobrar en total (alquileres confirmados, vigentes o devueltos). */
export function receivables(rentals: Rental[]): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const r of rentals) {
    if (!hasPendingBalance(r)) continue;
    total += balanceOf(Number(r.totalPrice) || 0, paidOf(r));
    count += 1;
  }
  return { total, count };
}

/**
 * Lo cobrado en un mes según el día de cada pago, de cualquier alquiler
 * (también la seña de uno anulado: esa plata se cobró y no se devuelve).
 */
export function collectedInMonth(rentals: Rental[], year: number, month: number): { total: number; count: number } {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  let total = 0;
  let count = 0;
  for (const r of rentals) {
    for (const p of r.payments ?? []) {
      if (!p.paidAt.startsWith(prefix)) continue;
      total += p.amount;
      count += 1;
    }
  }
  return { total, count };
}
