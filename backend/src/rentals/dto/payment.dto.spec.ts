import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePaymentDto } from './create-payment.dto';
import { CreateRentalDto } from './create-rental.dto';
import { ConfirmRentalDto } from './confirm-rental.dto';
import { UpdateRentalDto } from './update-rental.dto';

// Los pagos: Gs. enteros mayores que cero y forma de pago efectivo o
// transferencia. Que no pasen el total lo controla el servicio (depende del
// alquiler y de lo ya pagado).
const errorsOf = async <T extends object>(
  Dto: new () => T,
  body: object,
  opts = {},
) => {
  const dto = plainToInstance(Dto, body);
  return validate(dto, opts);
};

describe('pago (POST /rentals/:id/payments)', () => {
  const valid = { amount: 250_000, method: 'EFECTIVO' };

  it.each([
    ['efectivo, sin fecha ni nota', valid],
    [
      'transferencia con fecha y nota',
      {
        amount: 1,
        method: 'TRANSFERENCIA',
        paidAt: '2026-12-18',
        note: 'Itaú, comprobante 1234',
      },
    ],
    ['el máximo', { ...valid, amount: 1_000_000_000 }],
  ])('acepta %s', async (_label, body) => {
    expect(await errorsOf(CreatePaymentDto, body)).toHaveLength(0);
  });

  it.each([
    ['monto cero', { ...valid, amount: 0 }],
    ['monto negativo', { ...valid, amount: -5 }],
    ['monto con decimales', { ...valid, amount: 1500.5 }],
    ['monto como texto', { ...valid, amount: '250000' }],
    ['sin monto', { method: 'EFECTIVO' }],
    ['sin forma de pago', { amount: 250_000 }],
    ['forma de pago que no existe', { ...valid, method: 'TARJETA' }],
    ['forma de pago en minúsculas', { ...valid, method: 'efectivo' }],
    ['fecha con otro formato', { ...valid, paidAt: '18/12/2026' }],
    ['nota demasiado larga', { ...valid, note: 'x'.repeat(201) }],
  ])('rechaza %s', async (_label, body) => {
    expect((await errorsOf(CreatePaymentDto, body)).length).toBeGreaterThan(0);
  });
});

describe.each([
  ['al crear un alquiler', CreateRentalDto],
  ['al confirmar un presupuesto', ConfirmRentalDto],
])('seña %s', (_label, Dto) => {
  // Solo los campos del pago: CreateRentalDto tiene además campos obligatorios
  // (cliente, fechas, productos) que acá no interesan.
  const paymentErrors = async (body: object) =>
    (await errorsOf(Dto as new () => object, body)).filter((e) =>
      ['paymentAmount', 'paymentMethod', 'depositAmount'].includes(e.property),
    );

  it('acepta monto y forma de pago', async () => {
    expect(
      await paymentErrors({
        paymentAmount: 175_000,
        paymentMethod: 'TRANSFERENCIA',
      }),
    ).toHaveLength(0);
  });

  it('sin seña no hay nada que validar', async () => {
    expect(await paymentErrors({})).toHaveLength(0);
  });

  it.each([
    ['monto cero', { paymentAmount: 0, paymentMethod: 'EFECTIVO' }],
    ['monto con decimales', { paymentAmount: 99.5, paymentMethod: 'EFECTIVO' }],
    [
      'forma de pago inválida',
      { paymentAmount: 1000, paymentMethod: 'CHEQUE' },
    ],
  ])('rechaza %s', async (_label, body) => {
    expect((await paymentErrors(body)).length).toBeGreaterThan(0);
  });
});

describe('al editar un alquiler', () => {
  it('no acepta pagos: tienen su propio endpoint', async () => {
    const errors = await errorsOf(
      UpdateRentalDto,
      { paymentAmount: 1000, paymentMethod: 'EFECTIVO' },
      { whitelist: true, forbidNonWhitelisted: true },
    );
    expect(errors.map((e) => e.property).sort()).toEqual([
      'paymentAmount',
      'paymentMethod',
    ]);
  });
});
