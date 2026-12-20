import { BadRequestException } from '@nestjs/common';
import { formatDayIndex, fromDayIndex, toDayIndex } from '../common/timezone';

/**
 * Reglas de los pagos de un alquiler (seña, parte del saldo o todo).
 * Lo pagado es la suma de los pagos y nunca puede superar el total.
 */

export const PAYMENT_METHODS = ['EFECTIVO', 'TRANSFERENCIA'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Primer día aceptado para un pago (antes de eso es un error de tipeo). */
const FIRST_PAYMENT_DAY = toDayIndex(new Date(Date.UTC(2020, 0, 1)));

/** "Gs. 1.250.000", igual que en el panel. */
export const formatGs = (amount: number) =>
  `Gs. ${Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

/** Lo que pagó el cliente en total. */
export function paidTotal(payments: { amount: number }[]): number {
  return payments.reduce((sum, payment) => sum + payment.amount, 0);
}

/**
 * Lo que falta pagar. El guaraní no tiene centavos: si el total quedó con
 * decimales (un precio cargado así), pagar su parte entera ya es pagar todo.
 */
export function balanceOf(total: number, paid: number): number {
  return Math.max(0, Math.floor(total - paid));
}

/** Un pago nuevo no puede hacer que lo pagado supere el total. */
export function assertPaymentFits(
  total: number,
  paid: number,
  amount: number,
): void {
  if (paid + amount > total) {
    const balance = balanceOf(total, paid);
    throw new BadRequestException(
      balance === 0
        ? `Este alquiler ya está pagado completo (${formatGs(paid)} de ${formatGs(total)}).`
        : `El pago (${formatGs(amount)}) es mayor que el saldo que falta (${formatGs(balance)}).`,
    );
  }
}

/** Al editar, el total no puede quedar por debajo de lo que ya pagó el cliente. */
export function assertTotalCoversPaid(total: number, paid: number): void {
  if (paid > total) {
    throw new BadRequestException(
      `El total (${formatGs(total)}) no puede quedar por debajo de lo que ya pagó el cliente (${formatGs(paid)}). Si fue un pago cargado de más, el dueño lo puede borrar en "Ver pagos".`,
    );
  }
}

/**
 * Día del pago como fecha de calendario pura (medianoche UTC, como
 * eventDate). Sin fecha = hoy en Paraguay. No puede ser futura.
 */
export function parsePaidAt(iso: string | undefined, today: number): Date {
  if (iso === undefined) return fromDayIndex(today);
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // "2026-02-31" pasa el formato pero no existe: Date lo corre al 3 de marzo.
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new BadRequestException(`La fecha del pago (${iso}) no existe.`);
  }
  const index = toDayIndex(date);
  if (index > today) {
    throw new BadRequestException(
      `La fecha del pago (${formatDayIndex(index)}) no puede ser posterior a hoy.`,
    );
  }
  if (index < FIRST_PAYMENT_DAY) {
    throw new BadRequestException(
      `La fecha del pago (${formatDayIndex(index)}) es demasiado antigua: revisá el año.`,
    );
  }
  return date;
}
