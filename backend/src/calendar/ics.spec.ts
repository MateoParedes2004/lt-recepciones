import {
  alarmOffsets,
  buildCalendar,
  escapeText,
  foldLine,
  windowMinutes,
  type CalendarRental,
} from './ics';

const rental = (overrides: Partial<CalendarRental> = {}): CalendarRental => ({
  id: 7,
  status: 'ACTIVO',
  clientName: 'Ana Pérez',
  clientPhone: '0981 123 456',
  eventDate: new Date(Date.UTC(2026, 11, 24)),
  returnDate: new Date(Date.UTC(2026, 11, 26)),
  totalPrice: 500000,
  deliveryAddress: 'Salón Los Lapachos, portón negro',
  deliveryUrl: null,
  deliveryLat: -25.3,
  deliveryLng: -57.6,
  deliveryWindowFrom: null,
  deliveryWindowTo: null,
  pickupWindowFrom: null,
  pickupWindowTo: null,
  notes: null,
  updatedAt: new Date(Date.UTC(2026, 11, 20, 15, 0, 0)),
  city: { name: 'Luque' },
  items: [{ quantity: 100, color: null, product: { name: 'Silla Tiffany' } }],
  payments: [{ amount: 150000 }],
  ...overrides,
});

/** Junta los renglones partidos y separa el archivo en renglones lógicos. */
const unfold = (ics: string) => ics.replace(/\r\n /g, '').split('\r\n');

describe('calendario (ics)', () => {
  it('escapa comas, punto y coma, barras y saltos de línea', () => {
    expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });

  it('corta renglones en 75 bytes sin partir letras con tilde', () => {
    const line = `DESCRIPTION:${'ñ'.repeat(100)}`;
    const folded = foldLine(line);
    for (const part of folded.split('\r\n'))
      expect(Buffer.byteLength(part, 'utf8')).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe(line);
  });

  it('horario: completa el extremo que falta con una hora', () => {
    expect(windowMinutes(null, null)).toBeNull();
    expect(windowMinutes('10:00', '12:30')).toEqual({ start: 600, end: 750 });
    expect(windowMinutes('10:00', null)).toEqual({ start: 600, end: 660 });
    expect(windowMinutes(null, '09:00')).toEqual({ start: 480, end: 540 });
    expect(windowMinutes('25:00', null)).toBeNull();
  });

  it('avisos: 18:00 del día anterior y 07:00 del mismo día', () => {
    // Todo el día: desde la medianoche.
    expect(alarmOffsets(null)).toEqual([-360, 420]);
    // Evento a las 10:00: 16 h antes (18:00 del día anterior) y 3 h antes (07:00).
    expect(alarmOffsets(600)).toEqual([-960, -180]);
    // Evento a las 06:30: el aviso del mismo día pasa a una hora antes.
    expect(alarmOffsets(390)).toEqual([-750, -60]);
  });

  it('arma la entrega y el retiro de todo el día con sus dos avisos', () => {
    const lines = unfold(
      buildCalendar([rental()], new Date(Date.UTC(2026, 11, 22, 12))),
    );
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines.at(-2)).toBe('END:VCALENDAR');
    expect(lines.at(-1)).toBe(''); // termina en CRLF
    expect(lines).toContain('UID:alquiler-7-entrega@ltrecepciones.com.py');
    expect(lines).toContain('UID:alquiler-7-retiro@ltrecepciones.com.py');
    expect(lines).toContain('DTSTART;VALUE=DATE:20261224');
    expect(lines).toContain('DTEND;VALUE=DATE:20261225');
    expect(lines).toContain('DTSTART;VALUE=DATE:20261226');
    expect(lines).toContain('SUMMARY:Entrega · Ana Pérez');
    expect(lines).toContain('SUMMARY:Retiro · Ana Pérez');
    expect(lines).toContain(
      'LOCATION:Salón Los Lapachos\\, portón negro\\, Luque',
    );
    expect(lines).toContain('GEO:-25.3;-57.6');
    expect(lines.filter((l) => l === 'TRIGGER:-PT360M')).toHaveLength(2);
    expect(lines.filter((l) => l === 'TRIGGER:PT420M')).toHaveLength(2);
    const description = lines.find((l) =>
      l.startsWith('DESCRIPTION:Teléfono'),
    )!;
    expect(description).toContain('• 100 Silla Tiffany');
    expect(description).toContain('Saldo a cobrar: Gs. 350.000');
  });

  it('con horario: evento con hora en UTC (Paraguay es UTC-3)', () => {
    const lines = unfold(
      buildCalendar([
        rental({ deliveryWindowFrom: '10:00', deliveryWindowTo: '12:00' }),
      ]),
    );
    expect(lines).toContain('DTSTART:20261224T130000Z');
    expect(lines).toContain('DTEND:20261224T150000Z');
    expect(lines).toContain('TRIGGER:-PT960M');
    expect(lines).toContain('TRIGGER:-PT180M');
  });

  it('uno ya devuelto queda como historial, sin avisos', () => {
    const lines = unfold(
      buildCalendar([
        rental({ status: 'DEVUELTO', payments: [{ amount: 500000 }] }),
      ]),
    );
    expect(lines).toContain('SUMMARY:Retiro · Ana Pérez (ya devuelto)');
    expect(lines.some((l) => l === 'BEGIN:VALARM')).toBe(false);
    expect(lines.find((l) => l.startsWith('DESCRIPTION:'))).toContain(
      'Pagado completo',
    );
  });

  it('los renglones nunca pasan de 75 bytes', () => {
    const ics = buildCalendar([
      rental({
        notes:
          'Llamar a la tía Ñata al llegar; dejar las sillas apiladas en el quincho, junto a la piscina. '.repeat(
            5,
          ),
      }),
    ]);
    for (const line of ics.split('\r\n'))
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
  });
  it('equivocándose a propósito: un nombre o una nota no pueden meter renglones', () => {
    const ics = buildCalendar([
      rental({
        clientName: 'Ana\r\nX-INJECT:1\nEND:VEVENT',
        notes: 'BEGIN:VALARM\r\nTRIGGER:-PT1M; uno, dos \\ tres',
        deliveryAddress: 'Calle 1; casa 2, portón',
      }),
    ]);
    const lines = unfold(ics);
    expect(lines.some((l) => l.startsWith('X-INJECT'))).toBe(false);
    expect(lines.filter((l) => l === 'END:VEVENT')).toHaveLength(2);
    expect(lines.filter((l) => l === 'BEGIN:VALARM')).toHaveLength(4);
    expect(lines).toContain('LOCATION:Calle 1\\; casa 2\\, portón\\, Luque');
  });

  it('equivocándose a propósito: un link con espacios no se usa (se usan las coordenadas)', () => {
    const lines = unfold(
      buildCalendar([rental({ deliveryUrl: 'https://maps.app/x y\nURL:mal' })]),
    );
    expect(lines).toContain(
      'URL:https://www.google.com/maps/search/?api=1&query=-25.3,-57.6',
    );
    expect(lines.some((l) => l.startsWith('URL:mal'))).toBe(false);
    const ok = unfold(
      buildCalendar([rental({ deliveryUrl: 'https://maps.app.goo.gl/abc' })]),
    );
    expect(ok).toContain('URL:https://maps.app.goo.gl/abc');
    // Sin link ni coordenadas: no hay renglón URL ni GEO.
    const none = unfold(
      buildCalendar([rental({ deliveryLat: null, deliveryLng: null })]),
    );
    expect(none.some((l) => l.startsWith('URL:') || l.startsWith('GEO:'))).toBe(
      false,
    );
  });

  it('equivocándose a propósito: emojis y horarios cerca de medianoche', () => {
    const ics = buildCalendar([
      rental({
        clientName: '🎉'.repeat(40),
        deliveryWindowFrom: '23:30',
        deliveryWindowTo: null,
      }),
    ]);
    for (const line of ics.split('\r\n'))
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    const lines = unfold(ics);
    // 23:30 en Paraguay = 02:30 UTC del día siguiente; termina 23:59 (no pasa al otro día).
    expect(lines).toContain('DTSTART:20261225T023000Z');
    expect(lines).toContain('DTEND:20261225T025900Z');
    expect(lines.find((l) => l.startsWith('SUMMARY:'))).toBe(
      `SUMMARY:Entrega · ${'🎉'.repeat(40)}`,
    );
  });
});
