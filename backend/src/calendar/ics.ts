import { paraguayToUtc } from '../common/timezone';
import { balanceOf, formatGs, paidTotal } from '../rentals/payments';

/**
 * Arma el calendario (formato iCalendar, RFC 5545) con las entregas y los
 * retiros de los alquileres, para suscribirse desde el calendario del
 * celular. Cada alquiler da dos eventos: la entrega el día del evento y el
 * retiro el día de devolución.
 *
 * Sin horario cargado, el evento es de todo el día. Con horario ("10:00 a
 * 12:00" en hora de Paraguay), es un evento con hora.
 *
 * Avisos (lo que pidió el dueño): el día anterior a las 18:00 y el mismo día
 * a las 07:00. El calendario del iPhone los respeta si al suscribirse se deja
 * apagado "Quitar alertas". Google Calendar no avisa en calendarios
 * suscritos por enlace.
 */

export interface CalendarRental {
  id: number;
  status: string;
  clientName: string;
  clientPhone: string | null;
  eventDate: Date;
  returnDate: Date;
  totalPrice: number;
  deliveryAddress: string | null;
  deliveryUrl: string | null;
  deliveryLat: number | null;
  deliveryLng: number | null;
  deliveryWindowFrom: string | null;
  deliveryWindowTo: string | null;
  pickupWindowFrom: string | null;
  pickupWindowTo: string | null;
  notes: string | null;
  updatedAt: Date;
  city: { name: string } | null;
  items: {
    quantity: number;
    color: string | null;
    product: { name: string };
  }[];
  payments: { amount: number }[];
}

const DOMAIN = 'ltrecepciones.com.py';
const CRLF = '\r\n';
/** Aviso del día anterior: 18:00 = 6 horas antes de la medianoche del día. */
const DAY_BEFORE_MINUTES = 6 * 60;
/** Aviso del mismo día: 07:00. */
const SAME_DAY_MINUTES = 7 * 60;

/** Escapa un texto para un valor TEXT de iCalendar (barra, punto y coma, coma y saltos de línea). */
export function escapeText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Corta una línea larga en renglones de hasta 75 bytes (la norma lo exige);
 * cada renglón que sigue empieza con un espacio. Corta entre caracteres
 * completos: una "ñ" o una tilde (2 bytes en UTF-8) nunca queda partida.
 */
export function foldLine(line: string): string {
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > limit) {
      parts.push(current);
      current = ' ';
      bytes = 1;
      limit = 75;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join(CRLF);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** AAAAMMDD de una fecha de calendario pura (medianoche UTC, como eventDate). */
function dateValue(calendarDate: Date): string {
  return `${calendarDate.getUTCFullYear()}${pad(calendarDate.getUTCMonth() + 1)}${pad(calendarDate.getUTCDate())}`;
}

/** AAAAMMDDTHHMMSSZ de un instante real. */
function utcValue(instant: Date): string {
  return (
    `${instant.getUTCFullYear()}${pad(instant.getUTCMonth() + 1)}${pad(instant.getUTCDate())}` +
    `T${pad(instant.getUTCHours())}${pad(instant.getUTCMinutes())}${pad(instant.getUTCSeconds())}Z`
  );
}

/** "HH:MM" → minutos desde la medianoche, o null si no es una hora válida. */
function minutesOf(hhmm: string | null): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm ?? '');
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h < 24 && m < 60 ? h * 60 + m : null;
}

/** Duración de iCalendar con signo, en minutos (ej. -960 → "-PT960M"). */
function duration(minutes: number): string {
  return `${minutes < 0 ? '-' : ''}PT${Math.abs(minutes)}M`;
}

/**
 * Inicio y fin del evento en minutos del día, a partir del horario cargado.
 * Solo "desde": dura una hora. Solo "hasta": la hora anterior. Sin horario: null
 * (evento de todo el día).
 */
export function windowMinutes(
  from: string | null,
  to: string | null,
): { start: number; end: number } | null {
  const a = minutesOf(from);
  const b = minutesOf(to);
  if (a === null && b === null) return null;
  const start = a ?? Math.max(0, b! - 60);
  let end = b ?? Math.min(24 * 60 - 1, a! + 60);
  if (end <= start) end = Math.min(24 * 60 - 1, start + 60);
  return { start, end };
}

/**
 * Los dos avisos, como desplazamiento desde el inicio del evento. En uno de
 * todo el día el inicio es la medianoche: -6 h = 18:00 del día anterior y
 * +7 h = 07:00. Con hora, se calcula desde esa hora; si el evento empieza a
 * las 07:00 o antes, el segundo aviso es una hora antes del inicio.
 */
export function alarmOffsets(startMinutes: number | null): number[] {
  if (startMinutes === null) return [-DAY_BEFORE_MINUTES, SAME_DAY_MINUTES];
  const dayBefore = -(startMinutes + DAY_BEFORE_MINUTES);
  const sameDay =
    startMinutes > SAME_DAY_MINUTES ? -(startMinutes - SAME_DAY_MINUTES) : -60;
  return [dayBefore, sameDay];
}

function mapsLink(rental: CalendarRental): string | null {
  // Sin espacios ni saltos de línea: el link va tal cual en el renglón URL.
  if (rental.deliveryUrl && /^https?:\/\/\S+$/i.test(rental.deliveryUrl))
    return rental.deliveryUrl;
  if (rental.deliveryLat !== null && rental.deliveryLng !== null) {
    return `https://www.google.com/maps/search/?api=1&query=${rental.deliveryLat},${rental.deliveryLng}`;
  }
  return null;
}

type Kind = 'entrega' | 'retiro';

function eventLines(
  rental: CalendarRental,
  kind: Kind,
  stamp: string,
): string[] {
  const isPickup = kind === 'retiro';
  const day = isPickup ? rental.returnDate : rental.eventDate;
  const window = isPickup
    ? windowMinutes(rental.pickupWindowFrom, rental.pickupWindowTo)
    : windowMinutes(rental.deliveryWindowFrom, rental.deliveryWindowTo);
  // Uno ya devuelto queda en el calendario como historial, sin avisos.
  const returned = rental.status === 'DEVUELTO';
  const summary = `${isPickup ? 'Retiro' : 'Entrega'} · ${rental.clientName.trim()}${returned ? ' (ya devuelto)' : ''}`;

  const place = [rental.deliveryAddress?.trim(), rental.city?.name]
    .filter(Boolean)
    .join(', ');
  const link = mapsLink(rental);
  const balance = balanceOf(
    Number(rental.totalPrice),
    paidTotal(rental.payments),
  );
  const fmt = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const description = [
    rental.clientPhone ? `Teléfono: ${rental.clientPhone}` : null,
    window ? `Horario: ${fmt(window.start)} a ${fmt(window.end)}` : null,
    place ? `Lugar: ${place}` : null,
    link ? `Ubicación: ${link}` : null,
    ...(rental.items.length > 0
      ? [
          '',
          'Productos:',
          ...rental.items.map(
            (i) =>
              `• ${i.quantity} ${i.product.name}${i.color ? ` (${i.color})` : ''}`,
          ),
        ]
      : []),
    '',
    balance > 0 ? `Saldo a cobrar: ${formatGs(balance)}` : 'Pagado completo',
    rental.notes ? `\nNotas: ${rental.notes}` : null,
  ]
    .filter((line) => line !== null)
    .join('\n');

  const year = day.getUTCFullYear();
  const month = day.getUTCMonth() + 1;
  const date = day.getUTCDate();
  const lines = [
    'BEGIN:VEVENT',
    `UID:alquiler-${rental.id}-${kind}@${DOMAIN}`,
    `DTSTAMP:${stamp}`,
    `LAST-MODIFIED:${utcValue(rental.updatedAt)}`,
  ];
  if (window) {
    const at = (m: number) =>
      utcValue(paraguayToUtc(year, month, date, Math.floor(m / 60), m % 60));
    lines.push(`DTSTART:${at(window.start)}`, `DTEND:${at(window.end)}`);
  } else {
    const next = new Date(Date.UTC(year, month - 1, date + 1));
    lines.push(
      `DTSTART;VALUE=DATE:${dateValue(day)}`,
      `DTEND;VALUE=DATE:${dateValue(next)}`,
      'TRANSP:TRANSPARENT',
    );
  }
  lines.push(
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(description)}`,
    'STATUS:CONFIRMED',
  );
  if (place) lines.push(`LOCATION:${escapeText(place)}`);
  if (rental.deliveryLat !== null && rental.deliveryLng !== null)
    lines.push(`GEO:${rental.deliveryLat};${rental.deliveryLng}`);
  if (link) lines.push(`URL:${link}`);
  if (!returned) {
    for (const offset of alarmOffsets(window ? window.start : null)) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeText(summary)}`,
        `TRIGGER:${duration(offset)}`,
        'END:VALARM',
      );
    }
  }
  lines.push('END:VEVENT');
  return lines;
}

/** El archivo .ics completo (renglones terminados en CRLF, como pide la norma). */
export function buildCalendar(
  rentals: CalendarRental[],
  now: Date = new Date(),
): string {
  const stamp = utcValue(now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LT Recepciones//Panel//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText('LT Recepciones · Entregas y retiros')}`,
    'X-WR-TIMEZONE:America/Asuncion',
    // Cada cuánto pedir los cambios (el iPhone puede usar su propia frecuencia).
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const rental of rentals) {
    lines.push(
      ...eventLines(rental, 'entrega', stamp),
      ...eventLines(rental, 'retiro', stamp),
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}
