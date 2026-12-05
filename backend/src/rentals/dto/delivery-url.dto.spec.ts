import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateRentalDto } from './update-rental.dto';
import { CheckoutIntentItemDto } from '../../analytics/dto/create-checkout-intent.dto';

const parseUrl = async (deliveryUrl: unknown) => {
  const dto = plainToInstance(UpdateRentalDto, { deliveryUrl });
  return { dto, errors: await validate(dto) };
};

describe('deliveryUrl (link de la ubicación de un alquiler)', () => {
  it.each([
    'https://maps.app.goo.gl/AbC123xyz',
    'https://www.google.com/maps/place/Salón+Los+Lapachos/@-25.2967,-57.6359,17z/data=!3m1!4b1',
    'https://maps.google.com/?q=-25.28,-57.63',
    'https://waze.com/ul?ll=-25.28,-57.63&navigate=yes',
    'http://maps.google.com/?q=-25.28,-57.63',
  ])('acepta links reales: %s', async (url) => {
    const { dto, errors } = await parseUrl(url);
    expect(errors).toHaveLength(0);
    expect(dto.deliveryUrl).toBe(url);
  });

  it('recorta los espacios de los costados', async () => {
    const { dto, errors } = await parseUrl('  https://maps.app.goo.gl/x1  ');
    expect(errors).toHaveLength(0);
    expect(dto.deliveryUrl).toBe('https://maps.app.goo.gl/x1');
  });

  it.each(['', '   ', null])('vacío o null = sin link (%p)', async (value) => {
    const { dto, errors } = await parseUrl(value);
    expect(errors).toHaveLength(0);
    expect(dto.deliveryUrl).toBeNull();
  });

  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:text/html,<script>alert(1)</script>'],
    ['ftp', 'ftp://maps.google.com/x'],
    ['sin https://', 'maps.app.goo.gl/x'],
    ['sin dominio', 'https://localhost/x'],
    ['texto suelto', 'la casa de Juan'],
    ['más de 2000 caracteres', 'https://x.com/' + 'a'.repeat(1990)],
    ['número', 12345],
    ['objeto', { href: 'https://x.com' }],
  ])('rechaza %s', async (_label, value) => {
    const { errors } = await parseUrl(value);
    expect(errors.map((e) => e.property)).toContain('deliveryUrl');
  });

  it('sin el campo, el alquiler conserva el link que tenía (queda undefined)', async () => {
    const dto = plainToInstance(UpdateRentalDto, { clientName: 'Ana' });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.deliveryUrl).toBeUndefined();
  });
});

describe('color de un renglón del pedido del carrito', () => {
  const parse = async (color: unknown) => {
    const dto = plainToInstance(CheckoutIntentItemDto, {
      productId: 1,
      quantity: 2,
      color,
    });
    return { dto, errors: await validate(dto) };
  };

  it('es opcional (sitios viejos no lo mandan)', async () => {
    const { dto, errors } = await parse(undefined);
    expect(errors).toHaveLength(0);
    expect(dto.color).toBeUndefined();
  });

  it('junta espacios y saltos de línea, y vacío pasa a null', async () => {
    expect((await parse('  Azul \n  marino ')).dto.color).toBe('Azul marino');
    expect((await parse('   ')).dto.color).toBeNull();
  });

  it.each([
    ['41 caracteres', 'x'.repeat(41)],
    ['número', 7],
    ['lista', ['Negro']],
    ['objeto', { $ne: null }],
  ])('rechaza %s', async (_label, value) => {
    const { errors } = await parse(value);
    expect(errors.map((e) => e.property)).toContain('color');
  });
});
