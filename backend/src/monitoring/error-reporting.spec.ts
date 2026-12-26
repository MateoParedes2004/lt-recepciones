import * as Sentry from '@sentry/node';
import {
  createRateLimiter,
  hideKeys,
  initErrorReporting,
  reportFatalError,
  reportUnexpectedError,
  resetErrorReportingForTests,
  scrubEvent,
} from './error-reporting';

// Transporte falso: guarda lo que Sentry habría mandado, sin salir a internet.
function fakeTransport(sent: Sentry.Event[]): Sentry.NodeOptions['transport'] {
  return () => ({
    send: (envelope) => {
      for (const [header, payload] of envelope[1]) {
        if ((header as { type?: string }).type === 'event') {
          sent.push(payload as Sentry.Event);
        }
      }
      return Promise.resolve({});
    },
    flush: () => Promise.resolve(true),
  });
}

const DSN = 'https://abc123def456@o123456.ingest.sentry.io/7890123';

describe('error-reporting', () => {
  afterEach(async () => {
    await Sentry.close();
    resetErrorReportingForTests();
  });

  it('sin SENTRY_DSN no se activa ni manda nada', async () => {
    const sent: Sentry.Event[] = [];
    expect(initErrorReporting({}, fakeTransport(sent))).toBe(false);
    reportUnexpectedError(new Error('x'), { method: 'GET', path: '/a' });
    await reportFatalError(new Error('y'));
    await Sentry.flush(500);
    expect(sent).toHaveLength(0);
  });

  it('un DSN con solo espacios cuenta como no configurado', () => {
    expect(initErrorReporting({ SENTRY_DSN: '   ' })).toBe(false);
  });

  it('un DSN mal copiado NO se da por activo (Sentry se apagaría en silencio)', async () => {
    const sent: Sentry.Event[] = [];
    expect(
      initErrorReporting(
        { SENTRY_DSN: 'https://o123.ingest.us.sentry.io/456' },
        fakeTransport(sent),
      ),
    ).toBe(false);
    reportUnexpectedError(new Error('x'), { method: 'GET', path: '/a' });
    await Sentry.flush(500);
    expect(sent).toHaveLength(0);
  });

  it('la clave de un link secreto (calendario o presupuesto) no se manda', async () => {
    const calendar = `/calendar/feed/${'aB3_-'.repeat(8)}xyz.ics`;
    const quote = `/quotes/${'a1'.repeat(16)}/accept`;
    expect(hideKeys(calendar)).toBe('/calendar/feed/:clave.ics');
    expect(hideKeys('/rentals/1234567890/payments')).toBe(
      '/rentals/1234567890/payments',
    );

    const sent: Sentry.Event[] = [];
    initErrorReporting({ SENTRY_DSN: DSN }, fakeTransport(sent));
    reportUnexpectedError(new Error('x'), { method: 'POST', path: quote });
    await Sentry.flush(2_000);
    expect(sent[0].tags).toMatchObject({ route: '/quotes/:clave/accept' });
    expect(JSON.stringify(sent[0])).not.toContain('a1a1a1');
  });

  it('manda el error con método y ruta, sin datos de personas', async () => {
    const sent: Sentry.Event[] = [];
    expect(
      initErrorReporting(
        { SENTRY_DSN: DSN, RENDER: 'true', RENDER_GIT_COMMIT: 'abc123' },
        fakeTransport(sent),
      ),
    ).toBe(true);

    reportUnexpectedError(new Error('falló el cálculo'), {
      method: 'POST',
      path: '/rentals',
    });
    await Sentry.flush(2_000);

    expect(sent).toHaveLength(1);
    const event = sent[0];
    expect(event.exception?.values?.[0]?.value).toBe('falló el cálculo');
    expect(event.tags).toMatchObject({ method: 'POST', route: '/rentals' });
    expect(event.environment).toBe('production');
    expect(event.release).toBe('abc123');
    expect(event.user).toBeUndefined();
    expect(event.request).toBeUndefined();
    // Sin valores de variables locales en el stack.
    const frames = event.exception?.values?.[0]?.stacktrace?.frames ?? [];
    expect(frames.some((frame) => frame.vars)).toBe(false);
  });

  it('sin RENDER el entorno es "development" (y SENTRY_ENVIRONMENT lo pisa)', async () => {
    const sent: Sentry.Event[] = [];
    initErrorReporting({ SENTRY_DSN: DSN }, fakeTransport(sent));
    reportUnexpectedError(new Error('a'), { method: 'GET', path: '/x' });
    await Sentry.flush(2_000);
    expect(sent[0].environment).toBe('development');

    await Sentry.close();
    resetErrorReportingForTests();
    const sent2: Sentry.Event[] = [];
    initErrorReporting(
      { SENTRY_DSN: DSN, RENDER: 'true', SENTRY_ENVIRONMENT: 'staging' },
      fakeTransport(sent2),
    );
    reportUnexpectedError(new Error('b'), { method: 'GET', path: '/x' });
    await Sentry.flush(2_000);
    expect(sent2[0].environment).toBe('staging');
  });

  it('respeta el tope de envíos por minuto', async () => {
    const sent: Sentry.Event[] = [];
    let clock = 0;
    resetErrorReportingForTests(createRateLimiter(3, 60_000, () => clock));
    initErrorReporting({ SENTRY_DSN: DSN }, fakeTransport(sent));
    for (let i = 0; i < 5; i++) {
      reportUnexpectedError(new Error(`e${i}`), { method: 'GET', path: '/x' });
    }
    await Sentry.flush(2_000);
    expect(sent).toHaveLength(3);

    clock = 60_000; // pasó el minuto
    reportUnexpectedError(new Error('otra'), { method: 'GET', path: '/x' });
    await Sentry.flush(2_000);
    expect(sent).toHaveLength(4);
  });

  it('la limpieza de las pruebas saca los escuchas que Sentry agrega al proceso', () => {
    const before = [
      process.listenerCount('uncaughtException'),
      process.listenerCount('unhandledRejection'),
    ];
    initErrorReporting({ SENTRY_DSN: DSN }, fakeTransport([]));
    expect(process.listenerCount('unhandledRejection')).toBeGreaterThan(
      before[1],
    );
    resetErrorReportingForTests();
    expect([
      process.listenerCount('uncaughtException'),
      process.listenerCount('unhandledRejection'),
    ]).toEqual(before);
  });

  it('reportFatalError manda y espera a que salga', async () => {
    const sent: Sentry.Event[] = [];
    initErrorReporting({ SENTRY_DSN: DSN }, fakeTransport(sent));
    await reportFatalError(new Error('no arrancó'));
    expect(sent).toHaveLength(1);
  });
});

describe('createRateLimiter', () => {
  it('permite hasta el límite y se renueva en la ventana siguiente', () => {
    let clock = 1_000;
    const allow = createRateLimiter(2, 60_000, () => clock);
    expect([allow(), allow(), allow()]).toEqual([true, true, false]);
    clock += 59_999;
    expect(allow()).toBe(false);
    clock += 1;
    expect([allow(), allow(), allow()]).toEqual([true, true, false]);
  });
});

describe('scrubEvent', () => {
  it('borra cuerpo, cookies, encabezados, query y usuario', () => {
    const event = scrubEvent({
      type: undefined,
      request: {
        url: 'https://api/rentals',
        method: 'POST',
        data: { clientName: 'Ana', clientPhone: '0981' },
        cookies: { a: 'b' },
        headers: { authorization: 'Bearer x' },
        query_string: 'q=texto',
      },
      user: { id: '1', email: 'a@b.c', ip_address: '1.2.3.4' },
    });
    expect(event.request).toEqual({
      url: 'https://api/rentals',
      method: 'POST',
    });
    expect(event.user).toBeUndefined();
  });
});
