import { Controller, Get, Post, Body, Param, Put, Patch, Delete, Query, UseGuards, ParseIntPipe, Req } from '@nestjs/common';
import { RentalsService } from './rentals.service';
import type { Request } from 'express';
import { JwtAuthGuard, type AuthenticatedUser } from '../auth/jwt-auth.guard';
import { AllowRoles } from '../auth/roles';
import { CreateRentalDto } from './dto/create-rental.dto';
import { UpdateRentalDto } from './dto/update-rental.dto';
import { ConfirmRentalDto } from './dto/confirm-rental.dto';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { AddDamagesDto, ReturnRentalDto } from './dto/damage.dto';
import { RentalAvailabilityQueryDto } from './dto/availability-query.dto';
import { ProductHoldersQueryDto } from './dto/product-holders-query.dto';

// Todo el módulo de alquileres es de uso exclusivo del panel (el checkout
// público no pasa por el backend, redirige a WhatsApp). Presupuestos,
// alquileres, devolver y anular: también el Vendedor.
@UseGuards(JwtAuthGuard)
@AllowRoles('VENDEDOR')
@Controller('rentals')
export class RentalsController {
  constructor(private readonly rentalsService: RentalsService) {}

  @Post()
  create(
    @Body() data: CreateRentalDto,
    @Req() req: Request & { user: AuthenticatedUser },
  ) {
    return this.rentalsService.create(data, req.user.sub);
  }

  @Get()
  findAll(
    @Query('page', new ParseIntPipe({ optional: true })) page?: number,
    @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
  ) {
    return this.rentalsService.findAll(page, limit);
  }

  // Unidades libres por producto en un rango de fechas. Con excludeRentalId
  // no cuenta ese alquiler (para editarlo sin chocar consigo mismo).
  @Get('availability')
  availability(@Query() query: RentalAvailabilityQueryDto) {
    return this.rentalsService.availabilityForRange(query.from, query.to, query.excludeRentalId);
  }

  // Detalle de quién tiene reservadas las unidades de un producto en un
  // rango: lo pide el panel cuando hay un conflicto de stock, para mostrar
  // de qué alquileres exactos viene la falta en vez de solo un número.
  @Get('availability/holders')
  availabilityHolders(@Query() query: ProductHoldersQueryDto) {
    return this.rentalsService.productHolders(query.productId, query.from, query.to, query.excludeRentalId);
  }

  @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() data: UpdateRentalDto) {
    return this.rentalsService.update(id, data);
  }

  // Devolver, con lo que volvió roto o faltante (opcional).
  @Put(':id/return')
  markAsReturned(
    @Param('id', ParseIntPipe) id: number,
    @Body() data: ReturnRentalDto,
    @Req() req: Request & { user: AuthenticatedUser },
  ) {
    return this.rentalsService.markAsReturned(
      id,
      data?.damages ?? [],
      req.user.sub,
    );
  }

  @Patch(':id/cancel')
  cancel(@Param('id', ParseIntPipe) id: number) {
    return this.rentalsService.cancel(id);
  }

  @Patch(':id/reopen')
  reopen(@Param('id', ParseIntPipe) id: number) {
    return this.rentalsService.reopen(id);
  }

  // El cliente aceptó el presupuesto: pasa a alquiler y reserva el stock
  // (opcionalmente registrando la seña que pagó para confirmar).
  @Patch(':id/confirm')
  confirm(
    @Param('id', ParseIntPipe) id: number,
    @Body() data: ConfirmRentalDto,
    @Req() req: Request & { user: AuthenticatedUser },
  ) {
    return this.rentalsService.confirm(id, data ?? {}, req.user.sub);
  }

  // Pagos del cliente (seña, saldo…). Registrar: dueño y Vendedor.
  @Post(':id/payments')
  addPayment(
    @Param('id', ParseIntPipe) id: number,
    @Body() data: CreatePaymentDto,
    @Req() req: Request & { user: AuthenticatedUser },
  ) {
    return this.rentalsService.addPayment(id, data, req.user.sub);
  }

  // Borrar un pago cargado por error: solo el dueño, para que ningún cobro
  // desaparezca sin que lo sepa.
  @AllowRoles()
  @Delete(':id/payments/:paymentId')
  deletePayment(
    @Param('id', ParseIntPipe) id: number,
    @Param('paymentId', ParseIntPipe) paymentId: number,
  ) {
    return this.rentalsService.deletePayment(id, paymentId);
  }

  // Roturas y faltantes de un alquiler devuelto. Anotar: dueño y Vendedor.
  @Post(':id/damages')
  addDamages(
    @Param('id', ParseIntPipe) id: number,
    @Body() data: AddDamagesDto,
    @Req() req: Request & { user: AuthenticatedUser },
  ) {
    return this.rentalsService.addDamages(id, data.damages, req.user.sub);
  }

  // Borrar una rotura cargada por error (devuelve el stock y saca el cobro): solo el dueño, como los pagos.
  @AllowRoles()
  @Delete(':id/damages/:damageId')
  deleteDamage(
    @Param('id', ParseIntPipe) id: number,
    @Param('damageId', ParseIntPipe) damageId: number,
  ) {
    return this.rentalsService.deleteDamage(id, damageId);
  }

  // Solo borra presupuestos; un alquiler confirmado se anula (queda en el historial).
  @Delete(':id')
  deleteQuote(@Param('id', ParseIntPipe) id: number) {
    return this.rentalsService.deleteQuote(id);
  }
}
