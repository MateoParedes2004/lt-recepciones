import { nextNumber } from './numbering';

// Contador falso con el mismo comportamiento que el upsert de la base.
function fakeTx() {
  const rows = new Map<string, number>();
  const upsert = jest.fn(
    ({
      where,
      create,
      update,
    }: {
      where: { name: string };
      create: { last: number };
      update: { last: { increment: number } };
    }) => {
      const last = rows.has(where.name)
        ? rows.get(where.name)! + update.last.increment
        : create.last;
      rows.set(where.name, last);
      return Promise.resolve({ name: where.name, last });
    },
  );
  return { tx: { counter: { upsert } } as never, upsert, rows };
}

describe('nextNumber', () => {
  it('suma de a uno en cada serie, por separado', async () => {
    const { tx, rows } = fakeTx();
    rows.set('rental', 30);
    expect(await nextNumber(tx, 'rental')).toBe(31);
    expect(await nextNumber(tx, 'rental')).toBe(32);
    expect(await nextNumber(tx, 'quote')).toBe(1);
    expect(await nextNumber(tx, 'rental')).toBe(33);
  });

  it('suma en la base (increment), no lee y escribe aparte', async () => {
    const { tx, upsert } = fakeTx();
    await nextNumber(tx, 'quote');
    expect(upsert).toHaveBeenCalledWith({
      where: { name: 'quote' },
      create: { name: 'quote', last: 1 },
      update: { last: { increment: 1 } },
    });
  });
});
