import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AvailabilityService } from '../availability/availability.service';
import { paraguayTodayIndex, toDayIndex } from '../common/timezone';
import { CreateRentalDto, RentalItemDto } from './dto/create-rental.dto';
import { UpdateRentalDto } from './dto/update-rental.dto';
import { acceptsColor } from '../common/categories';
import { findUnprintable } from '../common/printable';

/** "Gs. 1.250.000", igual que en el panel (sin depender del ICU del servidor). */
const formatGs = (amount: number) => `Gs. ${Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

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

  private withPhase<T extends { status: string; eventDate: Date; returnDate: Date }>(rental: T) {
    return { ...rental, ...derivePhase(rental) };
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

  /** Ningún alquiler puede tener una seña mayor a su total (sería un error de tipeo). */
  private assertDeposit(deposit: number | null | undefined, total: number): void {
    if (deposit != null && deposit > total) {
      throw new BadRequestException(
        `La seña (${formatGs(deposit)}) no puede ser mayor que el total del alquiler (${formatGs(total)}).`,
      );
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
        this.assertDeposit(data.depositAmount, itemsSubtotal + shippingPrice);

        const created = await tx.rental.create({
          data: {
            clientName: data.clientName,
            createdById: createdById ?? null,
            clientPhone: data.clientPhone || '',
            status: isQuote ? 'PRESUPUESTO' : 'ACTIVO',
            eventDate,
            returnDate,
            totalPrice: itemsSubtotal + shippingPrice,
            shippingPrice,
            depositAmount: data.depositAmount ?? null,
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
    return rentals.map((r) => ({ ...r, ...derivePhase(r, today) }));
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
            await this.availability.assertCanFit(tx, wanted, products, eventDate, returnDate, id);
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
        // restándolo queda el subtotal puro.
        if (touchesShipping && !data.items) {
          const itemsSubtotal = Number(current.totalPrice) - Number(current.shippingPrice);
          update.totalPrice = itemsSubtotal + shippingPrice;
        }

        // La seña se valida contra el total que queda DESPUÉS de este cambio:
        // bajar el total por debajo de la seña ya cobrada también se rechaza.
        if (data.depositAmount !== undefined) update.depositAmount = data.depositAmount;
        const finalDeposit = data.depositAmount !== undefined ? data.depositAmount : current.depositAmount;
        const finalTotal = update.totalPrice !== undefined ? Number(update.totalPrice) : Number(current.totalPrice);
        this.assertDeposit(finalDeposit, finalTotal);

        return tx.rental.update({ where: { id }, data: update, include: RENTAL_INCLUDE });
      },
      { timeout: 15000 },
    );

    return this.withPhase(updated);
  }

  // ------------------------------------------------- devolver / anular / reabrir
  // Ninguna de estas operaciones toca contadores de stock: como la
  // disponibilidad se calcula desde los alquileres ACTIVO, cambiar el estado
  // alcanza para liberar (o volver a ocupar) las unidades.

  async markAsReturned(id: number) {
    // Actualización atómica condicionada al estado: si dos clics llegan casi
    // juntos, solo el primero encuentra la fila en ACTIVO.
    await this.prisma.rental.updateMany({
      where: { id, status: 'ACTIVO' },
      data: { status: 'DEVUELTO', returnedAt: new Date() },
    });
    // Si no se actualizó nada: o no existe (findOneOrFail da 404) o ya estaba
    // devuelto/anulado (se devuelve tal cual, sin repetir nada).
    return this.withPhase(await this.findOneOrFail(id));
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
   * depositAmount: la seña que pagó para confirmar (undefined = no se toca).
   */
  confirm(id: number, depositAmount?: number | null) {
    return this.activate(id, ['PRESUPUESTO'], depositAmount);
  }

  /**
   * Borra un presupuesto que no prosperó (un presupuesto no tiene historial que
   * conservar). Si vino de un pedido por WhatsApp, ese pedido queda DESCARTADO:
   * sin esto seguiría "confirmado" sin alquiler (la clave se pone en null al
   * borrar) y contaría como venta en las estadísticas.
   */
  async deleteQuote(id: number) {
    await this.prisma.$transaction(async (tx) => {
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
  private async activate(id: number, from: string[], depositAmount?: number | null) {
    const activated = await this.prisma.$transaction(
      async (tx) => {
        const current = await tx.rental.findUnique({ where: { id }, include: { items: true } });
        if (!current) throw new NotFoundException(`El alquiler con ID ${id} no existe.`);
        if (current.status === 'ACTIVO') return tx.rental.findUniqueOrThrow({ where: { id }, include: RENTAL_INCLUDE });
        if (!from.includes(current.status)) {
          throw new ConflictException(
            current.status === 'PRESUPUESTO' ? 'Es un presupuesto: usá "Confirmar".' : 'Este alquiler no es un presupuesto.',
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
        await this.availability.assertCanFit(tx, wanted, products, current.eventDate, current.returnDate, id);
        if (depositAmount !== undefined) this.assertDeposit(depositAmount, Number(current.totalPrice));

        return tx.rental.update({
          where: { id },
          data: {
            status: 'ACTIVO',
            returnedAt: null,
            cancelledAt: null,
            ...(depositAmount !== undefined ? { depositAmount } : {}),
          },
          include: RENTAL_INCLUDE,
        });
      },
      { timeout: 15000 },
    );
    return this.withPhase(activated);
  }
}
