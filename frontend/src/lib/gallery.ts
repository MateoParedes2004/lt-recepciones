import { slugify } from "./site";
import type { GalleryImage } from "../types";

// Misma lista que backend/src/gallery/event-types.ts — si se agrega un tipo
// nuevo, hay que actualizar los dos lados (el backend valida contra la suya).
export const GALLERY_EVENT_TYPES = [
  "Bodas",
  "Cumpleaños de 15",
  "Cumpleaños",
  "Otros",
] as const;

export type GalleryEventType = (typeof GALLERY_EVENT_TYPES)[number];

/**
 * El tipo de una foto que no tiene uno propio (eventType null), que es lo normal:
 * la decoración no depende del evento, la misma mesa sirve para un cumpleaños, un
 * 15 o un evento empresarial.
 */
export const ANY_EVENT_TYPE = "Todo tipo de eventos";

/** "Cumpleaños de 15" → "cumpleanos-de-15", para /galeria/[tipo]. */
export function eventTypeSlug(eventType: string): string {
  return slugify(eventType);
}

/** El tipo de evento (con su capitalización real) que corresponde a un slug de la URL, o null si no es ninguno de los válidos. */
export function eventTypeFromSlug(slug: string): GalleryEventType | null {
  return GALLERY_EVENT_TYPES.find((t) => eventTypeSlug(t) === slug) ?? null;
}

/** Página dedicada de un tipo de evento: /galeria/bodas */
export function galleryTypePath(eventType: string): string {
  return `/galeria/${eventTypeSlug(eventType)}`;
}

/** Fotos de un tipo de evento específico, visibles. */
export function filterByEventType(images: GalleryImage[], eventType: GalleryEventType): GalleryImage[] {
  return images.filter((img) => img.eventType === eventType);
}

// El título que pone el servidor a una foto subida sin título. No dice nada de
// la foto, así que en la página se trata como si no tuviera.
const GENERIC_TITLE = "Evento LT Recepciones";

/** El título del evento, o null si nunca se le puso uno propio. */
export function eventTitle(event: GalleryImage): string | null {
  const title = event.title?.trim();
  return title && title !== GENERIC_TITLE ? title : null;
}

/** Texto alternativo de la foto: lo que leen los buscadores y los lectores de pantalla. */
export function photoAlt(event: GalleryImage): string {
  const title = eventTitle(event);
  if (title) return title;
  const type = event.eventType && event.eventType !== "Otros" ? event.eventType : ANY_EVENT_TYPE;
  return `Alquiler de mobiliario para ${type.toLowerCase()} en Asunción`;
}

/** Todas las fotos del evento, con la portada primero. */
export function eventPhotoUrls(event: GalleryImage): string[] {
  return [event.imageUrl, ...(event.photos ?? []).map((photo) => photo.imageUrl)];
}

/** Para el visor a pantalla completa: hasta 1920 px, en el formato más liviano que entienda el navegador. */
export const fullPhoto = (url: string) => cloudinaryVariant(url, "f_auto,q_auto,c_limit,w_1920,h_1920");

/** Miniatura recortada a 3:2. */
export const photoThumbnail = (url: string) => cloudinaryVariant(url, "f_auto,q_auto,c_fill,w_240,h_160");

/** La misma foto transformada por Cloudinary. Una dirección de otro lado se devuelve igual. */
function cloudinaryVariant(url: string, transformation: string): string {
  return url.replace(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)/, `$1${transformation}/`);
}
