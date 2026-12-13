import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateRentalDto } from './create-rental.dto';
import { UpdateRentalDto } from './update-rental.dto';

const parseNotes = async (notes: unknown) => {
  const dto = plainToInstance(UpdateRentalDto, { notes });
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, errors };
};

describe('notes (notas internas del pedido)', () => {
  it('acepta texto con varias líneas y tabulaciones', async () => {
    const text =
      'Entregar antes de las 10:00.\nRetirar el domingo después de las 18:00.\n\tLlamar a Ana (0981 123 456).';
    const { dto, errors } = await parseNotes(text);
    expect(errors).toHaveLength(0);
    expect(dto.notes).toBe(text);
  });

  it('recorta los bordes y pasa los saltos de línea de Windows a "\\n"', async () => {
    const { dto, errors } = await parseNotes('  línea 1\r\nlínea 2\rlínea 3  ');
    expect(errors).toHaveLength(0);
    expect(dto.notes).toBe('línea 1\nlínea 2\nlínea 3');
  });

  it('normaliza a NFC (una "ñ" pegada como n + tilde suelta)', async () => {
    const { dto } = await parseNotes('Piñata en el patio');
    expect(dto.notes).toBe('Piñata en el patio');
  });

  it.each(['', '   ', '\n\n', null])(
    'vacío o null = sin notas (%p)',
    async (value) => {
      const { dto, errors } = await parseNotes(value);
      expect(errors).toHaveLength(0);
      expect(dto.notes).toBeNull();
    },
  );

  it('sin mandarlas, no aparecen (al editar se conservan las guardadas)', async () => {
    const dto = plainToInstance(UpdateRentalDto, { clientName: 'Ana' });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.notes).toBeUndefined();
  });

  it('acepta hasta 1000 caracteres y rechaza 1001', async () => {
    expect((await parseNotes('a'.repeat(1000))).errors).toHaveLength(0);
    const { errors } = await parseNotes('a'.repeat(1001));
    expect(errors.map((e) => e.property)).toEqual(['notes']);
    expect(JSON.stringify(errors[0].constraints)).toContain('1000 caracteres');
  });

  it.each([
    ['carácter nulo', 'hola\u0000chau'],
    ['escape de terminal', 'hola \u001b[31m rojo'],
    ['borrar', 'hola\u007f'],
  ])('rechaza caracteres de control: %s', async (_label, value) => {
    const { errors } = await parseNotes(value);
    expect(errors.map((e) => e.property)).toEqual(['notes']);
  });

  it.each([[123], [{ a: 1 }], [['x']]])(
    'rechaza lo que no es texto (%p)',
    async (value) => {
      const { errors } = await parseNotes(value);
      expect(errors.map((e) => e.property)).toEqual(['notes']);
    },
  );

  it('también se acepta al crear el alquiler', async () => {
    const dto = plainToInstance(CreateRentalDto, {
      clientName: 'Ana',
      eventDate: '2027-01-10',
      returnDate: '2027-01-11',
      items: [{ productId: 1, quantity: 2 }],
      notes: ' Retirar tarde ',
    });
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    expect(errors).toHaveLength(0);
    expect(dto.notes).toBe('Retirar tarde');
  });
});
