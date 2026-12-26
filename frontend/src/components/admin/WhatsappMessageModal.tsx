"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, MessageCircle, X } from "lucide-react";
import type { Rental } from "../../types";
import { toWhatsappNumber, whatsappLinkTo } from "../../lib/site";
import { confirmationMessage, quoteLinkMessage, reminderMessage } from "../../lib/whatsapp-messages";
import { dayOf, paraguayTodayIdx } from "../../lib/admin-metrics";
import { useToast } from "./ToastProvider";

type Kind = "confirmacion" | "recordatorio";

// Elegir uno de los mensajes ya escritos, verlo y abrir WhatsApp con él (el
// envío lo hace el dueño desde WhatsApp, donde todavía lo puede corregir).
// Con quoteUrl hay un solo mensaje: el que envía el link del presupuesto.
export default function WhatsappMessageModal({ rental, quoteUrl, onClose }: { rental: Rental; quoteUrl?: string; onClose: () => void }) {
  const toast = useToast();
  const [now] = useState(() => Date.now());
  const reminder = reminderMessage(rental, now);
  const confirmation = confirmationMessage(rental);
  // Si la entrega es hoy o mañana, lo más probable es que sea para recordar.
  const deliveryIn = dayOf(rental.eventDate) - paraguayTodayIdx(now);
  const [kind, setKind] = useState<Kind>(reminder && deliveryIn >= 0 && deliveryIn <= 1 ? "recordatorio" : "confirmacion");
  const text = quoteUrl ? quoteLinkMessage(rental, quoteUrl) : kind === "recordatorio" ? reminder : confirmation;
  const phone = toWhatsappNumber(rental.clientPhone);
  // Escape la cierra, esté donde esté el foco.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const open = () => {
    if (!phone || !text) return;
    window.open(whatsappLinkTo(phone, text), "_blank", "noopener,noreferrer");
    onClose();
  };
  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado.");
    } catch {
      toast.error("No se pudo copiar el link.");
    }
  };

  const tab = (value: Kind, label: string, disabled = false) => (
    <button
      type="button"
      onClick={() => setKind(value)}
      disabled={disabled}
      aria-pressed={kind === value}
      title={disabled ? "Ya pasaron la entrega y el retiro" : undefined}
      className={`flex-1 px-3 py-1.5 rounded-lg text-sm font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${kind === value ? "bg-white text-[#004080] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
    >
      {label}
    </button>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="whatsapp-message-title" className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[95vh]">
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center gap-3 bg-slate-50/80">
          {/* wrap-anywhere: un nombre larguísimo baja de renglón y no saca la X de la ventana. */}
          <h3 id="whatsapp-message-title" className="min-w-0 wrap-anywhere text-lg font-bold text-slate-900 flex items-center"><MessageCircle className="shrink-0 w-5 h-5 mr-2 text-emerald-600" /> Mensaje a {rental.clientName}</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="shrink-0 text-slate-400 hover:text-slate-700 p-1 rounded-full cursor-pointer"><X className="w-6 h-6" /></button>
        </div>
        <div className="p-6 space-y-4 overflow-y-auto">
          {!quoteUrl && (
            <div className="flex items-center bg-slate-100 rounded-xl p-1" role="group" aria-label="Tipo de mensaje">
              {tab("confirmacion", "Confirmación de reserva")}
              {tab("recordatorio", "Recordatorio", !reminder)}
            </div>
          )}
          <p className="text-sm text-slate-800 whitespace-pre-wrap break-words bg-emerald-50 border border-emerald-100 rounded-2xl px-4 py-3">{text}</p>
          <p className="text-xs text-slate-500">
            {phone ? "Se abre WhatsApp con este texto; ahí lo podés cambiar antes de enviarlo." : "Cargá el teléfono del cliente para abrir WhatsApp, o copiá el link y envialo por donde quieras."}
          </p>
        </div>
        <div className="px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:py-4 border-t border-slate-100 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 bg-slate-50/80">
          <button type="button" onClick={onClose} className="px-5 py-2.5 text-slate-600 font-medium hover:bg-slate-200 rounded-xl cursor-pointer">Cancelar</button>
          {quoteUrl && (
            <button type="button" onClick={() => copyLink(quoteUrl)} className="px-5 py-2.5 min-h-12 sm:min-h-0 justify-center bg-[#e8f0f8] text-[#004080] font-bold rounded-xl hover:bg-[#d3e3f2] flex items-center cursor-pointer">
              <Copy className="w-4 h-4 mr-2" /> Copiar link
            </button>
          )}
          <button type="button" onClick={open} disabled={!phone || !text} className="px-6 py-2.5 min-h-12 sm:min-h-0 justify-center bg-emerald-600 text-white font-bold rounded-xl hover:bg-emerald-700 shadow-md flex items-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed">
            <MessageCircle className="w-4 h-4 mr-2" /> Abrir WhatsApp
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
