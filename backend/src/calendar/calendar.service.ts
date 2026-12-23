import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { fromDayIndex, paraguayTodayIndex } from '../common/timezone';
import { buildCalendar } from './ics';

/** Clave del enlace: 32 bytes al azar en base64url (43 caracteres). Imposible de adivinar. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** Los alquileres ya devueltos se muestran como historial hasta 60 días atrás. */
const HISTORY_DAYS = 60;

@Injectable()
export class CalendarService {
  constructor(private prisma: PrismaService) {}

  /** La clave del enlace de esta cuenta, o null si todavía no creó uno. */
  async getToken(userId: number): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { calendarToken: true },
    });
    return user?.calendarToken ?? null;
  }

  /** Crea el enlace, o lo cambia por uno nuevo: el anterior deja de funcionar. */
  async renewToken(userId: number): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.prisma.user.update({
      where: { id: userId },
      data: { calendarToken: token },
    });
    return token;
  }

  /** Quita el enlace: el calendario suscrito deja de actualizarse. */
  async removeToken(userId: number): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { calendarToken: null },
    });
  }

  /**
   * El calendario de la cuenta dueña de esa clave. Clave desconocida, quitada
   * o de una cuenta desactivada: 404 (no se distingue cuál, a propósito).
   */
  async feed(token: string): Promise<string> {
    if (!TOKEN_PATTERN.test(token)) throw new NotFoundException();
    const user = await this.prisma.user.findUnique({
      where: { calendarToken: token },
      select: { isActive: true },
    });
    if (!user?.isActive) throw new NotFoundException();

    const cutoff = fromDayIndex(paraguayTodayIndex() - HISTORY_DAYS);
    const rentals = await this.prisma.rental.findMany({
      // Ni presupuestos (no están confirmados) ni anulados: al anularse, el evento desaparece del calendario.
      where: {
        OR: [
          { status: 'ACTIVO' },
          { status: 'DEVUELTO', returnDate: { gte: cutoff } },
        ],
      },
      orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        status: true,
        clientName: true,
        clientPhone: true,
        eventDate: true,
        returnDate: true,
        totalPrice: true,
        deliveryAddress: true,
        deliveryUrl: true,
        deliveryLat: true,
        deliveryLng: true,
        deliveryWindowFrom: true,
        deliveryWindowTo: true,
        pickupWindowFrom: true,
        pickupWindowTo: true,
        notes: true,
        updatedAt: true,
        city: { select: { name: true } },
        items: {
          orderBy: { id: 'asc' },
          select: {
            quantity: true,
            color: true,
            product: { select: { name: true } },
          },
        },
        payments: { select: { amount: true } },
      },
    });
    return buildCalendar(rentals);
  }
}
