import { BadRequestException } from '@nestjs/common';
import { toDayIndex } from '../common/timezone';
import {
  assertPaymentFits,
  assertTotalCoversPaid,
  balanceOf,
  paidTotal,
  parsePaidAt,
} from './payments';

const day = (iso: string) => toDayIndex(new Date(`${iso}T00:00:00Z`));
const TODAY = day('2026-12-20');

describe('pagos de un alquiler', () => {
  it('lo pagado es la suma de los pagos', () => {
    expect(paidTotal([])).toBe(0);
    expect(paidTotal([{ amount: 750_000 }, { amount: 250_000 }])).toBe(
      1_000_000,
    );
  });

  it('el saldo nunca es negativo y un total con decimales se paga con su parte entera', () => {
    expect(balanceOf(2_500_000, 1_000_000)).toBe(1_500_000);
    expect(balanceOf(2_500_000, 2_500_000)).toBe(0);
    expect(balanceOf(333_333.5, 333_333)).toBe(0);
    expect(balanceOf(100, 150)).toBe(0);
  });

  describe('un pago nuevo', () => {
    it('entra si no pasa el total (incluido pagar justo el saldo)', () => {
      expect(() =>
        assertPaymentFits(2_500_000, 1_000_000, 1_500_000),
      ).not.toThrow();
      expect(() => assertPaymentFits(333_333.5, 0, 333_333)).not.toThrow();
    });

    it('se rechaza si pasa el total, diciendo cuánto falta', () => {
      expect(() => assertPaymentFits(2_500_000, 1_000_000, 1_500_001)).toThrow(
        'El pago (Gs. 1.500.001) es mayor que el saldo que falta (Gs. 1.500.000).',
      );
    });

    it('en un alquiler ya pagado avisa que está pagado completo', () => {
      expect(() => assertPaymentFits(500_000, 500_000, 1)).toThrow(
        'Este alquiler ya está pagado completo (Gs. 500.000 de Gs. 500.000).',
      );
    });
  });

  it('el total no puede bajar de lo ya pagado', () => {
    expect(() => assertTotalCoversPaid(1_000_000, 1_000_000)).not.toThrow();
    expect(() => assertTotalCoversPaid(900_000, 1_000_000)).toThrow(
      BadRequestException,
    );
  });

  describe('fecha del pago', () => {
    it('sin fecha es hoy (fecha de calendario, medianoche UTC)', () => {
      expect(parsePaidAt(undefined, TODAY).toISOString()).toBe(
        '2026-12-20T00:00:00.000Z',
      );
    });

    it('acepta hoy y días anteriores', () => {
      expect(parsePaidAt('2026-12-20', TODAY).toISOString()).toBe(
        '2026-12-20T00:00:00.000Z',
      );
      expect(parsePaidAt('2026-11-03', TODAY).toISOString()).toBe(
        '2026-11-03T00:00:00.000Z',
      );
    });

    it.each([
      ['futura', '2026-12-21', 'no puede ser posterior a hoy'],
      ['inexistente', '2026-02-31', 'no existe'],
      ['de otro siglo', '1926-12-20', 'demasiado antigua'],
    ])('rechaza una fecha %s', (_label, iso, message) => {
      expect(() => parsePaidAt(iso, TODAY)).toThrow(message);
    });
  });
});
