// Aviso de errores del navegador a Sentry (sitio público y panel).
//
// - Sin NEXT_PUBLIC_SENTRY_DSN (Vercel) no hace nada: ni carga la librería.
// - La librería de Sentry se descarga recién cuando ocurre el primer error:
//   el sitio no pesa más para nadie mientras todo funciona bien.
// - Nunca se envían datos personales: ni la dirección completa con "?…", ni
//   cookies, ni lo que la persona escribió. Solo el error, la página (sin
//   "?…"), si fue en el panel o en el sitio, y el navegador.
// - Máximo MAX_EVENTS_PER_MINUTE avisos por minuto por pestaña: un error que
//   se repite en bucle no agota el plan gratuito de Sentry.
import type { ErrorEvent, ExhaustiveDataCollection } from "@sentry/browser";
import { isLikelyBot } from "./track";

const MAX_EVENTS_PER_MINUTE = 10;

// Next reemplaza estas variables por su valor al compilar (tienen que
// escribirse así, completas). Las de VERCEL las pone Vercel solo.
const DSN = (process.env.NEXT_PUBLIC_SENTRY_DSN ?? "").trim();
const ENVIRONMENT =
  process.env.NEXT_PUBLIC_VERCEL_ENV || (process.env.NODE_ENV === "production" ? "production" : "development");
const RELEASE = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || undefined;

const NO_PERSONAL_DATA = {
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
  stackFrameVariables: false,
  frameContextLines: 5,
} satisfies ExhaustiveDataCollection;

type SentryModule = typeof import("./sentry-client");

let sentry: Promise<SentryModule | null> | null = null;
let sentTimes: number[] = [];

function allowEvent(now = Date.now()): boolean {
  sentTimes = sentTimes.filter((t) => now - t < 60_000);
  if (sentTimes.length >= MAX_EVENTS_PER_MINUTE) return false;
  sentTimes.push(now);
  return true;
}

const withoutQuery = (url: string | undefined) => url?.replace(/[?#].*$/, "");

function scrubEvent(event: ErrorEvent): ErrorEvent {
  delete event.request;
  delete event.user;
  delete event.breadcrumbs;
  // Cada línea del rastro trae la dirección del script: sin la parte "?…"
  // (un script dentro de la página traería la dirección completa, con lo que
  // haya en "?…"; y Vercel agrega "?dpl=…" que partiría un mismo error en
  // varios grupos distintos en Sentry).
  for (const value of event.exception?.values ?? []) {
    for (const frame of value.stacktrace?.frames ?? []) {
      frame.filename = withoutQuery(frame.filename);
      frame.abs_path = withoutQuery(frame.abs_path);
    }
  }
  return event;
}

function loadSentry(): Promise<SentryModule | null> {
  sentry ??= (async () => {
    try {
      const Sentry = await import("./sentry-client");
      // Un DSN mal copiado apaga Sentry en silencio: se avisa en la consola.
      if (!Sentry.makeDsn(DSN)) {
        console.error("NEXT_PUBLIC_SENTRY_DSN no es válida: el aviso de errores queda desactivado.");
        return null;
      }
      Sentry.init({
        dsn: DSN,
        environment: ENVIRONMENT,
        release: RELEASE,
        dataCollection: NO_PERSONAL_DATA,
        // Sin los agregados automáticos (registro de clics, consola, avisos de
        // scripts ajenos como extensiones o el navegador de Instagram): los
        // errores se mandan solo desde reportClientError.
        defaultIntegrations: false,
        integrations: [Sentry.dedupeIntegration(), Sentry.linkedErrorsIntegration()],
        beforeSend: (event) => scrubEvent(event),
      });
      return Sentry;
    } catch {
      // Sin conexión o bloqueado por un bloqueador de anuncios: no se insiste.
      return null;
    }
  })();
  return sentry;
}

function currentZone(): "panel" | "sitio" {
  const { hostname, pathname } = window.location;
  if (hostname.startsWith("panel.")) return "panel";
  return pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/iniciar-sesion")
    ? "panel"
    : "sitio";
}

export function isErrorReportingConfigured(): boolean {
  return DSN !== "";
}

/**
 * Avisa a Sentry de un error del navegador. Nunca lanza ni demora la página:
 * si Sentry no está configurado, no carga o el error se repite demasiado,
 * simplemente no hace nada.
 */
export function reportClientError(error: unknown, origin: string, digest?: string): void {
  if (!DSN || typeof window === "undefined" || isLikelyBot() || !allowEvent()) return;
  const zone = currentZone();
  const page = window.location.pathname;
  void loadSentry().then((Sentry) => {
    if (!Sentry) return;
    Sentry.withScope((scope) => {
      scope.setTag("zona", zone);
      scope.setTag("origen", origin);
      scope.setTag("pagina", page);
      if (digest) scope.setTag("digest", digest);
      scope.setContext("navegador", { userAgent: navigator.userAgent });
      Sentry.captureException(error);
    });
  });
}

/**
 * true si el error salió de un script propio del sitio (no de una extensión
 * del navegador, del navegador interno de Instagram/Facebook o de otro sitio).
 */
export function isOwnScriptError(source: string | undefined, stack: string | undefined): boolean {
  const origin = window.location.origin;
  if (source && (source.startsWith(origin) || source.startsWith("/_next/"))) return true;
  return !!stack && (stack.includes(`${origin}/_next/`) || stack.includes("/_next/static/"));
}
