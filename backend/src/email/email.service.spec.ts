import { Logger } from '@nestjs/common';
import { EmailService } from './email.service';

const send = jest.fn();
jest.mock('resend', () => ({
  Resend: jest.fn(() => ({ emails: { send } })),
}));

const quote = {
  quoteNumber: 12,
  clientName: 'Ana <b>Pérez</b>',
  totalPrice: 1_705_000,
  eventDate: new Date('2026-12-24T00:00:00Z'),
};

describe('EmailService', () => {
  const env = { ...process.env };
  let logError: jest.SpyInstance;

  beforeEach(() => {
    process.env.RESEND_API_KEY = 'clave-de-prueba';
    process.env.ADMIN_NOTIFY_EMAIL = 'dueno@example.com';
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    send.mockReset().mockResolvedValue({ data: { id: '1' }, error: null });
  });
  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
  });

  it('avisa quién aceptó qué presupuesto, con el nombre escapado', async () => {
    await new EmailService().notifyQuoteAccepted(quote);
    const mail = (
      send.mock.calls as [[{ to: string; subject: string; html: string }]]
    )[0][0];
    expect(mail.to).toBe('dueno@example.com');
    expect(mail.subject).toBe('Presupuesto Nº 12 aceptado: Gs. 1.705.000');
    expect(mail.html).toContain('Ana &lt;b&gt;Pérez&lt;/b&gt;');
    expect(mail.html).toContain('24/12/2026');
    expect(logError).not.toHaveBeenCalled();
  });

  it('un mail rechazado por Resend queda en el registro (no lanza, pero no pasa en silencio)', async () => {
    send.mockResolvedValue({
      data: null,
      error: { name: 'validation_error', message: 'API key is invalid' },
    });
    await new EmailService().notifyQuoteAccepted(quote);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('Presupuesto Nº 12 aceptado'),
      expect.stringContaining('API key is invalid'),
    );
  });

  it('sin conexión tampoco lanza', async () => {
    send.mockRejectedValue(new Error('ECONNRESET'));
    await expect(
      new EmailService().notifyQuoteAccepted(quote),
    ).resolves.toBeUndefined();
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['595981123456', '<a href="https://wa.me/595981123456">+595981123456</a>'],
    ['+5491155551234', '<a href="https://wa.me/5491155551234">'],
    [null, 'WhatsApp del cliente:</strong> Sin especificar'],
  ])(
    'el aviso de pedido nuevo trae el WhatsApp del cliente (%s)',
    async (clientPhone, expected) => {
      await new EmailService().notifyNewOrder({
        totalAmount: 75_000,
        cityName: 'Lambaré',
        eventDate: null,
        returnDate: null,
        clientPhone,
        items: [{ productName: 'Silla', quantity: 15 }],
      });
      const mail = (send.mock.calls as [[{ html: string }]])[0][0];
      expect(mail.html).toContain(expected);
    },
  );

  it('sin configurar no manda nada', async () => {
    delete process.env.RESEND_API_KEY;
    await new EmailService().notifyQuoteAccepted(quote);
    expect(send).not.toHaveBeenCalled();
  });
});
