import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { GoalsService } from './goals.service';
import { SaveGoalsDto } from './dto/save-goals.dto';

// Metas de ingresos por mes: solo el dueño (sin @AllowRoles, ver auth/roles.ts).
@UseGuards(JwtAuthGuard)
@Controller('goals')
export class GoalsController {
  constructor(private readonly goals: GoalsService) {}

  @Get(':year')
  list(@Param('year', ParseIntPipe) year: number) {
    return this.goals.list(year);
  }

  @Put(':year')
  save(@Param('year', ParseIntPipe) year: number, @Body() data: SaveGoalsDto) {
    return this.goals.save(year, data.goals);
  }
}
