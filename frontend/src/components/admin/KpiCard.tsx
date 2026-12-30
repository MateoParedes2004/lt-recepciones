/** Tarjeta de un indicador del panel (Inicio y Metas). */
export default function KpiCard({ label, value, note, icon: Icon, highlight = false }: {
  label: string; value: string; note: React.ReactNode; icon: React.ElementType; highlight?: boolean;
}) {
  return (
    <div className={`rounded-[20px] p-5 flex flex-col gap-2.5 border ${highlight ? "bg-[#e8f0f8] border-[#c9dbee]" : "bg-white border-slate-200"}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`text-[13px] font-bold ${highlight ? "text-[#004080]" : "text-slate-600"}`}>{label}</span>
        <span className={`w-9 h-9 rounded-[10px] inline-flex items-center justify-center ${highlight ? "bg-[#004080] text-white" : "bg-[#e8f0f8] text-[#004080]"}`}>
          <Icon className="w-4.5 h-4.5" strokeWidth={1.5} aria-hidden="true" />
        </span>
      </div>
      <span className="text-[26px] leading-tight font-black text-slate-900 tabular-nums">{value}</span>
      <span className="text-xs text-slate-600">{note}</span>
    </div>
  );
}
