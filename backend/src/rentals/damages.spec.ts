import { BadRequestException } from '@nestjs/common';
import { assertDamagesFit, chargesOf, ownUnitsByProduct } from './damages';

const names: Record<number, string> = { 1: 'Copa', 2: 'Silla' };
const nameOf = (id: number) => names[id] ?? `#${id}`;

// 10 copas, 3 de otra empresa; 4 sillas, todas nuestras.
const items = [
  { productId: 1, quantity: 10, externalQuantity: 3 },
  { productId: 2, quantity: 4, externalQuantity: null },
];

describe('assertDamagesFit', () => {
  it('acepta hasta lo que llevó, separando nuestras y de otra empresa', () => {
    expect(() =>
      assertDamagesFit(
        items,
        [
          { productId: 1, quantity: 7 },
          { productId: 1, quantity: 3, external: true },
          { productId: 2, quantity: 4 },
        ],
        nameOf,
      ),
    ).not.toThrow();
  });

  it('suma lo ya anotado con lo nuevo', () => {
    expect(() =>
      assertDamagesFit(
        items,
        [
          { productId: 1, quantity: 5 },
          { productId: 1, quantity: 3 },
        ],
        nameOf,
      ),
    ).toThrow(
      'Hay 8 unidades nuestras de "Copa" anotadas como rotas o faltantes, pero el alquiler llevó 7.',
    );
  });

  it('las de otra empresa tienen su propio límite', () => {
    expect(() =>
      assertDamagesFit(
        items,
        [{ productId: 1, quantity: 4, external: true }],
        nameOf,
      ),
    ).toThrow(
      'Hay 4 unidades de otra empresa de "Copa" anotadas como rotas o faltantes, pero el alquiler llevó 3.',
    );
    expect(() =>
      assertDamagesFit(
        items,
        [{ productId: 2, quantity: 1, external: true }],
        nameOf,
      ),
    ).toThrow('El alquiler no llevó unidades de otra empresa de "Silla".');
  });

  it('rechaza un producto que el alquiler no llevó', () => {
    expect(() =>
      assertDamagesFit(items, [{ productId: 9, quantity: 1 }], nameOf),
    ).toThrow(BadRequestException);
  });

  it('suma dos líneas del mismo producto en el alquiler', () => {
    const twoLines = [
      { productId: 1, quantity: 2 },
      { productId: 1, quantity: 3 },
    ];
    expect(() =>
      assertDamagesFit(twoLines, [{ productId: 1, quantity: 5 }], nameOf),
    ).not.toThrow();
    expect(() =>
      assertDamagesFit(twoLines, [{ productId: 1, quantity: 6 }], nameOf),
    ).toThrow(BadRequestException);
  });
});

describe('ownUnitsByProduct / chargesOf', () => {
  it('solo cuenta nuestras unidades, por producto', () => {
    const units = ownUnitsByProduct([
      { productId: 1, quantity: 2 },
      { productId: 1, quantity: 3 },
      { productId: 2, quantity: 4, external: true },
    ]);
    expect([...units]).toEqual([[1, 5]]);
  });

  it('suma los cobros', () => {
    expect(
      chargesOf([{ charge: 50000 }, { charge: 0 }, { charge: 25000 }]),
    ).toBe(75000);
    expect(chargesOf([])).toBe(0);
  });
});
