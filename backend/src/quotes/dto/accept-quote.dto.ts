import { IsHash } from 'class-validator';

export class AcceptQuoteDto {
  /** La versión que el cliente tiene en pantalla: si el presupuesto cambió, no se acepta a ciegas. */
  @IsHash('sha256', { message: 'Falta qué versión del presupuesto se acepta.' })
  version: string;
}
