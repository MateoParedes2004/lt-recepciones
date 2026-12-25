"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { GALLERY_EVENT_TYPES } from "../../lib/gallery";
import type { GalleryImage } from "../../types";
import EventGalleryGrid from "./EventGalleryGrid";

// Mismas pestañas de "rubro" que el catálogo (chipBase/chipOn/chipOff), para
// que se sientan como el mismo sitio aunque filtren fotos en vez de productos.
const chipBase = "shrink-0 h-9 px-4 rounded-full text-[13px] font-bold whitespace-nowrap border transition-colors cursor-pointer";
const chipOn = "text-white border-transparent bg-[linear-gradient(135deg,#0d4a8a,#00294f)] shadow-sm";
const chipOff = "bg-white/10 text-slate-200 border-white/15 hover:border-[#3b9dff] hover:text-white";

/** "Todo" + cada tipo que de verdad tiene al menos una foto visible. */
function tabsFrom(images: GalleryImage[]): string[] {
  const present = GALLERY_EVENT_TYPES.filter((t) => images.some((img) => img.eventType === t));
  return ["Todo", ...present];
}

export default function GalleryBrowser({ images }: { images: GalleryImage[] }) {
  const tabs = useMemo(() => tabsFrom(images), [images]);
  const [active, setActive] = useState("Todo");
  const visible = useMemo(
    () => (active === "Todo" ? images : images.filter((img) => img.eventType === active)),
    [images, active],
  );

  // "dark": esta página es siempre oscura, también con el sitio en modo claro.
  return (
    <main className="dark min-h-screen bg-slate-950 pt-8 pb-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Link href="/" className="inline-flex items-center text-sm font-medium text-slate-400 hover:text-white transition-colors mb-6">
          <ArrowLeft className="w-4 h-4 mr-1.5" /> Volver al inicio
        </Link>

        <header className="mb-8 max-w-2xl">
          <h1 className="text-[27px] md:text-[40px] leading-tight font-serif font-extrabold text-white tracking-tight">
            Galería de eventos
          </h1>
          <p className="text-[14px] md:text-base text-slate-400 mt-3 leading-relaxed">
            Montajes reales hechos con nuestro mobiliario en Asunción y Gran Asunción. La misma vajilla, mantelería y sillas se adaptan a cumpleaños, XV años, casamientos, eventos empresariales y cualquier celebración.
          </p>
        </header>

        {tabs.length > 2 && (
          <div className="flex gap-2 overflow-x-auto pb-6 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]" role="group" aria-label="Filtrar por tipo de evento">
            {tabs.map((tab) => (
              <button
                key={tab}
                type="button"
                aria-pressed={active === tab}
                onClick={() => setActive(tab)}
                className={`${chipBase} ${active === tab ? chipOn : chipOff}`}
              >
                {tab}
              </button>
            ))}
          </div>
        )}

        {visible.length === 0 ? (
          <p className="text-slate-400 py-16 text-center">Todavía no hay fotos para este tipo de evento.</p>
        ) : (
          <EventGalleryGrid images={visible} />
        )}
      </div>
    </main>
  );
}
