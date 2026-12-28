// Cartel que va encima de la foto de un producto marcado "No disponible" en el
// panel. El contenedor de la foto tiene que ser "relative".
export default function UnavailableOverlay({ size = "card" }: { size?: "card" | "detail" }) {
  return (
    <div className="absolute inset-0 bg-slate-100/30 flex items-center justify-center pointer-events-none">
      <span className={`rounded-full bg-slate-900/85 text-white font-bold uppercase tracking-wider shadow-lg ${size === "detail" ? "px-6 py-3 text-base" : "px-4 py-2 text-xs"}`}>
        No disponible
      </span>
    </div>
  );
}
