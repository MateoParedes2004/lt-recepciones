"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { GalleryImage } from "../../types";
import type { GalleryView } from "./EventLightbox";

// Se difiere porque solo hace falta si el visitante abre una foto.
const EventLightbox = dynamic(() => import("./EventLightbox"), { ssr: false });

/**
 * El visor a pantalla completa de la galería, el mismo en el Home y en /galeria.
 * Un evento con más fotos se abre con las suyas; uno con una sola se abre dentro
 * del recorrido por todas las portadas de `events`.
 */
export function useEventLightbox(events: GalleryImage[]) {
  const [view, setView] = useState<GalleryView>({ open: false, event: null, slide: 0 });

  const openEvent = (index: number) => {
    const event = events[index];
    setView(event.photos?.length ? { open: true, event, slide: 0 } : { open: true, event: null, slide: index });
  };

  return { openEvent, lightbox: <EventLightbox events={events} view={view} setView={setView} /> };
}
