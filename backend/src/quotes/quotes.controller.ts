import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AllowRoles } from '../auth/roles';
import { AcceptQuoteDto } from './dto/accept-quote.dto';
import { QuotesService } from './quotes.service';

/** Link para que el cliente vea y acepte su presupuesto (página /presupuesto del sitio). */
@Controller('quotes')
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}

  /** El panel pide el link de un presupuesto para mandárselo al cliente. */
  @UseGuards(JwtAuthGuard)
  @AllowRoles('VENDEDOR')
  @Post('link/:rentalId')
  async link(@Param('rentalId', ParseIntPipe) rentalId: number) {
    return { token: await this.quotes.linkToken(rentalId) };
  }

  /**
   * Sin sesión: el cliente no tiene cuenta; lo protege la clave secreta del
   * link, como el calendario. No se guarda en ningún caché ni se indexa.
   */
  @Get(':token')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  find(@Param('token') token: string) {
    return this.quotes.find(token);
  }

  /** Solo con POST: la vista previa que arma WhatsApp al pegar el link nunca acepta nada. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':token/accept')
  @HttpCode(200)
  accept(@Param('token') token: string, @Body() data: AcceptQuoteDto) {
    return this.quotes.accept(token, data.version);
  }
}
