import type { Rental } from "../types";
import { DAY_MS, dayOf, formatGs, paraguayTodayIdx } from "./admin-metrics";
import { describeWithColor } from "./manteles";
import { balanceOf, paidOf } from "./payments";
import { BUSINESS } from "./site";

// Mensajes de WhatsApp ya escritos para el cliente (de usted). Funciones puras:
// el panel solo abre WhatsApp con el texto y el dueño lo revisa antes de enviar.

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** "sábado 24/12". Las fechas del alquiler son de calendario (medianoche UTC). */
function dayLabel(day: number): string {
  const d = new Date(day * DAY_MS);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${WEEKDAYS[d.getUTCDay()]} ${dd}/${mm}`;
}

const oneLine = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

function greeting(r: Rental): string {
  const firstName = oneLine(r.clientName).split(" ")[0];
  return firstName ? `Buenas, ${firstName}.` : "Buenas.";
}

/** "Salón Los Lapachos, Luque" (lo que haya cargado). Sin punto final: la frase pone el suyo. */
function placeOf(r: Rental): string {
  return [oneLine(r.deliveryAddress), oneLine(r.city?.name)].filter(Boolean).join(", ").replace(/[.\s]+$/, "");
}

/** "de 10:00 a 12:00" / "desde las 10:00" / "hasta las 12:00" / "" sin horario. */
function windowShort(from?: string | null, to?: string | null): string {
  if (from && to) return `de ${from} a ${to}`;
  if (from) return `desde las ${from}`;
  if (to) return `hasta las ${to}`;
  return "";
}

/** " entre las 10:00 y las 12:00" / " desde las 10:00" / " hasta las 12:00" / "". */
function windowPhrase(from?: string | null, to?: string | null): string {
  if (from && to) return ` entre las ${from} y las ${to}`;
  return from || to ? ` ${windowShort(from, to)}` : "";
}

function moneyOf(r: Rental): { total: number; paid: number; balance: number } {
  const total = Math.floor(Number(r.totalPrice) || 0);
  const paid = paidOf(r);
  return { total, paid, balance: balanceOf(total, paid) };
}

/** Confirmación de reserva: fechas, lugar, productos, total y lo que falta pagar. */
export function confirmationMessage(r: Rental): string {
  const delivery = windowShort(r.deliveryWindowFrom, r.deliveryWindowTo);
  const pickup = windowShort(r.pickupWindowFrom, r.pickupWindowTo);
  const place = placeOf(r);
  const { total, paid, balance } = moneyOf(r);
  const lines = [
    `${greeting(r)} Le confirmamos su reserva en ${BUSINESS.name}:`,
    `📅 Entrega: ${dayLabel(dayOf(r.eventDate))}${delivery ? `, ${delivery}` : ""}`,
    `📅 Retiro: ${dayLabel(dayOf(r.returnDate))}${pickup ? `, ${pickup}` : ""}`,
  ];
  if (place) lines.push(`📍 ${place}`);
  for (const item of r.items ?? []) lines.push(`• ${item.quantity} ${describeWithColor(item.product?.name ?? "producto", item.color)}`);
  lines.push(`Total: ${formatGs(total)}`);
  if (balance === 0 && total > 0) lines.push("Pagado en su totalidad.");
  else if (paid > 0) lines.push(`Pagado: ${formatGs(paid)} · Saldo: ${formatGs(balance)}`);
  lines.push("Muchas gracias por elegirnos.");
  return lines.join("\n");
}

/** El link para que el cliente vea su presupuesto y lo acepte. */
export function quoteLinkMessage(r: Rental, url: string): string {
  return [
    `${greeting(r)} Le enviamos su presupuesto de ${BUSINESS.name}:`,
    url,
    "Ahí puede ver el detalle y, si está de acuerdo, aceptarlo.",
    "Si desea cambiar algo, por favor avísenos por este medio. Muchas gracias.",
  ].join("\n");
}

/** "hoy sábado 24/12" / "mañana sábado 24/12" / "el sábado 24/12". */
function whenLabel(day: number, today: number): string {
  if (day === today) return `hoy ${dayLabel(day)}`;
  if (day === today + 1) return `mañana ${dayLabel(day)}`;
  return `el ${dayLabel(day)}`;
}

/**
 * Recordatorio de la entrega; si la entrega ya pasó, del retiro. null si las
 * dos fechas ya pasaron (no hay nada que recordar).
 */
export function reminderMessage(r: Rental, now: number = Date.now()): string | null {
  const today = paraguayTodayIdx(now);
  const eventDay = dayOf(r.eventDate);
  const returnDay = dayOf(r.returnDate);
  const place = placeOf(r);
  const at = place ? ` en ${place}` : "";
  let sentence: string;
  if (eventDay >= today) {
    sentence = `Le recordamos que ${whenLabel(eventDay, today)} le entregamos su pedido${windowPhrase(r.deliveryWindowFrom, r.deliveryWindowTo)}${at}.`;
  } else if (returnDay >= today) {
    sentence = `Le recordamos que ${whenLabel(returnDay, today)} pasamos a retirar los productos${windowPhrase(r.pickupWindowFrom, r.pickupWindowTo)}${at}.`;
  } else {
    return null;
  }
  const { balance } = moneyOf(r);
  const lines = [`${greeting(r)} ${sentence}`];
  if (balance > 0) lines.push(`El saldo pendiente es de ${formatGs(balance)}.`);
  lines.push("Si necesita algún cambio, por favor avísenos por este medio.", `Muchas gracias, ${BUSINESS.name}.`);
  return lines.join("\n");
}
