import { Metadata } from "next";
import GalleryBrowser from "../../components/gallery/GalleryBrowser";
import { getGallery } from "../../lib/catalog";
import { baseOpenGraph } from "../../lib/site";

export const revalidate = 60;

// Nombra los eventos que la gente busca: casi ninguna foto tiene un tipo propio
// (ver ANY_EVENT_TYPE en lib/gallery.ts), así que esta página responde por todos.
const TITLE = "Fotos de Eventos en Asunción: Cumpleaños, 15 Años, Bodas y Empresas";
const DESCRIPTION =
  "Fotos reales de eventos que equipamos en Asunción: copas, platos, mantelería y sillas para cumpleaños, 15 años, casamientos y eventos empresariales.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/galeria" },
  openGraph: {
    ...baseOpenGraph,
    title: `${TITLE} | LT Recepciones`,
    description: DESCRIPTION,
    url: "/galeria",
  },
};

export default async function GaleriaPage() {
  const images = await getGallery();
  return <GalleryBrowser images={images} />;
}
