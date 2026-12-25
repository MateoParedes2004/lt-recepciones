import { ImagesIcon } from "@phosphor-icons/react";
import { eventPhotoUrls } from "../../lib/gallery";
import type { GalleryImage } from "../../types";

/** "5 fotos" sobre la portada: avisa que el evento tiene más para ver. Con una sola foto no aparece. */
export default function PhotoCountBadge({ event }: { event: GalleryImage }) {
  const total = eventPhotoUrls(event).length;
  if (total < 2) return null;

  return (
    <span className="absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-slate-950/70 text-white text-xs font-bold pointer-events-none">
      <ImagesIcon weight="light" className="w-4 h-4" aria-hidden /> {total} fotos
    </span>
  );
}
