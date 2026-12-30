import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCheckoutIntentDto } from './create-checkout-intent.dto';

const errorsFor = async (clientPhone: unknown) => {
  const dto = plainToInstance(CreateCheckoutIntentDto, {
    totalAmount: 75_000,
    itemCount: 15,
    clientPhone,
  });
  return (await validate(dto)).map((e) => e.property);
};

describe('teléfono de un pedido del carrito', () => {
  it.each([
    ['celular de Paraguay', '595981123456'],
    ['línea fija de Paraguay', '59521123456'],
    ['de otro país', '+5491155551234'],
    ['sin dato (sitios viejos no lo mandan)', undefined],
  ])('acepta %s', async (_label, phone) => {
    expect(await errorsFor(phone)).toEqual([]);
  });

  it.each([
    ['sin código de país', '0981123456'],
    ['de otro país sin el +', '5491155551234'],
    ['con espacios', '595 981 123456'],
    ['muy largo', '+1234567890123456'],
    ['texto', 'llamame'],
    ['HTML', '<b>595981123456</b>'],
    ['vacío', ''],
    ['un número en vez de texto', 595981],
  ])('rechaza %s', async (_label, phone) => {
    expect(await errorsFor(phone)).toEqual(['clientPhone']);
  });
});
