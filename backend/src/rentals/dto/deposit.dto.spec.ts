import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateRentalDto } from './update-rental.dto';
import { ConfirmRentalDto } from './confirm-rental.dto';

// La seña (depositAmount): Gs. enteros, 0 o más, opcional; null = quitarla.
// Que no supere el total lo controla el servicio (depende del alquiler).
describe.each([
  ['al editar un alquiler', UpdateRentalDto],
  ['al confirmar un presupuesto', ConfirmRentalDto],
])('seña %s', (_label, Dto) => {
  const check = async (body: object) => {
    const dto = plainToInstance(Dto, body) as { depositAmount?: number | null };
    return { dto, errors: await validate(dto as object) };
  };

  it.each([0, 1, 175_000, 1_000_000_000])('acepta %p', async (value) => {
    const { dto, errors } = await check({ depositAmount: value });
    expect(errors).toHaveLength(0);
    expect(dto.depositAmount).toBe(value);
  });

  it('null = quitar la seña', async () => {
    const { dto, errors } = await check({ depositAmount: null });
    expect(errors).toHaveLength(0);
    expect(dto.depositAmount).toBeNull();
  });

  it('sin el campo no se toca (queda undefined)', async () => {
    const { dto, errors } = await check({});
    expect(errors).toHaveLength(0);
    expect(dto.depositAmount).toBeUndefined();
  });

  it.each([
    ['negativa', -1],
    ['con decimales', 1500.5],
    ['texto', '50000'],
    ['porcentaje escrito', '50%'],
    ['más de mil millones', 1_000_000_001],
    ['NaN', NaN],
    ['infinito', Infinity],
    ['lista', [50000]],
    ['objeto', { $gt: 0 }],
    ['booleano', true],
  ])('rechaza una seña %s', async (_l, value) => {
    const { errors } = await check({ depositAmount: value });
    expect(errors.map((e) => e.property)).toContain('depositAmount');
  });
});
