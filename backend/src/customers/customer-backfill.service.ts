import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { syncCustomerLink } from './customer-link';

/**
 * Carga de una sola vez: al crear la tabla de clientes, los alquileres que ya
 * estaban terminados (devueltos y pagados completo) pasan a Clientes con la
 * misma regla que se usa de ahora en adelante (syncCustomerLink).
 *
 * Va del alquiler más viejo al más nuevo: el nombre del cliente sale de su
 * primer alquiler terminado. Cada alquiler en su propia transacción, con la
 * fila bloqueada como al pagar o devolver. La marca en AppMeta se pone recién
 * al final: si el backend se corta a mitad de camino, al arrancar de nuevo se
 * repite (es seguro: enlazar dos veces da lo mismo). Si falla, no tira abajo
 * el backend: solo se registra el error y se reintenta en el próximo arranque.
 */
const MARKER = 'customers_backfill_v1';

@Injectable()
export class CustomerBackfill implements OnModuleInit {
  private readonly logger = new Logger('CustomerBackfill');

  constructor(private prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    try {
      const done = await this.prisma.appMeta.findUnique({
        where: { key: MARKER },
      });
      if (done) return;

      const finished = await this.prisma.rental.findMany({
        where: { status: 'DEVUELTO', customerId: null },
        orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });
      let linked = 0;
      for (const { id } of finished) {
        const customerId = await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Rental" WHERE id = ${id} FOR UPDATE`;
          return syncCustomerLink(tx, id);
        });
        if (customerId !== null) linked++;
      }
      await this.prisma.appMeta.createMany({
        data: [{ key: MARKER, value: 'done' }],
        skipDuplicates: true,
      });
      const customers = await this.prisma.customer.count();
      this.logger.log(
        `Clientes cargados: ${linked} alquiler(es) terminado(s) de ${finished.length} devuelto(s); ${customers} cliente(s) en total.`,
      );
    } catch (error) {
      this.logger.error(
        'No se pudieron cargar los clientes de los alquileres viejos (se reintenta en el próximo arranque). Si falta la tabla Customer, corré "npm run db:deploy" (el build de Render lo hace solo).',
        (error as Error).stack,
      );
    }
  }
}
