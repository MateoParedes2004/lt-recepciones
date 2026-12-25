"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Check, Eye, EyeOff, ImagePlus, Loader2, Star, Trash2, X } from "lucide-react";
import { apiFetch, readApiError } from "../../lib/api";
import { ANY_EVENT_TYPE, GALLERY_EVENT_TYPES, eventPhotoUrls, photoThumbnail } from "../../lib/gallery";
import { PHOTO_LIMITS, photosProblem } from "../../lib/photo-upload";
import type { GalleryImage, GalleryPhoto } from "../../types";
import { useToast } from "./ToastProvider";

const MAX_DESCRIPTION = 500;
const FIELD = "w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[#004080]";
const SECONDARY = "flex items-center px-4 py-2 rounded-xl border border-slate-200 text-sm font-bold cursor-pointer disabled:opacity-50";

/** Qué se está haciendo con el evento; un número es el id de la foto en curso. */
type Task = "save" | "add" | "visibility" | "delete" | number;

/** Pregunta antes de borrar un evento entero, diciendo cuántas fotos se pierden. */
export function confirmDeleteEvent(event: GalleryImage): boolean {
  const total = eventPhotoUrls(event).length;
  return confirm(total > 1 ? `¿Borrar este evento con sus ${total} fotos definitivamente?` : "¿Estás seguro de que quieres borrar esta foto definitivamente?");
}

/**
 * Los datos y las fotos de un evento de la galería. Los textos se guardan con el
 * botón; lo demás (fotos, portada, ocultar, borrar) se aplica en el momento.
 */
export default function GalleryEventModal({ event: initial, onClose, onChanged }: {
  event: GalleryImage;
  onClose: () => void;
  /** Se cambió algo: el panel vuelve a pedir la galería. */
  onChanged: () => void;
}) {
  const toast = useToast();
  const [event, setEvent] = useState(initial);
  const [title, setTitle] = useState(initial.title ?? "");
  const [eventType, setEventType] = useState(initial.eventType ?? "");
  const [description, setDescription] = useState(initial.description ?? "");
  // Mientras se hace algo no se puede empezar otra cosa.
  const [busy, setBusy] = useState<Task | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const photos = event.photos ?? [];
  const dirty = title !== (event.title ?? "") || eventType !== (event.eventType ?? "") || description !== (event.description ?? "");

  const close = useCallback(() => {
    if (busy !== null) return;
    if (dirty && !confirm("Hay textos sin guardar. ¿Cerrar igual?")) return;
    onClose();
  }, [busy, dirty, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  /** Hace el pedido y avisa el resultado. Devuelve la respuesta, o null si falló. */
  const send = async <T,>(what: Task, path: string, options: RequestInit, done: string, failed: string): Promise<T | null> => {
    setBusy(what);
    try {
      const res = await apiFetch(`/gallery/${event.id}${path}`, options);
      if (!res.ok) {
        toast.error(`${failed}: ${await readApiError(res)}`);
        return null;
      }
      toast.success(done);
      onChanged();
      return await res.json();
    } catch {
      toast.error("Error de conexión. Revisá tu internet e intentá de nuevo.");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    const body = JSON.stringify({ title, eventType: eventType || null, description });
    const options = { method: "PATCH", headers: { "Content-Type": "application/json" }, body };
    if (await send("save", "", options, "Evento actualizado.", "No se pudo guardar")) onClose();
  };

  const addPhotos = async (files: File[]) => {
    if (files.length === 0) return;
    const problem = photosProblem(files);
    if (problem) return toast.error(problem);
    const body = new FormData();
    files.forEach((file) => body.append("images", file));
    const done = files.length === 1 ? "Foto agregada al evento." : `${files.length} fotos agregadas al evento.`;
    const updated = await send<GalleryImage>("add", "/photos", { method: "POST", body }, done, "No se pudieron agregar");
    if (updated) setEvent(updated);
  };

  const makeCover = async (photo: GalleryPhoto) => {
    const updated = await send<GalleryImage>(photo.id, `/photos/${photo.id}/cover`, { method: "PATCH" }, "Portada cambiada.", "No se pudo cambiar la portada");
    if (updated) setEvent(updated);
  };

  const removePhoto = async (photo: GalleryPhoto) => {
    if (!confirm("¿Borrar esta foto del evento definitivamente?")) return;
    const removed = await send(photo.id, `/photos/${photo.id}`, { method: "DELETE" }, "Foto borrada.", "No se pudo borrar la foto");
    if (removed) setEvent({ ...event, photos: photos.filter((p) => p.id !== photo.id) });
  };

  const toggleVisibility = async () => {
    const done = event.isVisible ? "Evento oculto: ya no se ve en la página." : "El evento ya se ve en la página.";
    const updated = await send<GalleryImage>("visibility", "/toggle", { method: "PATCH" }, done, "No se pudo cambiar la visibilidad");
    if (updated) setEvent(updated);
  };

  const removeEvent = async () => {
    if (!confirmDeleteEvent(event)) return;
    if (await send("delete", "", { method: "DELETE" }, "Evento eliminado.", "No se pudo borrar")) onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="gallery-event-title" className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[95vh]">
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center gap-3 bg-slate-50/80">
          <h3 id="gallery-event-title" className="text-lg font-bold text-slate-900 flex items-center"><Camera className="shrink-0 w-5 h-5 mr-2 text-[#004080]" /> Evento de la galería</h3>
          <button type="button" onClick={close} aria-label="Cerrar" className="shrink-0 text-slate-400 hover:text-slate-700 p-1 rounded-full cursor-pointer"><X className="w-6 h-6" /></button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          <section aria-label="Fotos del evento">
            <p className="text-sm font-bold text-slate-700">Fotos</p>
            <p className="text-xs text-slate-500 mt-0.5 mb-3">En la galería se ve solo la portada; las demás aparecen al abrir el evento. Estos cambios se guardan solos.</p>
            <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <PhotoTile url={event.imageUrl}>
                <span className="block h-8 leading-8 text-center text-xs font-bold text-[#004080]">Portada</span>
              </PhotoTile>
              {photos.map((photo) => (
                <PhotoTile key={photo.id} url={photo.imageUrl} working={busy === photo.id}>
                  <div className="h-8 flex text-xs font-bold">
                    <button type="button" onClick={() => makeCover(photo)} disabled={busy !== null} className="flex-1 flex items-center justify-center text-slate-600 hover:bg-slate-200 cursor-pointer disabled:opacity-50">
                      <Star className="w-3.5 h-3.5 mr-1.5" /> Usar de portada
                    </button>
                    <button type="button" onClick={() => removePhoto(photo)} disabled={busy !== null} aria-label="Borrar esta foto" title="Borrar esta foto" className="px-3 text-red-600 hover:bg-red-100 cursor-pointer disabled:opacity-50">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </PhotoTile>
              ))}
              <li>
                <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy !== null} className="w-full h-full min-h-28 rounded-xl border-2 border-dashed border-slate-300 text-slate-500 hover:border-[#004080] hover:text-[#004080] flex flex-col items-center justify-center gap-1.5 text-sm font-bold cursor-pointer disabled:opacity-50">
                  {busy === "add" ? <Loader2 className="w-6 h-6 animate-spin" /> : <ImagePlus className="w-6 h-6" />}
                  {busy === "add" ? "Subiendo..." : "Agregar fotos"}
                </button>
              </li>
            </ul>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                addPhotos(files);
              }}
            />
            <p className="text-xs text-slate-500 mt-2">{PHOTO_LIMITS}</p>
          </section>

          <div className="grid sm:grid-cols-[1fr_12rem] gap-4">
            <label className="block text-sm font-bold text-slate-700">
              Título
              <input type="text" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej: Mesa con mantel negro y servilletas fucsia" className={`${FIELD} mt-1.5 font-normal`} />
            </label>
            <label className="block text-sm font-bold text-slate-700">
              Tipo de evento
              <select value={eventType} onChange={(e) => setEventType(e.target.value)} className={`${FIELD} mt-1.5 font-normal cursor-pointer`}>
                <option value="">{ANY_EVENT_TYPE}</option>
                {GALLERY_EVENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          </div>

          <div>
            <label htmlFor="gallery-event-description" className="block text-sm font-bold text-slate-700">Descripción</label>
            <textarea
              id="gallery-event-description"
              rows={4}
              maxLength={MAX_DESCRIPTION}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej: Mantel negro, servilletas fucsia, platos blancos de borde dorado, copas barrocas violetas y sillas Tiffany doradas."
              aria-describedby="gallery-event-description-help"
              className={`${FIELD} mt-1.5 resize-y`}
            />
            <p id="gallery-event-description-help" className="text-xs text-slate-500 mt-1 flex justify-between gap-3">
              <span>Contá lo que se ve en la portada: colores de copas, platos, manteles y sillas. Sale en la página y ayuda a que te encuentren en Google.</span>
              <span className="shrink-0 tabular-nums">{description.length}/{MAX_DESCRIPTION}</span>
            </p>
          </div>

          <div className="flex flex-wrap gap-2 pt-5 border-t border-slate-100">
            <button type="button" onClick={toggleVisibility} disabled={busy !== null} className={`${SECONDARY} text-slate-700 hover:bg-slate-100`}>
              {event.isVisible ? <><EyeOff className="w-4 h-4 mr-2" /> Ocultar de la página</> : <><Eye className="w-4 h-4 mr-2" /> Mostrar en la página</>}
            </button>
            <button type="button" onClick={removeEvent} disabled={busy !== null} className={`${SECONDARY} text-red-600 hover:bg-red-50`}>
              <Trash2 className="w-4 h-4 mr-2" /> Borrar evento
            </button>
          </div>
        </div>

        <div className="px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:py-4 border-t border-slate-100 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 bg-slate-50/80">
          <button type="button" onClick={close} disabled={busy !== null} className="px-5 py-2.5 text-slate-600 font-medium hover:bg-slate-200 rounded-xl cursor-pointer disabled:opacity-50">Cerrar</button>
          <button type="button" onClick={save} disabled={busy !== null || !dirty} className="px-6 py-2.5 min-h-12 sm:min-h-0 justify-center bg-[#004080] text-white font-bold rounded-xl hover:bg-[#00294f] shadow-md flex items-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed">
            {busy === "save" ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Check className="w-4 h-4 mr-2" />} Guardar textos
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function PhotoTile({ url, working = false, children }: { url: string; working?: boolean; children: React.ReactNode }) {
  return (
    <li className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
      <div className="relative aspect-3/2 bg-slate-100">
        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura que ya viene achicada de Cloudinary */}
        <img src={photoThumbnail(url)} alt="" className="w-full h-full object-cover" />
        {working && <span className="absolute inset-0 bg-white/70 flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-[#004080]" /></span>}
      </div>
      {children}
    </li>
  );
}
