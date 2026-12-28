import { AvailabilityService, peakUsage } from './availability.service';
import { derivePhase } from '../rentals/rentals.service';
import {
  formatDayIndex,
  fromDayIndex,
  paraguayTodayIndex,
  toDayIndex,
} from '../common/timezone';

// Día 100 = un día cualquiera; los alquileres se expresan en días consecutivos.
const iv = (start: number, end: number, quantity: number) => ({
  start,
  end,
  quantity,
});

describe('peakUsage (máximo de unidades ocupadas a la vez)', () => {
  it('sin alquileres no ocupa nada', () => {
    expect(peakUsage([], 100, 110)).toEqual({ peak: 0, day: null });
  });

  it('dos alquileres que NO coinciden en ningún día usan el mayor, no la suma', () => {
    // 6 sillas del 100 al 102 y otras 6 del 103 al 105: nunca hay más de 6 afuera.
    expect(peakUsage([iv(100, 102, 6), iv(103, 105, 6)], 100, 110).peak).toBe(
      6,
    );
  });

  it('dos alquileres que se solapan un solo día suman ese día', () => {
    const r = peakUsage([iv(100, 102, 6), iv(102, 104, 3)], 100, 110);
    expect(r.peak).toBe(9);
    expect(r.day).toBe(102);
  });

  it('los extremos son inclusivos: devolver el día X ocupa el día X', () => {
    // A termina el 102 y B empieza el 102: chocan.
    expect(peakUsage([iv(100, 102, 4), iv(102, 103, 4)], 100, 103).peak).toBe(
      8,
    );
    // B empieza el 103: ya no chocan.
    expect(peakUsage([iv(100, 102, 4), iv(103, 104, 4)], 100, 104).peak).toBe(
      4,
    );
  });

  it('solo cuenta lo que cae dentro del rango consultado', () => {
    // Un alquiler enorme pero fuera del rango no molesta.
    expect(peakUsage([iv(100, 105, 50)], 106, 110).peak).toBe(0);
    // Uno que apenas roza el primer día del rango sí cuenta.
    expect(peakUsage([iv(95, 100, 5)], 100, 110).peak).toBe(5);
  });

  it('un alquiler de un solo día (inicio = fin) ocupa ese día', () => {
    expect(peakUsage([iv(100, 100, 7)], 100, 100).peak).toBe(7);
  });

  it('varios alquileres escalonados: el pico está donde más se acumulan', () => {
    // 100-101: 2 | 101-103: 2+3 | 102-104: 2+3+4 (pico 9 el día 102) | 105: 4
    const r = peakUsage(
      [iv(100, 102, 2), iv(101, 103, 3), iv(102, 105, 4)],
      100,
      110,
    );
    expect(r.peak).toBe(9);
    expect(r.day).toBe(102);
  });

  it('el mismo producto en dos alquileres idénticos suma', () => {
    expect(peakUsage([iv(100, 101, 3), iv(100, 101, 3)], 100, 101).peak).toBe(
      6,
    );
  });
});

describe('derivePhase (etapa de un alquiler según sus fechas)', () => {
  const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const hoy = toDayIndex(at('2026-10-10'));
  const rental = (status: string, event: string, ret: string) => ({
    status,
    eventDate: at(event),
    returnDate: at(ret),
  });

  it('todavía no llegó el evento -> RESERVADO', () => {
    expect(
      derivePhase(rental('ACTIVO', '2026-10-15', '2026-10-16'), hoy),
    ).toEqual({ phase: 'RESERVADO', daysOverdue: 0 });
  });

  it('el día del evento -> EN_USO', () => {
    expect(
      derivePhase(rental('ACTIVO', '2026-10-10', '2026-10-12'), hoy).phase,
    ).toBe('EN_USO');
  });

  it('el día de la devolución sigue EN_USO (todavía no venció)', () => {
    expect(
      derivePhase(rental('ACTIVO', '2026-10-08', '2026-10-10'), hoy).phase,
    ).toBe('EN_USO');
  });

  it('pasó la devolución y sigue ACTIVO -> ATRASADO con los días de atraso', () => {
    expect(
      derivePhase(rental('ACTIVO', '2026-10-05', '2026-10-07'), hoy),
    ).toEqual({ phase: 'ATRASADO', daysOverdue: 3 });
  });

  it('devuelto y anulado nunca están atrasados aunque las fechas ya pasaron', () => {
    expect(
      derivePhase(rental('DEVUELTO', '2026-10-01', '2026-10-02'), hoy),
    ).toEqual({ phase: 'DEVUELTO', daysOverdue: 0 });
    expect(
      derivePhase(rental('CANCELADO', '2026-10-01', '2026-10-02'), hoy),
    ).toEqual({ phase: 'CANCELADO', daysOverdue: 0 });
  });
});

describe('formatDayIndex', () => {
  it('formatea dd/mm/aaaa', () => {
    expect(
      formatDayIndex(toDayIndex(new Date('2026-03-07T00:00:00.000Z'))),
    ).toBe('07/03/2026');
  });
});

describe('withAvailability — lowStock (alerta de stock bajo)', () => {
  const today = paraguayTodayIndex();
  // Un alquiler ACTIVO que ocupa `quantity` unidades de `productId` desde
  // `startOffset` días desde hoy hasta `endOffset` días desde hoy.
  const activeRentalItem = (
    productId: number,
    quantity: number,
    startOffset: number,
    endOffset: number,
  ) => ({
    productId,
    quantity,
    rental: {
      eventDate: fromDayIndex(today + startOffset),
      returnDate: fromDayIndex(today + endOffset),
    },
  });

  function serviceWithRentalItems(rows: ReturnType<typeof activeRentalItem>[]) {
    const prisma = {
      rentalItem: { findMany: jest.fn().mockResolvedValue(rows) },
    };
    return new AvailabilityService(prisma as any);
  }

  it('sin ningún alquiler futuro, nunca es stock bajo (aunque el producto tenga pocas unidades)', async () => {
    const service = serviceWithRentalItems([]);
    const [result] = await service.withAvailability([
      { id: 1, name: 'Mesa Chica', totalStock: 2 },
    ]);
    expect(result.lowStock).toBe(false);
  });

  it('demanda que deja casi todo ocupado en las próximas semanas -> stock bajo', async () => {
    // Producto con 10 unidades; un alquiler de 9 dentro del horizonte de 60 días: quedan 1 libre.
    const service = serviceWithRentalItems([activeRentalItem(1, 9, 10, 15)]);
    const [result] = await service.withAvailability([
      { id: 1, name: 'Silla Tiffany', totalStock: 10 },
    ]);
    expect(result.lowStock).toBe(true);
  });

  it('demanda liviana dentro del horizonte -> NO es stock bajo', async () => {
    // Mismo producto de 10, pero solo se comprometen 2 (quedan 8 libres: muy por encima del umbral del 20%).
    const service = serviceWithRentalItems([activeRentalItem(1, 2, 10, 15)]);
    const [result] = await service.withAvailability([
      { id: 1, name: 'Silla Tiffany', totalStock: 10 },
    ]);
    expect(result.lowStock).toBe(false);
  });

  it('demanda fuera del horizonte de 60 días no cuenta para la alerta', async () => {
    // Un alquiler que ocupa casi todo, pero recién dentro de 90 días: fuera del horizonte que se mira.
    const service = serviceWithRentalItems([activeRentalItem(1, 9, 90, 95)]);
    const [result] = await service.withAvailability([
      { id: 1, name: 'Silla Tiffany', totalStock: 10 },
    ]);
    expect(result.lowStock).toBe(false);
  });

  it('el umbral tiene un piso de 1 unidad para productos con pocas unidades en total', async () => {
    // Producto con 2 unidades en total; se reserva 1 (queda 1 libre): max(1, ceil(2*0.2)) = 1 -> alerta.
    const service = serviceWithRentalItems([activeRentalItem(1, 1, 10, 15)]);
    const [result] = await service.withAvailability([
      { id: 1, name: 'Carpa Grande', totalStock: 2 },
    ]);
    expect(result.lowStock).toBe(true);
  });
});

describe('productHolders (quién tiene reservadas las unidades, para explicar un conflicto)', () => {
  // Simula lo que devolvería Prisma: cada fila es un RentalItem con su Rental incluido.
  const holderRow = (rentalId: number, clientName: string, quantity: number, eventIso: string, returnIso: string) => ({
    quantity,
    rental: { id: rentalId, clientName, eventDate: new Date(`${eventIso}T00:00:00.000Z`), returnDate: new Date(`${returnIso}T00:00:00.000Z`) },
  });

  // productHolders recibe la "db" como parámetro (igual que freeUnits/lockProducts,
  // pensado para llamarse dentro de una transacción); no usa this.prisma.
  function mockDb(rows: ReturnType<typeof holderRow>[]) {
    const findMany = jest.fn().mockResolvedValue(rows);
    return { db: { rentalItem: { findMany } } as any, findMany };
  }

  it('sin alquileres que ocupen el producto, devuelve una lista vacía', async () => {
    const service = new AvailabilityService({} as any);
    const { db } = mockDb([]);
    const holders = await service.productHolders(db, 1, 100, 110);
    expect(holders).toEqual([]);
  });

  it('expone el cliente y la cantidad de cada alquiler que ocupa el producto', async () => {
    const service = new AvailabilityService({} as any);
    const { db } = mockDb([holderRow(5, 'Juan Pérez', 9, '2026-11-01', '2026-11-03')]);
    const holders = await service.productHolders(db, 1, 100, 110);
    expect(holders).toEqual([
      { rentalId: 5, clientName: 'Juan Pérez', quantity: 9, eventDate: new Date('2026-11-01T00:00:00.000Z'), returnDate: new Date('2026-11-03T00:00:00.000Z') },
    ]);
  });

  it('las unidades traídas de otra empresa no cuentan: solo se muestran las nuestras', async () => {
    const service = new AvailabilityService({} as any);
    const { db } = mockDb([{ ...holderRow(5, 'Agrofield SRL', 150, '2026-12-12', '2026-12-13'), externalQuantity: 20 } as ReturnType<typeof holderRow>]);
    const holders = await service.productHolders(db, 1, 100, 110);
    expect(holders[0].quantity).toBe(130);
  });

  it('pasa productId, el rango y excludeRentalId al armar la consulta (no se filtra por otro producto ni se incluye el propio alquiler)', async () => {
    const service = new AvailabilityService({} as any);
    const { db, findMany } = mockDb([]);
    await service.productHolders(db, 7, 100, 110, 42);
    const where = findMany.mock.calls[0][0].where;
    expect(where.productId).toBe(7);
    expect(where.rental.id).toEqual({ not: 42 });
  });
});

describe('producto "No disponible"', () => {
  const silla = {
    id: 1,
    name: 'Silla Tiffany Blanca',
    totalStock: 100,
    isUnavailable: true,
  };
  const day = fromDayIndex(paraguayTodayIndex() + 5);
  const build = (items: object[] = []) => {
    const prisma = {
      product: { findMany: jest.fn().mockResolvedValue([silla]) },
      rentalItem: {
        // Con `select.rental` pide la ocupación de otros alquileres (ninguna); sin él, las unidades del que se edita.
        findMany: jest.fn(({ select }: { select: { rental?: unknown } }) =>
          Promise.resolve(select.rental ? [] : items),
        ),
      },
    };
    return { prisma, service: new AvailabilityService(prisma as any) };
  };
  const fit = (wanted: number, held?: number) => {
    const { prisma, service } = build();
    return service.assertCanFit(
      prisma as any,
      new Map([[1, wanted]]),
      [silla],
      day,
      day,
      undefined,
      held === undefined ? undefined : new Map([[1, held]]),
    );
  };

  it('no se puede reservar aunque haya stock', async () => {
    await expect(fit(1)).rejects.toThrow(/marcado como No disponible/);
  });

  it('sí se acepta si todas las unidades son de otra empresa (0 nuestras)', async () => {
    await expect(fit(0)).resolves.toBeUndefined();
  });

  it('un alquiler que ya lo tenía conserva sus unidades, pero no suma', async () => {
    await expect(fit(30, 30)).resolves.toBeUndefined();
    await expect(fit(20, 30)).resolves.toBeUndefined();
    await expect(fit(31, 30)).rejects.toThrow(/marcado como No disponible/);
  });

  it('figura con 0 libres para el carrito y solo con lo propio al editar', async () => {
    const d = paraguayTodayIndex() + 5;
    const nuevo = await build().service.availabilityForRange(d, d);
    expect(nuevo).toEqual([{ id: 1, stock: 100, available: 0 }]);
    const { service } = build([
      { productId: 1, quantity: 40, externalQuantity: 10 },
    ]);
    const editar = await service.availabilityForRange(d, d, 7);
    expect(editar[0].available).toBe(30);
  });
});
