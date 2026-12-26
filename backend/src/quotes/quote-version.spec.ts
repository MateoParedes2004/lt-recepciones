import { changedSinceAccepted, quoteVersion } from './quote-version';

const quote = {
  eventDate: new Date('2026-12-24T00:00:00Z'),
  returnDate: new Date('2026-12-26T00:00:00Z'),
  cityId: 3,
  shippingPrice: 80_000,
  items: [
    { productId: 1, quantity: 100, unitPrice: 5_000, color: null },
    { productId: 2, quantity: 10, unitPrice: 15_000, color: 'Negro' },
  ],
};

describe('huella del presupuesto', () => {
  it('es la misma si no cambia nada de lo que ve el cliente', () => {
    // La base puede devolver los renglones en otro orden y los precios como Decimal (texto).
    const same = {
      ...quote,
      items: [...quote.items]
        .reverse()
        .map((i) => ({ ...i, unitPrice: `${i.unitPrice}.00` })),
      clientPhone: '0981 000 000',
      notes: 'Llamar antes de ir',
    };
    expect(quoteVersion(same)).toBe(quoteVersion(quote));
  });

  it.each([
    ['la fecha del evento', { eventDate: new Date('2026-12-25T00:00:00Z') }],
    ['la devolución', { returnDate: new Date('2026-12-27T00:00:00Z') }],
    ['la ciudad', { cityId: 4 }],
    ['el envío', { shippingPrice: 90_000 }],
    ['quitar un producto', { items: quote.items.slice(0, 1) }],
    [
      'una cantidad',
      { items: [{ ...quote.items[0], quantity: 101 }, quote.items[1]] },
    ],
    [
      'un precio',
      { items: [{ ...quote.items[0], unitPrice: 5_500 }, quote.items[1]] },
    ],
    [
      'un color',
      { items: [quote.items[0], { ...quote.items[1], color: 'Blanco' }] },
    ],
  ])('cambia con %s', (_, change) => {
    expect(quoteVersion({ ...quote, ...change })).not.toBe(quoteVersion(quote));
  });

  it('una aceptación vale solo para lo que el cliente vio', () => {
    const accepted = { ...quote, quoteAcceptedVersion: quoteVersion(quote) };
    expect(changedSinceAccepted(accepted)).toBe(false);
    expect(changedSinceAccepted({ ...accepted, shippingPrice: 0 })).toBe(true);
    // Sin aceptar todavía no hay nada que haya cambiado.
    expect(changedSinceAccepted({ ...quote, quoteAcceptedVersion: null })).toBe(
      false,
    );
  });
});
