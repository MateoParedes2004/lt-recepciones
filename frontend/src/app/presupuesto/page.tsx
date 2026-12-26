import type { Metadata } from "next";
import QuoteView from "../../components/QuoteView";
import { baseOpenGraph } from "../../lib/site";

const TITLE = "Su presupuesto";
const DESCRIPTION = "Vea el detalle de su presupuesto y acéptelo en línea.";

// Es lo que muestra WhatsApp al pegar el link: nunca datos del cliente.
export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  robots: { index: false, follow: false },
  // Sin canonical: al compartir la página, el celular mandaría esa dirección, sin la clave del link.
  alternates: {},
  openGraph: { ...baseOpenGraph, title: `${TITLE} | LT Recepciones`, description: DESCRIPTION },
};

export default function PresupuestoPage() {
  return <QuoteView />;
}
