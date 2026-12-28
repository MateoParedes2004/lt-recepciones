import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateProductDto } from './dto/update-product.dto';

// El formulario del panel viaja como texto (lleva la foto).
const parse = async (isUnavailable?: unknown) => {
  const dto = plainToInstance(
    UpdateProductDto,
    isUnavailable === undefined ? {} : { isUnavailable },
  );
  return { value: dto.isUnavailable, errors: await validate(dto) };
};

describe('isUnavailable en el formulario de producto', () => {
  it.each([
    ['true', true],
    ['false', false],
    [true, true],
    [false, false],
  ])('%p se guarda como %p', async (sent, expected) => {
    expect(await parse(sent)).toEqual({ value: expected, errors: [] });
  });

  it('sin mandarlo no se toca el estado', async () => {
    expect(await parse()).toEqual({ value: undefined, errors: [] });
  });

  it('rechaza cualquier otro texto', async () => {
    expect((await parse('no')).errors).toHaveLength(1);
  });
});
