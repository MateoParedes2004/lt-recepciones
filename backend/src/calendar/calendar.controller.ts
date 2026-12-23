import {
  Controller,
  Delete,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard, type AuthenticatedUser } from '../auth/jwt-auth.guard';
import { AllowRoles } from '../auth/roles';
import { CalendarService } from './calendar.service';

type AuthedRequest = Request & { user: AuthenticatedUser };

/**
 * Calendario de entregas y retiros para el celular. Cada cuenta (dueño o
 * Vendedor) maneja su propio enlace desde "Mi cuenta".
 */
@Controller('calendar')
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @UseGuards(JwtAuthGuard)
  @AllowRoles('VENDEDOR')
  @Get('link')
  async getLink(@Req() req: AuthedRequest) {
    return { token: await this.calendar.getToken(req.user.sub) };
  }

  @UseGuards(JwtAuthGuard)
  @AllowRoles('VENDEDOR')
  @Post('link')
  async renewLink(@Req() req: AuthedRequest) {
    return { token: await this.calendar.renewToken(req.user.sub) };
  }

  @UseGuards(JwtAuthGuard)
  @AllowRoles('VENDEDOR')
  @Delete('link')
  async removeLink(@Req() req: AuthedRequest) {
    await this.calendar.removeToken(req.user.sub);
    return { token: null };
  }

  /**
   * El calendario en sí. Sin sesión: el calendario del celular no puede
   * iniciar sesión; lo protege la clave secreta del enlace (como los enlaces
   * privados de Google Calendar). No se guarda en ningún caché ni se indexa.
   */
  @Get('feed/:file')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  feed(@Param('file') file: string) {
    const match = /^(.+)\.ics$/.exec(file);
    if (!match) throw new NotFoundException();
    return this.calendar.feed(match[1]);
  }
}
