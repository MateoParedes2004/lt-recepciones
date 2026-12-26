import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { prismaErrorCode } from '../prisma-error-code';
import {
  hideKeys,
  reportUnexpectedError,
} from '../../monitoring/error-reporting';

// Errores conocidos de Prisma que son situaciones normales de uso (no fallas
// del servidor) y por eso se traducen a un status y mensaje claros en vez de
// un 500 genérico. Se reconocen por su `code` (P2xxx) — prismaErrorCode lo
// extrae sin importar bajo qué forma haya llegado el error (ver ese archivo).
function mapPrismaError(exception: unknown): { status: number; message: string } | null {
  const code = prismaErrorCode(exception);
  if (code === null) return null;

  switch (code) {
    case 'P2002': // violación de unicidad (ej. dos categorías con el mismo nombre)
      return { status: HttpStatus.CONFLICT, message: 'Ya existe un registro con ese valor (por ejemplo, el mismo nombre o correo).' };
    case 'P2025': // el registro que se quería modificar/borrar no existe
      return { status: HttpStatus.NOT_FOUND, message: 'El registro solicitado no existe (puede que ya lo hayan eliminado).' };
    case 'P2003': // clave foránea: referencia algo que no existe, o está en uso
      return { status: HttpStatus.CONFLICT, message: 'No se pudo completar la operación: el registro apunta a algo que no existe o todavía está en uso por otros datos.' };
    case 'P2020': // un número fuera de rango (ej. un id de 12 cifras en la URL)
      return { status: HttpStatus.BAD_REQUEST, message: 'Un número está fuera del rango permitido.' };
    default:
      return null;
  }
}

// Errores del propio servidor web (no son HttpException de Nest): un cuerpo
// demasiado grande o un JSON roto traen su status 4xx. Sin esto salían como 500
// "inesperado" y ensuciaban el registro de errores.
function mapClientError(exception: unknown): { status: number; message: string } | null {
  const e = exception as { status?: unknown; statusCode?: unknown; type?: unknown } | null;
  const status = typeof e?.status === 'number' ? e.status : e?.statusCode;
  if (typeof status !== 'number' || status < 400 || status > 499) return null;
  if (status === HttpStatus.PAYLOAD_TOO_LARGE) return { status, message: 'El pedido es demasiado grande.' };
  return { status, message: 'El pedido no es válido.' };
}

// Normaliza todas las respuestas de error: las excepciones conocidas de Nest
// (BadRequestException, NotFoundException, errores del ValidationPipe, etc.)
// mantienen su status y mensaje tal cual. Los errores conocidos de Prisma se
// traducen con mapPrismaError. Cualquier otro error no controlado se convierte
// en un 500 genérico y el detalle real solo se loguea en el servidor, nunca
// se expone al cliente.
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionsFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const isHttpException = exception instanceof HttpException;
    const prismaError = isHttpException ? null : mapPrismaError(exception) ?? mapClientError(exception);

    const status = isHttpException
      ? exception.getStatus()
      : prismaError?.status ?? HttpStatus.INTERNAL_SERVER_ERROR;

    const message = isHttpException
      ? exception.getResponse()
      : prismaError?.message ?? 'Ocurrió un error inesperado. Intentá de nuevo más tarde.';

    if (!isHttpException && !prismaError) {
      this.logger.error(
        `${request.method} ${hideKeys(request.url)} -> error no controlado`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    // Aviso a Sentry (si está configurado) de lo que es una falla del sistema:
    // los errores no controlados y los 5xx a propósito (ej. "la base no
    // responde", "no se pudo comunicar con la DNIT"). Los 4xx son datos mal
    // cargados o pedidos inválidos, no fallas. Sin la parte "?…" de la URL.
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      reportUnexpectedError(exception, { method: request.method, path: request.path });
    }

    const body =
      typeof message === 'string'
        ? { statusCode: status, message }
        : { statusCode: status, ...message };

    response.status(status).json(body);
  }
}
