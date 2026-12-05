/**
 * Links de Google Maps a partir de coordenadas. Usan "Maps URLs", que es
 * gratis y no necesita clave: abren la app de Maps en el celular o la web en
 * la computadora. https://developers.google.com/maps/documentation/urls
 */

/** El punto marcado en el mapa. */
export const mapsPointUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/**
 * Indicaciones para llegar manejando. Sin origen: Maps arranca desde donde
 * está el celular, que es lo que necesita el que sale a entregar.
 */
export const mapsDirectionsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;

/**
 * El primer link http/https de lo que se pegó (un link solo, o el mensaje
 * entero de WhatsApp "Ubicación: https://maps.app.goo.gl/…"). null si no hay.
 */
export function extractLink(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  return match ? match[0].replace(/[).,;]+$/, "").slice(0, 2000) : null;
}

/** Solo se abre un link que sea http/https (nunca "javascript:" u otros). */
export const isSafeLink = (url: string | null | undefined): url is string => !!url && /^https?:\/\//i.test(url);

/** "7,4 km" con la coma decimal de Paraguay. */
export const formatKm = (km: number) =>
  `${km.toLocaleString("es-PY", { maximumFractionDigits: 1 })} km`;
