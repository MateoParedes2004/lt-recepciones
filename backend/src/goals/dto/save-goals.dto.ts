import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class MonthGoalDto {
  @IsInt()
  @Min(1, { message: 'El mes va de 1 a 12.' })
  @Max(12, { message: 'El mes va de 1 a 12.' })
  month: number;

  // null = ese mes queda sin meta.
  @ValidateIf((goal: MonthGoalDto) => goal.amount !== null)
  @IsInt({
    message: 'La meta tiene que ser un monto en guaraníes, sin decimales.',
  })
  @Min(1, { message: 'La meta tiene que ser mayor a cero.' })
  // Nueve cifras, igual que el campo del panel (GoalsTab).
  @Max(999_999_999, { message: 'La meta es demasiado grande.' })
  amount: number | null;
}

/** PUT /goals/:year: los meses que cambiaron; los que no vienen quedan como estaban. */
export class SaveGoalsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ArrayUnique((goal: MonthGoalDto) => goal?.month, {
    message: 'Hay un mes repetido.',
  })
  @ValidateNested({ each: true })
  @Type(() => MonthGoalDto)
  goals: MonthGoalDto[];
}
