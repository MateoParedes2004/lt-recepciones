import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RentalsService } from './rentals.service';
import { RentalItemDto } from './dto/create-rental.dto';

// Unidades que se traen de OTRA empresa para completar un pedido (ej. 150
// sillas pedidas y solo 130 propias). No ocupan nuestro stock y su costo es
// un gasto de ese alquiler.
const service = new RentalsService({} as never, {} as never);
const aggregate = (items: object[]) => (service as never as { aggregate: (i: object[]) => Map<number, number> }).aggregate(items);
const assertExternal = (items: object[]) => (service as never as { assertExternal: (i: object[]) => void }).assertExternal(items);
const fields = (item: object) => (service as never as { externalFields: (i: object) => object }).externalFields(item);

describe('aggregate (unidades NUESTRAS por producto)', () => {
  it('sin unidades externas suma todo', () => {
    expect([...aggregate([{ productId: 1, quantity: 150 }])]).toEqual([[1, 150]]);
  });

  it('descuenta las que vienen de otra empresa', () => {
    expect(aggregate([{ productId: 1, quantity: 150, externalQuantity: 20 }]).get(1)).toBe(130);
  });

  it('el mismo producto en dos renglones suma solo las propias de cada uno', () => {
    const m = aggregate([
      { productId: 1, quantity: 100, externalQuantity: 0 },
      { productId: 1, quantity: 50, externalQuantity: 20 },
    ]);
    expect(m.get(1)).toBe(130);
  });

  it('un renglón entero de otra empresa deja 0 propias (no negativo)', () => {
    expect(aggregate([{ productId: 1, quantity: 20, externalQuantity: 20 }]).get(1)).toBe(0);
    expect(aggregate([{ productId: 1, quantity: 5, externalQuantity: 9 }]).get(1)).toBe(0);
  });
});

describe('assertExternal (reglas de coherencia)', () => {
  const ok = { productId: 1, quantity: 150, externalQuantity: 20, externalSupplier: 'Eventos Paraguay', externalCost: 200000 };

  it('acepta un renglón completo, con o sin costo (todavía puede no saberse)', () => {
    expect(() => assertExternal([ok])).not.toThrow();
    expect(() => assertExternal([{ ...ok, externalCost: null }])).not.toThrow();
    expect(() => assertExternal([{ ...ok, externalCost: 0 }])).not.toThrow();
  });

  it('acepta un renglón sin unidades externas', () => {
    expect(() => assertExternal([{ productId: 1, quantity: 5 }])).not.toThrow();
    expect(() => assertExternal([{ productId: 1, quantity: 5, externalQuantity: 0 }])).not.toThrow();
  });

  it('rechaza traer más de lo que pide el cliente', () => {
    expect(() => assertExternal([{ ...ok, externalQuantity: 151 }])).toThrow(BadRequestException);
  });

  it('rechaza unidades externas sin decir de quién son', () => {
    expect(() => assertExternal([{ ...ok, externalSupplier: null }])).toThrow(/empresa o el dueño/);
    expect(() => assertExternal([{ ...ok, externalSupplier: undefined }])).toThrow(BadRequestException);
  });

  it.each([
    ['empresa', { externalSupplier: 'X' }],
    ['teléfono', { externalPhone: '0981' }],
    ['costo', { externalCost: 5000 }],
    ['nota', { externalNote: 'ok' }],
  ])('rechaza datos de %s con 0 unidades (no se descartan en silencio)', (_n, extra) => {
    expect(() => assertExternal([{ productId: 1, quantity: 5, externalQuantity: 0, ...extra }])).toThrow(/0 unidades/);
    expect(() => assertExternal([{ productId: 1, quantity: 5, ...extra }])).toThrow(BadRequestException);
  });

  it('rechaza caracteres que no se pueden guardar', () => {
    expect(() => assertExternal([{ ...ok, externalSupplier: 'Eventos \u0000 SA' }])).toThrow(BadRequestException);
  });

  it('con varios renglones, uno malo hace fallar todo', () => {
    expect(() => assertExternal([{ productId: 2, quantity: 1 }, { ...ok, externalSupplier: null }])).toThrow(BadRequestException);
  });
});

describe('externalFields (lo que se guarda)', () => {
  it('con unidades externas guarda todo', () => {
    expect(fields({ quantity: 150, externalQuantity: 20, externalSupplier: 'A', externalPhone: '1', externalCost: 9, externalNote: 'n' })).toEqual({
      externalQuantity: 20, externalSupplier: 'A', externalPhone: '1', externalCost: 9, externalNote: 'n',
    });
  });

  it('sin unidades externas deja todo vacío (editar y quitarlas las limpia)', () => {
    expect(fields({ quantity: 150 })).toEqual({ externalQuantity: 0, externalSupplier: null, externalPhone: null, externalCost: null, externalNote: null });
  });

  it('un campo opcional sin mandar queda null, no undefined (Prisma lo guarda como vacío)', () => {
    expect(fields({ quantity: 5, externalQuantity: 2, externalSupplier: 'A' })).toEqual({
      externalQuantity: 2, externalSupplier: 'A', externalPhone: null, externalCost: null, externalNote: null,
    });
  });
});

describe('RentalItemDto: campos de otra empresa', () => {
  const check = async (extra: object) => {
    const dto = plainToInstance(RentalItemDto, { productId: 1, quantity: 150, ...extra });
    return { dto, errors: await validate(dto) };
  };

  it('es opcional: un renglón de siempre sigue siendo válido', async () => {
    expect((await check({})).errors).toHaveLength(0);
  });

  it('acepta un renglón completo y limpia espacios', async () => {
    const { dto, errors } = await check({ externalQuantity: 20, externalSupplier: '  Eventos   Paraguay ', externalPhone: ' 0981 123 456 ', externalCost: 200000, externalNote: ' en el depósito ' });
    expect(errors).toHaveLength(0);
    expect(dto.externalSupplier).toBe('Eventos Paraguay');
    expect(dto.externalPhone).toBe('0981 123 456');
    expect(dto.externalNote).toBe('en el depósito');
  });

  it('un texto vacío pasa a null', async () => {
    const { dto } = await check({ externalQuantity: 2, externalSupplier: 'A', externalPhone: '   ', externalNote: '' });
    expect(dto.externalPhone).toBeNull();
    expect(dto.externalNote).toBeNull();
  });

  it.each([
    ['cantidad negativa', { externalQuantity: -1 }, 'externalQuantity'],
    ['cantidad con decimales', { externalQuantity: 2.5 }, 'externalQuantity'],
    ['cantidad en texto', { externalQuantity: '20' }, 'externalQuantity'],
    ['costo negativo', { externalQuantity: 2, externalSupplier: 'A', externalCost: -5 }, 'externalCost'],
    ['costo con decimales', { externalQuantity: 2, externalSupplier: 'A', externalCost: 10.5 }, 'externalCost'],
    ['costo en texto', { externalQuantity: 2, externalSupplier: 'A', externalCost: '5000' }, 'externalCost'],
    ['costo de más de mil millones', { externalQuantity: 2, externalSupplier: 'A', externalCost: 1_000_000_001 }, 'externalCost'],
    ['empresa de 101 letras', { externalQuantity: 2, externalSupplier: 'x'.repeat(101) }, 'externalSupplier'],
    ['empresa que no es texto', { externalQuantity: 2, externalSupplier: 55 }, 'externalSupplier'],
    ['teléfono de 41 caracteres', { externalQuantity: 2, externalSupplier: 'A', externalPhone: '9'.repeat(41) }, 'externalPhone'],
    ['nota de 301 caracteres', { externalQuantity: 2, externalSupplier: 'A', externalNote: 'n'.repeat(301) }, 'externalNote'],
  ])('rechaza %s', async (_n, extra, prop) => {
    expect((await check(extra)).errors.map((e) => e.property)).toContain(prop);
  });
});
