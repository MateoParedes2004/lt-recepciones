import { ConflictException, NotFoundException } from '@nestjs/common';
import { quoteVersion } from './quote-version';
import { QuotesService } from './quotes.service';

const TOKEN = 'a1'.repeat(16);
// 24/12 a las 21:30 en Paraguay (ya es 25/12 en UTC).
const NOW = new Date('2026-12-25T00:30:00Z');

const stored = (changes = {}) => ({
  id: 7,
  status: 'PRESUPUESTO',
  quoteNumber: 12,
  clientName: 'Ana Pérez',
  eventDate: new Date('2026-12-24T00:00:00Z'),
  returnDate: new Date('2026-12-26T00:00:00Z'),
  cityId: 3,
  city: { name: 'Luque' },
  shippingPrice: 80_000,
  totalPrice: 580_000,
  quoteToken: TOKEN as string | null,
  quoteAcceptedAt: null as Date | null,
  quoteAcceptedVersion: null as string | null,
  items: [
    {
      productId: 1,
      quantity: 100,
      unitPrice: '5000',
      color: null,
      product: { name: 'Silla Tiffany' },
    },
  ],
  ...changes,
});

function setup(rental: ReturnType<typeof stored> | null, updated = 1) {
  const findUnique = jest.fn().mockResolvedValue(rental);
  const updateMany = jest.fn().mockResolvedValue({ count: updated });
  const notifyQuoteAccepted = jest.fn().mockResolvedValue(undefined);
  const service = new QuotesService(
    { rental: { findUnique, updateMany } } as never,
    { notifyQuoteAccepted } as never,
  );
  return { service, findUnique, updateMany, notifyQuoteAccepted };
}

describe('QuotesService', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(NOW));
  afterEach(() => jest.useRealTimers());

  describe('lo que ve el cliente', () => {
    it('los datos del presupuesto, sin el id ni nada interno', async () => {
      const { service } = setup(stored());
      const quote = await service.find(TOKEN);
      expect(quote).toEqual({
        number: 12,
        status: 'PRESUPUESTO',
        clientName: 'Ana Pérez',
        eventDate: new Date('2026-12-24T00:00:00Z'),
        returnDate: new Date('2026-12-26T00:00:00Z'),
        city: { name: 'Luque' },
        shippingPrice: 80_000,
        items: [
          {
            productId: 1,
            quantity: 100,
            unitPrice: 5_000,
            color: null,
            product: { name: 'Silla Tiffany' },
          },
        ],
        acceptedAt: null,
        changedSinceAccepted: false,
        version: quoteVersion(stored()),
      });
    });

    it('a la base solo se le piden campos que el cliente puede ver', async () => {
      const { service, findUnique } = setup(stored());
      await service.find(TOKEN);
      const { select } = (
        findUnique.mock.calls as [[{ select: Record<string, unknown> }]]
      )[0][0];
      for (const internal of [
        'notes',
        'clientPhone',
        'deliveryAddress',
        'deliveryUrl',
        'payments',
        'createdBy',
      ])
        expect(select).not.toHaveProperty(internal);
      expect(JSON.stringify(select)).not.toContain('external');
    });

    it('se ve el mismo día del evento (hora de Paraguay) y también ya confirmado', async () => {
      await expect(setup(stored()).service.find(TOKEN)).resolves.toBeDefined();
      await expect(
        setup(stored({ status: 'ACTIVO' })).service.find(TOKEN),
      ).resolves.toMatchObject({ status: 'ACTIVO' });
    });

    it.each([
      ['descartado o clave desconocida', null],
      ['anulado', stored({ status: 'CANCELADO' })],
      ['devuelto', stored({ status: 'DEVUELTO' })],
      [
        'con el evento ya pasado',
        stored({ eventDate: new Date('2026-12-23T00:00:00Z') }),
      ],
    ])('%s: 404', async (_, rental) => {
      const { service, updateMany } = setup(rental);
      await expect(service.find(TOKEN)).rejects.toThrow(NotFoundException);
      await expect(service.accept(TOKEN, 'x')).rejects.toThrow(
        NotFoundException,
      );
      expect(updateMany).not.toHaveBeenCalled();
    });

    it('una clave con otra forma ni llega a la base', async () => {
      const { service, findUnique } = setup(stored());
      for (const bad of ['', 'a1', TOKEN.toUpperCase(), `${TOKEN}0`, '../7'])
        await expect(service.find(bad)).rejects.toThrow(NotFoundException);
      expect(findUnique).not.toHaveBeenCalled();
    });
  });

  describe('aceptar', () => {
    it('guarda qué aceptó y avisa por mail', async () => {
      const { service, updateMany, notifyQuoteAccepted } = setup(stored());
      const version = quoteVersion(stored());
      await service.accept(TOKEN, version);
      expect(updateMany).toHaveBeenCalledTimes(1);
      expect(updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { quoteAcceptedAt: NOW, quoteAcceptedVersion: version },
        }),
      );
      expect(notifyQuoteAccepted).toHaveBeenCalledTimes(1);
    });

    it('un segundo toque no vuelve a avisar', async () => {
      // La base no encontró nada para cambiar: ya estaba aceptado así.
      const { service, notifyQuoteAccepted } = setup(stored(), 0);
      await service.accept(TOKEN, quoteVersion(stored()));
      expect(notifyQuoteAccepted).not.toHaveBeenCalled();
    });

    it('si el presupuesto cambió desde que lo abrió, no se acepta', async () => {
      const { service, updateMany } = setup(stored({ shippingPrice: 100_000 }));
      await expect(
        service.accept(TOKEN, quoteVersion(stored())),
      ).rejects.toThrow(ConflictException);
      expect(updateMany).not.toHaveBeenCalled();
    });

    it('ya confirmado por el dueño: no cambia nada ni da error', async () => {
      const { service, updateMany, notifyQuoteAccepted } = setup(
        stored({ status: 'ACTIVO' }),
      );
      await expect(service.accept(TOKEN, 'otra')).resolves.toMatchObject({
        status: 'ACTIVO',
      });
      expect(updateMany).not.toHaveBeenCalled();
      expect(notifyQuoteAccepted).not.toHaveBeenCalled();
    });
  });

  describe('el link', () => {
    it('la clave nueva son 32 letras y números, y solo se guarda si no tenía', async () => {
      const { service, updateMany } = setup(stored());
      await expect(service.linkToken(7)).resolves.toBe(TOKEN);
      const { where, data } = (
        updateMany.mock.calls as [
          [{ where: object; data: { quoteToken: string } }],
        ]
      )[0][0];
      expect(where).toEqual({ id: 7, status: 'PRESUPUESTO', quoteToken: null });
      expect(data.quoteToken).toMatch(/^[0-9a-f]{32}$/);
    });

    it('no se crea para algo que no es un presupuesto vigente', async () => {
      await expect(setup(null).service.linkToken(7)).rejects.toThrow(
        NotFoundException,
      );
      await expect(
        setup(stored({ status: 'ACTIVO' })).service.linkToken(7),
      ).rejects.toThrow('Ya no es un presupuesto');
      await expect(
        setup(
          stored({ eventDate: new Date('2026-12-23T00:00:00Z') }),
        ).service.linkToken(7),
      ).rejects.toThrow('La fecha del evento ya pasó');
    });
  });
});
