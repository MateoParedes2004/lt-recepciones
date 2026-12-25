// Los mismos topes que controla el servidor (multer-image.config.ts y
// gallery.controller.ts). Se revisan antes de subir porque el servidor rechaza
// el lote entero sin decir cuál es la foto que se pasa.
const MAX_PHOTOS = 20;
const MAX_MB = 5;

export const PHOTO_LIMITS = `Hasta ${MAX_PHOTOS} fotos por vez, de ${MAX_MB} MB cada una como máximo.`;

/** Por qué no se pueden subir estas fotos, o null si están bien. */
export function photosProblem(files: File[]): string | null {
  if (files.length > MAX_PHOTOS) {
    return `Se pueden subir hasta ${MAX_PHOTOS} fotos por vez y elegiste ${files.length}.`;
  }
  const heavy = files.filter((file) => file.size > MAX_MB * 1024 * 1024);
  if (heavy.length > 0) {
    return `No se subió ninguna: cada foto puede pesar hasta ${MAX_MB} MB y se ${heavy.length === 1 ? "pasa" : "pasan"} ${heavy.map((file) => file.name).join(", ")}.`;
  }
  return null;
}
