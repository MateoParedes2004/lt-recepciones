import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MonthGoalDto } from './dto/save-goals.dto';

@Injectable()
export class GoalsService {
  constructor(private prisma: PrismaService) {}

  /** Las metas cargadas de un año, de enero a diciembre. Un mes sin meta no viene. */
  async list(year: number) {
    this.assertYear(year);
    const goals = await this.prisma.monthlyGoal.findMany({
      where: { year },
      orderBy: { month: 'asc' },
      select: { month: true, amount: true },
    });
    return { year, goals };
  }

  /** Guarda los meses recibidos (todos o ninguno) y devuelve el año completo. */
  async save(year: number, goals: MonthGoalDto[]) {
    this.assertYear(year);
    await this.prisma.$transaction(
      goals.map(({ month, amount }) =>
        amount === null
          ? this.prisma.monthlyGoal.deleteMany({ where: { year, month } })
          : this.prisma.monthlyGoal.upsert({
              where: { year_month: { year, month } },
              update: { amount },
              create: { year, month, amount },
            }),
      ),
    );
    return this.list(year);
  }

  private assertYear(year: number) {
    if (year < 2000 || year > 2100)
      throw new BadRequestException('El año no es válido.');
  }
}
