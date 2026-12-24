import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { cleanLabel } from '../../common/trim';

// Una rotura o faltante de la devolución (ver RentalDamage en schema.prisma).
export class DamageDto {
  @IsInt()
  @Min(1)
  productId!: number;

  @IsInt({
    message: 'La cantidad rota o faltante tiene que ser un número entero.',
  })
  @Min(1, { message: 'La cantidad rota o faltante tiene que ser al menos 1.' })
  @Max(100_000)
  quantity!: number;

  // true = eran unidades de otra empresa (no bajan nuestro stock).
  @IsOptional()
  @IsBoolean()
  external?: boolean;

  // Lo que se le cobra al cliente, en guaraníes. Sin monto o 0 = no se cobra.
  @IsOptional()
  @IsInt({
    message: 'El monto a cobrar tiene que ser en guaraníes, sin decimales.',
  })
  @Min(0, { message: 'El monto a cobrar no puede ser negativo.' })
  @Max(1_000_000_000, { message: 'El monto a cobrar es demasiado grande.' })
  charge?: number;

  // Detalle libre (ej. "se cayeron al descargar"). Emojis y demás se rechazan
  // en el servicio, igual que en la nota de un pago.
  @IsOptional()
  @Transform(cleanLabel)
  @IsString()
  @MaxLength(200, {
    message: 'La nota de la rotura puede tener hasta 200 caracteres.',
  })
  note?: string | null;
}

// POST /rentals/:id/damages — anotar roturas de un alquiler ya devuelto.
export class AddDamagesDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Anotá al menos una rotura o faltante.' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => DamageDto)
  damages!: DamageDto[];
}

// PUT /rentals/:id/return — devolver, con lo que volvió roto o faltante (opcional).
export class ReturnRentalDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => DamageDto)
  damages?: DamageDto[];
}
