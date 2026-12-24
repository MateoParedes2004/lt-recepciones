"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle, PackageX, Plus, Trash2, X } from "lucide-react";
import { apiFetch, readApiError } from "../../lib/api";
import { formatGs } from "../../lib/admin-metrics";
import { damageLabel, damageOptions } from "../../lib/damages";
import type { Rental, RentalDamage } from "../../types";
import { useToast } from "./ToastProvider";

type Row = { id: number; option: string; quantity: string; charge: string; note: string };
type NewDamage = { productId: number; quantity: number; external: boolean; charge?: number; note?: string };

// Solo dígitos: el campo numérico lee "150.000" (como se escriben los guaraníes) como 150.
const DIGITS = /^\d+$/;

let nextRowId = 1;
const emptyRow = (option = ""): Row => ({ id: nextRowId++, option, quantity: "1", charge: "", note: "" });

/**
 * Lo que volvió roto o faltante de un alquiler.
 * - mode "return": se abre con "Marcar Devuelto". Sin renglones, solo lo devuelve.
 * - mode "add": alquiler ya devuelto; muestra lo anotado y deja sumar más.
 * Las unidades nuestras bajan del stock y el cobro (opcional) se suma al total.
 * Borrar una rotura (cargada por error) es solo del dueño; el servidor lo controla igual.
 */
export default function DamagesModal({ rental: initial, mode, canDelete, onClose, onChanged }: {
  rental: Rental;
  mode: "return" | "add";
  canDelete: boolean;
  onClose: () => void;
  /** Se cambió algo: el panel vuelve a pedir los alquileres. */
  onChanged: () => void;
}) {
  const toast = useToast();
  const [rental, setRental] = useState(initial);
  const options = useMemo(() => damageOptions(rental), [rental]);
  // Lo que todavía se puede anotar; si es un solo producto, el renglón nuevo ya viene elegido.
  const open = options.filter((o) => o.left > 0);
  const newRow = () => emptyRow(open.length === 1 ? open[0].key : "");
  // El servidor todavía no conoce las roturas (el panel nuevo se publicó antes que el backend):
  // el viejo devolvería el alquiler descartando lo anotado sin avisar.
  const serverReady = Array.isArray(rental.damages);
  const [rows, setRows] = useState<Row[]>(() => (mode === "add" && serverReady && open.length > 0 ? [newRow()] : []));
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const damages = rental.damages ?? [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const setRow = (id: number, patch: Partial<Row>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  // Lo que ya se usó de cada opción entre los renglones nuevos (para el "quedan N").
  const usedByOption = new Map<string, number>();
  for (const r of rows) {
    const q = Number(r.quantity);
    if (r.option && DIGITS.test(r.quantity) && q > 0) usedByOption.set(r.option, (usedByOption.get(r.option) ?? 0) + q);
  }

  /** Los renglones listos para mandar, o el primer error para mostrar. */
  const build = (): { damages: NewDamage[] } | { error: string } => {
    const out: NewDamage[] = [];
    for (const [i, r] of rows.entries()) {
      const n = rows.length > 1 ? ` (renglón ${i + 1})` : "";
      const opt = options.find((o) => o.key === r.option);
      if (!opt) return { error: `Elegí qué producto volvió roto o faltante${n}.` };
      const quantity = Number(r.quantity);
      if (!DIGITS.test(r.quantity) || quantity < 1) return { error: `Escribí cuántas unidades${n}: solo números, sin puntos ni comas.` };
      if ((usedByOption.get(opt.key) ?? 0) > opt.left) {
        return { error: opt.left === 0 ? `Ya están anotadas como rotas o faltantes todas las unidades de ${opt.label}.` : `De ${opt.label} se pueden anotar hasta ${opt.left}.` };
      }
      if (r.charge !== "" && !DIGITS.test(r.charge)) return { error: `El cobro${n} va en guaraníes, solo números: sin puntos ni comas (ej.: 150000). Vacío = no se cobra.` };
      const charge = Number(r.charge);
      out.push({
        productId: opt.productId, quantity, external: opt.external,
        ...(charge > 0 ? { charge } : {}),
        ...(r.note.trim() ? { note: r.note.trim() } : {}),
      });
    }
    return { damages: out };
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const built = build();
    if ("error" in built) { toast.error(built.error); return; }
    setSaving(true);
    try {
      const res = mode === "return"
        ? await apiFetch(`/rentals/${rental.id}/return`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(built.damages.length > 0 ? { damages: built.damages } : {}),
        })
        : await apiFetch(`/rentals/${rental.id}/damages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ damages: built.damages }),
        });
      if (!res.ok) {
        toast.error(await readApiError(res, mode === "return" ? "No se pudo registrar la devolución." : "No se pudo anotar lo roto o faltante."));
        return;
      }
      const updated: Rental & { stockWarnings?: string[] } = await res.json();
      onChanged();
      if (mode === "return") {
        toast.success(built.damages.length > 0 ? "Devolución registrada con lo roto o faltante." : "Devolución registrada: las unidades quedaron libres.");
        onClose();
      } else {
        setRental(updated);
        setRows([]);
        toast.success("Rotura anotada.");
      }
      // Con menos stock, algún alquiler vigente puede quedar corto: que se sepa ya.
      for (const warning of updated.stockWarnings ?? []) toast.error(warning);
    } catch {
      toast.error("No se pudo conectar con el servidor. Revisá la conexión e intentá de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (d: RentalDamage) => {
    const undo = [!d.external ? "las unidades vuelven al stock" : "", d.charge > 0 ? `se descuentan ${formatGs(d.charge)} del total` : ""].filter(Boolean).join(" y ");
    if (!window.confirm(`¿Borrar "${damageLabel(d)}"? Hacelo solo si se cargó por error${undo ? `: ${undo}` : ""}.`)) return;
    setDeletingId(d.id);
    try {
      const res = await apiFetch(`/rentals/${rental.id}/damages/${d.id}`, { method: "DELETE" });
      if (!res.ok) { toast.error(await readApiError(res, "No se pudo borrar la rotura.")); return; }
      setRental(await res.json());
      onChanged();
      toast.success("Rotura borrada.");
    } catch {
      toast.error("No se pudo conectar con el servidor. Revisá la conexión e intentá de nuevo.");
    } finally {
      setDeletingId(null);
    }
  };

  const submitLabel = mode === "add"
    ? (saving ? "Guardando..." : "Guardar")
    : saving ? "Registrando..." : rows.length === 0 ? "Todo volvió bien: marcar devuelto" : "Marcar devuelto con lo anotado";

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="damages-title" className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[95vh]">
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center gap-2 bg-slate-50/80">
          <h3 id="damages-title" className="text-lg font-bold text-slate-900 flex items-center min-w-0">
            <PackageX className="w-5 h-5 mr-2 text-[#004080] shrink-0" />
            <span className="min-w-0 wrap-anywhere">{mode === "return" ? "Devolución" : "Roturas"} · {rental.clientName}</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="text-slate-400 hover:text-slate-700 p-1 rounded-full cursor-pointer shrink-0"><X className="w-6 h-6" /></button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {mode === "return" && (
            <p className="text-sm text-slate-700">
              ¿Volvió algo roto o faltante? Si volvió todo bien, solo marcalo como devuelto: las unidades quedan libres de nuevo.
            </p>
          )}

          {mode === "add" && (
            <section aria-label="Roturas anotadas">
              <h4 className="text-sm font-bold text-slate-700 mb-2">Anotado</h4>
              {damages.length === 0 ? (
                <p className="text-sm text-slate-500">Todavía no hay nada anotado como roto o faltante.</p>
              ) : (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {damages.map((d) => (
                    <li key={d.id} className="px-3 py-2.5 flex items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-slate-900 wrap-break-word">
                          <span className="font-bold">{damageLabel(d)}</span>
                          <span className="text-slate-500"> · {d.charge > 0 ? `cobrado ${formatGs(d.charge)}` : "sin cobro"}</span>
                        </p>
                        {d.note && <p className="text-xs text-slate-600 wrap-break-word">{d.note}</p>}
                        {d.createdBy?.name && <p className="text-[11px] text-slate-400">Cargado por {d.createdBy.name}</p>}
                      </div>
                      {canDelete && (
                        <button
                          type="button" onClick={() => remove(d)} disabled={deletingId !== null}
                          aria-label={`Borrar ${damageLabel(d)}`} title="Borrar (solo si se cargó por error)"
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
          )}

          {rows.length > 0 && (
            <div className="space-y-3">
              {rows.map((r, i) => (
                <fieldset key={r.id} className="border border-slate-200 rounded-2xl p-3 space-y-2">
                  <legend className="sr-only">Rotura o faltante {i + 1}</legend>
                  {/* El producto va solo en su línea: los nombres largos no entran al lado de otro campo. */}
                  <div className="flex gap-2 items-end">
                    <label className="flex flex-col gap-1 text-sm font-medium text-slate-700 flex-1 min-w-0">
                      Producto
                      <select value={r.option} onChange={(e) => setRow(r.id, { option: e.target.value })} className="px-3 py-2 border rounded-xl text-slate-900 bg-white w-full">
                        <option value="">Elegí…</option>
                        {options.map((o) => (
                          <option key={o.key} value={o.key} disabled={o.left === 0}>{o.label} (quedan {o.left})</option>
                        ))}
                      </select>
                    </label>
                    <button type="button" onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))} aria-label={`Quitar el renglón ${i + 1}`} title="Quitar" className="p-2 mb-0.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <label className="flex flex-col gap-1 text-sm font-medium text-slate-700 w-20">
                      Cantidad
                      <input
                        type="number" min="1" step="1" inputMode="numeric" required
                        value={r.quantity} onChange={(e) => { if (!e.target.validity.badInput) setRow(r.id, { quantity: e.target.value }); }}
                        className="px-2 py-2 border rounded-xl text-slate-900 bg-white w-full"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-sm font-medium text-slate-700 w-36">
                      <span>Cobrar <span className="font-normal text-slate-400">(opcional)</span></span>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 text-sm">Gs.</span>
                        <input
                          type="number" min="0" step="1" inputMode="numeric" placeholder="0"
                          value={r.charge} onChange={(e) => { if (!e.target.validity.badInput) setRow(r.id, { charge: e.target.value }); }}
                          className="w-full pl-10 pr-2 py-2 border rounded-xl text-slate-900 bg-white"
                        />
                      </div>
                    </label>
                    <label className="flex flex-col gap-1 text-sm font-medium text-slate-700 flex-1 min-w-40">
                      <span>Nota <span className="font-normal text-slate-400">(opcional)</span></span>
                      <input type="text" value={r.note} maxLength={200} placeholder="Ej.: llegó rajada" onChange={(e) => setRow(r.id, { note: e.target.value })} className="px-3 py-2 border rounded-xl text-slate-900 bg-white" />
                    </label>
                  </div>
                </fieldset>
              ))}
            </div>
          )}

          {!serverReady ? (
            <p className="text-sm text-slate-500">El servidor se está actualizando: en unos minutos vas a poder anotar lo roto o faltante. Recargá la página más tarde.</p>
          ) : open.length > 0 ? (
            <button type="button" onClick={() => setRows((prev) => [...prev, newRow()])} className="flex items-center text-sm font-bold text-[#004080] hover:underline cursor-pointer">
              <Plus className="w-4 h-4 mr-1" /> {rows.length === 0 ? "Anotar algo roto o faltante" : "Agregar otro"}
            </button>
          ) : (
            mode === "add" && <p className="text-sm text-slate-500">Ya están anotadas todas las unidades del alquiler.</p>
          )}

          {rows.length > 0 && (
            <p className="text-xs text-slate-500">
              Las unidades nuestras se descuentan del stock (si se arreglan, subí el stock en Productos). Lo que se cobra se suma al total del alquiler y queda como saldo por cobrar.
            </p>
          )}
        </div>

        {(mode === "return" || rows.length > 0) && (
          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/80">
            <button type="submit" disabled={saving} className="w-full px-6 py-2.5 min-h-12 sm:min-h-0 justify-center bg-[#004080] text-white font-bold rounded-xl hover:bg-[#00294f] shadow-md flex items-center cursor-pointer disabled:opacity-60">
              {mode === "return" && <CheckCircle className="w-4 h-4 mr-1.5" />} {submitLabel}
            </button>
          </div>
        )}
      </form>
    </div>,
    document.body,
  );
}
