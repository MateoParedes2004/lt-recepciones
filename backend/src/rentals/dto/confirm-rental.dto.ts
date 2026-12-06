import { PickType } from '@nestjs/mapped-types';
import { CreateRentalDto } from './create-rental.dto';

// PATCH /rentals/:id/confirm. El cuerpo es opcional: sin depositAmount el
// presupuesto se confirma conservando la seña que ya tuviera.
export class ConfirmRentalDto extends PickType(CreateRentalDto, [
  'depositAmount',
] as const) {}
