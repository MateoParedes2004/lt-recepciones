import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AvailabilityService } from '../availability/availability.service';
import {
  formatDayIndex,
  paraguayTodayIndex,
  toDayIndex,
} from '../common/timezone';
import { CreateRentalDto, RentalItemDto } from './dto/create-rental.dto';
import { UpdateRentalDto } from './dto/update-rental.dto';
import { acceptsColor } from '../common/categories';
import { findUnprintable } from '../common/printable';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { syncCustomerLink } from '../customers/customer-link';
import { changedSinceAccepted } from '../quotes/quote-version';
import { nextNumber } from './numbering';
import { DamageDto } from './dto/damage.dto';
import { assertDamagesFit, chargesOf, ownUnitsByProduct } from './damages';
import {
  assertPaymentFits,
  assertTotalCoversPaid,
  formatGs,
  paidTotal,
  parsePaidAt,
  type PaymentMethod,
} from './payments';

/** Aviso para un panel abierto desde antes del registro de pagos (manda la seña vieja). */
const OLD_PANEL_DEPOSIT =
  'La seña ahora se registra como un pago (en la lista de Alquileres: "Registrar pago" o "Ver pagos"). Recargá la página para usar la versión nueva del panel.';

export type RentalPhase = 'PRESUPUESTO' | 'RESERVADO' | 'EN_USO' | 'ATRASADO' | 'DEVUELTO' | 'CANCELADO';

const RENTAL_INCLUDE = {
  // La categoría del producto sirve para saber si lleva color (manteles y servilletas).
  items: { include: { product: { include: { category: true } } } },
  city: true,
  // Resumen de sus facturas, para que el panel muestre "Factura 001-001-…" o el botón "Realizar factura".
  invoices: {
    select: { id: true, establishment: true, expeditionPoint: true, number: true, status: true, environment: true },
    orderBy: { id: 'desc' },
  },
  // Quién cargó el presupuesto o alquiler (solo el nombre).
  createdBy: { select: { name: true } },
  // Pagos del cliente, del más viejo al más nuevo, con quién los registró.
  payments: {
    orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
    include: { createdBy: { select: { name: true } } },
  },
  // Lo que volvió roto o faltó, con el producto y quién lo anotó.
  damages: {
    orderBy: { id: 'asc' },
    include: {
      product: { select: { name: true } },
      createdBy: { select: { name: true } },
    },
  },
} satisfies Prisma.RentalInclude;

type RentalItemInput = { productId: number; quantity: number; externalQuantity?: number | null };
const WINDOW_KEYS = ['deliveryWindowFrom', 'deliveryWindowTo', 'pickupWindowFrom', 'pickupWindowTo'] as const;
type WindowKey = (typeof WINDOW_KEYS)[number];
type DeliveryInput = Pick<CreateRentalDto, 'deliveryLat' | 'deliveryLng' | 'deliveryAddress' | 'deliveryUrl' | 'deliveryKm' | 'notes' | WindowKey>;
type DeliveryFields = {
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  deliveryAddress?: string | null;
  deliveryUrl?: string | null;
  deliveryKm?: number | null;
  notes?: string | null;
} & Partial<Record<WindowKey, string | null>>;

/**
 * En qué etapa está un alquiler. No se guarda: se deduce del estado y de las
 * fechas, así nunca queda desactualizado.
 *  - RESERVADO: ACTIVO y todavía no llegó el día del evento.
 *  - EN_USO: ACTIVO y hoy está entre el evento y la devolución.
 *  - ATRASADO: ACTIVO y ya pasó la fecha de devolución (la mercadería no volvió).
 */
export function derivePhase(
  rental: { status: string; eventDate: Date; returnDate: Date },
  today: number = paraguayTodayIndex(),
): { phase: RentalPhase; daysOverdue: number } {
  if (rental.status === 'PRESUPUESTO') return { phase: 'PRESUPUESTO', daysOverdue: 0 };
  if (rental.status === 'CANCELADO') return { phase: 'CANCELADO', daysOverdue: 0 };
  if (rental.status === 'DEVUELTO') return { phase: 'DEVUELTO', daysOverdue: 0 };

  const eventDay = toDayIndex(rental.eventDate);
  const returnDay = toDayIndex(rental.returnDate);
  if (today > returnDay) return { phase: 'ATRASADO', daysOverdue: today - returnDay };
  if (today < eventDay) return { phase: 'RESERVADO', daysOverdue: 0 };
  return { phase: 'EN_USO', daysOverdue: 0 };
}

@Injectable()
export class RentalsService {
  constructor(
    private prisma: PrismaService,
    private availability: AvailabilityService,
  ) {}

  // ---------------------------------------------------------------- helpers

  private parseDates(eventRaw: string | Date, returnRaw: string | Date) {
    const eventDate = new Date(eventRaw);
    const returnDate = new Date(returnRaw);
    if (returnDate < eventDate) {
      throw new BadRequestException('La fecha de devolución no puede ser anterior a la fecha del evento.');
    }
    return { eventDate, returnDate };
  }

  /**
   * Valida que la ciudad exista y devuelve su costo de envío ACTUAL (0 si no
   * se especificó ciudad). Ese valor queda "congelado" en Rental.shippingPrice
   * al crear o al volver a elegir ciudad — ver el comentario en el schema.
   */
  private async resolveShippingPrice(cityId: number | null | undefined): Promise<number> {
    if (cityId == null) return 0;
    const city = await this.prisma.city.findUnique({ where: { id: cityId }, select: { price: true } });
    if (!city) throw new BadRequestException('La ciudad de entrega seleccionada no existe.');
    return city.price;
  }

  /**
   * Lugar exacto de entrega, listo para guardar. undefined = no se tocó (al
   * editar se conserva el que tenía). Latitud y longitud van siempre juntas,
   * y los km solo existen si hay ubicación: sin punto no hay de dónde medirlos.
   */
  private deliveryFields(data: DeliveryInput): DeliveryFields {
    const fields: DeliveryFields = {};
    if (data.deliveryLat !== undefined || data.deliveryLng !== undefined) {
      const lat = data.deliveryLat ?? null;
      const lng = data.deliveryLng ?? null;
      if ((lat === null) !== (lng === null)) {
        throw new BadRequestException('La ubicación de entrega necesita latitud y longitud juntas.');
      }
      fields.deliveryLat = lat;
      fields.deliveryLng = lng;
      fields.deliveryKm = lat !== null ? (data.deliveryKm ?? null) : null;
    } else if (data.deliveryKm != null) {
      throw new BadRequestException('Los km de entrega se mandan junto con la ubicación (deliveryLat y deliveryLng).');
    }
    if (data.deliveryAddress !== undefined) fields.deliveryAddress = data.deliveryAddress?.trim() || null;
    if (data.deliveryUrl !== undefined)
      fields.deliveryUrl = data.deliveryUrl?.trim() || null;
    for (const key of WINDOW_KEYS) if (data[key] !== undefined) fields[key] = data[key] ?? null;
    // Las notas del pedido viajan con los datos de entrega: al editar, sin mandarlas se conservan.
    if (data.notes !== undefined) fields.notes = data.notes?.trim() || null;
    return fields;
  }

  /**
   * El horario "desde" no puede ser posterior al "hasta" (entrega ni retiro).
   * Al editar se combina con lo que ya tenía guardado el alquiler: se puede
   * mandar solo uno de los dos extremos.
   */
  private assertWindows(data: DeliveryInput, current?: Partial<Record<WindowKey, string | null>>): void {
    const value = (key: WindowKey) => (data[key] !== undefined ? data[key] : (current?.[key] ?? null));
    for (const [from, to, label] of [
      ['deliveryWindowFrom', 'deliveryWindowTo', 'entrega'],
      ['pickupWindowFrom', 'pickupWindowTo', 'retiro'],
    ] as const) {
      const a = value(from);
      const b = value(to);
      // "HH:MM" con ceros a la izquierda se ordena igual como texto que como hora.
      if (a && b && a > b) {
        throw new BadRequestException(`El horario de ${label}: "desde" (${a}) no puede ser posterior a "hasta" (${b}).`);
      }
    }
  }

  /**
   * Suma por producto las unidades NUESTRAS (el mismo producto en dos líneas se
   * valida como uno solo). Las que se traen de otra empresa no ocupan nuestro
   * inventario, así que no cuentan para el stock.
   */
  private aggregate(items: RentalItemInput[]): Map<number, number> {
    const byProduct = new Map<number, number>();
    for (const item of items) {
      const own = Math.max(0, item.quantity - (item.externalQuantity ?? 0));
      byProduct.set(item.productId, (byProduct.get(item.productId) ?? 0) + own);
    }
    return byProduct;
  }

  /**
   * Reglas de las unidades que se traen de otra empresa. Se rechazan las
   * combinaciones incoherentes en vez de descartarlas en silencio: un dato
   * de proveedor sin unidades, o unidades sin saber de quién son, dejaría las
   * estadísticas de gastos con números que no cierran.
   */
  private assertExternal(items: RentalItemDto[]): void {
    for (const item of items) {
      const external = item.externalQuantity ?? 0;
      const hasData = !!item.externalSupplier || !!item.externalPhone || !!item.externalNote || item.externalCost != null;
      if (external > item.quantity) {
        throw new BadRequestException(
          `No se pueden traer ${external} unidades de otra empresa si el pedido es de ${item.quantity}.`,
        );
      }
      if (external === 0 && hasData) {
        throw new BadRequestException(
          'Hay datos de otra empresa (nombre, teléfono, costo o nota) pero 0 unidades traídas: indicá cuántas unidades son o quitá esos datos.',
        );
      }
      if (external > 0 && !item.externalSupplier) {
        throw new BadRequestException(
          'Indicá la empresa o el dueño a quien le alquilás las unidades que traés de afuera.',
        );
      }
      if (external > 0) {
        const bad = findUnprintable(`${item.externalSupplier} ${item.externalPhone ?? ''} ${item.externalNote ?? ''}`);
        if (bad.length > 0) {
          throw new BadRequestException(
            `Los datos de la otra empresa tienen caracteres que no se pueden guardar (${bad.join(' ')}). Usá solo letras, números y signos comunes.`,
          );
        }
      }
    }
  }

  /** Los campos de "unidades de otra empresa" de un renglón, listos para guardar (todo vacío si no trae ninguna). */
  private externalFields(item: RentalItemDto) {
    const external = item.externalQuantity ?? 0;
    return external > 0
      ? {
          externalQuantity: external,
          externalSupplier: item.externalSupplier ?? null,
          externalPhone: item.externalPhone ?? null,
          externalCost: item.externalCost ?? null,
          externalNote: item.externalNote ?? null,
        }
      : { externalQuantity: 0, externalSupplier: null, externalPhone: null, externalCost: null, externalNote: null };
  }

  /** Lo que devuelve la API: el alquiler con su etapa, cuánto pagó el cliente y si el presupuesto cambió después de que lo aceptó. */
  private withPhase(
    rental: Prisma.RentalGetPayload<{ include: typeof RENTAL_INCLUDE }>,
    today?: number,
  ) {
    return {
      ...rental,
      ...derivePhase(rental, today),
      paidAmount: paidTotal(rental.payments),
      quoteChangedSinceAccepted: changedSinceAccepted(rental),
    };
  }

  /**
   * Bloquea la fila del alquiler hasta que termine la transacción: dos pagos
   * (o un pago y un cambio de total) que llegan juntos se hacen uno después
   * del otro, así la suma nunca pasa el total.
   */
  private async lockRental(
    tx: Prisma.TransactionClient,
    id: number,
  ): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "Rental" WHERE id = ${id} FOR UPDATE`;
  }

  /** Lo que ya pagó el cliente por ese alquiler. */
  private async paidSoFar(
    tx: Prisma.TransactionClient,
    rentalId: number,
  ): Promise<number> {
    const result = await tx.payment.aggregate({
      where: { rentalId },
      _sum: { amount: true },
    });
    return result._sum.amount ?? 0;
  }

  /**
   * El pago que acompaña al crear o confirmar (la seña). Devuelve qué guardar
   * o null si no hay pago. paymentAmount va siempre con su forma de pago.
   */
  private initialPayment(data: {
    paymentAmount?: number;
    paymentMethod?: PaymentMethod;
  }) {
    if (data.paymentAmount === undefined) {
      if (data.paymentMethod !== undefined) {
        throw new BadRequestException(
          'Se indicó la forma de pago pero no el monto de la seña.',
        );
      }
      return null;
    }
    if (data.paymentMethod === undefined) {
      throw new BadRequestException(
        'Elegí cómo pagó la seña: efectivo o transferencia.',
      );
    }
    return { amount: data.paymentAmount, method: data.paymentMethod };
  }

  private async findOneOrFail(id: number) {
    const rental = await this.prisma.rental.findUnique({ where: { id }, include: RENTAL_INCLUDE });
    if (!rental) throw new NotFoundException(`El alquiler con ID ${id} no existe.`);
    return rental;
  }

  /**
   * El color del renglón solo existe para manteles y servilletas y tiene
   * que poder imprimirse en el PDF del presupuesto. Se rechaza (en vez de
   * descartarlo en silencio) para que un cliente de la API o un formulario
   * desactualizado se entere de que el color no se guardó.
   */
  private assertColors(
    items: RentalItemDto[],
    byId: Map<number, { name: string; category?: { name: string } | null }>,
  ) {
    for (const item of items) {
      if (item.color == null) continue;
      const product = byId.get(item.productId);
      if (!acceptsColor(product?.category?.name, product?.name)) {
        throw new BadRequestException(
          `El color solo se puede indicar en manteles y servilletas: "${product?.name ?? item.productId}" no lo es.`,
        );
      }
      const bad = findUnprintable(item.color);
      if (bad.length > 0) {
        throw new BadRequestException(
          `El color tiene caracteres que no se pueden imprimir en el PDF (${bad.join(' ')}). Usá solo letras, números y signos comunes.`,
        );
      }
    }
  }

  // ----------------------------------------------------------------- crear

  /** `createdById`: quién lo carga (el usuario de la sesión), para mostrar "Cargado por". */
  async create(data: CreateRentalDto, createdById?: number) {
    const { eventDate, returnDate } = this.parseDates(data.eventDate, data.returnDate);
    // Un pedido por WhatsApp también puede pasar a presupuesto (el cliente
    // todavía no confirmó): el pedido queda atendido y enlazado, y las
    // estadísticas lo cuentan como venta cerrada recién cuando ese alquiler
    // se confirma (ver AnalyticsService: se mira el estado del alquiler).
    const isQuote = data.asQuote === true;
    // El admin puede cargar el costo de envío real de la cotización; si no, se
    // usa el de la ciudad elegida.
    const shippingPrice = data.shippingPrice ?? (await this.resolveShippingPrice(data.cityId));
    const delivery = this.deliveryFields(data);
    this.assertWindows(data);
    this.assertExternal(data.items);
    // La seña es el primer pago. Un panel viejo (abierto desde antes del
    // registro de pagos) todavía la manda como depositAmount: se guarda igual,
    // como pago sin forma de pago, para no perderla.
    if (data.depositAmount != null && data.paymentAmount !== undefined) {
      throw new BadRequestException(
        'Mandá la seña solo como paymentAmount (depositAmount ya no se usa).',
      );
    }
    const firstPayment =
      this.initialPayment(data) ??
      (data.depositAmount
        ? { amount: data.depositAmount, method: null }
        : null);
    const wanted = this.aggregate(data.items);
    const productIds = [...wanted.keys()];

    const rental = await this.prisma.$transaction(
      async (tx) => {
        // Si viene de confirmar un pedido por WhatsApp, lo reclama DE ENTRADA
        // (antes de crear nada): si alguien más ya lo confirmó o descartó
        // mientras tanto (dos pestañas abiertas sobre el mismo pedido, por
        // ejemplo), esto corta acá con un error claro. Hacerlo al final —como
        // estaba antes— no evita nada: el alquiler ya se habría creado igual,
        // duplicando la reserva de stock en silencio la segunda vez.
        if (data.checkoutIntentId !== undefined) {
          const claimed = await tx.checkoutIntent.updateMany({
            where: { id: data.checkoutIntentId, status: 'PENDIENTE' },
            data: { status: 'CONFIRMADO' },
          });
          if (claimed.count === 0) {
            throw new ConflictException('Este pedido ya fue confirmado o descartado (quizás desde otra pestaña). Actualizá la página.');
          }
        }

        // Bloqueamos los productos ANTES de mirar la disponibilidad: si otro
        // alquiler sobre los mismos productos se está creando ahora mismo, este
        // espera y ve su resultado. Así nunca se venden dos veces las mismas unidades.
        // Un presupuesto no reserva nada: el stock se revisa recién al confirmarlo.
        if (!isQuote) await this.availability.lockProducts(tx, productIds);

        const products = await tx.product.findMany({ where: { id: { in: productIds } }, include: { category: true } });
        const byId = new Map(products.map((p) => [p.id, p]));
        for (const productId of productIds) {
          const product = byId.get(productId);
          // Un producto dado de baja ya no se ofrece: tampoco debe poder alquilarse llamando a la API.
          if (!product || product.isArchived) {
            throw new BadRequestException(`Producto no encontrado o dado de baja (ID ${productId}).`);
          }
        }
        this.assertColors(data.items, byId);

        if (!isQuote) await this.availability.assertCanFit(tx, wanted, products, eventDate, returnDate);

        // El admin puede cargar el precio unitario real de cada ítem; si no,
        // se usa el precio vigente del producto en el catálogo.
        const priceFor = (item: RentalItemDto) => item.unitPrice ?? Number(byId.get(item.productId)!.pricePerDay);
        const itemsSubtotal = data.items.reduce((sum, item) => sum + priceFor(item) * item.quantity, 0);
        if (firstPayment)
          assertPaymentFits(
            itemsSubtotal + shippingPrice,
            0,
            firstPayment.amount,
          );

        // Último bloqueo antes de escribir (ver nextNumber).
        const number = await nextNumber(tx, isQuote ? 'quote' : 'rental');
        const created = await tx.rental.create({
          data: {
            clientName: data.clientName,
            ...(isQuote ? { quoteNumber: number } : { rentalNumber: number }),
            createdById: createdById ?? null,
            clientPhone: data.clientPhone || '',
            status: isQuote ? 'PRESUPUESTO' : 'ACTIVO',
            eventDate,
            returnDate,
            totalPrice: itemsSubtotal + shippingPrice,
            shippingPrice,
            cityId: data.cityId ?? null,
            ...delivery,
            items: {
              create: data.items.map((item) => ({
                quantity: item.quantity,
                productId: item.productId,
                unitPrice: priceFor(item),
                color: item.color ?? null,
                ...this.externalFields(item),
              })),
            },
            ...(firstPayment
              ? {
                  payments: {
                    create: {
                      amount: firstPayment.amount,
                      method: firstPayment.method,
                      paidAt: parsePaidAt(undefined, paraguayTodayIndex()),
                      createdById: createdById ?? null,
                    },
                  },
                }
              : {}),
          },
          include: RENTAL_INCLUDE,
        });

        // Ya reclamado arriba: ahora sí lo enlaza con el alquiler recién creado.
        if (data.checkoutIntentId !== undefined) {
          await tx.checkoutIntent.update({
            where: { id: data.checkoutIntentId },
            data: { rentalId: created.id },
          });
        }

        return created;
      },
      { timeout: 15000 },
    );

    return this.withPhase(rental);
  }

  // page/limit son opcionales: si no se pasan, se devuelve el historial completo
  // (así lo consume hoy el dashboard admin para sus totales). Si se pasan, se
  // pagina — para cuando el panel incorpore una vista paginada del historial.
  async findAll(page?: number, limit?: number) {
    const pagination: { skip?: number; take?: number } = limit
      ? { skip: ((page ?? 1) - 1) * Math.min(limit, 100), take: Math.min(limit, 100) }
      : {};

    const rentals = await this.prisma.rental.findMany({
      include: RENTAL_INCLUDE,
      orderBy: { createdAt: 'desc' },
      ...pagination,
    });
    const today = paraguayTodayIndex();
    return rentals.map((r) => this.withPhase(r, today));
  }

  /** Unidades libres por producto en un rango, opcionalmente sin contar un alquiler (el que se está editando). */
  async availabilityForRange(fromRaw: string, toRaw: string, excludeRentalId?: number) {
    const { from, to } = this.availability.parseRange(fromRaw, toRaw);
    return { products: await this.availability.availabilityForRange(from, to, excludeRentalId) };
  }

  /** Quién tiene reservadas las unidades de un producto en un rango: para explicar un conflicto de stock, no solo el número. */
  async productHolders(productId: number, fromRaw: string, toRaw: string, excludeRentalId?: number) {
    const { from, to } = this.availability.parseRange(fromRaw, toRaw);
    const today = paraguayTodayIndex();
    const holders = await this.availability.productHolders(this.prisma, productId, from, to, excludeRentalId);
    return holders.map((h) => ({ ...h, ...derivePhase({ status: 'ACTIVO', eventDate: h.eventDate, returnDate: h.returnDate }, today) }));
  }

  // ---------------------------------------------------------------- editar

  async update(id: number, data: UpdateRentalDto) {
    if (data.depositAmount !== undefined)
      throw new BadRequestException(OLD_PANEL_DEPOSIT);
    const touchesSchedule = data.eventDate !== undefined || data.returnDate !== undefined || data.items !== undefined;
    const touchesCity = data.cityId !== undefined;
    // El admin puede cargar el envío real a mano (shippingPrice): tiene
    // prioridad sobre el precio de la ciudad. Si no lo manda pero sí cambió
    // la ciudad, se usa el precio de la ciudad nueva como punto de partida
    // (el panel ya lo precarga así; esto es por si alguna llamada a la API
    // cambia la ciudad sin mandar el envío). undefined = no se tocó nada
    // relacionado al envío: se conserva el que ya tenía.
    const newShippingPrice =
      data.shippingPrice !== undefined ? data.shippingPrice : touchesCity ? await this.resolveShippingPrice(data.cityId) : undefined;
    // Como el teléfono, la ubicación de entrega se puede corregir siempre
    // (también en un alquiler devuelto o anulado): no toca stock ni fechas.
    const delivery = this.deliveryFields(data);

    const updated = await this.prisma.$transaction(
      async (tx) => {
        // Bloqueado: un pago que llegue mientras tanto espera a que termine este cambio de total.
        await this.lockRental(tx, id);
        const current = await tx.rental.findUnique({ where: { id }, include: { items: true } });
        if (!current) throw new NotFoundException(`El alquiler con ID ${id} no existe.`);
        this.assertWindows(data, current);

        // Los datos de contacto se pueden corregir siempre; fechas y productos
        // solo mientras el alquiler está vigente (uno devuelto o anulado ya no
        // ocupa unidades: para cambiarlo hay que reabrirlo, y ahí se revisa el stock).
        const isQuote = current.status === 'PRESUPUESTO';
        if (touchesSchedule && current.status !== 'ACTIVO' && !isQuote) {
          throw new ConflictException(
            `Este alquiler está ${current.status === 'DEVUELTO' ? 'devuelto' : 'anulado'}: reabrilo para cambiar las fechas o los productos.`,
          );
        }

        const eventDate = data.eventDate !== undefined ? new Date(data.eventDate) : current.eventDate;
        const returnDate = data.returnDate !== undefined ? new Date(data.returnDate) : current.returnDate;
        this.parseDates(eventDate, returnDate);

        const touchesShipping = touchesCity || data.shippingPrice !== undefined;
        const update: Prisma.RentalUpdateInput = { ...delivery };
        if (data.clientName !== undefined) update.clientName = data.clientName;
        if (data.clientPhone !== undefined) update.clientPhone = data.clientPhone || '';
        if (touchesCity) update.city = data.cityId === null ? { disconnect: true } : { connect: { id: data.cityId } };
        const shippingPrice = newShippingPrice ?? current.shippingPrice;
        if (touchesShipping) update.shippingPrice = shippingPrice;

        if (touchesSchedule) {
          if (data.items) this.assertExternal(data.items);
          const currentLines: RentalItemInput[] = current.items.map((i) => ({ productId: i.productId, quantity: i.quantity, externalQuantity: i.externalQuantity }));
          const newLines = data.items ?? currentLines;
          const wanted = this.aggregate(newLines);
          const currentWanted = this.aggregate(currentLines);
          const productIds = [...wanted.keys()];

          const sameDates =
            toDayIndex(eventDate) === toDayIndex(current.eventDate) && toDayIndex(returnDate) === toDayIndex(current.returnDate);
          const sameQuantities =
            wanted.size === currentWanted.size && [...wanted].every(([productId, qty]) => currentWanted.get(productId) === qty);

          if (!isQuote) await this.availability.lockProducts(tx, productIds);
          const products = await tx.product.findMany({ where: { id: { in: productIds } }, include: { category: true } });
          const byId = new Map(products.map((p) => [p.id, p]));
          for (const productId of productIds) {
            const product = byId.get(productId);
            // Un producto que ya estaba en el alquiler se puede conservar aunque lo hayan dado de baja después.
            if (!product || (product.isArchived && !currentWanted.has(productId))) {
              throw new BadRequestException(`Producto no encontrado o dado de baja (ID ${productId}).`);
            }
          }
          if (data.items) this.assertColors(data.items, byId);

          // Solo se revisa el stock si algo relevante cambió; el propio alquiler
          // no cuenta como ocupación (excludeRentalId) para no chocar consigo
          // mismo. Un presupuesto no ocupa nada: se revisa al confirmarlo.
          if (!isQuote && (!sameDates || !sameQuantities)) {
            await this.availability.assertCanFit(tx, wanted, products, eventDate, returnDate, id, currentWanted);
          }

          update.eventDate = eventDate;
          update.returnDate = returnDate;

          if (data.items) {
            // El admin puede cargar el precio unitario real de cada ítem de
            // esta cotización (item.unitPrice); si no lo manda, se usa el
            // histórico (el producto que ya estaba conserva el precio de
            // cuando se alquiló) o el vigente si es un producto nuevo.
            const historicalPrice = new Map<number, Prisma.Decimal | null>();
            for (const item of current.items) if (!historicalPrice.has(item.productId)) historicalPrice.set(item.productId, item.unitPrice);
            const priceFor = (item: RentalItemDto) => item.unitPrice ?? Number(historicalPrice.get(item.productId) ?? byId.get(item.productId)!.pricePerDay);

            const itemsSubtotal = data.items.reduce((sum, item) => sum + priceFor(item) * item.quantity, 0);
            update.totalPrice = itemsSubtotal + shippingPrice;
            update.items = {
              deleteMany: {},
              create: data.items.map((item) => ({ quantity: item.quantity, productId: item.productId, unitPrice: priceFor(item), color: item.color ?? null, ...this.externalFields(item) })),
            };
          }
        }

        // Si se tocó el envío (ciudad o el monto a mano) pero NO los ítems (ya
        // se recalculó arriba cuando sí cambian), el total igual tiene que
        // reflejar el envío nuevo sobre el mismo subtotal de productos de
        // siempre. current.totalPrice ya incluye el envío viejo, así que
        // restándolo queda el resto (productos y lo cobrado por roturas).
        if (touchesShipping && !data.items) {
          const withoutShipping =
            Number(current.totalPrice) - Number(current.shippingPrice);
          update.totalPrice = withoutShipping + shippingPrice;
        }

        // Bajar el total por debajo de lo que el cliente ya pagó se rechaza.
        if (update.totalPrice !== undefined) {
          assertTotalCoversPaid(
            Number(update.totalPrice),
            await this.paidSoFar(tx, id),
          );
        }

        await tx.rental.update({ where: { id }, data: update });
        // Corregir el teléfono o el envío de un alquiler terminado cambia a qué cliente cuenta (o si cuenta).
        await syncCustomerLink(tx, id);
        return tx.rental.findUniqueOrThrow({
          where: { id },
          include: RENTAL_INCLUDE,
        });
      },
      { timeout: 15000 },
    );

    return this.withPhase(updated);
  }

  // ------------------------------------------------- devolver / anular / reabrir
  // Ninguna de estas operaciones toca contadores de stock: como la
  // disponibilidad se calcula desde los alquileres ACTIVO, cambiar el estado
  // alcanza para liberar (o volver a ocupar) las unidades. Lo único que baja
  // el stock físico es lo roto o faltante al devolver (applyDamages).

  /** Devuelve el alquiler, con lo que volvió roto o faltante (opcional). */
  async markAsReturned(
    id: number,
    damages: DamageDto[] = [],
    createdById?: number,
  ) {
    const stockWarnings = await this.prisma.$transaction(async (tx) => {
      // Bloqueado como al pagar: el cliente se decide con el estado y los pagos finales.
      await this.lockRental(tx, id);
      // Actualización atómica condicionada al estado: si dos clics llegan casi
      // juntos, solo el primero encuentra la fila en ACTIVO.
      const result = await tx.rental.updateMany({
        where: { id, status: 'ACTIVO' },
        data: { status: 'DEVUELTO', returnedAt: new Date() },
      });
      if (result.count > 0) {
        const warnings =
          damages.length > 0
            ? await this.applyDamages(tx, id, damages, createdById)
            : [];
        // Devuelto y ya pagado completo: el cliente pasa a Clientes.
        await syncCustomerLink(tx, id);
        return warnings;
      }
      if (damages.length > 0) {
        // Las roturas no se pierden en silencio si alguien ya lo había devuelto.
        const current = await tx.rental.findUnique({
          where: { id },
          select: { status: true },
        });
        if (current?.status === 'DEVUELTO') {
          throw new ConflictException(
            'Este alquiler ya estaba devuelto: anotá lo roto o faltante con el botón "Roturas" del alquiler.',
          );
        }
        if (current)
          throw new ConflictException(
            'Solo se puede devolver un alquiler vigente.',
          );
      }
      return [];
    });
    // Si no se actualizó nada: o no existe (findOneOrFail da 404) o ya estaba
    // devuelto/anulado (se devuelve tal cual, sin repetir nada).
    return { ...this.withPhase(await this.findOneOrFail(id)), stockWarnings };
  }

  async cancel(id: number) {
    const result = await this.prisma.rental.updateMany({
      where: { id, status: 'ACTIVO' },
      data: { status: 'CANCELADO', cancelledAt: new Date() },
    });
    if (result.count === 0) {
      const existing = await this.findOneOrFail(id);
      if (existing.status === 'PRESUPUESTO') {
        throw new ConflictException('Es un presupuesto: descartalo en vez de anularlo.');
      }
      if (existing.status === 'DEVUELTO') {
        throw new ConflictException('Este alquiler ya fue devuelto: no se puede anular. Si lo marcaste por error, reabrilo primero.');
      }
      return this.withPhase(existing); // ya estaba anulado
    }
    return this.withPhase(await this.findOneOrFail(id));
  }

  /** Reabre un alquiler devuelto o anulado: vuelve a ocupar sus unidades. */
  reopen(id: number) {
    return this.activate(id, ['DEVUELTO', 'CANCELADO']);
  }

  /**
   * El cliente aceptó el presupuesto: pasa a alquiler y reserva el stock.
   * Con paymentAmount registra el pago que hizo para confirmar (la seña).
   */
  confirm(
    id: number,
    data: {
      depositAmount?: number | null;
      paymentAmount?: number;
      paymentMethod?: PaymentMethod;
    } = {},
    createdById?: number,
  ) {
    if (data.depositAmount !== undefined)
      throw new BadRequestException(OLD_PANEL_DEPOSIT);
    const payment = this.initialPayment(data);
    return this.activate(
      id,
      ['PRESUPUESTO'],
      payment ? { ...payment, createdById } : undefined,
    );
  }

  /**
   * Borra un presupuesto que no prosperó (un presupuesto no tiene historial que
   * conservar). Si vino de un pedido por WhatsApp, ese pedido queda DESCARTADO:
   * sin esto seguiría "confirmado" sin alquiler (la clave se pone en null al
   * borrar) y contaría como venta en las estadísticas.
   */
  async deleteQuote(id: number) {
    await this.prisma.$transaction(async (tx) => {
      // Borrarlo borraría sus pagos: lo cobrado no puede desaparecer así.
      await this.lockRental(tx, id);
      const paid = await this.paidSoFar(tx, id);
      if (paid > 0) {
        throw new ConflictException(
          `Este presupuesto tiene pagos registrados (${formatGs(paid)}) y no se puede descartar sin perder ese registro. Confirmalo (y anulalo si el cliente desistió: lo pagado queda como cobrado), o pedile al dueño que borre los pagos si fueron un error.`,
        );
      }
      // Primero el pedido (al borrar el alquiler, su rentalId pasa a null y ya no se encuentra).
      await tx.checkoutIntent.updateMany({
        where: { rentalId: id, rental: { status: 'PRESUPUESTO' } },
        data: { status: 'DESCARTADO' },
      });
      const result = await tx.rental.deleteMany({ where: { id, status: 'PRESUPUESTO' } });
      if (result.count === 0) {
        await this.findOneOrFail(id); // 404 si no existe; si existe, no es presupuesto
        throw new ConflictException('Solo se pueden descartar presupuestos; un alquiler confirmado se anula.');
      }
    });
    return { deleted: true };
  }

  /** Pasa a ACTIVO desde alguno de los estados permitidos, comprobando que las unidades sigan libres. */
  private async activate(
    id: number,
    from: string[],
    payment?: { amount: number; method: PaymentMethod; createdById?: number },
  ) {
    const activated = await this.prisma.$transaction(
      async (tx) => {
        await this.lockRental(tx, id);
        const current = await tx.rental.findUnique({
          where: { id },
          include: { items: true, _count: { select: { damages: true } } },
        });
        if (!current) throw new NotFoundException(`El alquiler con ID ${id} no existe.`);
        if (current.status === 'ACTIVO') return tx.rental.findUniqueOrThrow({ where: { id }, include: RENTAL_INCLUDE });
        if (!from.includes(current.status)) {
          throw new ConflictException(
            current.status === 'PRESUPUESTO' ? 'Es un presupuesto: usá "Confirmar".' : 'Este alquiler no es un presupuesto.',
          );
        }
        // Lo roto o faltante ya bajó del stock: reabierto, esas unidades contarían
        // dos veces (fuera del stock y ocupadas). Así, una rotura siempre es de un
        // alquiler devuelto, que ya no cambia de productos.
        if (current._count.damages > 0) {
          throw new ConflictException(
            'Este alquiler tiene roturas o faltantes anotados. Si la devolución fue un error, el dueño los borra en "Roturas" y después se puede reabrir.',
          );
        }

        // Al reabrirlo o confirmarlo pasa a ocupar unidades: hay que comprobar
        // que sigan libres, porque mientras tanto pudo alquilarse ese stock.
        const wanted = this.aggregate(current.items.map((i) => ({ productId: i.productId, quantity: i.quantity, externalQuantity: i.externalQuantity })));
        const productIds = [...wanted.keys()];
        await this.availability.lockProducts(tx, productIds);
        const products = await tx.product.findMany({ where: { id: { in: productIds } } });
        // Un presupuesto que se confirma es un alquiler NUEVO: no puede incluir un
        // producto que se dio de baja mientras esperaba (igual que al crear uno).
        // Reabrir un alquiler viejo sí los conserva: ya los había tenido.
        if (current.status === 'PRESUPUESTO') {
          const dropped = products.filter((p) => p.isArchived).map((p) => p.name);
          if (dropped.length > 0) {
            throw new BadRequestException(`El presupuesto incluye productos dados de baja: ${dropped.join(', ')}. Editalo para quitarlos antes de confirmar.`);
          }
        }
        // Con un producto "No disponible" pasa lo mismo: un presupuesto no se confirma, un alquiler viejo sí se reabre.
        const held = current.status === 'PRESUPUESTO' ? undefined : wanted;
        await this.availability.assertCanFit(tx, wanted, products, current.eventDate, current.returnDate, id, held);
        if (payment)
          assertPaymentFits(
            Number(current.totalPrice),
            await this.paidSoFar(tx, id),
            payment.amount,
          );

        // Confirmar un presupuesto le da su Alquiler Nº; reabrir conserva el que tenía.
        const rentalNumber =
          current.rentalNumber ?? (await nextNumber(tx, 'rental'));
        await tx.rental.update({
          where: { id },
          data: {
            status: 'ACTIVO',
            rentalNumber,
            returnedAt: null,
            cancelledAt: null,
            ...(payment
              ? {
                  payments: {
                    create: {
                      amount: payment.amount,
                      method: payment.method,
                      paidAt: parsePaidAt(undefined, paraguayTodayIndex()),
                      createdById: payment.createdById ?? null,
                    },
                  },
                }
              : {}),
          },
        });
        // Reabrir uno devuelto: deja de contar en su cliente hasta que vuelva a terminar.
        await syncCustomerLink(tx, id);
        return tx.rental.findUniqueOrThrow({
          where: { id },
          include: RENTAL_INCLUDE,
        });
      },
      { timeout: 15000 },
    );
    return this.withPhase(activated);
  }

  // ----------------------------------------------------------------- pagos

  /**
   * Registra un pago del cliente. Lo pagado nunca supera el total, y un
   * alquiler anulado ya no recibe pagos (lo que pagó queda como cobrado).
   */
  async addPayment(
    rentalId: number,
    data: CreatePaymentDto,
    createdById?: number,
  ) {
    const note = data.note?.trim() || null;
    if (note) {
      const bad = findUnprintable(note);
      if (bad.length > 0) {
        throw new BadRequestException(
          `La nota del pago tiene caracteres que no se pueden guardar (${bad.join(' ')}). Usá solo letras, números y signos comunes.`,
        );
      }
    }
    const paidAt = parsePaidAt(data.paidAt, paraguayTodayIndex());

    const rental = await this.prisma.$transaction(async (tx) => {
      await this.lockRental(tx, rentalId);
      const current = await tx.rental.findUnique({
        where: { id: rentalId },
        select: { status: true, totalPrice: true },
      });
      if (!current)
        throw new NotFoundException(
          `El alquiler con ID ${rentalId} no existe.`,
        );
      if (current.status === 'CANCELADO') {
        throw new ConflictException(
          'Este alquiler está anulado: lo que pagó queda como cobrado y no se registran pagos nuevos. Si se anuló por error, reabrilo primero.',
        );
      }
      assertPaymentFits(
        Number(current.totalPrice),
        await this.paidSoFar(tx, rentalId),
        data.amount,
      );
      await tx.payment.create({
        data: {
          rentalId,
          amount: data.amount,
          method: data.method,
          paidAt,
          note,
          createdById: createdById ?? null,
        },
      });
      // El pago que completa el saldo de uno ya devuelto: el cliente pasa a Clientes.
      await syncCustomerLink(tx, rentalId);
      return tx.rental.findUniqueOrThrow({
        where: { id: rentalId },
        include: RENTAL_INCLUDE,
      });
    });
    return this.withPhase(rental);
  }

  /** Borra un pago cargado por error (solo el dueño: lo controla el controlador). */
  async deletePayment(rentalId: number, paymentId: number) {
    const deleted = await this.prisma.$transaction(async (tx) => {
      await this.lockRental(tx, rentalId);
      const result = await tx.payment.deleteMany({
        where: { id: paymentId, rentalId },
      });
      // Sin ese pago puede quedar saldo: el alquiler deja de contar en su cliente.
      if (result.count > 0) await syncCustomerLink(tx, rentalId);
      return result.count > 0;
    });
    if (!deleted) {
      await this.findOneOrFail(rentalId); // 404 si el alquiler no existe
      throw new NotFoundException(
        'Ese pago no existe (puede que ya lo hayan borrado).',
      );
    }
    return this.withPhase(await this.findOneOrFail(rentalId));
  }

  // ------------------------------------------------------ roturas y faltantes

  /** Anota roturas o faltantes en un alquiler ya devuelto (ver RentalDamage). */
  async addDamages(
    rentalId: number,
    damages: DamageDto[],
    createdById?: number,
  ) {
    const stockWarnings = await this.prisma.$transaction(async (tx) => {
      await this.lockRental(tx, rentalId);
      const current = await tx.rental.findUnique({
        where: { id: rentalId },
        select: { status: true },
      });
      if (!current)
        throw new NotFoundException(
          `El alquiler con ID ${rentalId} no existe.`,
        );
      if (current.status !== 'DEVUELTO') {
        throw new ConflictException(
          'Lo roto o faltante se anota al devolver el alquiler ("Marcar Devuelto") o después, con el alquiler ya devuelto.',
        );
      }
      const warnings = await this.applyDamages(
        tx,
        rentalId,
        damages,
        createdById,
      );
      // Con el cobro de la rotura queda saldo: deja de contar en su cliente hasta que lo pague.
      await syncCustomerLink(tx, rentalId);
      return warnings;
    });
    return {
      ...this.withPhase(await this.findOneOrFail(rentalId)),
      stockWarnings,
    };
  }

  /** Borra una rotura cargada por error (solo el dueño: lo controla el controlador). Deshace el stock y el cobro. */
  async deleteDamage(rentalId: number, damageId: number) {
    const deleted = await this.prisma.$transaction(async (tx) => {
      await this.lockRental(tx, rentalId);
      const damage = await tx.rentalDamage.findFirst({
        where: { id: damageId, rentalId },
        include: { rental: { select: { totalPrice: true } } },
      });
      if (!damage) return false;
      if (damage.charge > 0) {
        // Si ese cobro ya se pagó, primero hay que borrar el pago.
        assertTotalCoversPaid(
          Number(damage.rental.totalPrice) - damage.charge,
          await this.paidSoFar(tx, rentalId),
        );
        await tx.rental.update({
          where: { id: rentalId },
          data: { totalPrice: { decrement: damage.charge } },
        });
      }
      if (!damage.external) {
        await this.availability.lockProducts(tx, [damage.productId]);
        await tx.product.update({
          where: { id: damage.productId },
          data: { totalStock: { increment: damage.quantity } },
        });
      }
      await tx.rentalDamage.delete({ where: { id: damageId } });
      await syncCustomerLink(tx, rentalId);
      return true;
    });
    if (!deleted) {
      await this.findOneOrFail(rentalId); // 404 si el alquiler no existe
      throw new NotFoundException(
        'Esa rotura no existe (puede que ya la hayan borrado).',
      );
    }
    return this.withPhase(await this.findOneOrFail(rentalId));
  }

  /**
   * Guarda roturas o faltantes: nunca más que lo que llevó el alquiler, las
   * unidades nuestras bajan del stock y lo cobrado se suma al total. Va dentro
   * de una transacción que ya bloqueó el alquiler. Devuelve un aviso por cada
   * producto con el que, con el stock que queda, algún alquiler vigente queda
   * corto: la rotura igual se guarda (pasó), y así se completa a tiempo.
   */
  private async applyDamages(
    tx: Prisma.TransactionClient,
    rentalId: number,
    damages: DamageDto[],
    createdById?: number,
  ): Promise<string[]> {
    for (const d of damages) {
      const bad = d.note ? findUnprintable(d.note) : [];
      if (bad.length > 0) {
        throw new BadRequestException(
          `La nota de la rotura tiene caracteres que no se pueden guardar (${bad.join(' ')}). Usá solo letras, números y signos comunes.`,
        );
      }
    }
    const rental = await tx.rental.findUniqueOrThrow({
      where: { id: rentalId },
      select: { items: true, damages: true },
    });
    const own = ownUnitsByProduct(damages);
    // Mismo orden de bloqueo que al reservar: alquiler, después productos.
    await this.availability.lockProducts(tx, [...own.keys()]);
    const products = await tx.product.findMany({
      where: { id: { in: damages.map((d) => d.productId) } },
      select: { id: true, name: true, totalStock: true },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    assertDamagesFit(
      rental.items,
      [...rental.damages, ...damages],
      (id) => byId.get(id)?.name ?? `ID ${id}`,
    );
    const warnings: string[] = [];
    for (const [productId, quantity] of own) {
      const product = byId.get(productId)!;
      if (product.totalStock < quantity) {
        throw new ConflictException(
          `El stock de "${product.name}" es ${product.totalStock}: no se pueden descontar ${quantity} rotas o faltantes. Revisá el stock en Productos.`,
        );
      }
      await tx.product.update({
        where: { id: productId },
        data: { totalStock: { decrement: quantity } },
      });
      // La misma cuenta con la que Productos no deja bajar el stock a mano.
      const left = product.totalStock - quantity;
      const { peak, day } = await this.availability.futurePeak(tx, productId);
      if (peak > left) {
        warnings.push(
          `Ojo: de "${product.name}" quedan ${left} y hay alquileres vigentes que necesitan ${peak} a la vez${day !== null ? ` (el ${formatDayIndex(day)})` : ''}. Completalos con otra empresa o ajustalos.`,
        );
      }
    }
    const charges = chargesOf(damages.map((d) => ({ charge: d.charge ?? 0 })));
    if (charges > 0) {
      await tx.rental.update({
        where: { id: rentalId },
        data: { totalPrice: { increment: charges } },
      });
    }
    await tx.rentalDamage.createMany({
      data: damages.map((d) => ({
        rentalId,
        productId: d.productId,
        quantity: d.quantity,
        external: d.external === true,
        charge: d.charge ?? 0,
        note: d.note ?? null,
        createdById: createdById ?? null,
      })),
    });
    return warnings;
  }
}
