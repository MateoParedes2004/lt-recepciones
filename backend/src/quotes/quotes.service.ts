import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { paraguayTodayIndex, toDayIndex } from '../common/timezone';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { changedSinceAccepted, quoteVersion } from './quote-version';

/**
 * Clave del link: 16 bytes al azar, imposible de adivinar. Solo letras y números
 * (no base64url): al reconocer un link, algunos celulares cortan un "-" final.
 */
const TOKEN_PATTERN = /^[0-9a-f]{32}$/;

/**
 * Lo único que se lee para el cliente. Nunca las notas, el teléfono, la
 * dirección, los pagos ni las unidades de otra empresa.
 */
const QUOTE_SELECT = {
  id: true,
  status: true,
  quoteNumber: true,
  clientName: true,
  eventDate: true,
  returnDate: true,
  cityId: true,
  shippingPrice: true,
  totalPrice: true,
  quoteAcceptedAt: true,
  quoteAcceptedVersion: true,
  city: { select: { name: true } },
  items: {
    orderBy: { id: 'asc' },
    select: {
      productId: true,
      quantity: true,
      unitPrice: true,
      color: true,
      product: { select: { name: true } },
    },
  },
} satisfies Prisma.RentalSelect;

type Quote = Prisma.RentalGetPayload<{ select: typeof QUOTE_SELECT }>;

/** Lo que recibe la página del cliente (PublicQuote en frontend/src/types). */
const toPublic = (quote: Quote) => ({
  number: quote.quoteNumber,
  status: quote.status,
  clientName: quote.clientName,
  eventDate: quote.eventDate,
  returnDate: quote.returnDate,
  city: quote.city,
  shippingPrice: quote.shippingPrice,
  items: quote.items.map((i) => ({ ...i, unitPrice: Number(i.unitPrice) })),
  acceptedAt: quote.quoteAcceptedAt,
  changedSinceAccepted: changedSinceAccepted(quote),
  version: quoteVersion(quote),
});

@Injectable()
export class QuotesService {
  constructor(
    private prisma: PrismaService,
    private email: EmailService,
  ) {}

  /**
   * La clave del link de un presupuesto. Se crea la primera vez y después es
   * siempre la misma: el link que ya recibió el cliente sigue sirviendo y
   * muestra el presupuesto como está ahora.
   */
  async linkToken(rentalId: number): Promise<string> {
    await this.prisma.rental.updateMany({
      where: { id: rentalId, status: 'PRESUPUESTO', quoteToken: null },
      data: { quoteToken: randomBytes(16).toString('hex') },
    });
    const rental = await this.prisma.rental.findUnique({
      where: { id: rentalId },
      select: { status: true, eventDate: true, quoteToken: true },
    });
    if (!rental) {
      throw new NotFoundException(
        'Ese presupuesto no existe (puede que ya lo hayan descartado).',
      );
    }
    if (rental.status !== 'PRESUPUESTO' || !rental.quoteToken) {
      throw new ConflictException(
        'Ya no es un presupuesto (quizás se confirmó desde otra pestaña). Actualizá la página.',
      );
    }
    // El link deja de abrir después del evento: mejor avisarlo que mandar uno que no abre.
    if (toDayIndex(rental.eventDate) < paraguayTodayIndex()) {
      throw new ConflictException(
        'La fecha del evento ya pasó: corregila en el presupuesto para poder enviar el link.',
      );
    }
    return rental.quoteToken;
  }

  /** El presupuesto de esa clave, como lo ve el cliente. */
  async find(token: string) {
    return toPublic(await this.findVisible(token));
  }

  /**
   * El cliente acepta lo que tiene en pantalla (`version`). Queda anotado y se
   * avisa al dueño; NO reserva stock ni cambia el estado: eso lo hace "Confirmar"
   * en el panel, que comprueba la disponibilidad y registra la seña.
   */
  async accept(token: string, version: string) {
    const quote = await this.findVisible(token);
    if (quote.status === 'PRESUPUESTO') {
      if (version !== quoteVersion(quote)) {
        throw new ConflictException(
          'El presupuesto cambió desde que lo abrió. Revíselo de nuevo antes de aceptarlo.',
        );
      }
      // Condicionado: con dos toques seguidos (o dos celulares) se acepta y se avisa una sola vez.
      const { count } = await this.prisma.rental.updateMany({
        where: {
          id: quote.id,
          status: 'PRESUPUESTO',
          OR: [
            { quoteAcceptedVersion: null },
            { quoteAcceptedVersion: { not: version } },
          ],
        },
        data: { quoteAcceptedAt: new Date(), quoteAcceptedVersion: version },
      });
      // No demora la respuesta: si el mail falla, el aviso igual está en el panel.
      if (count > 0) void this.email.notifyQuoteAccepted(quote);
    }
    return this.find(token);
  }

  /**
   * Se ve hasta el día del evento, como presupuesto o ya confirmado. Clave
   * desconocida, descartado, anulado, devuelto o vencido: 404 (no se distingue
   * cuál, a propósito).
   */
  private async findVisible(token: string): Promise<Quote> {
    const quote = TOKEN_PATTERN.test(token)
      ? await this.prisma.rental.findUnique({
          where: { quoteToken: token },
          select: QUOTE_SELECT,
        })
      : null;
    if (
      !quote ||
      !['PRESUPUESTO', 'ACTIVO'].includes(quote.status) ||
      toDayIndex(quote.eventDate) < paraguayTodayIndex()
    ) {
      throw new NotFoundException('Este presupuesto ya no está disponible.');
    }
    return quote;
  }
}
