"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarPlus, Copy, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { apiFetch, getApiUrl, readApiError } from "../../lib/api";
import { useToast } from "./ToastProvider";

const CARD = "bg-white rounded-3xl border border-slate-100 shadow-sm p-5 sm:p-6";

/** Dirección del calendario de esta cuenta (https) y la que abre "Suscribirse" en el iPhone (webcal). */
const feedUrls = (token: string) => {
  const https = `${getApiUrl()}/calendar/feed/${token}.ics`;
  return { https, webcal: https.replace(/^https?:\/\//, "webcal://") };
};

/**
 * Enlace del calendario de entregas y retiros para el celular. Cada cuenta
 * tiene el suyo: se crea acá, se cambia si se compartió por error y se quita.
 */
export default function CalendarLinkCard() {
  const toast = useToast();
  // undefined = cargando; null = todavía no creó el enlace.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await apiFetch("/calendar/link");
      if (!res.ok) throw new Error();
      setToken(((await res.json()) as { token: string | null }).token);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    // Carga desde el servidor al abrir: los setState ocurren al llegar la respuesta.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const call = async (method: "POST" | "DELETE", ok: string) => {
    setBusy(true);
    try {
      const res = await apiFetch("/calendar/link", { method });
      if (!res.ok) { toast.error(await readApiError(res, "No se pudo guardar.")); return; }
      setToken(((await res.json()) as { token: string | null }).token);
      toast.success(ok);
    } catch {
      toast.error("Error de conexión. Revisá tu internet e intentá de nuevo.");
    } finally {
      setBusy(false);
    }
  };

  const renew = () => {
    if (token && !window.confirm("¿Cambiar el enlace? El calendario que ya agregaste deja de actualizarse: borralo del celular y agregá el nuevo.")) return;
    call("POST", token ? "Enlace nuevo creado. Agregalo de nuevo en el celular." : "Enlace creado.");
  };

  const remove = () => {
    if (!window.confirm("¿Quitar el enlace? El calendario que agregaste deja de actualizarse. Borralo también del celular.")) return;
    call("DELETE", "Enlace quitado.");
  };

  const copy = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(feedUrls(token).https);
      toast.success("Enlace copiado.");
    } catch {
      toast.error("No se pudo copiar.");
    }
  };

  return (
    <section className={`${CARD} flex flex-col gap-4`} aria-labelledby="cal-t">
      <div>
        <h2 id="cal-t" className="text-lg font-bold text-slate-900 flex items-center gap-2"><CalendarPlus className="w-5 h-5 text-[#004080]" /> Entregas y retiros en tu calendario</h2>
        <p className="text-sm text-slate-500 mt-1">
          Cada entrega y cada retiro aparecen solos en el calendario del iPhone, con el cliente, la dirección, los productos y el saldo a cobrar. Te avisa el día anterior a las 18:00 y el mismo día a las 7:00.
        </p>
      </div>

      {failed ? (
        <button type="button" onClick={load} className="min-h-12 rounded-xl border border-slate-200 text-slate-700 font-bold inline-flex items-center justify-center gap-2 hover:bg-slate-50 cursor-pointer">
          <RefreshCw className="w-4 h-4" /> No se pudo cargar. Reintentar
        </button>
      ) : token === undefined ? (
        <div className="flex justify-center py-3"><Loader2 className="w-6 h-6 animate-spin text-slate-300" /></div>
      ) : token === null ? (
        <button type="button" disabled={busy} onClick={renew} className="min-h-12 rounded-xl bg-[#004080] text-white font-bold hover:bg-[#00294f] disabled:opacity-60 cursor-pointer">
          {busy ? "Creando…" : "Crear mi enlace de calendario"}
        </button>
      ) : (
        <>
          <a href={feedUrls(token).webcal} className="min-h-12 rounded-xl bg-[#004080] text-white font-bold hover:bg-[#00294f] inline-flex items-center justify-center gap-2 text-center px-4">
            <CalendarPlus className="w-5 h-5" /> Agregar al calendario del iPhone
          </a>
          <ol className="text-sm text-slate-600 list-decimal pl-5 flex flex-col gap-1">
            <li>Tocá el botón de arriba <span className="font-bold">desde el iPhone</span>.</li>
            <li>Tocá <span className="font-bold">Suscribirse</span>.</li>
            <li>Dejá <span className="font-bold">apagada</span> la opción de quitar o eliminar las alertas (si no, no te avisa) y tocá <span className="font-bold">Agregar</span>.</li>
          </ol>
          <p className="text-xs text-slate-500">
            Se actualiza solo cada tanto; el iPhone decide cada cuánto (Ajustes › Calendario › Cuentas › Obtener datos). En Google Calendar también se puede agregar con el enlace copiado, pero ahí no avisa.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button type="button" onClick={copy} className="min-h-11 px-3 rounded-xl bg-[#e8f0f8] text-sm font-bold text-[#004080] inline-flex items-center justify-center gap-2 cursor-pointer">
              <Copy className="w-4 h-4" /> Copiar enlace
            </button>
            <button type="button" disabled={busy} onClick={renew} className="min-h-11 px-3 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer">
              <RefreshCw className="w-4 h-4" /> Cambiar enlace
            </button>
            <button type="button" disabled={busy} onClick={remove} className="min-h-11 px-3 rounded-xl border border-red-200 text-sm font-bold text-[#b42318] hover:bg-red-50 inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer">
              <Trash2 className="w-4 h-4" /> Quitar
            </button>
          </div>
          <p className="text-xs text-slate-500">No compartas este enlace: quien lo tenga ve los datos de tus clientes. Si se compartió por error, tocá &quot;Cambiar enlace&quot;.</p>
        </>
      )}
    </section>
  );
}
