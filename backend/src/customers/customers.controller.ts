import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard, type AuthenticatedUser } from '../auth/jwt-auth.guard';
import { AllowRoles } from '../auth/roles';
import { CustomersService } from './customers.service';
import { UpdateCustomerDto } from './dto/update-customer.dto';

// Clientes: los ven y anotan el dueño y el Vendedor (lo que gastó cada uno,
// solo el dueño). Borrar un cliente sin alquileres, solo el dueño.
@UseGuards(JwtAuthGuard)
@AllowRoles('VENDEDOR')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.customers.list(req.user.role === 'ADMIN');
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() data: UpdateCustomerDto,
  ) {
    return this.customers.update(id, data);
  }

  @AllowRoles()
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.customers.remove(id);
  }
}
