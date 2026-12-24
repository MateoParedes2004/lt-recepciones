import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { nextNumber } from './numbering';

/**
 * Al arrancar, numera los alquileres y presupuestos que no tengan número, del
 * más viejo al más nuevo:
 * - la primera vez, todo lo que ya estaba cargado (la migración solo crea las
 *   columnas). Los confirmados (vigentes, devueltos y anulados) reciben Alquiler
 *   Nº; los presupuestos pendientes, Presupuesto Nº (de los ya confirmados no
 *   queda registro de que fueron presupuesto);
 * - después, lo que haya cargado la versión anterior del backend durante un
 *   deploy (sigue atendiendo un rato con la base ya migrada).
 * Normalmente no encuentra nada. Cada uno en su transacción, con la fila
 * bloqueada como al confirmar. Si falla, no tira abajo el backend: se registra
 * y se reintenta en el próximo arranque.
 */
@Injectable()
export class RentalNumbersBackfill implements OnModuleInit {
  private readonly logger = new Logger('RentalNumbersBackfill');

  constructor(private prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    try {
      const missing = await this.prisma.rental.findMany({
        where: {
          OR: [
            { status: { not: 'PRESUPUESTO' }, rentalNumber: null },
            { status: 'PRESUPUESTO', quoteNumber: null },
          ],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });
      let numbered = 0;
      for (const { id } of missing) {
        const done = await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Rental" WHERE id = ${id} FOR UPDATE`;
          // Se vuelve a leer: mientras tanto pudo confirmarse, numerarse o descartarse.
          const rental = await tx.rental.findUnique({
            where: { id },
            select: { status: true, rentalNumber: true, quoteNumber: true },
          });
          if (!rental) return false;
          if (rental.status !== 'PRESUPUESTO' && rental.rentalNumber === null) {
            const rentalNumber = await nextNumber(tx, 'rental');
            await tx.rental.update({ where: { id }, data: { rentalNumber } });
            return true;
          }
          if (rental.status === 'PRESUPUESTO' && rental.quoteNumber === null) {
            const quoteNumber = await nextNumber(tx, 'quote');
            await tx.rental.update({ where: { id }, data: { quoteNumber } });
            return true;
          }
          return false;
        });
        if (done) numbered++;
      }
      if (numbered > 0) {
        this.logger.log(
          `Numerados ${numbered} alquiler(es) y presupuesto(s) que no tenían número.`,
        );
      }
    } catch (error) {
      this.logger.error(
        'No se pudieron numerar los alquileres sin número (se reintenta en el próximo arranque). Si faltan las columnas, corré "npm run db:deploy" (el build de Render lo hace solo).',
        (error as Error).stack,
      );
    }
  }
}
