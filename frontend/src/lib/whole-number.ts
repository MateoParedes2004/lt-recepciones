import type { ChangeEvent } from "react";

/**
 * onChange de un campo numérico de guaraníes o de cantidad (siempre enteros).
 * Con la página en español, el navegador entrega "150.000" o "150,000" como
 * "150.000", que se leía como 150. Sacando el punto queda lo que se quiso
 * escribir (150000) y el campo lo muestra así mientras se escribe. Un texto a
 * medio escribir que no es número (ej. "150." o "1e") llega vacío con
 * badInput: se ignora y queda el último valor válido.
 */
export const onWholeNumber = (set: (value: string) => void) => (e: ChangeEvent<HTMLInputElement>) => {
  if (!e.target.validity.badInput) set(e.target.value.replace(/\./g, ""));
};
