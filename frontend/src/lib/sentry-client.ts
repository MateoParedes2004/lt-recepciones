// Solo lo que usa error-reporting.ts, importado por nombre: así el navegador
// descarga únicamente estas funciones de Sentry (y recién cuando hay un error,
// porque error-reporting.ts carga este archivo con import() dinámico).
export {
  captureException,
  dedupeIntegration,
  init,
  linkedErrorsIntegration,
  withScope,
} from "@sentry/browser";
export { makeDsn } from "@sentry/core";
