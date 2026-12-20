import { PickType } from '@nestjs/mapped-types';
import { CreateRentalDto } from './create-rental.dto';

// PATCH /rentals/:id/confirm. El cuerpo es opcional: con paymentAmount (y su
// forma de pago) registra el pago que hizo el cliente para confirmar.
// depositAmount solo está para rechazarlo con un aviso claro (panel viejo).
export class ConfirmRentalDto extends PickType(CreateRentalDto, [
  'depositAmount',
  'paymentAmount',
  'paymentMethod',
] as const) {}
