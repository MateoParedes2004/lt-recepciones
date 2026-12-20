import { OmitType, PartialType } from '@nestjs/mapped-types';
import { CreateRentalDto } from './create-rental.dto';

// Todos los campos opcionales: solo se cambia lo que se envía. Un presupuesto
// pasa a alquiler con PATCH :id/confirm, no editándolo. Los pagos no se tocan
// editando: tienen su propio endpoint (POST/DELETE /rentals/:id/payments).
export class UpdateRentalDto extends PartialType(
  OmitType(CreateRentalDto, [
    'asQuote',
    'paymentAmount',
    'paymentMethod',
  ] as const),
) {}
