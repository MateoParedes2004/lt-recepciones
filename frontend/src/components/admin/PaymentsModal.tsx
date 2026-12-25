"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Banknote, CircleCheck, Landmark, Trash2, Wallet, X } from "lucide-react";
import { apiFetch, readApiError } from "../../lib/api";
import { formatGs, isoOfDay, paraguayTodayIdx } from "../../lib/admin-metrics";
import { balanceOf, methodLabel, paidOf, paidPercent } from "../../lib/payments";
import { onWholeNumber } from "../../lib/whole-number";
import type { Payment, PaymentMethod, Rental } from "../../types";
import { useToast } from "./ToastProvider";

// Fecha de calendario pura (medianoche UTC): se lee en UTC para no correrla un día.
const formatDay = (iso: string) => new Date(iso).toLocaleDateString("es-PY", { timeZone: "UTC" });

const METHODS: { key: PaymentMethod; label: string; icon: React.ElementType }[] = [
  { key: "EFECTIVO", label: "Efectivo", icon: Banknote },
  { key: "TRANSFERENCIA", label: "Transferencia", icon: Landmark },
];

/** Efectivo o transferencia: dos botones, sin opción elegida de antemano (hay que elegir a conciencia). */
export function PaymentMethodPicker({ value, onChange, labelledBy }: { value: PaymentMethod | null; onChange: (method: PaymentMethod) => void; labelledBy: string }) {
  return (
    <div role="group" aria-labelledby={labelledBy} className="flex gap-2">
      {METHODS.map(({ key, label, icon: Icon }) => (
        <button
          key={key} type="button" onClick={() => onChange(key)} aria-pressed={value === key}
          className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-sm font-bold cursor-pointer transition-colors ${
            value === key ? "bg-[#004080] text-white border-[#004080]" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Icon className="w-4 h-4" /> {label}
        </button>
      ))}
    </div>
  );
}

/**
 * Pagos de un alquiler: lo pagado, lo que falta, la lista de pagos y el
 * formulario para registrar uno nuevo. Borrar un pago (cargado por error) es
 * solo del dueño; el servidor lo controla igual.
 */
export default function PaymentsModal({ rental: initial, canDelete, onClose, onChanged }: {
  rental: Rental;
  canDelete: boolean;
  onClose: () => void;
  /** Se cambió algo: el panel vuelve a pedir los alquileres. */
  onChanged: () => void;
}) {
  const toast = useToast();
  const [rental, setRental] = useState(initial);
  const today = isoOfDay(paraguayTodayIdx());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [paidAt, setPaidAt] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const total = Number(rental.totalPrice) || 0;
  const paid = paidOf(rental);
  const balance = balanceOf(total, paid);
  const pct = paidPercent(paid, total);
  const payments = rental.payments ?? [];
  const cancelled = rental.status === "CANCELADO";
  const canAdd = !cancelled && balance > 0;
  // El servidor todavía no conoce los pagos (el panel nuevo se publicó antes que el backend).
  const serverReady = Array.isArray(rental.payments);

  const amountValue = amount.trim() === "" ? null : Number(amount);
  const amountOk = amountValue !== null && Number.isInteger(amountValue) && amountValue > 0;
  const over = amountOk && amountValue > balance;

  const update = (next: Rental) => {
    setRental(next);
    onChanged();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amountOk) { toast.error("Escribí el monto del pago en guaraníes, sin decimales."); return; }
    if (over) { toast.error(`El pago no puede ser mayor que el saldo (${formatGs(balance)}).`); return; }
    if (!method) { toast.error("Elegí la forma de pago: efectivo o transferencia."); return; }
    if (!paidAt || paidAt > today) { toast.error("La fecha del pago no puede ser posterior a hoy."); return; }
    setSaving(true);
    try {
      const res = await apiFetch(`/rentals/${rental.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: amountValue, method, paidAt, ...(note.trim() ? { note: note.trim() } : {}) }),
      });
      if (!res.ok) { toast.error(await readApiError(res, "No se pudo registrar el pago.")); return; }
      update(await res.json());
      setAmount("");
      setMethod(null);
      setPaidAt(today);
      setNote("");
      toast.success("Pago registrado.");
    } catch {
      toast.error("No se pudo conectar con el servidor. Revisá la conexión e intentá de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (p: Payment) => {
    if (!window.confirm(`¿Borrar el pago de ${formatGs(p.amount)} del ${formatDay(p.paidAt)}? Hacelo solo si se cargó por error.`)) return;
    setDeletingId(p.id);
    try {
      const res = await apiFetch(`/rentals/${rental.id}/payments/${p.id}`, { method: "DELETE" });
      if (!res.ok) { toast.error(await readApiError(res, "No se pudo borrar el pago.")); return; }
      update(await res.json());
      toast.success("Pago borrado.");
    } catch {
      toast.error("No se pudo conectar con el servidor. Revisá la conexión e intentá de nuevo.");
    } finally {
      setDeletingId(null);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="payments-title" className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[95vh]">
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/80">
          <h3 id="payments-title" className="text-lg font-bold text-slate-900 flex items-center min-w-0">
            <Wallet className="w-5 h-5 mr-2 text-[#004080] shrink-0" /> <span className="truncate">Pagos · {rental.clientName}</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="text-slate-400 hover:text-slate-700 p-1 rounded-full cursor-pointer"><X className="w-6 h-6" /></button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {/* Resumen */}
          <div className="bg-[#e8f0f8] p-4 rounded-2xl border border-[#004080]/15 space-y-1">
            <div className="flex justify-between text-sm text-slate-600"><span>Total</span><span className="tabular-nums">{formatGs(total)}</span></div>
            <div className="flex justify-between text-sm text-slate-600"><span>Pagado</span><span className="tabular-nums">{formatGs(paid)} · {pct}%</span></div>
            <div className="h-1.5 rounded-full bg-white/70 overflow-hidden my-1.5" role="img" aria-label={`Pagó el ${pct}% del total`}>
              <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-[#004080]"}`} style={{ width: `${pct}%` }} />
            </div>
            <div className="flex justify-between text-base font-bold text-[#004080] pt-1 border-t border-[#004080]/15">
              <span>{cancelled ? "Saldo" : "Falta cobrar"}</span><span className="tabular-nums">{cancelled ? "—" : formatGs(balance)}</span>
            </div>
          </div>

          {cancelled && (
            <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 rounded-xl">
              Alquiler anulado: lo que pagó queda como cobrado (la seña no se devuelve) y no se registran pagos nuevos.
            </p>
          )}
          {!cancelled && balance === 0 && total > 0 && (
            <p className="text-sm font-bold text-emerald-700 flex items-center gap-1.5"><CircleCheck className="w-4 h-4" /> Pagado completo.</p>
          )}

          {/* Lista de pagos */}
          <section aria-label="Pagos registrados">
            <h4 className="text-sm font-bold text-slate-700 mb-2">Pagos registrados</h4>
            {!serverReady ? (
              <p className="text-sm text-slate-500">El servidor se está actualizando: en unos minutos vas a ver acá cada pago. Recargá la página más tarde.</p>
            ) : payments.length === 0 ? (
              <p className="text-sm text-slate-500">Todavía no hay pagos registrados.</p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {payments.map((p) => (
                  <li key={p.id} className="px-3 py-2.5 flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-slate-900">
                        <span className="font-bold tabular-nums">{formatGs(p.amount)}</span>
                        <span className="text-slate-500"> · {formatDay(p.paidAt)} · {methodLabel(p.method)}</span>
                      </p>
                      {p.note && <p className="text-xs text-slate-600 break-words">{p.note}</p>}
                      {p.createdBy?.name && <p className="text-[11px] text-slate-400">Cargado por {p.createdBy.name}</p>}
                    </div>
                    {canDelete && (
                      <button
                        type="button" onClick={() => remove(p)} disabled={deletingId !== null}
                        aria-label={`Borrar el pago de ${formatGs(p.amount)} del ${formatDay(p.paidAt)}`} title="Borrar (solo si se cargó por error)"
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Registrar un pago */}
          {canAdd && serverReady && (
            <form onSubmit={submit} className="space-y-3 border-t border-slate-100 pt-4" aria-label="Registrar un pago">
              <h4 className="text-sm font-bold text-slate-700">Registrar un pago</h4>
              <div>
                <label htmlFor="payment-amount" className="block text-sm font-medium text-slate-700 mb-1">Monto</label>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="relative w-44">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 text-sm">Gs.</span>
                    <input
                      id="payment-amount" type="number" min="1" step="1" inputMode="numeric" placeholder="0" required
                      value={amount} onChange={onWholeNumber(setAmount)}
                      className={`w-full pl-10 pr-2 py-2 border rounded-xl text-slate-900 bg-white ${over ? "border-red-300" : ""}`}
                    />
                  </div>
                  <button type="button" onClick={() => setAmount(String(balance))} className="px-2.5 py-1.5 rounded-lg bg-white border border-[#004080]/20 text-xs font-bold text-[#004080] hover:bg-[#d5e4f2] cursor-pointer">
                    Saldo completo ({formatGs(balance)})
                  </button>
                </div>
                {over && <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">No puede ser mayor que el saldo ({formatGs(balance)}).</p>}
              </div>
              <div>
                <span id="payment-method-label" className="block text-sm font-medium text-slate-700 mb-1">Forma de pago</span>
                <PaymentMethodPicker labelledBy="payment-method-label" value={method} onChange={setMethod} />
              </div>
              <div className="flex gap-3 flex-wrap">
                <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                  Fecha del pago
                  <input type="date" value={paidAt} max={today} required onChange={(e) => setPaidAt(e.target.value)} className="px-3 py-2 border rounded-xl text-slate-900 bg-white" />
                </label>
                <label className="flex flex-col gap-1 text-sm font-medium text-slate-700 flex-1 min-w-40">
                  <span>Nota <span className="font-normal text-slate-400">(opcional)</span></span>
                  <input type="text" value={note} maxLength={200} placeholder="Ej.: transferencia Itaú" onChange={(e) => setNote(e.target.value)} className="px-3 py-2 border rounded-xl text-slate-900 bg-white" />
                </label>
              </div>
              <button type="submit" disabled={saving} className="w-full px-6 py-2.5 min-h-12 sm:min-h-0 justify-center bg-[#004080] text-white font-bold rounded-xl hover:bg-[#00294f] shadow-md flex items-center cursor-pointer disabled:opacity-60">
                {saving ? "Registrando..." : "Registrar pago"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
