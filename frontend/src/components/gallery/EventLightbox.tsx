"use client";

import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { Eye, EyeOff } from "lucide-react";
import Lightbox, { useLightboxState, type CaptionsRef, type SlideImage } from "yet-another-react-lightbox";
import Captions from "yet-another-react-lightbox/plugins/captions";
import Counter from "yet-another-react-lightbox/plugins/counter";
import Thumbnails from "yet-another-react-lightbox/plugins/thumbnails";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/captions.css";
import "yet-another-react-lightbox/plugins/counter.css";
import "yet-another-react-lightbox/plugins/thumbnails.css";
import { eventPhotoUrls, eventTitle, fullPhoto, photoAlt, photoThumbnail } from "../../lib/gallery";
import type { GalleryImage } from "../../types";

/** `event`: el evento abierto, o null si se están recorriendo todas las portadas. */
export type GalleryView = { open: boolean; event: GalleryImage | null; slide: number };

const LABELS = {
  Lightbox: "Visor de fotos",
  "Photo gallery": "Fotos",
  Carousel: "Fotos",
  Slide: "Foto",
  "{index} of {total}": "{index} de {total}",
  Previous: "Anterior",
  Next: "Siguiente",
  Close: "Cerrar",
  Caption: "Descripción",
  Thumbnails: "Miniaturas",
};

export default function EventLightbox({ events, view, setView }: {
  events: GalleryImage[];
  view: GalleryView;
  setView: Dispatch<SetStateAction<GalleryView>>;
}) {
  const { open, event, slide } = view;

  // useMemo: el visor vuelve a la foto inicial cada vez que recibe una lista nueva.
  const slides = useMemo(() => {
    if (!event) {
      return events.map((e) => {
        const seeAll = e.photos?.length ? () => setView({ open: true, event: e, slide: 0 }) : undefined;
        return toSlide(e.imageUrl, photoAlt(e), { event: e, description: e.description, onSeeAll: seeAll });
      });
    }
    // La descripción cuenta lo que se ve en la portada: en las demás queda solo el título.
    const urls = eventPhotoUrls(event);
    return urls.map((url, i) =>
      toSlide(url, `${photoAlt(event)} (foto ${i + 1} de ${urls.length})`, { event, description: i === 0 ? event.description : null }),
    );
  }, [events, event, setView]);

  return (
    <Lightbox
      open={open}
      close={() => setView((v) => ({ ...v, open: false }))}
      index={slide}
      on={{ view: ({ index }) => setView((v) => (v.slide === index ? v : { ...v, slide: index })) }}
      slides={slides}
      plugins={event ? [Captions, Counter, Thumbnails] : [Captions, Counter]}
      // preload: cuántas fotos se adelantan a cada lado, y también cuántas miniaturas se ven.
      carousel={event ? { finite: true, preload: 3 } : undefined}
      captions={{ showToggle: true, descriptionMaxLines: 20 }}
      thumbnails={{ width: 84, height: 56, padding: 0, gap: 8, border: 2, borderRadius: 8 }}
      render={{ buttonCaptions: (captions) => <TextToggle {...captions} /> }}
      labels={LABELS}
      styles={{ root: { "--yarl__color_backdrop": "rgba(0, 0, 0, .9)" } }}
    />
  );
}

/**
 * Saca el texto de la foto o lo vuelve a mostrar. Mismo diseño que "Desliza para ver más" del
 * Inicio, con ese fondo en opaco: acá puede quedar encima de una foto.
 */
function TextToggle({ visible, show, hide }: CaptionsRef) {
  const { currentSlide } = useLightboxState();
  // Una foto sin texto no tiene nada para sacar.
  if (!currentSlide?.description) return null;

  const Icon = visible ? EyeOff : Eye;
  return (
    <button type="button" onClick={visible ? hide : show} className="self-center mr-1 flex items-center text-blue-400 text-sm font-medium animate-pulse bg-[#121d3e] px-4 py-2 rounded-full border border-blue-500/20 cursor-pointer">
      <span>{visible ? "Click para sacar texto" : "Click para ver texto"}</span>
      <Icon className="w-4 h-4 ml-2" />
    </button>
  );
}

type CaptionProps = { event: GalleryImage; description?: string | null; onSeeAll?: () => void };

function toSlide(url: string, alt: string, text: CaptionProps): SlideImage {
  // Sin nada que decir no va texto: si no, quedaría una franja vacía sobre la foto.
  const hasText = eventTitle(text.event) || text.description || text.onSeeAll;
  return { src: fullPhoto(url), thumbnail: photoThumbnail(url), alt, description: hasText ? <Caption {...text} /> : undefined };
}

/** El texto al pie de la foto. En el celular la descripción arranca corta, para no tapar la foto. */
function Caption({ event, description, onSeeAll }: CaptionProps) {
  const [expanded, setExpanded] = useState(false);
  const title = eventTitle(event);

  return (
    <div className="max-w-3xl mx-auto text-sm md:text-base leading-normal hyphens-none md:text-center">
      {title && <h2 className="font-bold text-[15px] md:text-lg leading-snug">{title}</h2>}
      {description && <p className={`mt-1 text-slate-200 ${expanded ? "" : "line-clamp-2 md:line-clamp-none"}`}>{description}</p>}
      {/* Unos 100 caracteres entran en los dos renglones: ahí no hay más para ver. */}
      {description && description.length > 100 && !expanded && (
        <button type="button" onClick={() => setExpanded(true)} className="md:hidden py-1 font-bold underline underline-offset-2 cursor-pointer">Ver más</button>
      )}
      {onSeeAll && (
        <button type="button" onClick={onSeeAll} className="mt-2 md:mt-3 block md:mx-auto h-9 px-4 rounded-full bg-white text-[#004080] text-sm font-bold cursor-pointer hover:bg-slate-100">
          Ver las {eventPhotoUrls(event).length} fotos de este evento
        </button>
      )}
    </div>
  );
}
