"use client";

import { useEffect, useState } from "react";
import { Calendar, Hourglass, Loader2, RefreshCw, Target, TrendingUp, Trophy, Wallet } from "lucide-react";
import { apiFetch, readApiError } from "../../lib/api";
import {
  MONTHS, bestMonthOfYear, dayOf, formatGs, formatGsShort, goalProgress, monthIncome, monthTitle, paraguayTodayIdx, pendingIncome,
  pendingIncomeNote, ymOfDay,
} from "../../lib/admin-metrics";
import type { Rental } from "../../types";
import KpiCard from "./KpiCard";
import { useToast } from "./ToastProvider";

/** Metas de enero a diciembre; null = mes sin meta. */
type YearGoals = (number | null)[];

interface GoalsResponse { year: number; goals: { month: number; amount: number }[] }

const toYearGoals = ({ goals }: GoalsResponse): YearGoals =>
  MONTHS.map((_, i) => goals.find((g) => g.month === i + 1)?.amount ?? null);

// Tope de cifras de una meta, igual que el servidor (hasta Gs. 999.999.999 por mes).
const MAX_DIGITS = 9;

// Mismas columnas para los títulos y para cada mes (en pantallas anchas).
const COLUMNS = "xl:grid-cols-[8.5rem_12rem_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)]";

/** Cómo va un mes: compara lo ingresado con la meta según si ya terminó o no. */
function monthStatus(goal: number | null, reached: boolean, when: number, incomeWithPending: number): { label: string; cls: string } {
  if (goal === null) return { label: "Sin meta", cls: "bg-slate-100 text-slate-600" };
  if (reached) return { label: "Cumplida", cls: "bg-[#e7f6ee] text-[#0f7a4d]" };
  // Terminó el mes, pero con lo que falta cobrar o devolver todavía llega a la meta.
  if (when < 0 && incomeWithPending >= goal) return { label: "Por ingresar", cls: "bg-[#fef3c7] text-[#92400e]" };
  if (when < 0) return { label: "No alcanzada", cls: "bg-[#fdecea] text-[#b42318]" };
  if (when === 0) return { label: "En curso", cls: "bg-[#004080] text-white" };
  return { label: "Por venir", cls: "bg-[#e8f0f8] text-[#004080]" };
}

/**
 * Meta de ingresos de cada mes del año y su avance. Los ingresos se calculan
 * igual que en Inicio: alquileres devueltos y pagados completo, según la fecha
 * del evento. Lo confirmado que todavía no llegó a eso se muestra aparte.
 */
export default function GoalsTab({ rentals, isLoadingData, now, onUnsavedChange }: {
  rentals: Rental[];
  isLoadingData: boolean;
  /** El "ahora" del panel: decide qué meses ya terminaron. */
  now: number;
  /** Avisa si hay metas escritas y sin guardar (para no perderlas al cambiar de pestaña). */
  onUnsavedChange: (unsaved: boolean) => void;
}) {
  const toast = useToast();
  const { year: currentYear, month: currentMonth } = ymOfDay(paraguayTodayIdx(now));
  const [year, setYear] = useState(currentYear);
  const [saved, setSaved] = useState<YearGoals | null>(null);
  const [draft, setDraft] = useState<YearGoals>([]);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch(`/goals/${year}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const goals = toYearGoals(await res.json());
        setSaved(goals);
        setDraft(goals);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [year, reloadKey]);

  const changes = saved ? draft.flatMap((amount, i) => (amount === saved[i] ? [] : [{ month: i + 1, amount }])) : [];
  const unsaved = changes.length > 0;

  useEffect(() => {
    onUnsavedChange(unsaved);
    if (!unsaved) return;
    // Cerrar o recargar la página: el navegador pregunta antes.
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      onUnsavedChange(false);
    };
  }, [unsaved, onUnsavedChange]);

  const load = (nextYear: number) => {
    setSaved(null);
    setFailed(false);
    setYear(nextYear);
    setReloadKey((k) => k + 1);
  };

  const changeYear = (nextYear: number) => {
    if (unsaved && !window.confirm(`Hay metas de ${year} sin guardar. ¿Cambiar de año igual?`)) return;
    load(nextYear);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unsaved) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/goals/${year}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goals: changes }),
      });
      if (!res.ok) { toast.error(await readApiError(res, "No se pudieron guardar las metas.")); return; }
      const goals = toYearGoals(await res.json());
      setSaved(goals);
      setDraft(goals);
      toast.success(`Metas de ${year} guardadas.`);
    } catch {
      toast.error("Error de conexión. Revisá tu internet e intentá de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  // Este año, el que viene y los que tengan algún evento cargado.
  const years = [...new Set([currentYear, currentYear + 1, ...rentals.map((r) => ymOfDay(dayOf(r.eventDate)).year)])].sort((a, b) => b - a);

  const months = MONTHS.map((name, i) => {
    const goal = draft[i] ?? null;
    const income = monthIncome(rentals, year, i + 1);
    // Negativo: el mes ya terminó. Cero: es el mes en curso. Positivo: está por venir.
    const when = (year - currentYear) * 12 + (i + 1 - currentMonth);
    return {
      name, goal, income, when,
      pending: pendingIncome(rentals, year, i + 1).total,
      previous: monthIncome(rentals, year - 1, i + 1),
      progress: goalProgress(income, goal ?? 0),
    };
  });

  // El avance del año compara solo los meses con meta: los demás no tienen contra qué medirse.
  const withGoal = months.filter((m) => m.goal !== null);
  const yearGoal = withGoal.reduce((acc, m) => acc + (m.goal ?? 0), 0);
  const yearIncome = months.reduce((acc, m) => acc + m.income, 0);
  const yearPending = pendingIncome(rentals, year);
  const yearProgress = goalProgress(withGoal.reduce((acc, m) => acc + m.income, 0), yearGoal);
  const reachedCount = withGoal.filter((m) => m.progress.reached).length;
  const best = bestMonthOfYear(rentals, year);

  if (failed) {
    return (
      <div className="bg-white rounded-3xl border border-slate-100 p-10 text-center">
        <p className="text-slate-600 mb-3">No se pudieron cargar las metas de {year}.</p>
        <button type="button" onClick={() => load(year)} className="inline-flex items-center gap-2 min-h-11 px-4 rounded-xl bg-[#004080] text-white text-sm font-bold cursor-pointer"><RefreshCw className="w-4 h-4" /> Reintentar</button>
      </div>
    );
  }

  if (!saved || (isLoadingData && rentals.length === 0)) {
    return <div className="flex justify-center py-16"><Loader2 className="w-7 h-7 animate-spin text-slate-300" /></div>;
  }

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <section aria-label={`Resumen de ${year}`} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          highlight
          icon={Target}
          label={`Meta de ${year}`}
          value={formatGs(yearGoal)}
          note={`${withGoal.length} de 12 meses con meta`}
        />
        <KpiCard
          icon={Wallet}
          label={`Ingresos de ${year}`}
          value={formatGs(yearIncome)}
          note="Alquileres devueltos y pagados completo"
        />
        <KpiCard
          icon={Hourglass}
          label={`Por ingresar de ${year}`}
          value={formatGs(yearPending.total)}
          note={pendingIncomeNote(yearPending)}
        />
      </section>
      <section aria-label={`Avance de ${year}`} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <KpiCard
          icon={TrendingUp}
          label="Avance del año"
          value={yearGoal === 0 ? "—" : `${yearProgress.pct}%`}
          note={yearGoal === 0
            ? "Cargá la meta de algún mes para verlo"
            : yearProgress.reached
              ? <b className="text-[#0f7a4d]">¡Meta cumplida!</b>
              : <>Falta {yearProgress.missingPct}%: <b>{formatGs(yearProgress.missing)}</b>{withGoal.length < 12 && " (solo los meses con meta)"}</>}
        />
        <KpiCard
          icon={Trophy}
          label="Metas cumplidas"
          value={`${reachedCount} de ${withGoal.length}`}
          note={best ? `Mejor mes: ${MONTHS[best.month - 1]}, ${formatGsShort(best.total)}` : "Todavía no hay ingresos este año"}
        />
      </section>

      <form onSubmit={save} aria-labelledby="metas-t" className="bg-white border border-slate-200 rounded-[20px] p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex-[1_1_18rem]">
            <h2 id="metas-t" className="text-lg font-bold text-slate-900">Metas mes por mes</h2>
            <p className="text-[13px] text-slate-500 mt-1">Escribí cuánto querés facturar en cada mes. Un campo vacío es un mes sin meta.</p>
          </div>
          <div className="relative">
            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#004080] pointer-events-none" />
            <select aria-label="Año de las metas" value={year} disabled={saving} onChange={(e) => changeYear(Number(e.target.value))} className="min-h-11 pl-9 pr-8 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:ring-2 focus:ring-[#004080] focus:outline-none cursor-pointer appearance-none">
              {years.map((y) => <option key={y} value={y}>Año {y}</option>)}
            </select>
          </div>
        </div>

        <div>
          <div aria-hidden="true" className={`hidden xl:grid ${COLUMNS} gap-x-5 pb-2.5 border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500`}>
            <span>Mes</span><span>Meta</span><span>Ingresos</span><span>Avance</span><span>Falta</span>
          </div>
          <ul>
            {months.map(({ name, goal, income, pending, when, previous, progress }, i) => {
              const status = monthStatus(goal, progress.reached, when, income + pending);
              return (
                <li key={name} className={`grid grid-cols-2 ${COLUMNS} items-center gap-x-5 gap-y-3 py-4 xl:py-3 border-b border-slate-100 last:border-b-0`}>
                  <div className="flex xl:flex-col items-center xl:items-start gap-x-2.5 gap-y-1 col-span-2 xl:col-span-1">
                    <span className="font-bold text-slate-900">{monthTitle(i + 1)}</span>
                    <span className={`inline-flex items-center min-h-6 px-2.5 rounded-full text-xs font-bold whitespace-nowrap ${status.cls}`}>{status.label}</span>
                  </div>
                  <label className="col-span-2 xl:col-span-1 flex items-center gap-2 min-h-11 px-3.5 border border-slate-200 rounded-xl focus-within:ring-2 focus-within:ring-[#004080]/25">
                    <span className="text-sm font-bold text-slate-500">Gs.</span>
                    <span className="sr-only">Meta de {name} de {year}</span>
                    <input
                      inputMode="numeric"
                      disabled={saving}
                      value={goal === null ? "" : goal.toLocaleString("es-PY")}
                      onChange={(e) => {
                        const amount = Number(e.target.value.replace(/\D/g, "").slice(0, MAX_DIGITS)) || null;
                        setDraft((d) => d.map((v, m) => (m === i ? amount : v)));
                      }}
                      placeholder="Sin meta"
                      className="flex-1 min-w-0 outline-none text-base font-bold text-slate-900 tabular-nums placeholder:font-normal placeholder:text-slate-400"
                    />
                  </label>
                  <div className="min-w-0">
                    <p className="xl:sr-only text-xs text-slate-500">Ingresos</p>
                    <p className="text-[15px] font-bold text-slate-900 tabular-nums">{formatGs(income)}</p>
                    {pending > 0 && <p className="text-xs font-bold text-[#92400e] tabular-nums">+ {formatGs(pending)} por ingresar</p>}
                    <p className="text-xs text-slate-500 tabular-nums">{year - 1}: {previous > 0 ? formatGsShort(previous) : "—"}</p>
                  </div>
                  <div className="min-w-0 order-last xl:order-none col-span-2 xl:col-span-1 flex items-center gap-2.5">
                    <div className="flex-1 h-2 rounded bg-slate-100 overflow-hidden">
                      <div className="h-full rounded" style={{ width: `${Math.min(100, progress.pct)}%`, background: progress.reached ? "#0f7a4d" : "#004080" }} />
                    </div>
                    <span className="w-12 text-right text-sm font-bold text-slate-900 tabular-nums"><span className="sr-only">Avance: </span>{goal === null ? "—" : `${progress.pct}%`}</span>
                  </div>
                  <div className="min-w-0 text-sm text-slate-700 tabular-nums">
                    <p className="xl:sr-only text-xs text-slate-500">Falta</p>
                    {goal === null ? (
                      <p className="text-slate-400">—</p>
                    ) : progress.reached ? (
                      <p className="text-[#0f7a4d]"><b>Nada</b>{income > goal && <span className="block text-xs">{formatGs(income - goal)} por encima</span>}</p>
                    ) : (
                      <p><b className="text-slate-900">{progress.missingPct}%</b><span className="block text-xs">{formatGs(progress.missing)}</span></p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        {unsaved && (
          <div className="sticky bottom-24 lg:bottom-4 z-10 flex flex-wrap items-center gap-2 bg-white border border-[#c9dbee] rounded-2xl shadow-lg px-4 py-3">
            <p role="status" className="flex-[1_1_12rem] text-sm font-bold text-[#004080]">
              {changes.length === 1 ? "1 mes sin guardar" : `${changes.length} meses sin guardar`}
            </p>
            <button type="button" disabled={saving} onClick={() => setDraft(saved)} className="min-h-11 px-4 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-60 cursor-pointer">Descartar</button>
            <button type="submit" disabled={saving} className="min-h-11 px-4 rounded-xl bg-[#004080] text-white text-sm font-bold hover:bg-[#00294f] disabled:opacity-60 cursor-pointer">
              {saving ? "Guardando…" : "Guardar metas"}
            </button>
          </div>
        )}
        <p className="text-xs text-slate-500">
          Un alquiler suma como ingreso, en el mes de su evento, recién cuando se devolvió y se pagó completo. Mientras tanto, si está confirmado, figura como «por ingresar» y no cuenta para la meta. Los presupuestos y los anulados no suman.
        </p>
      </form>
    </div>
  );
}
