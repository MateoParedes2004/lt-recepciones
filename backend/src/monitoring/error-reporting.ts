import { Logger } from '@nestjs/common';
import { makeDsn } from '@sentry/core';
import * as Sentry from '@sentry/node';

/**
 * Aviso de errores inesperados del backend a Sentry (sentry.io).
 *
 * Sin SENTRY_DSN no hace nada (igual que el aviso por mail con Resend): los
 * errores siguen quedando solo en el registro de Render. Con SENTRY_DSN,
 * Sentry manda un mail cuando aparece un error nuevo.
 *
 * Qué se manda y qué NO:
 *  - Sí: el error con su "stack" (en qué parte del código falló), el método y
 *    la ruta del pedido (ej. "POST /rentals"), y la versión desplegada.
 *  - No: el contenido de los pedidos (nombres, teléfonos, contraseñas),
 *    encabezados, cookies, IPs ni datos de usuarios. Se configura sin las
 *    integraciones automáticas que los juntarían y, por las dudas,
 *    `scrubEvent` los borra antes de enviar.
 *  - Solo errores inesperados (los 500 y los que tiran abajo el proceso): un
 *    400 por un dato mal cargado o un 404 no son fallas del sistema.
 *
 * Tope de envíos: si Aiven se cae, CADA pedido falla; sin tope, en minutos se
 * agotaría el cupo gratis de Sentry (5.000 errores por mes). Se mandan como
 * máximo MAX_EVENTS_PER_MINUTE por minuto; el resto queda en el registro.
 */

export const MAX_EVENTS_PER_MINUTE = 20;

const logger = new Logger('ErrorReporting');
let enabled = false;

/** Permite `limit` eventos por ventana de `windowMs`; el resto se descarta hasta la ventana siguiente. */
export function createRateLimiter(
  limit: number,
  windowMs: number,
  now: () => number = Date.now,
): () => boolean {
  let windowStart = now();
  let count = 0;
  return () => {
    const current = now();
    if (current - windowStart >= windowMs) {
      windowStart = current;
      count = 0;
    }
    if (count >= limit) return false;
    count += 1;
    return true;
  };
}

let allowEvent = createRateLimiter(MAX_EVENTS_PER_MINUTE, 60_000);

// Escuchas que Sentry agrega al proceso (errores sin capturar). Se recuerdan
// solo para que las pruebas puedan sacarlos: si quedaran, un error de OTRA
// prueba en el mismo proceso de Jest lo cerraría (modo "strict").
type ProcessListener = (...args: unknown[]) => void;
const PROCESS_EVENTS = ['uncaughtException', 'unhandledRejection'];
const processEvents = process as NodeJS.EventEmitter;
let addedProcessListeners: { name: string; listener: ProcessListener }[] = [];

/**
 * Qué junta Sentry por su cuenta: NADA que pueda tener datos de personas.
 * `satisfies ExhaustiveDataCollection` hace que el build FALLE si una
 * actualización de Sentry agrega una categoría nueva: así nunca empieza a
 * mandar algo nuevo sin que se decida a propósito acá.
 * (Las líneas de código alrededor del error sí se mandan: son código nuestro.)
 */
export const NO_PERSONAL_DATA = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  // Los valores de las variables en el momento del error podrían ser los
  // datos de un cliente (nombre, teléfono): no se mandan.
  stackFrameVariables: false,
  frameContextLines: 5,
} satisfies Sentry.ExhaustiveDataCollection;

/** Borra del evento todo lo que pueda tener datos de personas, antes de enviarlo. */
export function scrubEvent<T extends Sentry.ErrorEvent>(event: T): T {
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.query_string;
  }
  delete event.user;
  return event;
}

/** Arranca el aviso de errores si hay SENTRY_DSN. Devuelve si quedó activo. */
export function initErrorReporting(
  env: NodeJS.ProcessEnv = process.env,
  // Solo para las pruebas: un transporte falso que no manda nada por internet.
  transport?: Sentry.NodeOptions['transport'],
): boolean {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn) {
    logger.warn(
      'SENTRY_DSN no configurada: los errores inesperados solo quedan en el registro (no llega aviso por mail).',
    );
    return false;
  }
  // Con un DSN mal copiado, Sentry se desactiva solo y en silencio: nunca
  // llegaría un aviso y nadie se enteraría. Se valida acá y se dice claro.
  if (!makeDsn(dsn)) {
    logger.error(
      'SENTRY_DSN no es válida: el aviso de errores queda DESACTIVADO. Copiala de nuevo desde Sentry (Settings → Client Keys (DSN)).',
    );
    return false;
  }
  const listenersBefore = PROCESS_EVENTS.map((name) =>
    processEvents.listeners(name),
  );
  Sentry.init({
    dsn,
    environment:
      env.SENTRY_ENVIRONMENT?.trim() ||
      (env.RENDER ? 'production' : 'development'),
    // Render define RENDER_GIT_COMMIT: así cada error dice en qué versión pasó.
    release: env.RENDER_GIT_COMMIT || undefined,
    dataCollection: NO_PERSONAL_DATA,
    // Sin las integraciones automáticas (que juntan pedidos, consola, etc.):
    // solo lo necesario para reportar errores.
    defaultIntegrations: false,
    integrations: [
      Sentry.onUncaughtExceptionIntegration(),
      // "strict": avisa y cierra el proceso, igual que Node sin Sentry (Render
      // lo reinicia). El modo por defecto ("warn") lo dejaría andando en un
      // estado dudoso: activar Sentry no debe cambiar cómo reacciona el server.
      Sentry.onUnhandledRejectionIntegration({ mode: 'strict' }),
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
    ],
    beforeSend: (event) => (allowEvent() ? scrubEvent(event) : null),
    ...(transport ? { transport } : {}),
  });
  addedProcessListeners = PROCESS_EVENTS.flatMap((name, i) =>
    (processEvents.listeners(name) as ProcessListener[])
      .filter((listener) => !listenersBefore[i].includes(listener))
      .map((listener) => ({ name, listener })),
  );
  enabled = true;
  logger.log('Aviso de errores a Sentry activado.');
  return true;
}

/**
 * Los links secretos (calendario, presupuesto) llevan su clave en la ruta: quien
 * la tenga ve datos de clientes, así que no se escribe en ningún registro.
 */
export const hideKeys = (path: string): string =>
  path.replace(/[\w-]{32,}/g, ':clave');

/**
 * Reporta un error inesperado de un pedido HTTP. `path` va sin la parte de
 * "?…" (puede traer texto buscado por un visitante).
 */
export function reportUnexpectedError(
  error: unknown,
  request: { method: string; path: string },
): void {
  if (!enabled) return;
  const path = hideKeys(request.path);
  Sentry.withScope((scope) => {
    scope.setTag('method', request.method);
    scope.setTag('route', path);
    scope.setContext('pedido', { method: request.method, path });
    Sentry.captureException(error);
  });
}

/**
 * Reporta un error que va a cerrar el proceso (ej. el servidor no pudo
 * arrancar) y espera hasta 2 s a que salga el aviso antes de cerrar.
 */
export async function reportFatalError(error: unknown): Promise<void> {
  if (!enabled) return;
  Sentry.captureException(error);
  await Sentry.flush(2_000);
}

/** Solo para las pruebas: vuelve al estado inicial. */
export function resetErrorReportingForTests(limiter?: () => boolean): void {
  for (const { name, listener } of addedProcessListeners) {
    processEvents.removeListener(name, listener);
  }
  addedProcessListeners = [];
  enabled = false;
  allowEvent = limiter ?? createRateLimiter(MAX_EVENTS_PER_MINUTE, 60_000);
}
