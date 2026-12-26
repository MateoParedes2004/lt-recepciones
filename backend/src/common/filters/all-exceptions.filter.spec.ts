import {
  ArgumentsHost,
  BadRequestException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { reportUnexpectedError } from '../../monitoring/error-reporting';

jest.mock('../../monitoring/error-reporting', () => ({
  ...jest.requireActual<object>('../../monitoring/error-reporting'),
  reportUnexpectedError: jest.fn(),
}));
const reported = reportUnexpectedError as jest.MockedFunction<
  typeof reportUnexpectedError
>;

function run(exception: unknown, url = '/x?dni=123') {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method: 'GET', url, path: url.split('?')[0] }),
    }),
  } as unknown as ArgumentsHost;
  new AllExceptionsFilter().catch(exception, host);
  const [[code]] = status.mock.calls as [[number]];
  const [[body]] = json.mock.calls as [[{ message: string }]];
  return { code, body };
}

describe('AllExceptionsFilter', () => {
  beforeEach(() => reported.mockClear());
  it('un cuerpo demasiado grande es 413, no un 500', () => {
    const { code, body } = run(
      Object.assign(new Error('request entity too large'), {
        status: 413,
        type: 'entity.too.large',
      }),
    );
    expect(code).toBe(413);
    expect(body.message).toMatch(/demasiado grande/);
  });

  it('un JSON roto (4xx del servidor web) es 4xx, no un 500', () => {
    expect(
      run(
        Object.assign(new SyntaxError('Unexpected token'), {
          status: 400,
          type: 'entity.parse.failed',
        }),
      ).code,
    ).toBe(400);
  });

  it('un id fuera de rango (P2020) es 400, no un 500', () => {
    const err = new Prisma.PrismaClientKnownRequestError('Value out of range', {
      code: 'P2020',
      clientVersion: 'x',
    });
    expect(run(err).code).toBe(400);
  });

  it('un 5xx con "status" no se disfraza: sigue siendo 500 genérico', () => {
    const { code, body } = run(
      Object.assign(new Error('boom'), { status: 503 }),
    );
    expect(code).toBe(500);
    expect(body.message).not.toMatch(/boom/);
  });

  it('un error cualquiera es 500 sin mostrar el detalle', () => {
    const { code, body } = run(new Error('secreto interno'));
    expect(code).toBe(500);
    expect(body.message).not.toMatch(/secreto/);
  });

  it('la clave de un link secreto no queda en el registro del servidor', () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    run(new Error('boom'), `/quotes/${'a1'.repeat(16)}/accept`);
    expect(log.mock.calls[0][0]).toBe(
      'GET /quotes/:clave/accept -> error no controlado',
    );
    log.mockRestore();
  });

  it('las excepciones de Nest conservan su status', () => {
    expect(run(new NotFoundException('no está')).code).toBe(404);
  });

  describe('aviso a Sentry', () => {
    it('un error no controlado (500) se avisa, sin la parte ?… de la URL', () => {
      const err = new Error('boom');
      run(err);
      expect(reported).toHaveBeenCalledTimes(1);
      expect(reported).toHaveBeenCalledWith(err, { method: 'GET', path: '/x' });
    });

    it('un 503 a propósito (ej. la base no responde) también se avisa', () => {
      run(new ServiceUnavailableException('La base no responde'));
      expect(reported).toHaveBeenCalledTimes(1);
    });

    it('los 4xx (datos mal cargados, no existe, Prisma conocido) NO se avisan', () => {
      run(new BadRequestException('falta el nombre'));
      run(new NotFoundException('no está'));
      run(
        new Prisma.PrismaClientKnownRequestError('dup', {
          code: 'P2002',
          clientVersion: 'x',
        }),
      );
      run(Object.assign(new Error('too large'), { status: 413 }));
      expect(reported).not.toHaveBeenCalled();
    });
  });
});
