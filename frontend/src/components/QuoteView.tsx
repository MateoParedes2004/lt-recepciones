"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { CalendarDays, CircleCheck, FileX2, Loader2, MapPin, MessageCircle, RotateCcw, Undo2, WifiOff } from "lucide-react";
import { getApiUrl, readApiError } from "../lib/api";
import { formatLongDate, linesFromRental } from "../lib/invoice";
import { formatPYG, whatsappLink } from "../lib/site";
import type { PublicQuote } from "../types";

// Presupuesto que abre el cliente desde el link que le mandan por WhatsApp
// (/presupuesto#clave). La clave va después del "#" porque esa parte el navegador
// no se la manda a nadie: no queda en registros, estadísticas ni avisos de errores.

const onHashChange = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};
const readToken = () => window.location.hash.slice(1);

// Fechas de calendario (medianoche UTC): leídas en UTC no se corren de día.
const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString("es-PY", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });

const PRIMARY = "w-full min-h-13 px-6 rounded-xl text-base font-bold text-white bg-blue-900 dark:bg-[#3b9dff] dark:text-slate-950 hover:bg-blue-800 dark:hover:bg-[#2b8ae6] transition-colors shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-wait";
const SECONDARY = "w-full min-h-12 px-6 rounded-xl text-[15px] font-bold text-blue-900 dark:text-[#3b9dff] bg-blue-50 dark:bg-slate-800 hover:bg-blue-100 dark:hover:bg-slate-700 transition-colors inline-flex items-center justify-center gap-2";

const WhatsappButton = ({ text, children }: { text: string; children: ReactNode }) => (
  <a href={whatsappLink(text)} target="_blank" rel="noopener noreferrer" className={SECONDARY}>
    <MessageCircle className="w-5 h-5" /> {children}
  </a>
);

/** Aviso que ocupa toda la página: cargando, ya no disponible o sin conexión. */
function Message({ icon, title, detail, children }: { icon: ReactNode; title: string; detail?: string; children?: ReactNode }) {
  // Reemplaza a una página más larga: quien estaba abajo, en el botón, vería solo el pie.
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, []);
  return (
    <div className="max-w-md mx-auto py-16 text-center text-slate-400 dark:text-slate-500">
      <div className="flex justify-center mb-5">{icon}</div>
      <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-slate-100">{title}</h1>
      {detail && <p className="mt-3 text-slate-600 dark:text-slate-400">{detail}</p>}
      {children && <div className="mt-8">{children}</div>}
    </div>
  );
}

const Loading = () => <Message icon={<Loader2 className="w-10 h-10 animate-spin" />} title="Cargando su presupuesto…" />;

export default function QuoteView() {
  // null en el servidor: la clave se conoce recién en el navegador.
  const token = useSyncExternalStore(onHashChange, readToken, () => null);
  return (
    <main className="min-h-screen bg-slate-50 dark:bg-slate-950 px-4 pt-8 pb-24">
      {token === null ? <Loading /> : <Quote key={token} token={token} />}
    </main>
  );
}

function Quote({ token }: { token: string }) {
  const url = `${getApiUrl()}/quotes/${encodeURIComponent(token)}`;
  const [quote, setQuote] = useState<PublicQuote | "loading" | "missing" | "failed">("loading");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) setQuote(await res.json());
      else setQuote(res.status === 404 ? "missing" : "failed");
    } catch {
      setQuote("failed");
    }
  }, [url]);

  useEffect(() => {
    // Carga desde el servidor al abrir: los setState ocurren al llegar la respuesta.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const accept = async (version: string) => {
    setSending(true);
    setNotice(null);
    try {
      const res = await fetch(`${url}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version }),
      });
      if (res.ok) setQuote(await res.json());
      else if (res.status === 404) setQuote("missing");
      else if (res.status === 409) {
        // Cambió mientras lo miraba: se le muestra como está ahora para que lo revise.
        setNotice(await readApiError(res));
        await load();
      } else throw new Error();
    } catch {
      setNotice("No pudimos registrar su aceptación. Intente de nuevo en un momento o escríbanos por WhatsApp.");
    } finally {
      setSending(false);
    }
  };

  if (quote === "loading") return <Loading />;
  if (quote === "missing") {
    return (
      <Message icon={<FileX2 className="w-12 h-12" />} title="Este presupuesto ya no está disponible" detail="Puede que haya vencido o que lo hayamos cambiado por otro. Escríbanos y se lo enviamos de nuevo.">
        <WhatsappButton text="Buenas. Abrí el link de mi presupuesto y ya no está disponible.">Escribirnos por WhatsApp</WhatsappButton>
      </Message>
    );
  }
  if (quote === "failed") {
    return (
      <Message icon={<WifiOff className="w-12 h-12" />} title="No pudimos cargar su presupuesto" detail="Revise su conexión e intente de nuevo.">
        <button type="button" onClick={() => { setQuote("loading"); load(); }} className={PRIMARY}>
          <RotateCcw className="w-5 h-5" /> Intentar de nuevo
        </button>
      </Message>
    );
  }

  const lines = linesFromRental(quote);
  const total = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const label = quote.number === null ? "Presupuesto" : `Presupuesto Nº ${quote.number}`;
  const confirmed = quote.status === "ACTIVO";
  const accepted = quote.acceptedAt !== null && !quote.changedSinceAccepted;

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-[27px] md:text-4xl font-serif font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">{label}</h1>
      <p className="mt-1 text-slate-600 dark:text-slate-400 wrap-anywhere">Para {quote.clientName}</p>

      <section className="mt-6 bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-5 md:p-6 space-y-3 text-[15px] text-slate-700 dark:text-slate-300 border-b border-slate-100 dark:border-slate-800">
          <Fact icon={<CalendarDays />} label="Fecha del evento">{formatDay(quote.eventDate)}</Fact>
          <Fact icon={<Undo2 />} label="Devolución">{formatDay(quote.returnDate)}</Fact>
          {quote.city && <Fact icon={<MapPin />} label="Ciudad de entrega">{quote.city.name}</Fact>}
        </div>
        <ul className="px-5 md:px-6 divide-y divide-slate-100 dark:divide-slate-800">
          {lines.map((l, i) => (
            <li key={i} className="py-3.5 flex justify-between gap-4">
              <div className="min-w-0">
                <p className="font-bold text-slate-900 dark:text-slate-100 wrap-anywhere">{l.description}</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">{l.quantity} × {formatPYG(l.unitPrice)}</p>
              </div>
              <p className="shrink-0 font-bold text-slate-900 dark:text-slate-100 tabular-nums">{formatPYG(l.quantity * l.unitPrice)}</p>
            </li>
          ))}
        </ul>
        <div className="px-5 md:px-6 py-5 flex justify-between items-center gap-4 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800">
          <p className="font-bold text-slate-700 dark:text-slate-300">Total</p>
          <p className="text-2xl font-bold text-[#004080] dark:text-[#3b9dff] tabular-nums">{formatPYG(total)}</p>
        </div>
      </section>
      <p className="mt-3 text-sm text-center text-slate-500 dark:text-slate-400">Precios en guaraníes con IVA incluido.</p>

      <div className="mt-6 space-y-3">
        {confirmed || accepted ? (
          <div role="status" className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200 flex gap-3">
            <CircleCheck className="w-6 h-6 shrink-0" />
            <div>
              <p className="font-bold">{confirmed ? "Su reserva está confirmada" : "Presupuesto aceptado"}</p>
              <p className="mt-1 text-[15px]">
                {confirmed
                  ? "Los productos ya están reservados para estas fechas. Muchas gracias por elegirnos."
                  : `Recibimos su aceptación el ${formatLongDate(quote.acceptedAt!)}. Le escribiremos para confirmar la disponibilidad y su reserva.`}
              </p>
            </div>
          </div>
        ) : (
          <>
            {(notice || quote.changedSinceAccepted) && (
              <p role="alert" className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[15px] text-amber-900 dark:text-amber-200">
                {notice ?? "El presupuesto cambió después de que lo aceptó. Revíselo y, si está de acuerdo, acéptelo de nuevo."}
              </p>
            )}
            <button type="button" onClick={() => accept(quote.version)} disabled={sending} className={PRIMARY}>
              {sending ? <><Loader2 className="w-5 h-5 animate-spin" /> Enviando…</> : "Acepto el presupuesto"}
            </button>
            <p className="text-sm text-center text-slate-500 dark:text-slate-400">Al aceptarlo nos avisa que está de acuerdo. Después le escribimos para confirmar la disponibilidad y su reserva.</p>
          </>
        )}
        <WhatsappButton text={accepted && !confirmed ? `Buenas. Acepté el ${label} y quiero confirmar la reserva.` : `Buenas. Tengo una consulta sobre el ${label}.`}>
          {accepted && !confirmed ? "Avisar por WhatsApp" : "Consultar por WhatsApp"}
        </WhatsappButton>
      </div>
    </div>
  );
}

function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 [&_svg]:w-5 [&_svg]:h-5 [&_svg]:shrink-0 [&_svg]:text-[#004080] dark:[&_svg]:text-[#3b9dff]">
      {icon}
      <div className="min-w-0">
        <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
        <p className="font-bold first-letter:uppercase wrap-anywhere">{children}</p>
      </div>
    </div>
  );
}
