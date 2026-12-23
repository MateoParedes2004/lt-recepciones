import { Transform } from 'class-transformer';
import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { cleanText } from '../../common/trim';

// PATCH /customers/:id — corregir el nombre o anotar algo del cliente.
// El teléfono no se edita acá: es lo que identifica al cliente y sale de sus
// alquileres (para cambiarlo, se corrige el teléfono del alquiler).
export class UpdateCustomerDto {
  // Opcional, pero si viene no puede ser null (el nombre es obligatorio).
  @ValidateIf((_, value) => value !== undefined)
  @Transform(cleanText)
  @IsString()
  @MinLength(1, { message: 'El nombre del cliente no puede quedar vacío.' })
  @MaxLength(120, { message: 'El nombre puede tener hasta 120 caracteres.' })
  // eslint-disable-next-line no-control-regex
  @Matches(/^[^\x00-\x1F\x7F]*$/, {
    message: 'El nombre tiene caracteres que no se pueden guardar.',
  })
  name?: string;

  // Notas internas (varias líneas). Vacío = sin notas (null).
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.normalize('NFC').replace(/\r\n?/g, '\n').trim() || null
      : value,
  )
  @IsString()
  @MaxLength(1000, {
    message: 'Las notas del cliente pueden tener hasta 1000 caracteres.',
  })
  // eslint-disable-next-line no-control-regex
  @Matches(/^[^\x00-\x08\x0B-\x1F\x7F]*$/, {
    message:
      'Las notas del cliente tienen caracteres que no se pueden guardar.',
  })
  notes?: string | null;
}
