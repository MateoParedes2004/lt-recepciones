"use client";

import { useEffect } from "react";
import { isErrorReportingConfigured, isOwnScriptError, reportClientError } from "../lib/error-reporting";

// Escucha los errores que se escapan de React (un botón que falla, una
// promesa sin manejar) y los avisa a Sentry. No dibuja nada. Solo cuenta los
// errores de los scripts propios del sitio: los de extensiones del navegador o
// del navegador interno de Instagram/Facebook son ruido que no podemos arreglar.
export default function ErrorReporter() {
  useEffect(() => {
    if (!isErrorReportingConfigured()) return;

    const onError = (event: ErrorEvent) => {
      const error: unknown = event.error;
      const stack = error instanceof Error ? error.stack : undefined;
      if (!isOwnScriptError(event.filename, stack)) return;
      reportClientError(error ?? new Error(event.message), "ventana");
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const reason: unknown = event.reason;
      // Sin rastro de un script propio (ej. "Failed to fetch" por mala señal
      // del celular) no hay nada que arreglar en el código.
      if (!(reason instanceof Error) || !isOwnScriptError(undefined, reason.stack)) return;
      reportClientError(reason, "promesa");
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
