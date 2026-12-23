import { Prisma } from '@prisma/client';
import {
  customerPhoneKey,
  isFinishedRental,
  syncCustomerLink,
} from './customer-link';

describe('clientes: teléfono como clave', () => {
  it('el mismo número escrito de distintas formas es el mismo cliente', () => {
    for (const raw of [
      '0981 123 456',
      '0981-123456',
      '+595 981 123456',
      '595981123456',
      '981123456',
    ]) {
      expect(customerPhoneKey(raw)).toBe('595981123456');
    }
  });

  it('sin teléfono o con uno no reconocible no hay clave', () => {
    for (const raw of [
      null,
      undefined,
      '',
      'no tiene',
      '123',
      '1234567890123',
    ]) {
      expect(customerPhoneKey(raw)).toBeNull();
    }
  });
});

describe('clientes: alquiler terminado', () => {
  it('solo devuelto y pagado completo', () => {
    expect(
      isFinishedRental({ status: 'DEVUELTO', totalPrice: 500000 }, 500000),
    ).toBe(true);
    // El guaraní no tiene centavos: pagar la parte entera es pagar todo.
    expect(
      isFinishedRental({ status: 'DEVUELTO', totalPrice: 333333.5 }, 333333),
    ).toBe(true);
    expect(
      isFinishedRental({ status: 'DEVUELTO', totalPrice: 500000 }, 499999),
    ).toBe(false);
    for (const status of ['ACTIVO', 'PRESUPUESTO', 'CANCELADO']) {
      expect(isFinishedRental({ status, totalPrice: 500000 }, 500000)).toBe(
        false,
      );
    }
  });
});

describe('clientes: syncCustomerLink', () => {
  /** Una transacción falsa con un alquiler, sus pagos y la tabla de clientes en memoria. */
  const fakeTx = (
    rental: Record<string, unknown> | null,
    paid: number,
    customers: { id: number; phone: string; name: string }[] = [],
  ) => {
    const state = { rental, customers };
    const tx = {
      rental: {
        findUnique: jest.fn(() => Promise.resolve(state.rental)),
        update: jest.fn(({ data }: { data: { customerId: number | null } }) => {
          state.rental = { ...state.rental, customerId: data.customerId };
          return Promise.resolve(state.rental);
        }),
      },
      payment: {
        aggregate: jest.fn(() => Promise.resolve({ _sum: { amount: paid } })),
      },
      customer: {
        createMany: jest.fn(
          ({ data }: { data: { phone: string; name: string }[] }) => {
            for (const c of data) {
              if (!state.customers.some((x) => x.phone === c.phone))
                state.customers.push({ id: state.customers.length + 1, ...c });
            }
            return Promise.resolve({ count: 1 });
          },
        ),
        findUniqueOrThrow: jest.fn(({ where }: { where: { phone: string } }) =>
          Promise.resolve(state.customers.find((c) => c.phone === where.phone)),
        ),
      },
    };
    return { tx: tx as unknown as Prisma.TransactionClient, state, mocks: tx };
  };

  const base = {
    status: 'DEVUELTO',
    totalPrice: 500000,
    clientName: ' Ana Pérez ',
    clientPhone: '0981 123 456',
    customerId: null,
  };

  it('devuelto y pagado: crea el cliente con el nombre del alquiler y lo enlaza', async () => {
    const { tx, state } = fakeTx(base, 500000);
    expect(await syncCustomerLink(tx, 1)).toBe(1);
    expect(state.customers).toEqual([
      { id: 1, phone: '595981123456', name: 'Ana Pérez' },
    ]);
    expect(state.rental).toMatchObject({ customerId: 1 });
  });

  it('equivocándose a propósito: un nombre con saltos de línea queda en una sola línea', async () => {
    const { tx, state } = fakeTx(
      { ...base, clientName: ' Ana\r\n  Pérez\t ' },
      500000,
    );
    await syncCustomerLink(tx, 1);
    expect(state.customers[0].name).toBe('Ana Pérez');
  });

  it('equivocándose a propósito: nombre vacío usa el teléfono como nombre', async () => {
    const { tx, state } = fakeTx({ ...base, clientName: '   ' }, 500000);
    await syncCustomerLink(tx, 1);
    expect(state.customers[0].name).toBe('595981123456');
  });

  it('el mismo teléfono se suma al cliente que ya existe (sin pisar su nombre)', async () => {
    const { tx, state } = fakeTx({ ...base, clientName: 'Ana P.' }, 500000, [
      { id: 4, phone: '595981123456', name: 'Ana Pérez' },
    ]);
    expect(await syncCustomerLink(tx, 2)).toBe(4);
    expect(state.customers).toHaveLength(1);
    expect(state.customers[0].name).toBe('Ana Pérez');
  });

  it('con saldo pendiente no pasa a Clientes', async () => {
    const { tx, state, mocks } = fakeTx(base, 100000);
    expect(await syncCustomerLink(tx, 1)).toBeNull();
    expect(state.customers).toHaveLength(0);
    expect(mocks.rental.update).not.toHaveBeenCalled();
  });

  it('reabierto: se desenlaza pero el cliente queda', async () => {
    const { tx, state } = fakeTx(
      { ...base, status: 'ACTIVO', customerId: 4 },
      500000,
      [{ id: 4, phone: '595981123456', name: 'Ana Pérez' }],
    );
    expect(await syncCustomerLink(tx, 1)).toBeNull();
    expect(state.rental).toMatchObject({ customerId: null });
    expect(state.customers).toHaveLength(1);
  });

  it('sin teléfono válido no crea cliente', async () => {
    const { tx, state, mocks } = fakeTx({ ...base, clientPhone: '' }, 500000);
    expect(await syncCustomerLink(tx, 1)).toBeNull();
    expect(state.customers).toHaveLength(0);
    expect(mocks.payment.aggregate).not.toHaveBeenCalled();
  });

  it('si ya está enlazado al cliente correcto no escribe nada', async () => {
    const { tx, mocks } = fakeTx({ ...base, customerId: 4 }, 500000, [
      { id: 4, phone: '595981123456', name: 'Ana' },
    ]);
    expect(await syncCustomerLink(tx, 1)).toBe(4);
    expect(mocks.rental.update).not.toHaveBeenCalled();
  });

  it('alquiler inexistente: no hace nada', async () => {
    const { tx } = fakeTx(null, 0);
    expect(await syncCustomerLink(tx, 99)).toBeNull();
  });
});
