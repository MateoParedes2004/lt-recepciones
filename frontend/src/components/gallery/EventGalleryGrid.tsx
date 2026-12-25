"use client";

import Image from "next/image";
import { eventTitle, photoAlt } from "../../lib/gallery";
import type { GalleryImage } from "../../types";
import PhotoCountBadge from "./PhotoCountBadge";
import { useEventLightbox } from "./useEventLightbox";

// Grilla + visor de /galeria y de las páginas por tipo de evento. El título y la
// descripción van como texto de la página (no solo al pasar el mouse): junto con
// el alt son la señal de SEO de imágenes que de verdad importa (ver
// investigación), no un schema de galería.
export default function EventGalleryGrid({ images }: { images: GalleryImage[] }) {
  const { openEvent, lightbox } = useEventLightbox(images);

  if (images.length === 0) return null;

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-6 md:gap-x-4 md:gap-y-8">
        {images.map((img, index) => {
          const title = eventTitle(img);
          return (
            <figure key={img.id} className="group relative">
              {/* El after estira el botón: tocar el texto también abre el evento. */}
              <button type="button" onClick={() => openEvent(index)} className="block w-full cursor-pointer after:absolute after:inset-0 after:z-30">
                <span className="relative block rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 aspect-square">
                  <Image
                    src={img.imageUrl}
                    alt={photoAlt(img)}
                    fill
                    className="object-cover group-hover:scale-105 transition-transform duration-700 ease-in-out"
                    sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                  />
                  <PhotoCountBadge event={img} />
                </span>
              </button>
              {(title || img.description) && (
                <figcaption className="mt-3">
                  {title && <h2 className="font-serif font-bold text-[13px] md:text-[15px] leading-snug text-slate-900 dark:text-slate-100">{title}</h2>}
                  {img.description && <p className="mt-1 text-xs md:text-[13px] leading-relaxed text-slate-600 dark:text-slate-400 line-clamp-3">{img.description}</p>}
                </figcaption>
              )}
            </figure>
          );
        })}
      </div>

      {lightbox}
    </>
  );
}
