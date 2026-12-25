"use client";

import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { Upload, Trash2, Eye, EyeOff, Loader2, Camera, Pencil, Check } from "lucide-react";
import { apiFetch, readApiError } from "../../lib/api";
import { ANY_EVENT_TYPE, GALLERY_EVENT_TYPES, eventPhotoUrls } from "../../lib/gallery";
import { photosProblem } from "../../lib/photo-upload";
import GalleryEventModal, { confirmDeleteEvent } from "./GalleryEventModal";
import { useToast } from "./ToastProvider";
import type { GalleryImage } from "../../types";

const ALL = "Todas";
const typeOf = (event: GalleryImage) => event.eventType || ANY_EVENT_TYPE;

export default function GalleryTab({ gallery, fetchData, isLoadingData }: { gallery: GalleryImage[], fetchData: () => void, isLoadingData: boolean }) {
  const toast = useToast();
  const [isUploading, setIsUploading] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadEventType, setUploadEventType] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  // El evento abierto en la ventana de edición, o null.
  const [editing, setEditing] = useState<GalleryImage | null>(null);
  // Varias fotos recién elegidas, esperando que se diga si son de un solo evento.
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  // Filtro de la grilla: "todas" o un tipo de evento.
  const [filter, setFilter] = useState<string>(ALL);
  // Modo "Seleccionar": tocar una foto la marca para ponerle el tipo de
  // evento a varias de una vez (en vez de abrir el editor foto por foto).
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkType, setBulkType] = useState("");
  const [isBulkSaving, setIsBulkSaving] = useState(false);

  const ofType = (f: string) => f === ALL ? gallery : gallery.filter((g) => typeOf(g) === f);
  // Filtrar solo hace falta si hay fotos de más de un tipo.
  const types = [ANY_EVENT_TYPE, ...GALLERY_EVENT_TYPES].filter((t) => ofType(t).length > 0);
  const filters = types.length > 1 ? [ALL, ...types] : [ALL];
  // Si el filtro elegido se quedó sin fotos (ej. se les cambió el tipo), se
  // vuelve a mostrar todo en vez de dejar una grilla vacía sin explicación.
  const effectiveFilter = filters.includes(filter) ? filter : ALL;
  const visibleGallery = ofType(effectiveFilter);

  // Solo cuentan las fotos marcadas que todavía existen (una puede haberse
  // borrado desde otra pestaña mientras estaba seleccionada).
  const selectedIds = [...selected].filter((id) => gallery.some((g) => g.id === id));

  const toggleSelected = (id: number) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const exitSelectMode = () => { setSelectMode(false); setSelected(new Set()); };

  const handleBulkType = async () => {
    if (selectedIds.length === 0) return;
    setIsBulkSaving(true);
    try {
      const results = await Promise.allSettled(selectedIds.map(async (id) => {
        const res = await apiFetch(`/gallery/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ eventType: bulkType || null }),
        });
        if (!res.ok) throw new Error(await readApiError(res));
      }));
      const failed = results.filter((r) => r.status === "rejected").length;
      const done = results.length - failed;
      if (done > 0) fetchData();
      if (failed === 0) toast.success(`${done} foto${done === 1 ? "" : "s"} clasificada${done === 1 ? "" : "s"} como "${bulkType || ANY_EVENT_TYPE}".`);
      else toast.error(`${done} foto${done === 1 ? "" : "s"} clasificada${done === 1 ? "" : "s"}, pero ${failed} no se pudo guardar. Revisá e intentá de nuevo con esas.`);
      // Si falló alguna, queda seleccionada para reintentar solo esa.
      if (failed === 0) exitSelectMode();
      else setSelected(new Set(selectedIds.filter((_, i) => results[i].status === "rejected")));
    } finally {
      setIsBulkSaving(false);
    }
  };

  const handleFilesChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // para poder volver a elegir las mismas
    if (files.length === 0) return;
    const problem = photosProblem(files);
    if (problem) return toast.error(problem);
    if (files.length > 1) setPendingFiles(files);
    else upload(files, false);
  };

  const upload = async (files: File[], sameEvent: boolean) => {
    setPendingFiles(null);
    setIsUploading(true);
    const formData = new FormData();
    files.forEach((file) => formData.append("images", file));
    if (sameEvent) formData.append("sameEvent", "true");
    if (uploadTitle) formData.append("title", uploadTitle);
    // "Todo tipo de eventos" es no tener tipo: no se manda el campo, en vez de
    // mandar un valor que el backend rechace.
    if (uploadEventType) formData.append("eventType", uploadEventType);

    try {
      const res = await apiFetch('/gallery', {
        method: "POST",
        body: formData,
      });

      if (res.ok) {
        setUploadTitle("");
        setUploadEventType("");
        fetchData(); // Recarga las fotos
        toast.success(sameEvent ? `Evento subido con ${files.length} fotos.` : files.length === 1 ? "Imagen subida con éxito." : `${files.length} imágenes subidas con éxito.`);
        // Si fue un solo evento, se abre para escribirle la descripción y elegir la portada.
        const created: GalleryImage[] = await res.json();
        if (created.length === 1) setEditing(created[0]);
      } else {
        toast.error(`No se pudieron subir las imágenes: ${await readApiError(res)}`);
      }
    } catch {
      toast.error("Error de conexión al subir las imágenes. Revisá tu internet e intentá de nuevo.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleToggleVisibility = async (id: number) => {
    try {
      const res = await apiFetch(`/gallery/${id}/toggle`, {
        method: "PATCH",
      });
      if (res.ok) fetchData();
      else toast.error(`No se pudo cambiar la visibilidad: ${await readApiError(res)}`);
    } catch {
      toast.error("Error de conexión. Revisá tu internet e intentá de nuevo.");
    }
  };

  const handleDelete = async (img: GalleryImage) => {
    if (!confirmDeleteEvent(img)) return;
    try {
      const res = await apiFetch(`/gallery/${img.id}`, {
        method: "DELETE",
      });
      if (res.ok) { fetchData(); toast.success("Evento eliminado."); }
      else toast.error(`No se pudo borrar la foto: ${await readApiError(res)}`);
    } catch {
      toast.error("Error de conexión. Revisá tu internet e intentá de nuevo.");
    }
  };

  return (
    <div className="bg-white rounded-3xl shadow-sm border border-slate-100 p-6 md:p-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 flex items-center">
            <Camera className="w-6 h-6 mr-3 text-[#004080]" /> Galería Pública
          </h2>
          <p className="text-slate-500 mt-1">Podés subir varias fotos juntas: si son del mismo evento, en la galería se ve una sola y las demás aparecen al abrirla. Con el lápiz escribís la descripción, agregás fotos y elegís la portada (en el celular, tocando la foto).</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto bg-slate-50 p-2 rounded-2xl border border-slate-100">
          <input
            type="text"
            placeholder="Título (Ej: Boda María)"
            aria-label="Título de las fotos"
            className="px-4 py-2 rounded-xl border-none bg-white shadow-sm text-sm focus:ring-2 focus:ring-[#004080] outline-none w-full md:w-44 text-slate-900"
            value={uploadTitle}
            onChange={(e) => setUploadTitle(e.target.value)}
          />
          <select
            aria-label="Tipo de evento de las fotos"
            className="px-4 py-2 rounded-xl border-none bg-white shadow-sm text-sm focus:ring-2 focus:ring-[#004080] outline-none w-full md:w-48 cursor-pointer text-slate-900"
            value={uploadEventType}
            onChange={(e) => setUploadEventType(e.target.value)}
          >
            <option value="">{ANY_EVENT_TYPE}</option>
            {GALLERY_EVENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <input
            type="file" 
            accept="image/jpeg,image/png,image/webp" 
            multiple // 👈 MAGIA: Permite seleccionar múltiples archivos
            className="hidden" 
            ref={fileInputRef}
            onChange={handleFilesChosen}
          />
          <button 
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="flex items-center px-4 py-2 bg-[#004080] text-white font-bold rounded-xl hover:bg-[#00294f] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isUploading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}
            {isUploading ? "Subiendo..." : "Subir Fotos"}
          </button>
        </div>
      </div>

      {isLoadingData ? (
        <div className="flex justify-center items-center h-64"><Loader2 className="w-8 h-8 animate-spin text-slate-300" /></div>
      ) : gallery?.length === 0 ? (
        <div className="text-center py-16 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
          <Camera className="w-12 h-12 mx-auto text-slate-300 mb-4" />
          <h3 className="text-lg font-bold text-slate-900">Tu galería está vacía</h3>
          <p className="text-slate-500">Haz clic en &quot;Subir Fotos&quot; y selecciona varias imágenes.</p>
        </div>
      ) : (
        <>
        <div className="flex flex-wrap items-center gap-2 mb-5">
          {filters.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              aria-pressed={effectiveFilter === f}
              className={`h-9 px-4 rounded-full text-[13px] font-bold border transition-colors cursor-pointer ${effectiveFilter === f ? "bg-[#004080] text-white border-transparent" : "bg-white text-slate-600 border-slate-200 hover:border-[#004080] hover:text-[#004080]"}`}
            >
              {f} <span className="opacity-70">{ofType(f).length}</span>
            </button>
          ))}
          <button
            onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
            aria-pressed={selectMode}
            className={`ml-auto h-9 px-4 rounded-full text-[13px] font-bold border cursor-pointer ${selectMode ? "bg-emerald-500 text-white border-transparent" : "bg-white text-slate-600 border-slate-200 hover:border-emerald-500 hover:text-emerald-600"}`}
          >
            {selectMode ? "Salir de selección" : "Seleccionar varias"}
          </button>
        </div>

        {selectMode && (
          <div className="sticky top-2 z-30 mb-5 flex flex-wrap items-center gap-3 bg-slate-900 text-white rounded-2xl px-4 py-3 shadow-lg">
            <span className="text-sm font-bold">{selectedIds.length} seleccionada{selectedIds.length === 1 ? "" : "s"}</span>
            <button onClick={() => setSelected(new Set(visibleGallery.map((g) => g.id)))} className="text-xs underline underline-offset-2 hover:text-[#3b9dff] cursor-pointer">Marcar las {visibleGallery.length} de esta vista</button>
            <button onClick={() => setSelected(new Set())} className="text-xs underline underline-offset-2 hover:text-[#3b9dff] cursor-pointer">Desmarcar</button>
            <div className="ml-auto flex items-center gap-2">
              <select
                aria-label="Tipo de evento para las fotos seleccionadas"
                value={bulkType}
                onChange={(e) => setBulkType(e.target.value)}
                className="px-3 py-1.5 rounded-lg text-sm text-slate-900 outline-none cursor-pointer"
              >
                <option value="">{ANY_EVENT_TYPE}</option>
                {GALLERY_EVENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <button
                onClick={handleBulkType}
                disabled={selectedIds.length === 0 || isBulkSaving}
                className="px-4 py-1.5 bg-emerald-500 text-white text-sm font-bold rounded-lg hover:bg-emerald-600 cursor-pointer disabled:opacity-50 flex items-center"
              >
                {isBulkSaving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Check className="w-4 h-4 mr-1.5" />}
                Asignar tipo
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {visibleGallery.map((img) => (
            <GalleryCard
              key={img.id}
              img={img}
              selectMode={selectMode}
              isSelected={selected.has(img.id)}
              onToggleSelected={() => toggleSelected(img.id)}
              onEdit={() => setEditing(img)}
              onToggleVisibility={() => handleToggleVisibility(img.id)}
              onDelete={() => handleDelete(img)}
            />
          ))}
        </div>
        </>
      )}

      {pendingFiles && <SameEventModal count={pendingFiles.length} onAnswer={(sameEvent) => upload(pendingFiles, sameEvent)} onCancel={() => setPendingFiles(null)} />}
      {editing && <GalleryEventModal event={editing} onClose={() => setEditing(null)} onChanged={fetchData} />}
    </div>
  );
}

// Al subir varias fotos juntas: ¿un solo evento o uno por foto?
function SameEventModal({ count, onAnswer, onCancel }: { count: number; onAnswer: (sameEvent: boolean) => void; onCancel: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const option = (sameEvent: boolean, label: string, detail: string) => (
    <button type="button" onClick={() => onAnswer(sameEvent)} className="w-full text-left px-4 py-3 rounded-2xl border-2 border-slate-200 hover:border-[#004080] hover:bg-blue-50 transition-colors cursor-pointer">
      <span className="block font-bold text-[#004080]">{label}</span>
      <span className="block text-sm text-slate-500 mt-0.5">{detail}</span>
    </button>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="same-event-title" className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6">
        <h3 id="same-event-title" className="text-lg font-bold text-slate-900 mb-4">¿Las {count} fotos son del mismo evento?</h3>
        <div className="space-y-3">
          {option(true, "Sí, son de un solo evento", `En la galería se ve una sola y ${count === 2 ? "la otra aparece" : `las otras ${count - 1} aparecen`} al abrirla.`)}
          {option(false, "No, cada una es un evento distinto", `Se suman ${count} fotos a la galería, una por evento.`)}
        </div>
        <button type="button" onClick={onCancel} className="mt-4 w-full py-2.5 text-slate-600 font-medium hover:bg-slate-100 rounded-xl cursor-pointer">Cancelar, no subir nada</button>
      </div>
    </div>,
    document.body
  );
}

// La tarjeta de un evento: su portada, con los botones al pasar el mouse.
function GalleryCard({ img, selectMode, isSelected, onToggleSelected, onEdit, onToggleVisibility, onDelete }: {
  img: GalleryImage;
  selectMode: boolean;
  isSelected: boolean;
  onToggleSelected: () => void;
  onEdit: () => void;
  onToggleVisibility: () => void;
  onDelete: () => void;
}) {
  const total = eventPhotoUrls(img).length;

  return (
    <div className={`group relative rounded-2xl overflow-hidden border ${img.isVisible ? 'border-slate-200 shadow-sm' : 'border-slate-300 opacity-60 grayscale-50'} h-48 bg-slate-100`}>
      <img src={img.imageUrl} alt={img.title || "Evento"} className="w-full h-full object-cover" />

      {/* Insignia del tipo de evento: siempre visible, no solo al pasar el mouse. */}
      <span className="absolute top-2 left-2 text-[10px] font-bold px-2 py-1 rounded-full bg-[#004080] text-white">{typeOf(img)}</span>
      {total > 1 && <span className="absolute bottom-2 left-2 text-[10px] font-bold px-2 py-1 rounded-full bg-slate-900/80 text-white">{total} fotos</span>}

      {selectMode ? (
        <button
          type="button"
          onClick={onToggleSelected}
          aria-pressed={isSelected}
          aria-label={`${isSelected ? "Quitar de la selección" : "Seleccionar"} ${img.title || "esta foto"}`}
          className={`absolute inset-0 cursor-pointer transition-colors ${isSelected ? "bg-[#004080]/30 ring-4 ring-inset ring-[#3b9dff]" : "hover:bg-slate-900/20"}`}
        >
          <span className={`absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center border-2 ${isSelected ? "bg-[#3b9dff] border-white text-white" : "bg-white/80 border-slate-300 text-transparent"}`}>
            <Check className="w-4 h-4" />
          </span>
        </button>
      ) : (
        <>
          <button type="button" onClick={onEdit} aria-label={`Abrir ${img.title || "este evento"}`} className="absolute inset-0 cursor-pointer" />
          {/* Sin mouse estos botones no llegan a verse pero igual responderían al toque: en el celular no
              van, y todo se hace tocando la foto. */}
          <div className="absolute inset-0 bg-slate-900/60 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex flex-col justify-between p-3 pointer-events-none [&_button]:pointer-events-auto [@media(hover:none)]:hidden">
            <div className="flex justify-between items-start">
              <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${img.isVisible ? 'bg-emerald-500 text-white' : 'bg-slate-500 text-white'}`}>
                {img.isVisible ? 'VISIBLE' : 'OCULTO'}
              </span>
              <div className="flex gap-1.5">
                <button onClick={onEdit} className="p-1.5 bg-white text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer" title="Editar textos y fotos" aria-label={`Editar ${img.title || "esta foto"}`}>
                  <Pencil className="w-4 h-4" />
                </button>
                <button onClick={onDelete} className="p-1.5 bg-red-500 text-white rounded-lg hover:bg-red-600 cursor-pointer" title="Borrar definitivamente" aria-label={`Borrar definitivamente ${img.title || "esta foto"}`}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div>
              <p className="text-white text-xs font-bold truncate mb-2">{img.title || "Sin título"}</p>
              <button onClick={onToggleVisibility} className="w-full py-1.5 bg-white text-slate-900 text-xs font-bold rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100">
                {img.isVisible ? <><EyeOff className="w-3 h-3 mr-1" /> Ocultar</> : <><Eye className="w-3 h-3 mr-1" /> Mostrar</>}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}