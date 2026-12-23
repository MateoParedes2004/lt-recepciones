import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { paidTotal } from '../rentals/payments';
import { customerPhoneKey, isFinishedRental } from './customer-link';
import { UpdateCustomerDto } from './dto/update-customer.dto';

/** Facturas que valen para saber el RUC o la cédula del cliente (no las anuladas ni rechazadas). */
const VALID_INVOICE = { status: { notIn: ['ANULADA', 'RECHAZADA'] } };

@Injectable()
export class CustomersService {
  constructor(private prisma: PrismaService) {}

  /**
   * Los clientes con lo que hace falta para la lista: cuántos alquileres
   * terminados tienen, el primero y el último, y el RUC o la cédula de su
   * factura más reciente. `withMoney` = dueño: el Vendedor no ve lo que gastó
   * cada cliente (no ve ingresos, igual que en Estadísticas).
   * `withoutPhone`: alquileres terminados que no pasaron a Clientes porque
   * no tienen un teléfono reconocible, para que se pueda corregir.
   */
  async list(withMoney: boolean) {
    const customers = await this.prisma.customer.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      include: {
        rentals: {
          orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            clientName: true,
            eventDate: true,
            totalPrice: true,
            invoices: {
              where: VALID_INVOICE,
              orderBy: { id: 'desc' },
              take: 1,
              select: {
                id: true,
                customerType: true,
                customerDocument: true,
                customerName: true,
                customerEmail: true,
              },
            },
          },
        },
      },
    });

    const unmatched = await this.prisma.rental.findMany({
      where: { status: 'DEVUELTO', customerId: null },
      orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        clientName: true,
        clientPhone: true,
        eventDate: true,
        status: true,
        totalPrice: true,
        payments: { select: { amount: true } },
      },
    });
    const withoutPhone = unmatched
      .filter(
        (r) =>
          isFinishedRental(r, paidTotal(r.payments)) &&
          customerPhoneKey(r.clientPhone) === null,
      )
      .map((r) => ({
        id: r.id,
        clientName: r.clientName,
        clientPhone: r.clientPhone,
        eventDate: r.eventDate,
      }));

    return {
      customers: customers.map((c) => {
        // La factura más reciente entre todos sus alquileres (la de id más alto).
        const invoice = c.rentals
          .flatMap((r) => r.invoices)
          .reduce<
            (typeof c.rentals)[number]['invoices'][number] | null
          >((latest, inv) => (!latest || inv.id > latest.id ? inv : latest), null);
        return {
          id: c.id,
          name: c.name,
          phone: c.phone,
          notes: c.notes,
          rentalsCount: c.rentals.length,
          // Las fechas de calendario van como vienen (medianoche UTC), igual que en los alquileres.
          firstEventDate: c.rentals.at(-1)?.eventDate ?? null,
          lastEventDate: c.rentals[0]?.eventDate ?? null,
          document: invoice?.customerDocument
            ? {
                type: invoice.customerType,
                number: invoice.customerDocument,
                name: invoice.customerName,
              }
            : null,
          email: invoice?.customerEmail ?? null,
          // El guaraní no tiene centavos: un total con decimales cuenta por su parte entera (lo que se cobró).
          ...(withMoney
            ? {
                totalSpent: c.rentals.reduce(
                  (sum, r) => sum + Math.floor(Number(r.totalPrice)),
                  0,
                ),
              }
            : {}),
          rentals: c.rentals.map((r) => ({
            id: r.id,
            clientName: r.clientName,
            eventDate: r.eventDate,
            ...(withMoney
              ? { totalPrice: Math.floor(Number(r.totalPrice)) }
              : {}),
          })),
        };
      }),
      withoutPhone,
    };
  }

  async update(id: number, data: UpdateCustomerDto) {
    const result = await this.prisma.customer.updateMany({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
      },
    });
    if (result.count === 0)
      throw new NotFoundException(
        'Ese cliente no existe (puede que lo hayan borrado).',
      );
    return this.prisma.customer.findUniqueOrThrow({
      where: { id },
      select: { id: true, name: true, notes: true },
    });
  }

  /**
   * Borra un cliente que se quedó sin alquileres terminados (por ejemplo, uno
   * que se marcó devuelto por error y se reabrió). Con alquileres no se borra:
   * volvería a aparecer apenas se toque uno de ellos.
   */
  async remove(id: number) {
    const deleted = await this.prisma.customer.deleteMany({
      where: { id, rentals: { none: {} } },
    });
    if (deleted.count === 0) {
      const exists = await this.prisma.customer.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!exists)
        throw new NotFoundException(
          'Ese cliente no existe (puede que ya lo hayan borrado).',
        );
      throw new ConflictException(
        'Este cliente tiene alquileres terminados: no se puede borrar. Si un alquiler no era de esta persona, corregí el teléfono en ese alquiler.',
      );
    }
    return { deleted: true };
  }
}
