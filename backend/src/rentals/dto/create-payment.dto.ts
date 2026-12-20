import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PAYMENT_METHODS, type PaymentMethod } from '../payments';

// POST /rentals/:id/payments — un pago del cliente (seña, parte del saldo o todo).
export class CreatePaymentDto {
  @IsInt({ message: 'El monto tiene que ser en guaraníes, sin decimales.' })
  @Min(1, { message: 'El monto del pago tiene que ser mayor que cero.' })
  @Max(1_000_000_000, { message: 'El monto del pago es demasiado grande.' })
  amount!: number;

  @IsIn(PAYMENT_METHODS, {
    message: 'La forma de pago tiene que ser efectivo o transferencia.',
  })
  method!: PaymentMethod;

  // Día del pago, AAAA-MM-DD (fecha de calendario de Paraguay). Sin fecha = hoy.
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha del pago tiene que tener el formato AAAA-MM-DD.',
  })
  paidAt?: string;

  // Detalle libre (ej. "transferencia Itaú, comprobante 1234").
  @IsOptional()
  @IsString()
  @MaxLength(200, {
    message: 'La nota del pago puede tener hasta 200 caracteres.',
  })
  note?: string;
}
