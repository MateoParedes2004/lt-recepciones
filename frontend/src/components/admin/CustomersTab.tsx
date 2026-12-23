"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, ChevronDown, Loader2, MessageCircle, Pencil, RefreshCw, Search, Trash2, UserRound, X } from "lucide-react";
import { apiFetch, readApiError } from "../../lib/api";
import { formatGs } from "../../lib/admin-metrics";
import { whatsappLinkTo } from "../../lib/site";
import { useToast } from "./ToastProvider";
import { useSessionUser } from "./AdminAuthGate";

interface CustomerRental {
  id: number;
  clientName: string;
  eventDate: string;
  /** Solo para el dueño. */
  totalPrice?: number;
}

interface Customer {
  id: number;
  name: string;
  /** Normalizado: 595981123456. */
  phone: string;
  notes: string | null;
  rentalsCount: number;
  firstEventDate: string | null;
  lastEventDate: string | null;
  /** RUC o cédula de su factura más reciente. */
  document: { type: string; number: string; name: string } | null;
  email: string | null;
  /** Solo para el dueño. */
  totalSpent?: number;
  rentals: CustomerRental[];
}

interface WithoutPhone { id: number; clientName: string; clientPhone: string | null; eventDate: string }

type SortKey = "recent" | "count" | "spent" | "name";

// Las fechas de los alquileres son de calendario (medianoche UTC): se leen en UTC para no correrlas un día.
const formatDay = (iso: string) => new Date(iso).toLocaleDateString("es-PY", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

/** Como se escribe en Paraguay: 595981123456 → 0981 123 456; 59521123456 → 021 123 456. */
const formatPhone = (phone: string) => {
  const local = `0${phone.slice(3)}`;
  return local.length === 10
    ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`
    : `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
};

/** Sin tildes ni mayúsculas, para buscar "perez" y encontrar "Pérez". */
const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const INPUT = "w-full min-h-12 px-4 border border-slate-200 rounded-xl text-base text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#004080]/25";

/**
 * Clientes reales: solo pasan los alquileres confirmados, devueltos y pagados
 * completos (lo decide el servidor). Un mismo teléfono es un mismo cliente.
 * El dueño ve cuánto gastó cada uno; el Vendedor no.
 */
export default function CustomersTab({ onOpenRental }: { onOpenRental: (clientName: string) => void }) {
  const toast = useToast();
  const owner = useSessionUser().role === "ADMIN";
  const [data, setData] = useState<{ customers: Customer[]; withoutPhone: WithoutPhone[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("recent");
  const [openId, setOpenId] = useState<number | null>(null);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await apiFetch("/customers");
      if (!res.ok) throw new Error();
      setData(await res.json());
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    // Carga desde el servidor al abrir: los setState ocurren al llegar la respuesta.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const visible = useMemo(() => {
    if (!data) return [];
    const term = fold(search.trim());
    const digits = search.replace(/\D/g, "");
    const list = data.customers.filter((c) => {
      if (!term) return true;
      if (fold(c.name).includes(term)) return true;
      if (c.rentals.some((r) => fold(r.clientName).includes(term))) return true;
      if (c.document && fold(c.document.number).includes(term)) return true;
      // El teléfono se busca por dígitos: "0981 123" encuentra 595981123…
      return digits.length >= 3 && (c.phone.includes(digits) || `0${c.phone.slice(3)}`.includes(digits));
    });
    const byName = (a: Customer, b: Customer) => a.name.localeCompare(b.name, "es");
    return [...list].sort((a, b) => {
      if (sort === "name") return byName(a, b);
      if (sort === "count") return b.rentalsCount - a.rentalsCount || byName(a, b);
      if (sort === "spent") return (b.totalSpent ?? 0) - (a.totalSpent ?? 0) || byName(a, b);
      return (b.lastEventDate ?? "").localeCompare(a.lastEventDate ?? "") || byName(a, b);
    });
  }, [data, search, sort]);

  const remove = async (c: Customer) => {
    if (!window.confirm(`¿Borrar a ${c.name} de Clientes? No tiene alquileres terminados.`)) return;
    setBusyId(c.id);
    try {
      const res = await apiFetch(`/customers/${c.id}`, { method: "DELETE" });
      if (!res.ok) { toast.error(await readApiError(res, "No se pudo borrar el cliente.")); return; }
      setData((d) => (d ? { ...d, customers: d.customers.filter((x) => x.id !== c.id) } : d));
      toast.success("Cliente borrado.");
    } catch {
      toast.error("Error de conexión. Revisá tu internet e intentá de nuevo.");
    } finally {
      setBusyId(null);
    }
  };

  if (failed) {
    return (
      <div className="bg-white rounded-3xl border border-slate-100 p-10 text-center">
        <p className="text-slate-600 mb-3">No se pudieron cargar los clientes.</p>
        <button type="button" onClick={load} className="inline-flex items-center gap-2 min-h-11 px-4 rounded-xl bg-[#004080] text-white text-sm font-bold cursor-pointer"><RefreshCw className="w-4 h-4" /> Reintentar</button>
      </div>
    );
  }
  if (!data) return <div className="flex justify-center py-16"><Loader2 className="w-7 h-7 animate-spin text-slate-300" /></div>;

  return (
    <div className="flex flex-col gap-5">
      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 sm:p-6 flex flex-col gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            {data.customers.length === 1 ? "1 cliente" : `${data.customers.length} clientes`}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Un cliente aparece acá cuando su alquiler se confirma, se devuelve y se paga completo. Los presupuestos y los anulados no cuentan. El mismo teléfono es el mismo cliente.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <label className="relative flex-1">
            <span className="sr-only">Buscar cliente</span>
            <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre, teléfono o RUC" className={`${INPUT} pl-11`} />
          </label>
          <label className="flex items-center gap-2">
            <span className="text-sm font-medium text-slate-600 shrink-0">Ordenar</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="min-h-12 px-3 border border-slate-200 rounded-xl text-base bg-white text-slate-900 cursor-pointer">
              <option value="recent">Último alquiler</option>
              <option value="count">Más alquileres</option>
              {owner && <option value="spent">Más gastó</option>}
              <option value="name">Nombre</option>
            </select>
          </label>
        </div>
      </div>

      {data.withoutPhone.length > 0 && (
        <div role="status" className="bg-amber-50 border border-amber-200 rounded-3xl p-5 flex flex-col gap-3">
          <p className="text-sm text-amber-900 flex gap-2">
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600" aria-hidden="true" />
            <span>
              {data.withoutPhone.length === 1 ? "1 alquiler terminado no pasó" : `${data.withoutPhone.length} alquileres terminados no pasaron`} a Clientes porque no {data.withoutPhone.length === 1 ? "tiene" : "tienen"} un teléfono válido. Cargá el teléfono en el alquiler y el cliente aparece solo.
            </span>
          </p>
          <ul className="flex flex-wrap gap-2">
            {data.withoutPhone.slice(0, 12).map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => onOpenRental(r.clientName)} className="min-h-10 px-3 rounded-xl bg-white border border-amber-200 text-sm font-bold text-amber-900 hover:bg-amber-100 cursor-pointer">
                  {r.clientName} · {formatDay(r.eventDate)}{r.clientPhone ? ` · "${r.clientPhone}"` : ""}
                </button>
              </li>
            ))}
            {data.withoutPhone.length > 12 && <li className="text-sm text-amber-800 self-center">y {data.withoutPhone.length - 12} más</li>}
          </ul>
        </div>
      )}

      {data.customers.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-100 p-10 text-center text-slate-600">
          Todavía no hay clientes. El primero aparece cuando un alquiler se devuelve y queda pagado completo.
        </div>
      ) : visible.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-100 p-10 text-center text-slate-600">Ningún cliente coincide con &quot;{search}&quot;.</div>
      ) : (
        <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {visible.map((c) => {
            const open = openId === c.id;
            return (
              <li key={c.id} className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 flex flex-col gap-4">
                <div className="flex items-start gap-3">
                  <span className="w-11 h-11 shrink-0 rounded-2xl bg-[#e8f0f8] text-[#004080] inline-flex items-center justify-center">
                    <UserRound className="w-5 h-5" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-slate-900 break-words">{c.name}</p>
                    <p className="text-sm text-slate-600">{formatPhone(c.phone)}</p>
                    {c.document && <p className="text-xs text-slate-500 mt-0.5">{c.document.type} {c.document.number}{c.document.name && c.document.name !== c.name ? ` · ${c.document.name}` : ""}</p>}
                    {c.email && <p className="text-xs text-slate-500 break-all">{c.email}</p>}
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <div className="bg-slate-50 rounded-2xl px-3 py-2">
                    <dt className="text-xs text-slate-500">Alquileres</dt>
                    <dd className="font-bold text-slate-900">{c.rentalsCount}</dd>
                  </div>
                  {owner && c.totalSpent !== undefined ? (
                    <div className="bg-slate-50 rounded-2xl px-3 py-2">
                      <dt className="text-xs text-slate-500">Gastó en total</dt>
                      <dd className="font-bold text-slate-900">{formatGs(c.totalSpent)}</dd>
                    </div>
                  ) : (
                    <div className="bg-slate-50 rounded-2xl px-3 py-2">
                      <dt className="text-xs text-slate-500">Cliente desde</dt>
                      <dd className="font-bold text-slate-900">{c.firstEventDate ? formatDay(c.firstEventDate) : "—"}</dd>
                    </div>
                  )}
                  <div className="bg-slate-50 rounded-2xl px-3 py-2 col-span-2">
                    <dt className="text-xs text-slate-500">Último alquiler</dt>
                    <dd className="font-bold text-slate-900">
                      {c.lastEventDate ? formatDay(c.lastEventDate) : "Sin alquileres terminados por ahora"}
                      {owner && c.firstEventDate && c.rentalsCount > 1 && <span className="font-normal text-slate-500"> · cliente desde {formatDay(c.firstEventDate)}</span>}
                    </dd>
                  </div>
                </dl>

                {c.notes && <p className="text-sm text-slate-700 bg-[#f4f7fb] rounded-2xl px-3 py-2 whitespace-pre-line break-words">{c.notes}</p>}

                <div className="grid grid-cols-2 gap-2">
                  <a href={whatsappLinkTo(c.phone, "")} target="_blank" rel="noopener noreferrer" className="min-h-11 px-3 rounded-xl border border-emerald-200 text-sm font-bold text-emerald-700 hover:bg-emerald-50 inline-flex items-center justify-center gap-2">
                    <MessageCircle className="w-4 h-4" /> WhatsApp
                  </a>
                  <button type="button" onClick={() => setEditing(c)} className="min-h-11 px-3 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-2 cursor-pointer">
                    <Pencil className="w-4 h-4" /> Editar
                  </button>
                  {c.rentalsCount > 0 ? (
                    <button type="button" onClick={() => setOpenId(open ? null : c.id)} aria-expanded={open} className="col-span-2 min-h-11 px-3 rounded-xl bg-[#e8f0f8] text-sm font-bold text-[#004080] hover:bg-[#d3e3f2] inline-flex items-center justify-center gap-2 cursor-pointer">
                      {open ? "Ocultar alquileres" : `Ver alquileres (${c.rentalsCount})`} <ChevronDown className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`} />
                    </button>
                  ) : owner ? (
                    <button type="button" disabled={busyId === c.id} onClick={() => remove(c)} className="col-span-2 min-h-11 px-3 rounded-xl border border-red-200 text-sm font-bold text-[#b42318] hover:bg-red-50 inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer">
                      <Trash2 className="w-4 h-4" /> Borrar cliente
                    </button>
                  ) : null}
                </div>

                {open && (
                  <ul className="flex flex-col divide-y divide-slate-100 border-t border-slate-100 -mb-1">
                    {c.rentals.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => onOpenRental(r.clientName)} className="w-full min-h-12 py-2 flex items-center justify-between gap-3 text-left text-sm hover:bg-slate-50 rounded-lg cursor-pointer">
                          <span className="min-w-0">
                            <span className="font-bold text-slate-900">{formatDay(r.eventDate)}</span>
                            {r.clientName !== c.name && <span className="text-slate-500"> · {r.clientName}</span>}
                          </span>
                          {r.totalPrice !== undefined && <span className="shrink-0 font-bold text-slate-700">{formatGs(r.totalPrice)}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <EditCustomerModal
          customer={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            setData((d) => (d ? { ...d, customers: d.customers.map((x) => (x.id === saved.id ? { ...x, ...saved } : x)) } : d));
          }}
        />
      )}
    </div>
  );
}

function EditCustomerModal({ customer, onClose, onSaved }: { customer: Customer; onClose: () => void; onSaved: (c: Pick<Customer, "id" | "name" | "notes">) => void }) {
  const toast = useToast();
  const [name, setName] = useState(customer.name);
  const [notes, setNotes] = useState(customer.notes ?? "");
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch(`/customers/${customer.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, notes }),
      });
      if (!res.ok) { toast.error(await readApiError(res, "No se pudo guardar.")); return; }
      onSaved(await res.json());
      toast.success("Cliente guardado.");
    } catch {
      toast.error("Error de conexión. Revisá tu internet e intentá de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/60 backdrop-blur-sm">
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="edit-customer-t" className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[95vh]">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 id="edit-customer-t" className="text-lg font-bold text-slate-900">Editar cliente</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="w-11 h-11 inline-flex items-center justify-center rounded-full text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-6 h-6" /></button>
        </div>
        <div className="p-6 flex flex-col gap-4 overflow-y-auto">
          <label className="flex flex-col gap-1.5"><span className="text-sm font-medium text-slate-700">Nombre</span>
            <input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={INPUT} autoComplete="off" />
          </label>
          <p className="text-sm text-slate-600">
            Teléfono: <span className="font-bold text-slate-900">{formatPhone(customer.phone)}</span>
            <span className="block text-xs text-slate-500 mt-0.5">Es lo que identifica al cliente. Si un alquiler no era de esta persona, corregí el teléfono en ese alquiler.</span>
          </p>
          <label className="flex flex-col gap-1.5"><span className="text-sm font-medium text-slate-700">Notas (solo las ve el equipo)</span>
            <textarea rows={4} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${INPUT} py-3 min-h-28`} placeholder="Ej. Siempre pide manteles blancos. Paga por transferencia." />
          </label>
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex gap-3 justify-end pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={onClose} className="min-h-12 px-5 rounded-xl text-slate-600 font-medium hover:bg-slate-100 cursor-pointer">Cancelar</button>
          <button type="submit" disabled={saving} className="min-h-12 px-6 rounded-xl bg-[#004080] text-white font-bold hover:bg-[#00294f] disabled:opacity-60 cursor-pointer">{saving ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
