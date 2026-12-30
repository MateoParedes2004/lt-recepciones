import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SaveGoalsDto } from './save-goals.dto';

const isValid = async (goals: unknown) =>
  (await validate(plainToInstance(SaveGoalsDto, { goals }))).length === 0;

describe('metas de un año', () => {
  it.each([
    ['un solo mes', [{ month: 1, amount: 25_000_000 }]],
    ['quitar la meta de un mes', [{ month: 2, amount: null }]],
    [
      'los doce meses',
      Array.from({ length: 12 }, (_, i) => ({ month: i + 1, amount: 1 })),
    ],
  ])('acepta %s', async (_label, goals) => {
    expect(await isValid(goals)).toBe(true);
  });

  it.each([
    ['nada para guardar', []],
    ['sin lista', undefined],
    ['mes 0', [{ month: 0, amount: 1 }]],
    ['mes 13', [{ month: 13, amount: 1 }]],
    ['sin monto', [{ month: 1 }]],
    ['monto cero', [{ month: 1, amount: 0 }]],
    ['monto negativo', [{ month: 1, amount: -5 }]],
    ['monto con decimales', [{ month: 1, amount: 1.5 }]],
    ['monto como texto', [{ month: 1, amount: '25.000.000' }]],
    ['más de nueve cifras', [{ month: 1, amount: 1_000_000_000 }]],
    ['un elemento vacío', [null]],
    [
      'un mes repetido',
      [
        { month: 3, amount: 1 },
        { month: 3, amount: 2 },
      ],
    ],
  ])('rechaza %s', async (_label, goals) => {
    expect(await isValid(goals)).toBe(false);
  });
});
