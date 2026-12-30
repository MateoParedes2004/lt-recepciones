"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Trash2, Search, X, CheckCircle, CalendarDays, PlusCircle, MapPin, Pencil, Ban, RotateCcw, TriangleAlert, List, LayoutGrid, ChevronDown, ChevronUp, Users, Star, FileText, Receipt, BadgeCheck, Navigation, LocateFixed, StickyNote, MessageCircle, PackageX, Link2 } from "lucide-react";
import { apiFetch, readApiError } from "../../lib/api";
import { formatInvoiceNumber, sharePdf } from "../../lib/invoice";
import { useToast } from "./ToastProvider";
import InvoiceFormModal from "./InvoiceFormModal";
import WhatsappMessageModal from "./WhatsappMessageModal";
import { hasNumber, rentalNumberLabel, searchedNumber } from "../../lib/rental-number";
import type { Product, Rental, City, RentalPhase, PaymentMethod, CheckoutIntent, ShippingSettings, InvoiceSettingsView, LocateResult } from "../../types";
import { quoteShipping } from "../../lib/shipping";
import { MAX_COLOR_LENGTH, acceptsColor, describeWithColor } from "../../lib/manteles";
import { extractLink, formatKm, isSafeLink, mapsDirectionsUrl, mapsPointUrl } from "../../lib/maps";
import { BUSINESS, absoluteUrl, displayPhone, toWhatsappNumber, whatsappLinkTo } from "../../lib/site";
import RentalsCalendar from "./RentalsCalendar";
import ProductCombobox, { type ComboboxOption } from "./ProductCombobox";
import PendingOrdersPanel from "./PendingOrdersPanel";
import PaymentsModal, { PaymentMethodPicker } from "./PaymentsModal";
import DamagesModal from "./DamagesModal";
import { damageCharges, damageLabel } from "../../lib/damages";
import { balanceOf, paidOf, paidPercent, hasPendingBalance } from "../../lib/payments";
import { onWholeNumber } from "../../lib/whole-number";

const formatPYG = (amount: number) => `Gs. ${amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
const normalize = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// eventDate/returnDate son fechas de calendario puras (se eligen en un
// <input type="date"> y se guardan como medianoche UTC por convención, sin
// hora real asociada). Formatearlas con la hora local del navegador puede
// correrlas un día para atrás; forzamos timeZone: "UTC" para leer siempre
// la fecha tal cual se eligió.
const formatFechaCalendario = (iso: string) => new Date(iso).toLocaleDateString('es-PY', { timeZone: 'UTC' });
// La misma fecha en el formato que entiende un <input type="date"> (aaaa-mm-dd).
const toInputDate = (iso: string) => new Date(iso).toISOString().slice(0, 10);

// Los <input> entregan texto: la cantidad y los precios pueden ser string mientras se editan.
// unitPrice/shippingPrice son editables a mano: la cotización real suele diferir
// del catálogo (descuentos, recargos, distancia, acuerdos puntuales).
// color: solo para manteles y servilletas (opcional; "" = sin elegir).
// ext*: unidades que se traen de OTRA empresa (cantidad, a quién, teléfono, costo total en Gs., nota). Todo "" = todas son nuestras.
interface RentalFormItem { productId: string; quantity: number | string; unitPrice: number | string; color: string; extQty: number | string; extSupplier: string; extPhone: string; extCost: string; extNote: string }
const NO_EXTERNAL = { extQty: "", extSupplier: "", extPhone: "", extCost: "", extNote: "" } as const;
// Cuántas unidades del renglón son de otra empresa (nunca más que las pedidas ni negativas).
const externalOf = (item: Pick<RentalFormItem, "quantity" | "extQty">) => Math.max(0, Math.min(Math.floor(Number(item.extQty) || 0), Number(item.quantity) || 0));
const hasExternalText = (item: RentalFormItem) => !!(item.extSupplier.trim() || item.extPhone.trim() || item.extCost.trim() || item.extNote.trim());
// Ubicación exacta de entrega ya leída por el servidor (POST /routing/locate).
// method/durationMinutes/provider/warning solo existen recién calculada; al
// editar un alquiler guardado se conocen el punto y los km.
interface DeliveryPoint { lat: number; lng: number; km: number | null; method?: LocateResult["method"]; durationMinutes?: number | null; provider?: string | null; warning?: string | null }
// deliveryInput = lo que se pegó (link o coordenadas); delivery = el punto ya
// leído. Si se cambia el texto, el punto se descarta hasta volver a calcular.
// deposit/depositMethod: seña pagada al crear (Gs. como texto del <input>, "" = sin seña)
// y cómo la pagó; se guarda como el primer pago. Al editar no se usan: los pagos van por "Ver pagos" o "Registrar pago".
interface RentalForm { clientName: string; clientPhone: string; cityId: string; shippingPrice: number | string; deposit: string; depositMethod: PaymentMethod | null; eventDate: string; returnDate: string; items: RentalFormItem[]; deliveryInput: string; deliveryAddress: string; delivery: DeliveryPoint | null; deliveryFrom: string; deliveryTo: string; pickupFrom: string; pickupTo: string; notes: string }

const EMPTY_FORM: RentalForm = { clientName: "", clientPhone: "", cityId: "", shippingPrice: "", deposit: "", depositMethod: null, eventDate: "", returnDate: "", items: [{ productId: "", quantity: 1, unitPrice: "", color: "", ...NO_EXTERNAL }], deliveryInput: "", deliveryAddress: "", delivery: null, deliveryFrom: "", deliveryTo: "", pickupFrom: "", pickupTo: "", notes: "" };

// La ubicación guardada de un alquiler, como la espera el formulario.
const deliveryFormFields = (r: Rental): Pick<RentalForm, "deliveryInput" | "deliveryAddress" | "delivery" | "deliveryFrom" | "deliveryTo" | "pickupFrom" | "pickupTo" | "notes"> => {
  const hasPoint = r.deliveryLat != null && r.deliveryLng != null;
  return {
    // Se muestra el link que se pegó (si se guardó); si no, las coordenadas.
    deliveryInput: r.deliveryUrl || (hasPoint ? `${r.deliveryLat}, ${r.deliveryLng}` : ""),
    deliveryAddress: r.deliveryAddress ?? "",
    delivery: hasPoint ? { lat: r.deliveryLat!, lng: r.deliveryLng!, km: r.deliveryKm ?? null } : null,
    deliveryFrom: r.deliveryWindowFrom ?? "",
    deliveryTo: r.deliveryWindowTo ?? "",
    pickupFrom: r.pickupWindowFrom ?? "",
    pickupTo: r.pickupWindowTo ?? "",
    notes: r.notes ?? "",
  };
};

// Quién tiene reservadas las unidades de un producto en el rango consultado (detalle de un conflicto de stock).
interface StockHolder { rentalId: number; clientName: string; quantity: number; eventDate: string; returnDate: string; phase: RentalPhase; daysOverdue: number }

// Filtros por etapa de la pestaña Alquileres (los presupuestos tienen la suya).
// El orden es el de las pastillas en pantalla. "SALDO": confirmados (vigentes
// o devueltos) a los que les falta pagar algo.
type PhaseFilter = "TODOS" | RentalPhase | "SALDO";
const FILTERS: { key: PhaseFilter; label: string }[] = [
  { key: "TODOS", label: "Todos" },
  { key: "ATRASADO", label: "Atrasados" },
  { key: "EN_USO", label: "En uso" },
  { key: "RESERVADO", label: "Reservados" },
  { key: "DEVUELTO", label: "Devueltos" },
  { key: "CANCELADO", label: "Anulados" },
  { key: "SALDO", label: "Con saldo pendiente" },
];

// Lo que necesita atención va primero: atrasados, en uso, próximos por fecha,
// presupuestos por confirmar, y al final el historial.
const PHASE_ORDER: Record<RentalPhase, number> = { ATRASADO: 0, EN_USO: 1, RESERVADO: 2, PRESUPUESTO: 3, DEVUELTO: 4, CANCELADO: 5 };

// La factura vigente de un alquiler (aprobada o esperando respuesta); una anulada o rechazada no cuenta.
const currentInvoice = (r: Rental) => r.invoices?.find((i) => i.status === "APROBADA" || i.status === "PENDIENTE");

function PhaseBadge({ rental }: { rental: Rental }) {
  const phase = rental.phase ?? (rental.status === "ACTIVO" ? "EN_USO" : rental.status);
  switch (phase) {
    case "PRESUPUESTO":
      return <span className="px-3 py-1 bg-white text-[#004080] rounded-full text-xs font-bold border border-dashed border-[#004080]/50">PRESUPUESTO</span>;
    case "ATRASADO":
      return <span className="px-3 py-1 bg-red-100 text-red-800 rounded-full text-xs font-bold border border-red-200 whitespace-nowrap">ATRASADO · {rental.daysOverdue} {rental.daysOverdue === 1 ? "día" : "días"}</span>;
    case "EN_USO":
      return <span className="px-3 py-1 bg-amber-100 text-amber-800 rounded-full text-xs font-bold border border-amber-200 animate-pulse">EN USO</span>;
    case "RESERVADO":
      return <span className="px-3 py-1 bg-[#e8f0f8] text-[#004080] rounded-full text-xs font-bold border border-[#004080]/20">RESERVADO</span>;
    case "DEVUELTO":
      return <span className="px-3 py-1 bg-slate-100 text-slate-600 rounded-full text-xs font-bold border border-slate-200">DEVUELTO</span>;
    default:
      return <span className="px-3 py-1 bg-slate-100 text-slate-500 rounded-full text-xs font-bold border border-slate-200">ANULADO</span>;
  }
}

/** En la lista: si el cliente aceptó el presupuesto desde el link, y si sigue siendo lo que aceptó. */
function QuoteAcceptance({ rental }: { rental: Rental }) {
  if (rental.status !== "PRESUPUESTO" || !rental.quoteAcceptedAt) return null;
  const date = new Date(rental.quoteAcceptedAt).toLocaleDateString("es-PY");
  return rental.quoteChangedSinceAccepted
    ? <p className="text-xs text-amber-700 mt-1.5 max-w-44">Lo aceptó el {date}, pero después cambió: tiene que aceptarlo de nuevo.</p>
    : <p className="text-xs font-bold text-emerald-700 mt-1.5 max-w-44">Aceptado por el cliente el {date}</p>;
}

// Seña: lo que se escribe en el campo ("" = sin seña) y su valor en Gs. enteros.
const depositValue = (text: string): number | null => (text.trim() === "" ? null : Math.round(Number(text)));

/**
 * Seña en Gs. y en % del total, enlazados: escribir uno calcula el otro.
 * forBalance: el alquiler ya tiene pagos y "total" es lo que falta cobrar
 * (sin porcentajes: serían del saldo, no del alquiler, y confundirían).
 */
function DepositFields({ total, value, onChange, idPrefix, forBalance = false }: { total: number; value: string; onChange: (text: string) => void; idPrefix: string; forBalance?: boolean }) {
  const amount = depositValue(value);
  const valid = amount !== null && Number.isFinite(amount);
  const pct = valid && total > 0 ? Math.round((amount / total) * 100) : null;
  const over = valid && amount > total;
  const setPercent = (text: string) => {
    if (text.trim() === "") { onChange(""); return; }
    const n = Number(text);
    // Para abajo: con un total con decimales, redondear para arriba se pasaría del total.
    if (Number.isFinite(n) && n >= 0) onChange(String(Math.floor((total * Math.min(n, 100)) / 100)));
  };
  return (
    <div>
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative w-40">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 text-sm">Gs.</span>
          <input
            id={`${idPrefix}-gs`} type="number" min="0" step="1" inputMode="numeric" placeholder="0"
            aria-label={forBalance ? "Pago en guaraníes" : "Seña pagada en guaraníes"}
            // Un texto a medio escribir (ej. "1e") no se toma como "sin seña": queda el último monto válido.
            value={value} onChange={onWholeNumber(onChange)}
            className={`w-full pl-10 pr-2 py-2 border rounded-xl text-slate-900 bg-white ${over ? "border-red-300" : ""}`}
          />
        </div>
        {!forBalance && (
          <div className="relative w-24">
            <input
              type="number" min="0" max="100" step="1" inputMode="numeric" placeholder="0" disabled={total <= 0}
              aria-label="Seña en porcentaje del total"
              value={pct ?? ""} onChange={(e) => setPercent(e.target.value)}
              className="w-full pl-3 pr-7 py-2 border rounded-xl text-slate-900 bg-white disabled:bg-slate-100"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-sm">%</span>
          </div>
        )}
        {!forBalance && total > 0 && [30, 50].map((p) => (
          <button key={p} type="button" onClick={() => setPercent(String(p))} className="px-2.5 py-1.5 rounded-lg bg-white border border-[#004080]/20 text-xs font-bold text-[#004080] hover:bg-[#d5e4f2] cursor-pointer">{p}%</button>
        ))}
        {total > 0 && (
          <button type="button" onClick={() => onChange(String(Math.floor(total)))} className="px-2.5 py-1.5 rounded-lg bg-white border border-[#004080]/20 text-xs font-bold text-[#004080] hover:bg-[#d5e4f2] cursor-pointer">{forBalance ? "Saldo completo" : "Pagó todo"}</button>
        )}
      </div>
      {over ? (
        <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">
          {forBalance ? `El pago no puede ser mayor que lo que falta (${formatPYG(Math.floor(total))}).` : `La seña no puede ser mayor que el total (${formatPYG(Math.round(total))}).`}
        </p>
      ) : valid && amount > 0 && total > 0 && !forBalance ? (
        <p className="mt-1.5 text-xs text-slate-600">
          {balanceOf(total, amount) === 0 ? "Pagado completo." : <>Pagó el {paidPercent(amount, total)}% · falta <b>{formatPYG(balanceOf(total, amount))}</b></>}
        </p>
      ) : null}
    </div>
  );
}

/** En la lista: cuánto pagó el cliente (suma de sus pagos) y el botón para ver o registrar pagos. */
function PaymentInfo({ rental, onOpen }: { rental: Rental; onOpen: () => void }) {
  const total = Number(rental.totalPrice) || 0;
  const paid = paidOf(rental);
  const count = rental.payments?.length ?? 0;
  const cancelled = rental.status === "CANCELADO";
  // Anulado sin pagos: no hay nada que mostrar ni cobrar. Presupuesto sin pagos: la seña se carga al confirmarlo.
  if ((cancelled || rental.status === "PRESUPUESTO") && paid <= 0) return null;
  const pct = paidPercent(paid, total);
  const button = (
    <button type="button" onClick={onOpen} className="mt-1 text-[11px] font-bold text-[#004080] hover:underline cursor-pointer">
      {count > 0 ? `Ver pagos (${count})` : "Registrar pago"}
    </button>
  );
  if (cancelled) {
    return (
      <div className="mt-1.5 w-36 text-[11px] leading-snug">
        <p className="font-bold text-slate-500">Seña retenida {formatPYG(paid)}</p>
        {button}
      </div>
    );
  }
  if (paid <= 0 || total <= 0) {
    return (
      <div className="mt-1.5 w-36">
        <p className="text-xs font-normal text-slate-400">Sin pagos registrados</p>
        {button}
      </div>
    );
  }
  return (
    <div className="mt-1.5 w-36" title={`Pagado: ${formatPYG(paid)} de ${formatPYG(Math.round(total))}`}>
      <p className={`text-xs font-bold ${pct >= 100 ? "text-emerald-700" : "text-[#004080]"}`}>{pct >= 100 ? "Pagado 100%" : `Pagó ${pct}%`}</p>
      <div className="mt-1 h-1.5 rounded-full bg-slate-200 overflow-hidden" role="img" aria-label={`Pagó el ${pct}% del total`}>
        <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-[#004080]"}`} style={{ width: `${pct}%` }} />
      </div>
      {pct < 100 && <p className="mt-1 text-[11px] font-normal text-slate-500">Falta {formatPYG(balanceOf(total, paid))}</p>}
      {button}
    </div>
  );
}

type Shortage = { productId: number; name: string; needed: number; free: number };

/** Reparte lo que falta de cada producto entre sus renglones, marcándolo como "de otra empresa" (lo ajusta el usuario después). */
function withShortage(items: RentalFormItem[], shortages?: Shortage[]): RentalFormItem[] {
  if (!shortages?.length) return items;
  const left = new Map(shortages.map((s) => [s.productId, s.needed - s.free]));
  return items.map((it) => {
    const missing = left.get(parseInt(it.productId)) ?? 0;
    const take = Math.min(missing, (Number(it.quantity) || 0) - externalOf(it));
    if (take <= 0) return it;
    left.set(parseInt(it.productId), missing - take);
    return { ...it, extQty: externalOf(it) + take };
  });
}

/** En la lista: lo que se les pagó a otras empresas por las unidades traídas de afuera (o aviso de que falta cargarlo). */
function ExternalInfo({ rental }: { rental: Rental }) {
  const lines = (rental.items ?? []).filter((i) => (i.externalQuantity ?? 0) > 0);
  if (lines.length === 0) return null;
  const withCost = lines.filter((i) => i.externalCost != null);
  const total = withCost.reduce((sum, i) => sum + (i.externalCost ?? 0), 0);
  const missing = lines.length - withCost.length;
  return (
    <div className={`mt-1.5 w-36 text-[11px] leading-snug ${rental.status === "CANCELADO" ? "opacity-60" : ""}`}>
      {withCost.length > 0 && <p className="font-bold text-amber-800">A otras empresas: {formatPYG(Math.round(total))}</p>}
      {missing > 0 && <p className="font-normal text-amber-700">Falta cargar el costo{lines.length > 1 ? ` de ${missing}` : ""}</p>}
    </div>
  );
}

// initialSearch / initialView / startWithNewForm: el panel abre la pestaña ya
// filtrada por un cliente (buscador de arriba), en el calendario (menú
// "Calendario") o con el formulario de alquiler nuevo (botón "Nuevo alquiler").
// Solo cuentan al montarse: el panel cambia la key para volver a aplicarlos.
// mode: "rentals" muestra solo lo confirmado (y su historial); "quotes", los
// presupuestos sin confirmar y los pedidos por WhatsApp. El formulario es el mismo.
export default function RentalsTab({ rentals: allRentals, products, cities, shippingSettings, pendingOrders, fetchData, isLoadingData, mode = "rentals", initialSearch = "", initialView = "lista", startWithNewForm = false, canDeletePayments = false }: { rentals: Rental[], products: Product[], cities: City[], shippingSettings: ShippingSettings | null, pendingOrders: CheckoutIntent[], fetchData: () => void, isLoadingData: boolean, mode?: "rentals" | "quotes", initialSearch?: string, initialView?: "lista" | "calendario", startWithNewForm?: boolean, canDeletePayments?: boolean }) {
  const quotesMode = mode === "quotes";
  // Los de esta pestaña. El formulario de edición busca en todos (allRentals):
  // al confirmar o pasar a presupuesto, el alquiler cambia de pestaña.
  const rentals = useMemo(
    () => allRentals.filter((r) => (r.status === "PRESUPUESTO") === quotesMode),
    [allRentals, quotesMode],
  );
  // Calculadora "km → envío": arranca con los km de la ciudad elegida, para
  // ajustarlos a la dirección exacta.
  const [calcKm, setCalcKm] = useState("");
  // Cálculo de la ubicación exacta de entrega en curso, y su error (si lo hubo).
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  // Texto actual del campo de ubicación, para que un cálculo que llega tarde sepa si sigue vigente.
  const deliveryInputRef = useRef("");
  const kmOfCity = (cityId: number | null | undefined) => {
    const km = cityId != null ? cities.find((c) => c.id === cityId)?.distanceKm : null;
    return km != null ? String(km) : "";
  };
  const toast = useToast();
  const [searchRental, setSearchRental] = useState(initialSearch);
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>("TODOS");
  const [view, setView] = useState<"lista" | "calendario">(initialView);
  const [isRentalModalOpen, setIsRentalModalOpen] = useState(startWithNewForm);
  const [isSavingRental, setIsSavingRental] = useState(false);
  // null = alquiler nuevo; un id = editando ese alquiler.
  const [editingId, setEditingId] = useState<number | null>(null);
  // Si este alquiler se está armando desde "Convertir en alquiler" de un
  // pedido por WhatsApp, el id de ese pedido (para enlazarlo al guardar).
  const [convertingIntentId, setConvertingIntentId] = useState<number | null>(null);
  const [rentalForm, setRentalForm] = useState<RentalForm>(EMPTY_FORM);
  // Unidades libres por producto durante TODAS las fechas elegidas en el formulario (null = todavía sin fechas).
  const [availability, setAvailability] = useState<Record<number, number> | null>(null);
  // Detalle de "quién lo tiene reservado" para un conflicto de stock: un solo
  // producto abierto a la vez. Guarda con qué fechas se pidió, así si el
  // admin las cambia después de abrirlo, el panel se considera cerrado en vez
  // de seguir mostrando una respuesta que ya no corresponde a esas fechas.
  const [holdersFor, setHoldersFor] = useState<{ productId: number; eventDate: string; returnDate: string } | null>(null);
  const [holders, setHolders] = useState<StockHolder[] | "loading" | "error" | null>(null);

  const editingRental = editingId !== null ? allRentals.find((r) => r.id === editingId) ?? null : null;
  // Uno devuelto o anulado ya no ocupa stock: solo se corrigen sus datos de contacto.
  const scheduleLocked = !!editingRental && editingRental.status !== "ACTIVO" && editingRental.status !== "PRESUPUESTO";
  const editingQuote = editingRental?.status === "PRESUPUESTO";
  // Alquiler que se está facturando (abre el formulario de factura).
  const [invoicingRental, setInvoicingRental] = useState<Rental | null>(null);
  // Mensaje de WhatsApp para el cliente (con quoteUrl, el que envía el link del presupuesto).
  const [messaging, setMessaging] = useState<{ rental: Rental; quoteUrl?: string } | null>(null);
  const [quotePdfBusyId, setQuotePdfBusyId] = useState<number | null>(null);
  const [quoteLinkBusyId, setQuoteLinkBusyId] = useState<number | null>(null);
  // Presupuesto que se está confirmando (ventana con la seña) y la seña escrita.
  const [confirmingQuote, setConfirmingQuote] = useState<Rental | null>(null);
  const [confirmDeposit, setConfirmDeposit] = useState("");
  const [confirmMethod, setConfirmMethod] = useState<PaymentMethod | null>(null);
  // Alquiler con la ventana de pagos abierta (lista y registrar un pago).
  const [paymentsRental, setPaymentsRental] = useState<Rental | null>(null);
  // Devolución (con lo roto o faltante, opcional) o roturas de un alquiler ya devuelto.
  const [damagesFor, setDamagesFor] = useState<{ rental: Rental; mode: "return" | "add" } | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  // Productos de los que faltan unidades PROPIAS para confirmar ese presupuesto (se calcula al abrir la ventana).
  const [confirmShort, setConfirmShort] = useState<{ rentalId: number; items: Shortage[] } | null>(null);

  const phaseOf = (r: Rental): RentalPhase => r.phase ?? (r.status === "ACTIVO" ? "EN_USO" : r.status);
  const counts = useMemo(() => {
    const c: Record<PhaseFilter, number> = { TODOS: rentals.length, PRESUPUESTO: 0, ATRASADO: 0, EN_USO: 0, RESERVADO: 0, DEVUELTO: 0, CANCELADO: 0, SALDO: 0 };
    for (const r of rentals) {
      c[r.phase ?? (r.status === "ACTIVO" ? "EN_USO" : r.status)] += 1;
      if (hasPendingBalance(r)) c.SALDO += 1;
    }
    return c;
  }, [rentals]);

  const visibleRentals = useMemo(() => {
    const term = searchRental.toLowerCase();
    // También por número: "31", "#31" o "Nº 31" encuentra el Alquiler Nº 31 (o el Presupuesto Nº 31).
    const number = searchedNumber(searchRental);
    return rentals
      .filter((r) => r.clientName.toLowerCase().includes(term) || (number !== null && hasNumber(r, number)))
      .filter((r) => phaseFilter === "TODOS" || (phaseFilter === "SALDO" ? hasPendingBalance(r) : (r.phase ?? (r.status === "ACTIVO" ? "EN_USO" : r.status)) === phaseFilter))
      .sort((a, b) => {
        const pa = PHASE_ORDER[a.phase ?? (a.status === "ACTIVO" ? "EN_USO" : a.status)];
        const pb = PHASE_ORDER[b.phase ?? (b.status === "ACTIVO" ? "EN_USO" : b.status)];
        if (pa !== pb) return pa - pb;
        // Dentro de lo vigente, el que llega primero arriba; en el historial, lo más reciente arriba.
        return pa <= PHASE_ORDER.PRESUPUESTO ? a.eventDate.localeCompare(b.eventDate) : b.createdAt.localeCompare(a.createdAt);
      });
  }, [rentals, searchRental, phaseFilter]);

  // Productos del selector: los del catálogo + los que ya tiene el alquiler que se edita
  // (aunque hayan sido dados de baja después, para no perderlos al editar).
  const productOptions = useMemo(() => {
    const list: { id: number; name: string; pricePerDay: number; totalStock: number; archived: boolean; unavailable?: boolean; categoryName?: string }[] =
      products.map((p) => ({ id: p.id, name: p.name, pricePerDay: p.pricePerDay, totalStock: p.totalStock, archived: false, unavailable: p.isUnavailable, categoryName: p.category?.name }));
    for (const item of editingRental?.items ?? []) {
      if (item.product && !list.some((p) => p.id === item.productId)) {
        list.push({ id: item.productId, name: item.product.name, pricePerDay: item.product.pricePerDay, totalStock: item.product.totalStock, archived: true, categoryName: item.product.category?.name });
      }
    }
    return list;
  }, [products, editingRental]);
  // ¿Este producto lleva color (mantel o servilleta)? Solo esos tienen la celda.
  const isColorProduct = (productId: number) => {
    const p = productOptions.find((o) => o.id === productId);
    return acceptsColor(p?.categoryName, p?.name);
  };

  // Disponibilidad real para las fechas elegidas. El propio alquiler que se
  // edita no cuenta como ocupación (excludeRentalId), y se ignora una respuesta
  // vieja si las fechas cambiaron mientras esperábamos.
  const { eventDate, returnDate } = rentalForm;
  useEffect(() => { deliveryInputRef.current = rentalForm.deliveryInput; }, [rentalForm.deliveryInput]);
  useEffect(() => {
    const controller = new AbortController();
    const valid = isRentalModalOpen && !scheduleLocked && eventDate && returnDate && returnDate >= eventDate;
    (async () => {
      if (!valid) { setAvailability(null); return; }
      try {
        const exclude = editingId !== null ? `&excludeRentalId=${editingId}` : "";
        const res = await apiFetch(`/rentals/availability?from=${eventDate}&to=${returnDate}${exclude}`, { signal: controller.signal });
        if (!res.ok || controller.signal.aborted) return;
        const data: { products: { id: number; available: number }[] } = await res.json();
        setAvailability(Object.fromEntries(data.products.map((p) => [p.id, p.available])));
      } catch {
        // Sin conexión o petición cancelada: el servidor igual valida al guardar.
      }
    })();
    return () => controller.abort();
  }, [isRentalModalOpen, scheduleLocked, eventDate, returnDate, editingId]);

  const openNewRental = () => { setEditingId(null); setConvertingIntentId(null); setRentalForm(EMPTY_FORM); setAvailability(null); setLocateError(null); setIsRentalModalOpen(true); };
  const openEditRental = (r: Rental, shortages?: Shortage[]) => {
    setEditingId(r.id);
    setConvertingIntentId(null);
    setAvailability(null);
    setRentalForm({
      clientName: r.clientName,
      clientPhone: r.clientPhone ?? "",
      cityId: r.cityId ? String(r.cityId) : "",
      shippingPrice: r.shippingPrice ?? 0,
      deposit: "",
      depositMethod: null,
      eventDate: toInputDate(r.eventDate),
      returnDate: toInputDate(r.returnDate),
      items: withShortage(r.items.map((i) => ({ productId: String(i.productId), quantity: i.quantity, unitPrice: i.unitPrice ?? i.product?.pricePerDay ?? 0, color: i.color ?? "",
        extQty: i.externalQuantity ? i.externalQuantity : "", extSupplier: i.externalSupplier ?? "", extPhone: i.externalPhone ?? "", extCost: i.externalCost != null ? String(i.externalCost) : "", extNote: i.externalNote ?? "" })), shortages),
      ...deliveryFormFields(r),
    });
    // Los km de la ubicación exacta, si la tiene, valen más que los de la ciudad.
    setCalcKm(r.deliveryKm != null ? String(r.deliveryKm) : kmOfCity(r.cityId));
    setLocateError(null);
    setIsRentalModalOpen(true);
  };
  // "Convertir en alquiler" de un pedido por WhatsApp: precarga el formulario
  // con lo que el cliente pidió en el carrito, incluido su teléfono si lo dejó.
  // El nombre queda vacío a propósito (recién se sabe en la conversación de WhatsApp).
  const openPrefilledRental = (intent: CheckoutIntent) => {
    setEditingId(null);
    setConvertingIntentId(intent.id);
    setAvailability(null);
    const matchedCity =
      (intent.cityId != null ? cities.find((c) => c.id === intent.cityId) : undefined) ??
      (intent.cityName ? cities.find((c) => normalize(c.name) === normalize(intent.cityName!)) : undefined);
    const dropped = intent.items.filter((i) => !products.some((p) => p.id === i.productId));
    const items = intent.items
      .filter((i) => products.some((p) => p.id === i.productId))
      .map((i) => ({ productId: String(i.productId), quantity: i.quantity, unitPrice: products.find((p) => p.id === i.productId)?.pricePerDay ?? 0, color: i.color ?? "", ...NO_EXTERNAL }));
    // El pedido pudo haber pedido un producto que después se dio de baja o se
    // borró: en vez de precargar menos ítems de los que el cliente pidió sin
    // decir nada, avisa cuáles quedaron afuera para que se agreguen a mano.
    if (dropped.length > 0) {
      toast.error(`Este pedido incluía ${dropped.map((i) => `${i.quantity}x ${i.productName}`).join(", ")}, que ya no está disponible. Agregalo a mano si corresponde.`);
    }
    setRentalForm({
      clientName: "",
      clientPhone: intent.clientPhone ? displayPhone(intent.clientPhone) : "",
      cityId: matchedCity ? String(matchedCity.id) : "",
      shippingPrice: matchedCity ? matchedCity.price : "",
      deposit: "",
      depositMethod: null,
      eventDate: intent.eventDate ? toInputDate(intent.eventDate) : "",
      returnDate: intent.returnDate ? toInputDate(intent.returnDate) : "",
      items: items.length > 0 ? items : [{ productId: "", quantity: 1, unitPrice: "", color: "", ...NO_EXTERNAL }],
      deliveryInput: "",
      deliveryAddress: "",
      delivery: null,
      deliveryFrom: "",
      deliveryTo: "",
      pickupFrom: "",
      pickupTo: "",
      notes: "",
    });
    setCalcKm(kmOfCity(matchedCity?.id));
    setLocateError(null);
    setIsRentalModalOpen(true);
  };
  const closeRentalModal = () => { setIsRentalModalOpen(false); setEditingId(null); setConvertingIntentId(null); setRentalForm(EMPTY_FORM); setAvailability(null); setCalcKm(""); setLocateError(null); };

  // El admin decide (tras hablar por WhatsApp) que ese pedido no prosperó.
  const discardIntent = async (intent: CheckoutIntent) => {
    if (!window.confirm(`¿Descartar el pedido de ${formatPYG(intent.totalAmount)}? Esto no se puede deshacer, pero no borra nada del cliente.`)) return;
    try {
      const res = await apiFetch(`/analytics/checkout-intents/${intent.id}/discard`, { method: "PATCH" });
      if (res.ok) { fetchData(); toast.success("Pedido descartado."); }
      else toast.error(`No se pudo descartar: ${await readApiError(res)}`);
    } catch { toast.error("Error de conexión. Revisá tu internet e intentá de nuevo."); }
  };

  // Precio POR DEFECTO al elegir un producto en un renglón (el admin puede
  // después corregirlo a mano: la cotización real suele diferir del
  // catálogo). Si el producto ya estaba en el alquiler, arranca con su
  // precio histórico; si no, con el vigente.
  const defaultPriceFor = useCallback(
    (productId: number): number => {
      const historical = editingRental?.items.find((i) => i.productId === productId)?.unitPrice;
      return historical ?? productOptions.find((p) => p.id === productId)?.pricePerDay ?? 0;
    },
    [editingRental, productOptions],
  );

  const addRentalItem = () => { setRentalForm({ ...rentalForm, items: [...rentalForm.items, { productId: "", quantity: 1, unitPrice: "", color: "", ...NO_EXTERNAL }] }); };
  const removeRentalItem = (index: number) => { const newItems = rentalForm.items.filter((_, i) => i !== index); setRentalForm({ ...rentalForm, items: newItems }); };
  const updateRentalItem = (index: number, field: "quantity" | "unitPrice" | "color" | "extQty" | "extSupplier" | "extPhone" | "extCost" | "extNote", value: string | number) => {
    const newItems = rentalForm.items.map((item, i) => (i === index ? { ...item, [field]: value } : item));
    setRentalForm({ ...rentalForm, items: newItems });
  };
  // Marca `extra` unidades más de este renglón como traídas de otra empresa (nunca más que las pedidas).
  const coverWithExternal = (index: number, extra: number) => {
    setRentalForm((prev) => ({
      ...prev,
      items: prev.items.map((it, i) => (i === index ? { ...it, extQty: Math.max(1, Math.min(Number(it.quantity) || 1, externalOf(it) + extra)) } : it)),
    }));
  };
  const clearExternal = (index: number) => {
    setRentalForm((prev) => ({ ...prev, items: prev.items.map((it, i) => (i === index ? { ...it, ...NO_EXTERNAL } : it)) }));
  };
  // Cambiar el producto de un renglón actualiza productId Y precarga su
  // precio por defecto a la vez (en un solo setState, para no pisarse con
  // updateRentalItem si se llamaran por separado).
  const updateRentalItemProduct = (index: number, newProductId: string) => {
    const pid = newProductId ? parseInt(newProductId) : null;
    // El color solo existe en manteles y servilletas: al pasar a otro tipo de producto se borra.
    const keepsColor = pid !== null && isColorProduct(pid);
    const newItems = rentalForm.items.map((item, i) => (i === index ? { ...item, productId: newProductId, unitPrice: pid !== null ? defaultPriceFor(pid) : "", color: keepsColor ? item.color : "" } : item));
    setRentalForm({ ...rentalForm, items: newItems });
  };
  // Igual que arriba, pero para la ciudad: precarga el envío con el precio
  // de la ciudad elegida (el admin lo puede corregir después).
  const handleCityChange = (newCityId: string) => {
    // Con la ubicación exacta ya calculada, el envío sale de esos km: elegir
    // la ciudad después no lo pisa con el precio aproximado de la ciudad.
    if (rentalForm.delivery?.km != null) {
      setRentalForm({ ...rentalForm, cityId: newCityId });
      return;
    }
    const cid = newCityId ? parseInt(newCityId) : null;
    const city = cid !== null ? cities.find((c) => c.id === cid) : undefined;
    const defaultShipping = cid !== null ? (city?.price ?? 0) : "";
    setRentalForm({ ...rentalForm, cityId: newCityId, shippingPrice: defaultShipping });
    setCalcKm(kmOfCity(cid));
  };

  // Ubicación exacta de entrega: el servidor lee el link o las coordenadas y
  // calcula los km por calle desde el depósito; con esos km se aplica la
  // fórmula de envío (la misma de Zonas de Entrega) y se completa el precio.
  const locateDelivery = async () => {
    const input = rentalForm.deliveryInput.trim();
    if (!input || locating) return;
    setLocating(true);
    setLocateError(null);
    // El resultado depende solo del texto que se calculó: si mientras tanto el
    // campo cambió (se siguió escribiendo, se tocó "Quitar" o se cerró el
    // formulario), se descarta en vez de dejar un punto que no corresponde al
    // texto que se ve, o colarlo en el formulario siguiente.
    const stillCurrent = () => deliveryInputRef.current.trim() === input;
    try {
      const res = await apiFetch("/routing/locate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input }),
      });
      if (!res.ok) { const message = await readApiError(res); if (stillCurrent()) setLocateError(message); return; }
      const result: LocateResult = await res.json();
      if (!stillCurrent()) return;
      const quote = shippingSettings ? quoteShipping(result.distanceKm, shippingSettings) : null;
      // setState funcional: mientras esperaba la respuesta el admin pudo seguir escribiendo en otros campos.
      setRentalForm((prev) => ({
        ...prev,
        delivery: { lat: result.point.lat, lng: result.point.lng, km: result.distanceKm, method: result.method, durationMinutes: result.durationMinutes, provider: result.provider, warning: result.warning },
        // "A coordinar" (más lejos que el máximo) no tiene precio automático: se deja el que había.
        shippingPrice: quote && quote.kind !== "coordinate" ? quote.price : prev.shippingPrice,
      }));
      setCalcKm(String(result.distanceKm));
    } catch {
      if (stillCurrent()) setLocateError("Error de conexión. Revisá tu internet e intentá de nuevo.");
    } finally {
      setLocating(false);
    }
  };
  const clearDelivery = () => {
    setRentalForm({ ...rentalForm, deliveryInput: "", delivery: null });
    setLocateError(null);
    setCalcKm(kmOfCity(rentalForm.cityId ? parseInt(rentalForm.cityId) : null));
  };
  // Calculadora "km → precio de envío" con la fórmula de Zonas de Entrega.
  const calcKmValue = calcKm.trim() === "" ? NaN : Number(calcKm);
  const calcQuote = shippingSettings && Number.isFinite(calcKmValue) && calcKmValue >= 0 ? quoteShipping(calcKmValue, shippingSettings) : null;

  // Unidades NUESTRAS pedidas por producto (si el mismo producto está en dos filas se suman).
  // Las que se traen de otra empresa no ocupan nuestro stock, así que no cuentan.
  const requestedByProduct = useMemo(() => {
    const m = new Map<number, number>();
    for (const item of rentalForm.items) {
      if (!item.productId) continue;
      const id = parseInt(item.productId);
      m.set(id, (m.get(id) ?? 0) + (Number(item.quantity) || 0) - externalOf(item));
    }
    return m;
  }, [rentalForm.items]);

  // Vista previa del total: precio y envío son los que están cargados AHORA
  // en el formulario (unitPrice/shippingPrice), que es exactamente lo que se
  // manda al guardar — no hay que recalcular nada por separado.
  const formTotal = useMemo(() => {
    const itemsSubtotal = rentalForm.items.reduce((sum, item) => sum + (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0), 0);
    const shipping = Number(rentalForm.shippingPrice) || 0;
    // Lo cobrado por roturas sigue en el total (el servidor lo suma igual al guardar).
    const damages = editingRental ? damageCharges(editingRental) : 0;
    return { itemsSubtotal, shipping, damages, total: itemsSubtotal + shipping + damages };
  }, [rentalForm.items, rentalForm.shippingPrice, editingRental]);

  // Al chocar con el stock, muestra (o esconde) exactamente qué otros alquileres
  // tienen reservadas las unidades de ese producto en esas fechas.
  const toggleHolders = async (productId: number) => {
    if (holdersFor?.productId === productId && holdersFor.eventDate === eventDate && holdersFor.returnDate === returnDate) {
      setHoldersFor(null);
      return;
    }
    setHoldersFor({ productId, eventDate, returnDate });
    setHolders("loading");
    try {
      const exclude = editingId !== null ? `&excludeRentalId=${editingId}` : "";
      const res = await apiFetch(`/rentals/availability/holders?productId=${productId}&from=${eventDate}&to=${returnDate}${exclude}`);
      if (!res.ok) { setHolders("error"); return; }
      setHolders(await res.json());
    } catch { setHolders("error"); }
  };

  const handleSaveRental = async (e: React.FormEvent) => {
    e.preventDefault();
    // Un presupuesto (nuevo o que se está editando) no reserva stock: no se bloquea por disponibilidad.
    // Qué botón se apretó lo dice el propio formulario (submitter): así Enter dentro de un campo,
    // que acciona el botón principal, nunca guarda un presupuesto por accidente.
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    // El botón del PDF guarda y arma el presupuesto en PDF en el mismo paso.
    // - Al crear (de cero o desde un pedido por WhatsApp): se guarda como
    //   PRESUPUESTO, sin reservar stock, hasta que el cliente lo confirme.
    // - Al editar: el alquiler conserva su estado (un presupuesto sigue siendo
    //   presupuesto; uno confirmado sigue reservado) y solo se genera el PDF.
    const wantsPdf = submitter?.dataset.quote === "true";
    const isQuote = editingId !== null ? editingQuote : wantsPdf;

    // Pegó coordenadas sin calcularlas: guardar así las perdería sin avisar.
    // Un link sí se guarda aunque no se calcule (queda para abrirlo desde el alquiler).
    if (rentalForm.deliveryInput.trim() && !rentalForm.delivery && !extractLink(rentalForm.deliveryInput)) {
      toast.error('Tocá "Calcular" para leer la ubicación de entrega, o borrala si no la vas a usar.');
      return;
    }

    // Seña (solo al crear): queda como el primer pago, con su forma de pago.
    const deposit = editingId === null ? depositValue(rentalForm.deposit) : null;
    if (deposit !== null && !(deposit >= 0)) {
      toast.error("La seña tiene que ser un monto en guaraníes (o dejala vacía).");
      return;
    }
    if (deposit !== null && deposit > formTotal.total) {
      toast.error(`La seña (${formatPYG(deposit)}) no puede ser mayor que el total (${formatPYG(formTotal.total)}).`);
      return;
    }
    if (deposit && !rentalForm.depositMethod) {
      toast.error("Elegí cómo pagó la seña: efectivo o transferencia.");
      return;
    }
    // Al editar: el total no puede quedar por debajo de lo que ya pagó (el servidor también lo frena).
    const alreadyPaid = editingRental ? paidOf(editingRental) : 0;
    if (editingRental && alreadyPaid > formTotal.total) {
      toast.error(`El total (${formatPYG(formTotal.total)}) no puede quedar por debajo de lo que ya pagó el cliente (${formatPYG(alreadyPaid)}). Si fue un pago cargado de más, el dueño lo puede borrar en "Ver pagos".`);
      return;
    }

    if (!scheduleLocked) {
      // El buscador de productos ya no es un <select required>: sin esto, un
      // renglón sin producto elegido pasaría la validación nativa del form.
      if (rentalForm.items.some((item) => !item.productId)) {
        toast.error("Elegí un producto para cada renglón (o quitalo con la papelera).");
        return;
      }
      if (new Date(rentalForm.returnDate) < new Date(rentalForm.eventDate)) {
        toast.error("La fecha de devolución no puede ser anterior a la fecha del evento.");
        return;
      }
      // Unidades de otra empresa: se avisa cada incoherencia en vez de descartar datos en silencio.
      for (const item of rentalForm.items) {
        const name = productOptions.find((p) => p.id === parseInt(item.productId))?.name ?? "un producto";
        const raw = String(item.extQty).trim();
        const ext = raw === "" ? 0 : Number(raw);
        if (!Number.isInteger(ext) || ext < 0) { toast.error(`"${name}": las unidades de otra empresa tienen que ser un número entero (o 0).`); return; }
        if (ext > (Number(item.quantity) || 0)) { toast.error(`"${name}": no podés traer ${ext} de otra empresa si el pedido es de ${Number(item.quantity) || 0}.`); return; }
        if (ext === 0 && hasExternalText(item)) { toast.error(`"${name}": cargaste datos de otra empresa pero 0 unidades. Indicá cuántas son o quitá esos datos.`); return; }
        if (ext > 0 && !item.extSupplier.trim()) { toast.error(`"${name}": indicá la empresa o el dueño a quien le alquilás las ${ext} unidades.`); return; }
        const cost = item.extCost.trim();
        if (cost !== "" && (!Number.isInteger(Number(cost)) || Number(cost) < 0)) { toast.error(`"${name}": el costo de las unidades de otra empresa tiene que ser un monto en guaraníes, sin decimales.`); return; }
      }

      // Aviso rápido con la disponibilidad ya calculada para esas fechas; la
      // decisión final la toma el servidor de forma atómica al guardar.
      if (availability && !isQuote) {
        for (const [productId, quantity] of requestedByProduct) {
          const free = availability[productId];
          const option = productOptions.find((p) => p.id === productId);
          const name = option?.name ?? "el producto";
          if (free !== undefined && quantity > free) {
            toast.error(option?.unavailable ? `"${name}" está marcado como No disponible. Ponelo disponible en Productos o traé las unidades de otra empresa.` : `No hay suficiente stock de "${name}" en esas fechas: pediste ${quantity} y solo hay ${free} libres.`);
            return;
          }
        }
      }
    }

    setIsSavingRental(true);
    try {
      // El envío y el precio de cada producto son los que el admin ve y puede
      // corregir a mano en el formulario (la cotización real suele diferir
      // del catálogo): se mandan siempre tal cual están cargados, no hay que
      // adivinar si "cambiaron" — eso ya evita el problema de antes, donde
      // mandar la ciudad sin querer recongelaba el envío al precio de hoy.
      const contact = {
        clientName: rentalForm.clientName,
        clientPhone: rentalForm.clientPhone,
        cityId: rentalForm.cityId ? parseInt(rentalForm.cityId) : null,
        shippingPrice: Number(rentalForm.shippingPrice) || 0,
        // La ubicación de entrega es un dato de contacto más: se corrige siempre.
        deliveryLat: rentalForm.delivery?.lat ?? null,
        deliveryLng: rentalForm.delivery?.lng ?? null,
        deliveryKm: rentalForm.delivery?.km ?? null,
        deliveryAddress: rentalForm.deliveryAddress.trim() || null,
        // El link tal cual se pegó (null si se pegaron coordenadas o se borró).
        deliveryUrl: extractLink(rentalForm.deliveryInput),
        // Horario en que el cliente espera la entrega y el retiro (vacío = sin horario).
        deliveryWindowFrom: rentalForm.deliveryFrom || null,
        deliveryWindowTo: rentalForm.deliveryTo || null,
        pickupWindowFrom: rentalForm.pickupFrom || null,
        pickupWindowTo: rentalForm.pickupTo || null,
        // Notas internas: solo se mandan si hay texto o si se borró una que existía (igual que la seña,
        // para que un servidor todavía sin actualizar siga aceptando los pedidos que no las usan).
        ...(rentalForm.notes.trim() || editingRental?.notes ? { notes: rentalForm.notes.trim() || null } : {}),
        // La seña (solo al crear) se manda únicamente si se cargó: un alquiler sin seña
        // no depende de que el servidor ya conozca los pagos.
        ...(deposit && rentalForm.depositMethod ? { paymentAmount: deposit, paymentMethod: rentalForm.depositMethod } : {}),
      };
      const schedule = scheduleLocked ? {} : {
        eventDate: new Date(rentalForm.eventDate).toISOString(),
        returnDate: new Date(rentalForm.returnDate).toISOString(),
        items: rentalForm.items.map((item) => ({
          productId: parseInt(item.productId),
          quantity: parseInt(item.quantity.toString()),
          unitPrice: Number(item.unitPrice) || 0,
          // Sin color elegido, el campo NI SE MANDA (el servidor lo guarda como "sin
          // color"). Así, si Vercel publica antes que Render, el servidor viejo —que
          // no conoce este campo y rechaza los desconocidos— sigue aceptando todos
          // los alquileres sin color. La celda de color solo existe en manteles y
          // servilletas (y se vacía al cambiar a otro producto), así que un color
          // escrito acá siempre es de uno de ellos; si el servidor no lo considera así, responde
          // con un error claro en vez de descartarlo en silencio.
          ...(item.color.trim() ? { color: item.color.trim() } : {}),
          // Igual que el color: sin unidades de otra empresa, estos campos ni se mandan (un servidor
          // viejo, que no los conoce, sigue aceptando todos los alquileres que no los usan).
          ...(externalOf(item) > 0 ? {
            externalQuantity: externalOf(item),
            externalSupplier: item.extSupplier.trim(),
            ...(item.extPhone.trim() ? { externalPhone: item.extPhone.trim() } : {}),
            ...(item.extCost.trim() ? { externalCost: Math.round(Number(item.extCost)) } : {}),
            ...(item.extNote.trim() ? { externalNote: item.extNote.trim() } : {}),
          } : {}),
        })),
      };
      // Si viene de "Convertir en alquiler" de un pedido por WhatsApp, enlaza
      // ese pedido con el alquiler o presupuesto recién creado (solo al crear, no al editar).
      const linkIntent = editingId === null && convertingIntentId !== null ? { checkoutIntentId: convertingIntentId } : {};
      const quoteFlag = editingId === null && isQuote ? { asQuote: true } : {};
      const noun = isQuote ? "presupuesto" : "alquiler";

      const res = await apiFetch(editingId !== null ? `/rentals/${editingId}` : "/rentals", {
        method: editingId !== null ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...contact, ...schedule, ...linkIntent, ...quoteFlag }),
      });
      if (res.ok) {
        // El servidor devuelve el alquiler completo (productos, ciudad, envío): alcanza para armar el PDF.
        const saved: Rental = await res.json();
        closeRentalModal();
        fetchData();
        // Si se creó en la otra pestaña, se avisa dónde quedó (si no, "desaparece" de la lista).
        toast.success(
          editingId !== null
            ? `${isQuote ? "Presupuesto" : "Alquiler"} actualizado.`
            : isQuote
              ? `Presupuesto guardado${quotesMode ? "" : " (está en Presupuestos)"}: no reserva stock hasta que lo confirmes.`
              : `Alquiler registrado${quotesMode ? " (está en Alquileres)" : ""}: el stock quedó reservado para esas fechas.`,
        );
        if (wantsPdf) await sendQuotePdf(saved);
      } else {
        toast.error(`No se pudo ${editingId !== null ? `guardar el ${noun}` : `crear el ${noun}`}: ${await readApiError(res)}`);
      }
    } catch { toast.error("Error de conexión. Revisá tu internet e intentá de nuevo."); } finally { setIsSavingRental(false); }
  };

  // Anular y reabrir no tocan contadores: el servidor calcula la disponibilidad
  // desde el estado de cada alquiler, así que solo cambia el estado. Devolver va
  // por DamagesModal (puede anotar lo roto o faltante, que sí baja el stock).
  const changeStatus = async (r: Rental, action: "cancel" | "reopen" | "discard") => {
    const invoice = currentInvoice(r);
    const invoiceWarning = invoice ? `\n\nOjo: tiene la factura ${formatInvoiceNumber(invoice)}. Anulala aparte en Factura Electrónica (hasta 48 h después de emitida).` : "";
    const texts = {
      cancel: { confirm: `¿Anular el alquiler de ${r.clientName}? Las unidades reservadas quedan libres y el alquiler deja de contar en las estadísticas.${paidOf(r) > 0 ? ` Lo que pagó (${formatPYG(paidOf(r))}) queda como cobrado: la seña no se devuelve.` : ""}${invoiceWarning}`, ok: "Alquiler anulado: las unidades quedaron libres.", fail: "No se pudo anular el alquiler" },
      reopen: { confirm: `¿Reabrir el alquiler de ${r.clientName}? Vuelve a ocupar sus unidades (se comprueba que sigan libres).`, ok: "Alquiler reabierto.", fail: "No se pudo reabrir el alquiler" },
      discard: { confirm: `¿Descartar el presupuesto de ${r.clientName}? Se borra definitivamente.`, ok: "Presupuesto descartado.", fail: "No se pudo descartar el presupuesto" },
    }[action];
    // Lo roto ya bajó del stock: el servidor no reabre un alquiler con roturas (contarían dos veces).
    if (action === "reopen" && r.damages?.length) {
      toast.error("Tiene roturas o faltantes anotados. Si la devolución fue un error, el dueño los borra en «Roturas» y después se puede reabrir.");
      return;
    }
    if (!window.confirm(texts.confirm)) return;
    try {
      const res = action === "discard"
        ? await apiFetch(`/rentals/${r.id}`, { method: "DELETE" })
        : await apiFetch(`/rentals/${r.id}/${action}`, { method: "PATCH" });
      if (res.ok) { fetchData(); toast.success(texts.ok); }
      else toast.error(`${texts.fail}: ${await readApiError(res)}`);
    } catch { toast.error("Error de conexión. Revisá tu internet e intentá de nuevo."); }
  };

  // Confirmar un presupuesto: ventana propia para registrar la seña que pagó el cliente
  // (queda como un pago más; lo que ya pagó antes se muestra, no se vuelve a cargar).
  const openConfirmQuote = (r: Rental) => {
    setConfirmingQuote(r);
    setConfirmDeposit("");
    setConfirmMethod(null);
    setConfirmShort(null);
    void checkShortage(r);
  };
  // Mira antes de confirmar si alcanzan las unidades PROPIAS (las traídas de otra empresa no cuentan):
  // si faltan, la ventana lo explica y ofrece completarlas con otra empresa, en vez de un error al final.
  const checkShortage = async (r: Rental) => {
    try {
      const res = await apiFetch(`/rentals/availability?from=${toInputDate(r.eventDate)}&to=${toInputDate(r.returnDate)}&excludeRentalId=${r.id}`);
      if (!res.ok) return; // sin dato: el servidor igual lo comprueba al confirmar
      const data: { products: { id: number; available: number }[] } = await res.json();
      const free = new Map(data.products.map((p) => [p.id, p.available]));
      const needed = new Map<number, number>();
      for (const it of r.items) needed.set(it.productId, (needed.get(it.productId) ?? 0) + it.quantity - (it.externalQuantity ?? 0));
      const items: Shortage[] = [];
      for (const [productId, n] of needed) {
        const f = free.get(productId);
        if (f !== undefined && n > f) items.push({ productId, name: r.items.find((i) => i.productId === productId)?.product?.name ?? "Producto", needed: n, free: f });
      }
      setConfirmShort({ rentalId: r.id, items });
    } catch { /* sin conexión: el servidor igual lo comprueba al confirmar */ }
  };
  const confirmShortages = confirmingQuote && confirmShort?.rentalId === confirmingQuote.id ? confirmShort.items : [];
  // Cierra la ventana y abre el presupuesto con lo que falta ya marcado como "de otra empresa".
  const completeWithExternal = () => {
    const quote = confirmingQuote;
    if (!quote || confirmShortages.length === 0) return;
    const shortages = confirmShortages;
    setConfirmingQuote(null);
    setConfirmDeposit("");
    setConfirmMethod(null);
    openEditRental(quote, shortages);
    toast.info(`Marcamos ${shortages.reduce((n, s) => n + (s.needed - s.free), 0)} unidades como "de otra empresa". Completá a quién se las alquilás y el costo, guardá y después confirmá el presupuesto.`);
  };
  const closeConfirmQuote = () => { if (!isConfirming) { setConfirmingQuote(null); setConfirmDeposit(""); setConfirmMethod(null); setConfirmShort(null); } };
  const submitConfirmQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = confirmingQuote;
    if (!r || isConfirming) return;
    if (confirmShortages.length > 0) { toast.error("Faltan unidades propias para esas fechas: completalas con otra empresa o cambiá el presupuesto."); return; }
    const balance = balanceOf(Number(r.totalPrice) || 0, paidOf(r));
    const deposit = depositValue(confirmDeposit);
    if (deposit !== null && !(deposit >= 0)) { toast.error("La seña tiene que ser un monto en guaraníes (o dejala vacía)."); return; }
    if (deposit !== null && deposit > balance) { toast.error(`La seña (${formatPYG(deposit)}) no puede ser mayor que lo que falta pagar (${formatPYG(balance)}).`); return; }
    if (deposit && !confirmMethod) { toast.error("Elegí cómo pagó la seña: efectivo o transferencia."); return; }
    setIsConfirming(true);
    try {
      // El pago solo viaja si se cargó uno: confirmar sin seña no depende de que el servidor ya conozca los pagos.
      const res = await apiFetch(`/rentals/${r.id}/confirm`, {
        method: "PATCH",
        ...(deposit && confirmMethod ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paymentAmount: deposit, paymentMethod: confirmMethod }) } : {}),
      });
      if (res.ok) {
        setConfirmingQuote(null);
        setConfirmDeposit("");
        setConfirmMethod(null);
        setConfirmShort(null);
        fetchData();
        toast.success("Presupuesto confirmado: pasó a Alquileres y el stock quedó reservado.");
      } else {
        toast.error(`No se pudo confirmar el presupuesto: ${await readApiError(res)}`);
      }
    } catch { toast.error("Error de conexión. Revisá tu internet e intentá de nuevo."); } finally { setIsConfirming(false); }
  };

  // PDF del presupuesto con los datos del emisor de Factura Electrónica. En el
  // celular abre "Compartir" (WhatsApp, correo…); en la computadora lo descarga.
  const sendQuotePdf = async (r: Rental) => {
    setQuotePdfBusyId(r.id);
    try {
      const res = await apiFetch("/invoices/settings");
      if (!res.ok) { toast.error(`No se pudieron cargar los datos del emisor: ${await readApiError(res)}`); return; }
      const { settings }: InvoiceSettingsView = await res.json();
      const { quotePdf, quoteFileName } = await import("../../lib/invoice-pdf");
      const blob = await quotePdf(r, settings);
      const result = await sharePdf(blob, quoteFileName(r), `Presupuesto de ${settings.tradeName} para ${r.clientName}`);
      if (result === "downloaded") toast.info("El PDF del presupuesto se descargó para que lo envíes.");
    } catch {
      toast.error("No se pudo generar el PDF del presupuesto. Probá de nuevo.");
    } finally {
      setQuotePdfBusyId(null);
    }
  };

  // Link para que el cliente vea el presupuesto y lo acepte. El servidor crea la clave la primera
  // vez; después es siempre el mismo link, y muestra el presupuesto como está en ese momento.
  const openQuoteLink = async (r: Rental) => {
    setQuoteLinkBusyId(r.id);
    try {
      const res = await apiFetch(`/quotes/link/${r.id}`, { method: "POST" });
      if (!res.ok) { toast.error(`No se pudo crear el link: ${await readApiError(res)}`); return; }
      const { token }: { token: string } = await res.json();
      setMessaging({ rental: r, quoteUrl: absoluteUrl(`/presupuesto#${token}`) });
    } catch {
      toast.error("Error de conexión. Revisá tu internet e intentá de nuevo.");
    } finally {
      setQuoteLinkBusyId(null);
    }
  };

  // Abre WhatsApp con el mensaje para pedirle una reseña en Google al cliente
  // (solo en alquileres devueltos). Las reseñas son lo que más pesa para
  // aparecer en Google Maps y para que un cliente nuevo confíe.
  const requestReview = (r: Rental) => {
    if (!BUSINESS.googleReviewUrl) {
      toast.error("Falta el link de reseñas de Google. Cargalo en Vercel como NEXT_PUBLIC_GOOGLE_REVIEW_URL (o pasáselo a Claude para que lo deje configurado).");
      return;
    }
    const phone = toWhatsappNumber(r.clientPhone);
    if (!phone) {
      toast.error(`No se pudo interpretar el teléfono de ${r.clientName}. Corregilo en el alquiler (ej. 0985 123 456).`);
      return;
    }
    const firstName = r.clientName.trim().split(/\s+/)[0];
    const message = `¡Hola ${firstName}! 😊 Gracias por confiar en LT Recepciones para tu evento. Si quedaste conforme, nos ayudaría muchísimo que nos dejes una reseña en Google (te lleva menos de un minuto): ${BUSINESS.googleReviewUrl}\n\n¡Muchas gracias!`;
    window.open(whatsappLinkTo(phone, message), "_blank", "noopener,noreferrer");
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row justify-between gap-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
          <input type="text" placeholder="Buscar cliente o Nº..." aria-label="Buscar cliente o número" value={searchRental} onChange={(e) => setSearchRental(e.target.value)} className="pl-10 pr-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#004080] focus:outline-none w-full sm:w-64 text-slate-900" />
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center bg-slate-100 rounded-xl p-1" role="group" aria-label="Tipo de vista">
            <button
              onClick={() => setView("lista")}
              aria-pressed={view === "lista"}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-bold transition-colors cursor-pointer ${view === "lista" ? "bg-white text-[#004080] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
            >
              <List className="w-4 h-4" /> Lista
            </button>
            <button
              onClick={() => setView("calendario")}
              aria-pressed={view === "calendario"}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-bold transition-colors cursor-pointer ${view === "calendario" ? "bg-white text-[#004080] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
            >
              <LayoutGrid className="w-4 h-4" /> Calendario
            </button>
          </div>
          {/* En el celular está el "+ Presupuesto" de la barra de abajo (acá se partía en dos renglones) */}
          <button onClick={openNewRental} className="hidden lg:flex items-center bg-[#004080] text-white px-5 py-2.5 rounded-xl hover:bg-[#00294f] transition-colors font-medium shadow-md cursor-pointer whitespace-nowrap">
            <Plus className="w-5 h-5 mr-2" /> {quotesMode ? "Nuevo Presupuesto" : "Nuevo Alquiler"}
          </button>
        </div>
      </div>

      {/* Pedidos nuevos por WhatsApp sin confirmar todavía */}
      {quotesMode && <PendingOrdersPanel intents={pendingOrders} onConvert={openPrefilledRental} onDiscard={discardIntent} />}

      {/* Aviso de atrasos: la mercadería debería haber vuelto y sigue ocupando stock */}
      {counts.ATRASADO > 0 && (
        <div role="alert" className="mx-6 mt-5 flex flex-col sm:flex-row sm:items-center gap-3 bg-red-50 border border-red-200 text-red-800 px-5 py-4 rounded-2xl">
          <TriangleAlert className="w-5 h-5 shrink-0 text-red-500" />
          <p className="flex-1 text-sm font-medium">
            {counts.ATRASADO === 1 ? "Hay 1 alquiler atrasado" : `Hay ${counts.ATRASADO} alquileres atrasados`}: la fecha de devolución ya pasó y no se marcaron como devueltos. Mientras tanto siguen ocupando stock.
          </p>
          {phaseFilter !== "ATRASADO" && (
            <button onClick={() => setPhaseFilter("ATRASADO")} className="bg-red-600 text-white text-sm font-bold px-4 py-2 rounded-xl hover:bg-red-700 cursor-pointer">Ver atrasados</button>
          )}
        </div>
      )}

      {/* Filtros por etapa (los presupuestos tienen su propia pestaña) */}
      {!quotesMode && (
      <div className="px-6 pt-5 flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setPhaseFilter(f.key)}
            aria-pressed={phaseFilter === f.key}
            className={`px-3.5 py-1.5 rounded-full text-sm font-medium border transition-colors cursor-pointer ${
              phaseFilter === f.key
                ? "bg-[#004080] text-white border-[#004080]"
                : f.key === "ATRASADO" && counts.ATRASADO > 0
                  ? "bg-red-50 text-red-700 border-red-200 hover:bg-red-100"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            {f.label} <span className="opacity-70">{counts[f.key]}</span>
          </button>
        ))}
      </div>
      )}

      {view === "calendario" ? (
        isLoadingData ? (
          <p className="text-center py-8 text-slate-500">Cargando...</p>
        ) : (
          <RentalsCalendar rentals={visibleRentals} onSelectRental={openEditRental} />
        )
      ) : (
      <div className="overflow-x-auto mt-4">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 text-slate-500 text-sm uppercase tracking-wider">
              <th className="px-6 py-4 font-medium">Cliente & Evento</th>
              <th className="px-6 py-4 font-medium">Productos Llevados</th>
              <th className="px-6 py-4 font-medium">Total</th>
              <th className="px-6 py-4 font-medium">Estado</th>
              <th className="px-6 py-4 font-medium text-right">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoadingData ? <tr><td colSpan={5} className="text-center py-8 text-slate-500">Cargando...</td></tr> :
             visibleRentals.length === 0 ? <tr><td colSpan={5} className="text-center py-12 text-slate-500"><CalendarDays className="w-12 h-12 text-slate-300 mx-auto mb-3"/>{quotesMode ? (rentals.length === 0 ? "No hay presupuestos sin confirmar." : "Ningún presupuesto coincide con la búsqueda.") : rentals.length === 0 ? "No hay alquileres." : "No hay alquileres con ese filtro."}</td></tr> :
             visibleRentals.map((rental) => (
                <tr key={rental.id} className={`hover:bg-slate-50 transition-colors ${phaseOf(rental) === "ATRASADO" ? "bg-red-50/40" : ""}`}>
                  <td className="px-6 py-4">
                    {rentalNumberLabel(rental) && <p className="text-xs font-semibold text-slate-400 tabular-nums">{rentalNumberLabel(rental)}</p>}
                    <p className="font-bold text-slate-900 text-lg">{rental.clientName}</p>
                    <p className="text-sm text-slate-500 mb-1">{rental.clientPhone || 'Sin teléfono'}</p>
                    {rental.createdBy?.name && <p className="text-xs text-slate-400 mb-1">Cargado por {rental.createdBy.name}</p>}
                    {rental.city?.name && (
                      <p className="text-xs text-[#004080] mb-1 flex items-center"><MapPin className="w-3 h-3 mr-1" />{rental.city.name}</p>
                    )}
                    {rental.deliveryLat != null && rental.deliveryLng != null && (
                      <a
                        href={mapsDirectionsUrl(rental.deliveryLat, rental.deliveryLng)} target="_blank" rel="noopener noreferrer"
                        title={rental.deliveryAddress || "Abrir en Google Maps cómo llegar"}
                        className="text-xs text-[#004080] mb-1 flex items-center underline hover:text-[#00294f]"
                      >
                        <Navigation className="w-3 h-3 mr-1" />Cómo llegar{rental.deliveryKm != null ? ` · ${formatKm(rental.deliveryKm)}` : ""}
                      </a>
                    )}
                    {isSafeLink(rental.deliveryUrl) && (
                      <a
                        href={rental.deliveryUrl} target="_blank" rel="noopener noreferrer"
                        title={rental.deliveryUrl}
                        className="text-xs text-[#004080] mb-1 flex items-center underline hover:text-[#00294f]"
                      >
                        <MapPin className="w-3 h-3 mr-1" />Ver ubicación
                      </a>
                    )}
                    {rental.deliveryAddress && <p className="text-xs text-slate-500 mb-1 max-w-56">{rental.deliveryAddress}</p>}
                    {rental.notes && (
                      <p title={rental.notes} className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1 mb-1 max-w-56 flex gap-1">
                        <StickyNote className="w-3 h-3 mt-0.5 shrink-0" /><span className="whitespace-pre-line break-words line-clamp-4 min-w-0">{rental.notes}</span>
                      </p>
                    )}
                    <div className="text-xs bg-slate-100 inline-block px-2 py-1 rounded text-slate-600">
                      <strong>Uso:</strong> {formatFechaCalendario(rental.eventDate)} <br/>
                      <strong>Devolución:</strong> {formatFechaCalendario(rental.returnDate)}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <ul className="text-sm text-slate-600 space-y-1">
                      {rental.items.map((item, i) => (
                        <li key={i} className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-[#004080] bg-[#e8f0f8] px-1.5 rounded">{item.quantity}x</span>
                          <span className="truncate w-40 block" title={describeWithColor(item.product?.name || 'Producto borrado', item.color)}>{describeWithColor(item.product?.name || 'Producto borrado', item.color)}</span>
                          {(item.externalQuantity ?? 0) > 0 && (
                            <span
                              title={`${item.externalQuantity} de las ${item.quantity} son de ${item.externalSupplier ?? "otra empresa"}${item.externalPhone ? ` (${item.externalPhone})` : ""}${item.externalCost != null ? ` · costo ${formatPYG(item.externalCost)}` : " · costo sin cargar"}${item.externalNote ? ` · ${item.externalNote}` : ""}`}
                              className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded max-w-40 truncate"
                            >
                              {item.externalQuantity} de {item.externalSupplier ?? "otra empresa"}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                    {(rental.damages?.length ?? 0) > 0 && (
                      <p className="mt-1.5 text-[11px] font-bold text-red-700 flex gap-1 max-w-56">
                        <PackageX className="w-3.5 h-3.5 shrink-0" /><span className="min-w-0 wrap-break-word">Roto o faltante: {rental.damages!.map(damageLabel).join(", ")}</span>
                      </p>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    <p className={`font-bold ${rental.status === "CANCELADO" ? "text-slate-400 line-through" : "text-slate-900"}`}>{formatPYG(Number(rental.totalPrice))}</p>
                    {damageCharges(rental) > 0 && <p className="text-[11px] text-red-700">Incluye roturas {formatPYG(damageCharges(rental))}</p>}
                    <PaymentInfo rental={rental} onOpen={() => setPaymentsRental(rental)} />
                    <ExternalInfo rental={rental} />
                  </td>
                  <td className="px-6 py-4">
                    <PhaseBadge rental={rental} />
                    <QuoteAcceptance rental={rental} />
                    {rental.status === "DEVUELTO" && rental.returnedAt && (
                      <p className="text-xs text-slate-500 mt-1.5">Devuelto el {new Date(rental.returnedAt).toLocaleDateString('es-PY')}</p>
                    )}
                    {rental.status === "CANCELADO" && rental.cancelledAt && (
                      <p className="text-xs text-slate-500 mt-1.5">Anulado el {new Date(rental.cancelledAt).toLocaleDateString('es-PY')}</p>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col items-end gap-2">
                      {rental.status === "PRESUPUESTO" && (
                        <>
                          <button onClick={() => openConfirmQuote(rental)} className="flex items-center justify-end w-full text-sm font-bold text-emerald-600 hover:text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-3 py-2 rounded-lg transition-colors cursor-pointer">
                            <BadgeCheck className="w-4 h-4 mr-1" /> Confirmar
                          </button>
                          <button onClick={() => sendQuotePdf(rental)} disabled={quotePdfBusyId === rental.id} title="Enviar el presupuesto en PDF (WhatsApp, correo…)" className="flex items-center justify-end w-full text-sm font-bold text-[#004080] hover:text-[#00294f] bg-[#e8f0f8] hover:bg-[#d3e3f2] px-3 py-2 rounded-lg transition-colors cursor-pointer disabled:opacity-60">
                            <FileText className="w-4 h-4 mr-1" /> {quotePdfBusyId === rental.id ? "Generando..." : "PDF presupuesto"}
                          </button>
                          <button onClick={() => openQuoteLink(rental)} disabled={quoteLinkBusyId === rental.id} title="Enviar un link para que el cliente vea el presupuesto y lo acepte" className="flex items-center justify-end w-full text-sm font-bold text-[#004080] hover:text-[#00294f] bg-[#e8f0f8] hover:bg-[#d3e3f2] px-3 py-2 rounded-lg transition-colors cursor-pointer disabled:opacity-60">
                            <Link2 className="w-4 h-4 mr-1" /> {quoteLinkBusyId === rental.id ? "Creando..." : "Enviar link"}
                          </button>
                        </>
                      )}
                      {(rental.status === "ACTIVO" || rental.status === "DEVUELTO") && (() => {
                        const invoice = currentInvoice(rental);
                        return invoice ? (
                          <span title={invoice.status === "PENDIENTE" ? "Esperando respuesta de la DNIT" : "Factura emitida (ver en Factura Electrónica)"} className="flex items-center text-xs font-bold text-slate-500 whitespace-nowrap">
                            <Receipt className="w-3.5 h-3.5 mr-1" /> Factura {formatInvoiceNumber(invoice)}{invoice.environment === "PRUEBA" ? " (prueba)" : ""}{invoice.status === "PENDIENTE" ? " · pendiente" : ""}
                          </span>
                        ) : (
                          <button onClick={() => setInvoicingRental(rental)} className="flex items-center justify-end w-full text-sm font-bold text-white bg-[#004080] hover:bg-[#00294f] px-3 py-2 rounded-lg transition-colors cursor-pointer">
                            <Receipt className="w-4 h-4 mr-1" /> Realizar factura
                          </button>
                        );
                      })()}
                      {rental.status === "ACTIVO" && (
                        <button onClick={() => setDamagesFor({ rental, mode: "return" })} className="flex items-center justify-end w-full text-sm font-bold text-emerald-600 hover:text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-3 py-2 rounded-lg transition-colors cursor-pointer">
                          <CheckCircle className="w-4 h-4 mr-1" /> Marcar Devuelto
                        </button>
                      )}
                      {rental.status === "ACTIVO" && (
                        <button
                          onClick={() => setMessaging({ rental })}
                          disabled={!toWhatsappNumber(rental.clientPhone)}
                          title={toWhatsappNumber(rental.clientPhone) ? "Confirmación de reserva o recordatorio por WhatsApp" : "Cargá el teléfono del cliente para poder escribirle"}
                          className="flex items-center justify-end w-full text-sm font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-3 py-2 rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <MessageCircle className="w-4 h-4 mr-1" /> WhatsApp
                        </button>
                      )}
                      {rental.status === "DEVUELTO" && (
                        <button
                          onClick={() => requestReview(rental)}
                          disabled={!toWhatsappNumber(rental.clientPhone)}
                          title={toWhatsappNumber(rental.clientPhone) ? "Abre WhatsApp con un mensaje para pedirle una reseña en Google" : "Cargá el teléfono del cliente para poder pedirle la reseña"}
                          className="flex items-center justify-end w-full text-sm font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 px-3 py-2 rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Star className="w-4 h-4 mr-1" /> Pedir reseña
                        </button>
                      )}
                      {rental.status === "DEVUELTO" && (
                        <button onClick={() => setDamagesFor({ rental, mode: "add" })} title="Anotar o ver lo que volvió roto o faltante" className="flex items-center justify-end w-full text-sm font-bold text-slate-600 hover:text-slate-800 bg-slate-50 hover:bg-slate-100 px-3 py-2 rounded-lg transition-colors cursor-pointer">
                          <PackageX className="w-4 h-4 mr-1" /> Roturas{rental.damages?.length ? ` (${rental.damages.length})` : ""}
                        </button>
                      )}
                      {(rental.status === "DEVUELTO" || rental.status === "CANCELADO") && (
                        <button onClick={() => changeStatus(rental, "reopen")} className="flex items-center justify-end w-full text-sm font-bold text-[#004080] hover:text-[#00294f] bg-[#e8f0f8] hover:bg-[#d3e3f2] px-3 py-2 rounded-lg transition-colors cursor-pointer">
                          <RotateCcw className="w-4 h-4 mr-1" /> Reabrir
                        </button>
                      )}
                      <div className="flex items-center gap-2">
                        <button onClick={() => openEditRental(rental)} aria-label={`Editar el ${rental.status === "PRESUPUESTO" ? "presupuesto" : "alquiler"} de ${rental.clientName}`} title="Editar" className="p-2 text-slate-400 hover:text-[#004080] hover:bg-[#e8f0f8] rounded-lg cursor-pointer transition-colors"><Pencil className="w-4 h-4" /></button>
                        {rental.status === "ACTIVO" && (
                          <button onClick={() => changeStatus(rental, "cancel")} aria-label={`Anular el alquiler de ${rental.clientName}`} title="Anular" className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"><Ban className="w-4 h-4" /></button>
                        )}
                        {rental.status === "PRESUPUESTO" && (
                          <button onClick={() => changeStatus(rental, "discard")} aria-label={`Descartar el presupuesto de ${rental.clientName}`} title="Descartar presupuesto" className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"><Trash2 className="w-4 h-4" /></button>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
             ))
            }
          </tbody>
        </table>
      </div>
      )}

      {isRentalModalOpen && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[95vh]">
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/80">
              <h3 className="text-xl font-bold text-slate-900 flex items-center"><CalendarDays className="w-6 h-6 mr-2 text-[#004080]"/> {editingId !== null ? (editingQuote ? "Editar Presupuesto" : "Editar Alquiler") : "Registrar Alquiler o Presupuesto"}</h3>
              <button onClick={closeRentalModal} aria-label="Cerrar" className="text-slate-400 hover:text-slate-700 p-1 rounded-full cursor-pointer"><X className="w-6 h-6" /></button>
            </div>

            <div className="p-6 overflow-y-auto">
              {scheduleLocked && (
                <p className="mb-4 text-sm bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-xl">
                  Este alquiler está {editingRental?.status === "DEVUELTO" ? "devuelto" : "anulado"}: solo se pueden corregir los datos del cliente. Para cambiar fechas o productos, reabrilo primero.
                </p>
              )}
              <form id="rentalForm" onSubmit={handleSaveRental} className="space-y-6">
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                  <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-3">1. Datos del Cliente y Fechas</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div><label className="block text-sm font-medium text-slate-700 mb-1">Nombre Completo</label><input type="text" required value={rentalForm.clientName} onChange={(e) => setRentalForm({...rentalForm, clientName: e.target.value})} className="w-full px-4 py-2 border rounded-xl text-slate-900" placeholder="Ej. Juan Pérez" /></div>
                    <div><label className="block text-sm font-medium text-slate-700 mb-1">Teléfono</label><input type="text" value={rentalForm.clientPhone} onChange={(e) => setRentalForm({...rentalForm, clientPhone: e.target.value})} className="w-full px-4 py-2 border rounded-xl text-slate-900" placeholder="09XX XXX XXX" /></div>
                    <div className="md:col-span-2">
                      <label htmlFor="delivery-input" className="block text-sm font-medium text-slate-700 mb-1">
                        Ubicación exacta de entrega <span className="font-normal text-slate-400">(opcional)</span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="delivery-input" type="text"
                          value={rentalForm.deliveryInput}
                          // Cambiar el texto descarta el punto ya calculado: hay que volver a calcular.
                          onChange={(e) => { setRentalForm({ ...rentalForm, deliveryInput: e.target.value, delivery: null }); setLocateError(null); }}
                          // Enter calcula en vez de guardar el formulario.
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); locateDelivery(); } }}
                          className="flex-1 min-w-0 px-4 py-2 border rounded-xl text-slate-900"
                          placeholder="Pegá el link de Google Maps o las coordenadas"
                        />
                        <button
                          type="button" onClick={locateDelivery}
                          disabled={locating || !rentalForm.deliveryInput.trim()}
                          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#e8f0f8] text-[#004080] font-bold hover:bg-[#d5e4f2] cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <LocateFixed className="w-4 h-4" /> {locating ? "Calculando..." : "Calcular"}
                        </button>
                      </div>
                      {locateError && <p role="alert" className="mt-1.5 text-xs text-red-600">{locateError}</p>}
                      {rentalForm.delivery ? (
                        <>
                          <div className="mt-2 flex items-center gap-x-3 gap-y-1 flex-wrap text-xs text-slate-600">
                            <span className="flex items-center font-bold text-[#004080]">
                              <MapPin className="w-3.5 h-3.5 mr-1" />
                              {/* Sin method = km guardados de antes: no se sabe si fueron por calle o aproximados. */}
                              {rentalForm.delivery.km != null
                                ? `${rentalForm.delivery.method === "estimate" ? "≈ " : ""}${formatKm(rentalForm.delivery.km)} ${rentalForm.delivery.method === "estimate" ? "aproximados " : rentalForm.delivery.method === "route" ? "por calle " : ""}desde el depósito`
                                : "Ubicación cargada"}
                              {rentalForm.delivery.durationMinutes ? ` · ~${rentalForm.delivery.durationMinutes} min` : ""}
                            </span>
                            <a href={mapsPointUrl(rentalForm.delivery.lat, rentalForm.delivery.lng)} target="_blank" rel="noopener noreferrer" className="text-[#004080] underline hover:text-[#00294f]">Ver en el mapa</a>
                            <a href={mapsDirectionsUrl(rentalForm.delivery.lat, rentalForm.delivery.lng)} target="_blank" rel="noopener noreferrer" className="text-[#004080] underline hover:text-[#00294f]">Cómo llegar</a>
                            <button type="button" onClick={clearDelivery} className="text-slate-500 underline hover:text-red-600 cursor-pointer">Quitar</button>
                          </div>
                          {rentalForm.delivery.warning && <p className="mt-1 text-xs text-amber-700">{rentalForm.delivery.warning}</p>}
                          {/* Crédito que exige la licencia gratuita de Geoapify (y los datos de OpenStreetMap). */}
                          {rentalForm.delivery.provider === "Geoapify" && (
                            <p className="mt-1 text-[11px] text-slate-400">
                              Rutas: <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className="underline">Powered by Geoapify</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap</a>
                            </p>
                          )}
                        </>
                      ) : (
                        !locateError && <p className="mt-1 text-xs text-slate-500">Con la ubicación exacta, el envío se calcula con los km reales desde el depósito.</p>
                      )}
                      <input
                        type="text" maxLength={300} aria-label="Referencia de la dirección de entrega"
                        value={rentalForm.deliveryAddress}
                        onChange={(e) => setRentalForm({ ...rentalForm, deliveryAddress: e.target.value })}
                        className="mt-2 w-full px-4 py-2 border rounded-xl text-slate-900"
                        placeholder="Referencia para el que entrega (ej. Salón Los Lapachos, portón negro)"
                      />
                      {/* Horarios que el cliente espera: los usa la pestaña Rutas para ordenar el reparto. */}
                      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {([
                          { label: "Entrega", from: "deliveryFrom", to: "deliveryTo" },
                          { label: "Retiro", from: "pickupFrom", to: "pickupTo" },
                        ] as const).map((w) => (
                          <fieldset key={w.label} className="border border-slate-200 rounded-xl px-3 pb-2 pt-1 bg-white">
                            <legend className="px-1 text-xs font-medium text-slate-600">Horario de {w.label.toLowerCase()} <span className="text-slate-400">(opcional)</span></legend>
                            <div className="flex items-center gap-2">
                              <input type="time" aria-label={`${w.label}: desde`} value={rentalForm[w.from]} onChange={(e) => setRentalForm({ ...rentalForm, [w.from]: e.target.value })} className="flex-1 min-w-0 px-2 py-1.5 border rounded-lg text-slate-900 text-sm" />
                              <span className="text-xs text-slate-500">a</span>
                              <input type="time" aria-label={`${w.label}: hasta`} value={rentalForm[w.to]} onChange={(e) => setRentalForm({ ...rentalForm, [w.to]: e.target.value })} className="flex-1 min-w-0 px-2 py-1.5 border rounded-lg text-slate-900 text-sm" />
                            </div>
                          </fieldset>
                        ))}
                      </div>
                      {/* Notas internas: lo que pidió el cliente, para no tener que buscarlo en el chat. */}
                      <label className="mt-3 block text-xs font-medium text-slate-600">
                        Notas del pedido <span className="text-slate-400">(opcional, no sale en el presupuesto)</span>
                        <textarea
                          rows={2} maxLength={1000}
                          value={rentalForm.notes}
                          onChange={(e) => setRentalForm({ ...rentalForm, notes: e.target.value })}
                          className="mt-1 w-full px-4 py-2 border rounded-xl text-sm text-slate-900 resize-y"
                          placeholder="Ej. Entregar antes de las 10:00 y retirar el domingo después de las 18:00. Llamar a Ana al llegar."
                        />
                      </label>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Ciudad de Entrega</label>
                      <select value={rentalForm.cityId} onChange={(e) => handleCityChange(e.target.value)} className="w-full px-4 py-2 border rounded-xl bg-white text-slate-900">
                        <option value="">Sin especificar</option>
                        {cities.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Precio de Envío</label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 text-sm">Gs.</span>
                        <input
                          type="number" min="0" step="1"
                          value={rentalForm.shippingPrice}
                          onChange={onWholeNumber((v) => setRentalForm({ ...rentalForm, shippingPrice: v }))}
                          className="w-full pl-10 pr-4 py-2 border rounded-xl text-slate-900"
                          placeholder="0"
                        />
                      </div>
                      <p className="mt-1 text-xs text-slate-500">Se precarga con el de la ciudad, pero se puede ajustar: la cotización real suele variar.</p>
                      {shippingSettings && (
                        <div className="mt-2 flex items-center gap-2 flex-wrap text-xs text-slate-600">
                          <span>Calcular por distancia:</span>
                          <input
                            type="number" min="0" step="0.1" placeholder="km" aria-label="Distancia en km"
                            value={calcKm} onChange={(e) => setCalcKm(e.target.value)}
                            className="w-20 px-2 py-1 border rounded-lg text-slate-900"
                          />
                          <span>km</span>
                          {calcQuote && (
                            <>
                              <span className="font-bold text-[#004080]">
                                → {calcQuote.kind === "charged" ? formatPYG(calcQuote.price) : calcQuote.kind === "free" ? "Gratis" : "A coordinar"}
                              </span>
                              {calcQuote.kind !== "coordinate" && Number(rentalForm.shippingPrice) !== calcQuote.price && (
                                <button type="button" onClick={() => setRentalForm({ ...rentalForm, shippingPrice: calcQuote.price })} className="px-2 py-1 rounded-lg bg-[#e8f0f8] text-[#004080] font-bold hover:bg-[#d5e4f2] cursor-pointer">
                                  Usar este precio
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <div><label className="block text-sm font-medium text-slate-700 mb-1">Fecha del Evento (Uso)</label><input type="date" required disabled={scheduleLocked} value={rentalForm.eventDate} onChange={(e) => setRentalForm({...rentalForm, eventDate: e.target.value})} className="w-full px-4 py-2 border rounded-xl text-slate-900 disabled:bg-slate-100 disabled:text-slate-500" /></div>
                    <div><label className="block text-sm font-medium text-slate-700 mb-1">Fecha de Devolución</label><input type="date" required disabled={scheduleLocked} min={rentalForm.eventDate || undefined} value={rentalForm.returnDate} onChange={(e) => setRentalForm({...rentalForm, returnDate: e.target.value})} className="w-full px-4 py-2 border rounded-xl text-slate-900 disabled:bg-slate-100 disabled:text-slate-500" /></div>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-3">
                    <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wider">2. Productos Solicitados</h4>
                    {!scheduleLocked && <button type="button" onClick={addRentalItem} className="text-sm font-bold text-[#004080] hover:text-[#00294f] flex items-center bg-[#e8f0f8] px-3 py-1 rounded-lg cursor-pointer"><PlusCircle className="w-4 h-4 mr-1"/> Añadir Producto</button>}
                  </div>
                  {!scheduleLocked && (
                    <p className="text-xs text-slate-500 mb-3">
                      {availability ? "Se muestran las unidades libres durante TODAS las fechas elegidas." : "Elegí las fechas para ver cuántas unidades hay libres en ese período."}
                    </p>
                  )}

                  <div className="space-y-3">
                    {rentalForm.items.map((item, index) => {
                      const productId = item.productId ? parseInt(item.productId) : null;
                      const free = productId !== null && availability ? availability[productId] : undefined;
                      const requested = productId !== null ? requestedByProduct.get(productId) ?? 0 : 0;
                      const over = free !== undefined && requested > free;
                      const priceIsZero = productId !== null && !scheduleLocked && (Number(item.unitPrice) || 0) === 0;
                      const comboOptions: ComboboxOption[] = productOptions.map((p) => {
                        const optFree = availability ? availability[p.id] : undefined;
                        // Un producto sin unidades libres se puede elegir igual: el aviso de la línea
                        // ofrece traer las que faltan de otra empresa (antes quedaba bloqueado).
                        return {
                          id: p.id,
                          searchText: p.name,
                          label: `${p.name}${p.archived ? " (dado de baja)" : p.unavailable ? " (no disponible)" : ""}`,
                          meta: `${formatPYG(p.pricePerDay)} · ${availability ? `Libres: ${optFree ?? 0}` : `Stock total: ${p.totalStock}`}`,
                          disabled: false,
                        };
                      });
                      return (
                        <div key={index} className={`bg-white p-3 border rounded-xl shadow-sm ${over ? "border-red-300" : "border-slate-200"}`}>
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="flex-1 min-w-40">
                              <ProductCombobox
                                value={item.productId}
                                onChange={(id) => updateRentalItemProduct(index, id)}
                                disabled={scheduleLocked}
                                options={comboOptions}
                              />
                            </div>
                            <div className="w-32">
                              <div className="relative">
                                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">Gs.</span>
                                <input
                                  type="number" min="0" step="1" disabled={scheduleLocked} placeholder="Precio"
                                  value={item.unitPrice}
                                  onChange={onWholeNumber((v) => updateRentalItem(index, 'unitPrice', v))}
                                  className={`w-full pl-8 pr-2 py-2 border rounded-lg text-sm text-right font-bold text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 ${
                                    priceIsZero ? "border-amber-300 bg-amber-50" : ""
                                  }`}
                                />
                              </div>
                            </div>
                            <div className="w-20">
                              <input type="number" required min="1" disabled={scheduleLocked} placeholder="Cant." value={item.quantity} onChange={onWholeNumber((v) => updateRentalItem(index, 'quantity', v))} className="w-full px-3 py-2 border rounded-lg text-sm text-center font-bold text-slate-900 disabled:bg-slate-100 disabled:text-slate-500" />
                            </div>
                            {rentalForm.items.length > 1 && !scheduleLocked && (
                              <button type="button" onClick={() => removeRentalItem(index)} aria-label="Quitar este producto" title="Quitar este producto" className="p-2 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer"><Trash2 className="w-5 h-5"/></button>
                            )}
                          </div>
                          {productId !== null && (
                            <p className="mt-1.5 text-xs text-slate-500">
                              Subtotal: <span className="font-bold text-[#004080]">{formatPYG((Number(item.unitPrice) || 0) * (Number(item.quantity) || 0))}</span>
                              {priceIsZero && <span className="ml-2 font-medium text-amber-600">¿Precio en Gs. 0 a propósito?</span>}
                            </p>
                          )}
                          {/* La celda aparece en manteles y servilletas, y también si el renglón YA tiene un color guardado
                              (aunque el rubro haya cambiado de nombre): así nunca se borra en silencio al editar. */}
                          {productId !== null && (isColorProduct(productId) || item.color) && (!scheduleLocked || item.color) && (
                            <label className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                              <span className="font-medium">Color</span>
                              <input
                                type="text"
                                maxLength={MAX_COLOR_LENGTH}
                                disabled={scheduleLocked}
                                placeholder="Ej. Negro (opcional)"
                                aria-label={`Color de ${productOptions.find((p) => p.id === productId)?.name ?? "el mantel"} (opcional)`}
                                value={item.color}
                                onChange={(e) => updateRentalItem(index, "color", e.target.value)}
                                className="w-44 max-w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-[#004080]/25 focus:border-[#004080] outline-none disabled:bg-slate-100 disabled:text-slate-500"
                              />
                            </label>
                          )}
                          {/* Unidades que se traen de OTRA empresa para completar el pedido: no ocupan nuestro stock y su costo queda como gasto. */}
                          {productId !== null && (() => {
                            const qty = Number(item.quantity) || 0;
                            const ext = externalOf(item);
                            const showExternal = ext > 0 || String(item.extQty).trim() !== "" || hasExternalText(item);
                            if (!showExternal) {
                              return scheduleLocked ? null : (
                                <button type="button" onClick={() => coverWithExternal(index, over ? Math.max(1, requested - (free ?? 0)) : 1)} className="mt-2 text-xs font-bold text-[#004080] hover:text-[#00294f] underline cursor-pointer">
                                  + Traer unidades de otra empresa
                                </button>
                              );
                            }
                            const rawExt = Number(item.extQty) || 0;
                            const input = "w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm text-slate-900 bg-white placeholder:text-slate-400 focus:ring-2 focus:ring-amber-300 outline-none disabled:bg-slate-100 disabled:text-slate-500";
                            return (
                              <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-amber-900">Unidades de otra empresa</p>
                                  {!scheduleLocked && <button type="button" onClick={() => clearExternal(index)} className="text-xs font-bold text-amber-800 hover:text-red-700 underline cursor-pointer">Quitar</button>}
                                </div>
                                <p className="mt-0.5 text-xs text-amber-900">
                                  Nuestras: <b>{Math.max(0, qty - ext)}</b> · De otra empresa: <b>{ext}</b>. Las de otra empresa no ocupan nuestro stock y su costo cuenta como gasto en las estadísticas.
                                </p>
                                {rawExt > qty && <p role="alert" className="mt-1 text-xs font-medium text-red-600">No podés traer más unidades ({rawExt}) que las pedidas ({qty}).</p>}
                                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <label className="text-xs font-medium text-slate-600">Cuántas son de otra empresa
                                    <input type="number" min="1" max={qty || undefined} step="1" inputMode="numeric" disabled={scheduleLocked} value={item.extQty} onChange={onWholeNumber((v) => updateRentalItem(index, "extQty", v))} className={`mt-0.5 ${input}`} />
                                  </label>
                                  <label className="text-xs font-medium text-slate-600">Empresa o dueño
                                    <input type="text" maxLength={100} disabled={scheduleLocked} value={item.extSupplier} onChange={(e) => updateRentalItem(index, "extSupplier", e.target.value)} placeholder="Ej. Eventos Paraguay" className={`mt-0.5 ${input}`} />
                                  </label>
                                  <label className="text-xs font-medium text-slate-600">Teléfono <span className="font-normal text-slate-400">(opcional)</span>
                                    <input type="text" maxLength={40} disabled={scheduleLocked} value={item.extPhone} onChange={(e) => updateRentalItem(index, "extPhone", e.target.value)} placeholder="09XX XXX XXX" className={`mt-0.5 ${input}`} />
                                  </label>
                                  <label className="text-xs font-medium text-slate-600">Costo total pagado <span className="font-normal text-slate-400">(opcional, Gs.)</span>
                                    <input type="number" min="0" step="1" inputMode="numeric" disabled={scheduleLocked} value={item.extCost} onChange={onWholeNumber((v) => updateRentalItem(index, "extCost", v))} placeholder="Se puede cargar después" className={`mt-0.5 ${input}`} />
                                  </label>
                                  <label className="text-xs font-medium text-slate-600 sm:col-span-2">Nota <span className="font-normal text-slate-400">(opcional)</span>
                                    <input type="text" maxLength={300} disabled={scheduleLocked} value={item.extNote} onChange={(e) => updateRentalItem(index, "extNote", e.target.value)} placeholder="Ej. las retiramos el viernes en su depósito" className={`mt-0.5 ${input}`} />
                                  </label>
                                </div>
                                {Number(item.extCost) > 0 && ext > 0 && <p className="mt-1.5 text-xs text-amber-900">≈ {formatPYG(Math.round(Number(item.extCost) / ext))} por unidad.</p>}
                              </div>
                            );
                          })()}
                          {over && productId !== null && (() => {
                            const holdersOpen = holdersFor?.productId === productId && holdersFor.eventDate === eventDate && holdersFor.returnDate === returnDate;
                            return (
                            <div className="mt-2">
                              <p role="alert" className="text-xs font-medium text-red-600">
                                {productOptions.find((p) => p.id === productId)?.unavailable
                                  ? "Este producto está marcado como No disponible: no se pueden reservar unidades nuestras."
                                  : `En esas fechas solo hay ${free} libres y estás pidiendo ${requested} de las nuestras.`}
                              </p>
                              {!scheduleLocked && (
                                <button type="button" onClick={() => coverWithExternal(index, requested - (free ?? 0))} className="mt-1.5 text-xs font-bold text-[#004080] bg-[#e8f0f8] hover:bg-[#d5e4f2] px-2.5 py-1.5 rounded-lg cursor-pointer">
                                  Traer {requested - (free ?? 0)} de otra empresa
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => toggleHolders(productId)}
                                className="mt-1 flex items-center gap-1 text-xs font-bold text-red-700 hover:text-red-900 cursor-pointer"
                              >
                                <Users className="w-3.5 h-3.5" />
                                {holdersOpen ? "Ocultar" : "¿Quién lo tiene reservado?"}
                                {holdersOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                              </button>
                              {holdersOpen && (
                                <div className="mt-2 bg-red-50 border border-red-200 rounded-lg p-2 space-y-1.5">
                                  {holders === "loading" && <p className="text-xs text-slate-500">Buscando...</p>}
                                  {holders === "error" && <p className="text-xs text-slate-500">No se pudo cargar. Probá de nuevo.</p>}
                                  {Array.isArray(holders) && holders.length === 0 && (
                                    <p className="text-xs text-slate-500">No hay otros alquileres ACTIVO de este producto en esas fechas (puede que el total ya no alcance igual, o que la mercadería esté sin devolver).</p>
                                  )}
                                  {Array.isArray(holders) && holders.map((h) => (
                                    <div key={h.rentalId} className="flex items-center justify-between gap-2 text-xs">
                                      <span className="truncate">
                                        <span className="font-bold text-slate-800">{h.clientName}</span>
                                        <span className="text-slate-500"> · {formatFechaCalendario(h.eventDate)} a {formatFechaCalendario(h.returnDate)}</span>
                                      </span>
                                      <span className="shrink-0 font-bold text-red-700 bg-red-100 px-1.5 py-0.5 rounded">{h.quantity}x</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-[#e8f0f8] p-4 rounded-2xl border border-[#004080]/15 space-y-1">
                  <div className="flex justify-between text-sm text-slate-600"><span>Subtotal productos</span><span>{formatPYG(formTotal.itemsSubtotal)}</span></div>
                  <div className="flex justify-between text-sm text-slate-600"><span>Envío</span><span>{formTotal.shipping > 0 ? formatPYG(formTotal.shipping) : "—"}</span></div>
                  {formTotal.damages > 0 && <div className="flex justify-between text-sm text-slate-600"><span>Roturas o faltantes</span><span>{formatPYG(formTotal.damages)}</span></div>}
                  <div className="flex justify-between text-base font-bold text-[#004080] pt-1 border-t border-[#004080]/15"><span>Total</span><span>{formatPYG(formTotal.total)}</span></div>
                  {editingRental ? (
                    // Al editar, la seña ya no se toca acá: cada pago se registra (y se corrige) en "Ver pagos".
                    <p className="pt-3 text-sm text-slate-600">
                      Pagado <b className="tabular-nums">{formatPYG(paidOf(editingRental))}</b> de {formatPYG(formTotal.total)}
                      {balanceOf(formTotal.total, paidOf(editingRental)) > 0 && <> · falta <b className="tabular-nums">{formatPYG(balanceOf(formTotal.total, paidOf(editingRental)))}</b></>}
                      <span className="block text-xs text-slate-500 mt-0.5">Los pagos se registran desde «Ver pagos» o «Registrar pago», en la lista.</span>
                    </p>
                  ) : (
                    <div className="pt-3">
                      <label htmlFor="rental-deposit-gs" className="block text-sm font-medium text-slate-700 mb-1">
                        Seña pagada <span className="font-normal text-slate-400">(opcional)</span>
                      </label>
                      <DepositFields idPrefix="rental-deposit" total={formTotal.total} value={rentalForm.deposit} onChange={(deposit) => setRentalForm({ ...rentalForm, deposit })} />
                      {(depositValue(rentalForm.deposit) ?? 0) > 0 && (
                        <div className="mt-2.5">
                          <span id="rental-deposit-method-label" className="block text-sm font-medium text-slate-700 mb-1">¿Cómo pagó la seña?</span>
                          <PaymentMethodPicker labelledBy="rental-deposit-method-label" value={rentalForm.depositMethod} onChange={(depositMethod) => setRentalForm({ ...rentalForm, depositMethod })} />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </form>
            </div>

            {/* En el celular: botones a lo ancho y sin "Cancelar" (está la X de arriba): el pie ocupaba ~1/4 de la pantalla */}
            <div className="px-4 sm:px-6 pt-3 sm:py-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-100 flex flex-col sm:flex-row sm:flex-wrap sm:justify-end gap-2 sm:gap-3 bg-slate-50/80">
              <button type="button" onClick={closeRentalModal} className="hidden sm:block order-1 px-5 py-2.5 text-slate-600 font-medium hover:bg-slate-200 rounded-xl cursor-pointer">Cancelar</button>
              {/* El botón principal va PRIMERO en el HTML (es el que acciona Enter dentro de un campo) y se
                  muestra al final con `order`. El del PDF está siempre que se pueda editar el pedido: al crear
                  (de cero o desde un pedido por WhatsApp) guarda como presupuesto sin reservar stock; al editar
                  guarda los cambios sin tocar el estado y arma el PDF para mandárselo al cliente. */}
              <button type="submit" form="rentalForm" disabled={isSavingRental} className="order-3 px-6 py-2.5 min-h-12 sm:min-h-0 justify-center bg-[#004080] text-white font-bold rounded-xl hover:bg-[#00294f] shadow-md flex items-center cursor-pointer disabled:opacity-60">
                {isSavingRental ? "Procesando..." : editingId !== null ? "Guardar Cambios" : "Confirmar y Reservar Stock"}
              </button>
              {!scheduleLocked && (
                <button
                  type="submit"
                  form="rentalForm"
                  data-quote="true"
                  disabled={isSavingRental}
                  title={editingId === null
                    ? "Lo guarda como presupuesto (no reserva stock hasta que el cliente confirme) y arma el PDF para enviárselo."
                    : editingQuote
                      ? "Guarda los cambios y arma el PDF del presupuesto."
                      : "Guarda los cambios (el stock sigue reservado) y arma el PDF del presupuesto para enviárselo al cliente."}
                  className="order-2 px-5 py-2.5 min-h-12 sm:min-h-0 justify-center bg-[#e8f0f8] text-[#004080] font-bold rounded-xl hover:bg-[#d3e3f2] flex items-center cursor-pointer disabled:opacity-60"
                >
                  <FileText className="w-4 h-4 mr-2" /> {editingId === null ? "Generar Presupuesto (PDF)" : editingQuote ? "Guardar y generar PDF" : "Guardar y generar presupuesto (PDF)"}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {confirmingQuote && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" onKeyDown={(e) => { if (e.key === "Escape") closeConfirmQuote(); }}>
          <form onSubmit={submitConfirmQuote} role="dialog" aria-modal="true" aria-labelledby="confirm-quote-title" className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/80">
              <h3 id="confirm-quote-title" className="text-lg font-bold text-slate-900 flex items-center"><BadgeCheck className="w-5 h-5 mr-2 text-emerald-600" /> Confirmar presupuesto</h3>
              <button type="button" onClick={closeConfirmQuote} aria-label="Cerrar" className="text-slate-400 hover:text-slate-700 p-1 rounded-full cursor-pointer"><X className="w-6 h-6" /></button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-600">
                <b className="text-slate-900">{confirmingQuote.clientName}</b> aceptó el presupuesto: pasa a <b>Alquileres</b> y reserva el stock del {formatFechaCalendario(confirmingQuote.eventDate)} al {formatFechaCalendario(confirmingQuote.returnDate)} (se comprueba que siga libre).
              </p>
              <div className="flex justify-between text-base font-bold text-[#004080] bg-[#e8f0f8] px-4 py-2.5 rounded-xl"><span>Total</span><span>{formatPYG(Number(confirmingQuote.totalPrice))}</span></div>
              {confirmShortages.length > 0 && (
                <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900">
                  <p className="text-sm font-bold">No alcanza el stock propio para esas fechas</p>
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {confirmShortages.map((sh) => (
                      <li key={sh.productId}><b>{sh.name}</b>: pedís {sh.needed} nuestras y hay {sh.free} libres (faltan {sh.needed - sh.free}).</li>
                    ))}
                  </ul>
                  <p className="mt-1.5 text-xs">Si las vas a alquilar a otra empresa, anotalas en el presupuesto: no ocupan nuestro stock y su costo queda como gasto.</p>
                  <button type="button" onClick={completeWithExternal} className="mt-2 text-sm font-bold text-white bg-[#004080] hover:bg-[#00294f] px-3 py-2 rounded-lg cursor-pointer">Completar con otra empresa</button>
                </div>
              )}
              {(() => {
                const total = Number(confirmingQuote.totalPrice) || 0;
                const paid = paidOf(confirmingQuote);
                const balance = balanceOf(total, paid);
                return (
                  <div>
                    {paid > 0 && (
                      <p className="text-sm text-slate-600 mb-2">
                        Ya pagó <b className="tabular-nums">{formatPYG(paid)}</b> de {formatPYG(Math.round(total))}
                        {balance > 0 ? <> · falta <b className="tabular-nums">{formatPYG(balance)}</b></> : " · pagado completo."}
                      </p>
                    )}
                    {balance > 0 && (
                      <>
                        <label htmlFor="confirm-deposit-gs" className="block text-sm font-medium text-slate-700 mb-1">
                          {paid > 0 ? "Otro pago ahora" : "Seña que pagó"} <span className="font-normal text-slate-400">(opcional, se puede cargar después)</span>
                        </label>
                        <DepositFields idPrefix="confirm-deposit" total={paid > 0 ? balance : total} forBalance={paid > 0} value={confirmDeposit} onChange={setConfirmDeposit} />
                        {(depositValue(confirmDeposit) ?? 0) > 0 && (
                          <div className="mt-2.5">
                            <span id="confirm-deposit-method-label" className="block text-sm font-medium text-slate-700 mb-1">¿Cómo pagó?</span>
                            <PaymentMethodPicker labelledBy="confirm-deposit-method-label" value={confirmMethod} onChange={setConfirmMethod} />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })()}
            </div>
            <div className="px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:py-4 border-t border-slate-100 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 bg-slate-50/80">
              <button type="button" onClick={closeConfirmQuote} disabled={isConfirming} className="px-5 py-2.5 text-slate-600 font-medium hover:bg-slate-200 rounded-xl cursor-pointer disabled:opacity-60">Cancelar</button>
              <button type="submit" disabled={isConfirming || confirmShortages.length > 0} title={confirmShortages.length > 0 ? "Faltan unidades propias: completalas con otra empresa primero" : undefined} className="px-6 py-2.5 min-h-12 sm:min-h-0 justify-center bg-emerald-600 text-white font-bold rounded-xl hover:bg-emerald-700 shadow-md flex items-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed">
                <BadgeCheck className="w-4 h-4 mr-2" /> {isConfirming ? "Confirmando..." : "Confirmar y reservar stock"}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {paymentsRental && (
        <PaymentsModal rental={paymentsRental} canDelete={canDeletePayments} onClose={() => setPaymentsRental(null)} onChanged={fetchData} />
      )}
      {damagesFor && (
        // Borrar una rotura es del dueño, como borrar un pago.
        <DamagesModal rental={damagesFor.rental} mode={damagesFor.mode} canDelete={canDeletePayments} onClose={() => setDamagesFor(null)} onChanged={fetchData} />
      )}
      {messaging && <WhatsappMessageModal {...messaging} onClose={() => setMessaging(null)} />}
      {invoicingRental && (
        <InvoiceFormModal rental={invoicingRental} products={products} onClose={() => setInvoicingRental(null)} onIssued={fetchData} />
      )}
    </div>
  );
}
