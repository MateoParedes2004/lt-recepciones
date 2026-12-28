"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Edit, Trash2, Search, X, Image as ImageIcon, Filter, ChevronDown, Archive, RotateCcw, TriangleAlert, Ban } from "lucide-react";
import { apiFetch, getImageUrl, readApiError } from "../../lib/api";
import { onWholeNumber } from "../../lib/whole-number";
import { refreshCatalog } from "../../lib/refresh-catalog";
import { getToken } from "../../lib/session";
import { useToast } from "./ToastProvider";
import { dayOf, isoOfDay, paraguayTodayIdx, shortDate } from "../../lib/admin-metrics";
import type { Product, Category } from "../../types";

const formatPYG = (amount: number) => `Gs. ${amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;

const UnavailableBadge = () => (
  <span title="Se ve en el catálogo, pero no se puede pedir ni reservar" className="inline-flex items-center gap-1 text-[11px] font-bold text-white bg-slate-700 px-2 py-0.5 rounded-full w-fit">
    <Ban className="w-3 h-3" /> No disponible
  </span>
);

// initialSearch: el buscador de arriba del panel abre la pestaña ya filtrada.
export default function ProductsTab({ products, categories, fetchData, isLoadingData, initialSearch = "" }: { products: Product[], categories: Category[], fetchData: () => void, isLoadingData: boolean, initialSearch?: string }) {
  const toast = useToast();
  const [searchProduct, setSearchProduct] = useState(initialSearch);
  const [filterCategory, setFilterCategory] = useState(""); // 👈 NUEVO ESTADO PARA EL FILTRO
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>("");
  const [formData, setFormData] = useState({ name: "", description: "", price: "", categoryId: "", totalStock: "", isUnavailable: false });
  // Stock con el que se abrió el formulario de edición: si no se toca, no se manda. El stock
  // también baja solo (roturas en la devolución) y mandar el número viejo lo pisaría.
  const [openedStock, setOpenedStock] = useState("");
  // Alquileres vigentes que ya tienen el producto que se está por marcar "No disponible".
  // Guarda de qué producto son: una respuesta que llega tarde no se muestra en otro. rows null = falló.
  const [holders, setHolders] = useState<{ productId: number; rows: { rentalId: number; clientName: string; quantity: number; eventDate: string }[] | null } | null>(null);
  const shownHolders = holders?.productId === editingId ? holders : null;

  // La vista previa de una foto nueva (handleImageChange) es un blob: URL que
  // el navegador guarda en memoria hasta que lo liberamos a mano — si no, cada
  // foto elegida (y cada vez que se reabre el modal) se iba acumulando sin
  // soltarse nunca. Este efecto libera la URL anterior apenas cambia a otra
  // o al desmontar; si imagePreview es la URL de Cloudinary de una foto ya
  // guardada (al editar), no hay nada que liberar y no hace nada.
  useEffect(() => {
    return () => {
      if (imagePreview.startsWith("blob:")) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  // Productos dados de baja (archivados): se cargan solo cuando se abre esa vista.
  const [showArchived, setShowArchived] = useState(false);
  const [archived, setArchived] = useState<Product[]>([]);
  const [isLoadingArchived, setIsLoadingArchived] = useState(false);
  const [archivedError, setArchivedError] = useState(false);

  // El cambio ya quedó guardado: además se actualiza el sitio público en el momento.
  // Si falla, el sitio se actualiza solo más tarde, y se avisa.
  const updateSite = async (productId?: number) => {
    const ok = await refreshCatalog(getToken(), productId).catch(() => false);
    if (!ok) { toast.info("El cambio se guardó, pero el catálogo público puede tardar unos minutos en mostrarlo."); return; }
    // Una visita deja lista la copia nueva, así el próximo cliente no espera.
    // no-cors: desde la app del panel, /catalogos redirige al sitio público.
    fetch("/catalogos", { mode: "no-cors" }).catch(() => {});
  };

  const loadArchived = async () => {
    setIsLoadingArchived(true); setArchivedError(false);
    try {
      const res = await apiFetch("/products/archived");
      if (res.ok) setArchived(await res.json()); else setArchivedError(true);
    } catch { setArchivedError(true); } finally { setIsLoadingArchived(false); }
  };

  const toggleArchived = () => {
    const next = !showArchived;
    setShowArchived(next);
    if (next) loadArchived();
  };

  const handleRestore = async (p: Product) => {
    try {
      const res = await apiFetch(`/products/${p.id}/restore`, { method: "PATCH" });
      if (res.ok) { toast.success(`"${p.name}" volvió al catálogo.`); fetchData(); loadArchived(); void updateSite(p.id); }
      else toast.error(`No se pudo restaurar el producto: ${await readApiError(res)}`);
    } catch { toast.error("Error de conexión. Revisá tu internet e intentá de nuevo."); }
  };

  const lowStockCount = products.filter((p) => p.lowStock).length;

  // 👇 LÓGICA DE FILTRADO (Texto + Categoría + Stock bajo)
  const filteredProducts = products.filter(p => {
    const matchesSearch = p.name.toLowerCase().includes(searchProduct.toLowerCase());
    const matchesCategory = filterCategory === "" || p.categoryId.toString() === filterCategory;
    const matchesLowStock = !onlyLowStock || p.lowStock;
    return matchesSearch && matchesCategory && matchesLowStock;
  });

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => { 
    const file = e.target.files?.[0]; 
    if (file) { setImageFile(file); setImagePreview(URL.createObjectURL(file)); } 
  };

  // Marcarlo no cambia los alquileres ya confirmados: se muestran para que el dueño los resuelva.
  const handleStatusChange = async (isUnavailable: boolean) => {
    setFormData((prev) => ({ ...prev, isUnavailable }));
    setHolders(null);
    if (!isUnavailable || !editingId) return;
    const productId = editingId;
    try {
      const today = paraguayTodayIdx();
      const res = await apiFetch(`/rentals/availability/holders?productId=${productId}&from=${isoOfDay(today)}&to=${isoOfDay(today + 365)}`);
      const rows = res.ok ? await res.json() : null;
      setHolders({ productId, rows: rows && rows.filter((r: { quantity: number }) => r.quantity > 0) });
    } catch { setHolders({ productId, rows: null }); }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault(); setIsSaving(true);
    try {
      const formDataToSend = new FormData();
      formDataToSend.append("name", formData.name); formDataToSend.append("description", formData.description);
      formDataToSend.append("pricePerDay", formData.price); formDataToSend.append("categoryId", formData.categoryId);
      if (!editingId || formData.totalStock !== openedStock) formDataToSend.append("totalStock", formData.totalStock);
      if (imageFile) formDataToSend.append("image", imageFile);
      const wasUnavailable = products.find((p) => p.id === editingId)?.isUnavailable ?? false;
      if (formData.isUnavailable !== wasUnavailable) formDataToSend.append("isUnavailable", String(formData.isUnavailable));

      const method = editingId ? "PUT" : "POST"; const endpoint = editingId ? `/products/${editingId}` : "/products";
      const res = await apiFetch(endpoint, { method, body: formDataToSend });
      if (res.ok) { closeModal(); fetchData(); void updateSite(editingId ?? undefined); toast.success(editingId ? "Producto actualizado." : "Producto creado."); }
      else toast.error(`No se pudo guardar el producto: ${await readApiError(res)}`);
    } catch { toast.error("Error de conexión. Revisá tu internet e intentá de nuevo."); } finally { setIsSaving(false); }
  };

  const handleEditClick = (product: Product) => {
    // totalStock ya es el inventario FÍSICO: lo libre en cada fecha se calcula
    // aparte desde los alquileres (ver AvailabilityService).
    const physicalTotal = product.totalStock || 0;
    setEditingId(product.id);
    setFormData({ name: product.name, description: product.description ?? "", price: product.pricePerDay.toString(), categoryId: product.categoryId.toString(), totalStock: physicalTotal.toString(), isUnavailable: product.isUnavailable ?? false });
    setOpenedStock(physicalTotal.toString());
    setHolders(null);
    setImagePreview(product.imageUrl ? getImageUrl(product.imageUrl) : ""); setImageFile(null); setIsModalOpen(true);
  };

  const handleDeleteClick = async (id: number) => {
    const aviso = "¿Estás seguro de que deseas eliminar este producto?\n\nSi ya fue alquilado alguna vez, se dará de baja (deja de verse en el catálogo) pero conservará su historial, y podrás restaurarlo desde \"Dados de baja\".";
    if (!window.confirm(aviso)) return;
    try {
      const res = await apiFetch(`/products/${id}`, { method: "DELETE" });
      if (res.ok) {
        const result = await res.json().catch(() => null);
        fetchData();
        void updateSite(id);
        if (showArchived) loadArchived();
        toast.success(result?.isArchived
          ? "Producto dado de baja: conserva su historial y podés restaurarlo desde \"Dados de baja\"."
          : "Producto eliminado.");
      }
      else toast.error(`No se pudo eliminar el producto: ${await readApiError(res)}`);
    } catch { toast.error("Error de conexión. Revisá tu internet e intentá de nuevo."); }
  };

  const closeModal = () => { setIsModalOpen(false); setEditingId(null); setImageFile(null); setImagePreview(""); setFormData({ name: "", description: "", price: "", categoryId: "", totalStock: "", isUnavailable: false }); setHolders(null); };

  return (
    <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden relative z-0 animate-in fade-in slide-in-from-bottom-4 duration-500">
      
      {/* BARRA DE HERRAMIENTAS (Buscador + Filtro + Botón) */}
      <div className="p-6 border-b border-slate-100 flex flex-col lg:flex-row justify-between gap-4 items-center">
        
        <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
          {/* 1. Buscador de Texto */}
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input 
              type="text" 
              placeholder="Buscar producto..." 
              aria-label="Buscar producto" 
              value={searchProduct} 
              onChange={(e) => setSearchProduct(e.target.value)} 
              className="pl-10 pr-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#004080] focus:outline-none w-full shadow-sm text-slate-900"
            />
          </div>

          {/* 2. Filtro de Categoría (NUEVO) */}
          <div className="relative w-full sm:w-56">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <select
              aria-label="Filtrar por categoría"
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="pl-10 pr-8 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#004080] focus:outline-none w-full appearance-none bg-white text-slate-600 shadow-sm cursor-pointer"
            >
              <option value="">Todas las categorías</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
          </div>
        </div>

        {/* 3. Botones: stock bajo + dados de baja + nuevo */}
        <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
        {lowStockCount > 0 && !showArchived && (
          <button
            onClick={() => setOnlyLowStock((v) => !v)}
            aria-pressed={onlyLowStock}
            title="Productos cuya demanda de las próximas semanas va a dejar pocas unidades libres"
            className={`flex items-center px-5 py-2.5 rounded-xl font-medium cursor-pointer border justify-center transition-colors ${onlyLowStock ? "bg-red-50 text-red-700 border-red-200" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
          >
            <TriangleAlert className="w-5 h-5 mr-2" /> Stock bajo ({lowStockCount})
          </button>
        )}
        <button onClick={toggleArchived} aria-pressed={showArchived} className={`flex items-center px-5 py-2.5 rounded-xl font-medium cursor-pointer border justify-center transition-colors ${showArchived ? "bg-amber-50 text-amber-800 border-amber-200" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}>
          <Archive className="w-5 h-5 mr-2" /> {showArchived ? "Volver a productos" : "Dados de baja"}
        </button>
        <button onClick={() => setIsModalOpen(true)} className="flex items-center bg-[#004080] text-white px-5 py-2.5 rounded-xl hover:bg-[#00294f] font-medium cursor-pointer shadow-md w-full lg:w-auto justify-center">
          <Plus className="w-5 h-5 mr-2" /> Nuevo Producto
        </button>
        </div>
      </div>

      {showArchived ? (
        <div className="p-6">
          <p className="text-sm text-slate-500 mb-4">
            Estos productos ya se alquilaron alguna vez y se dieron de baja para no perder su historial. No aparecen en el catálogo ni al cargar un alquiler. Restauralos para volver a usarlos.
          </p>
          {isLoadingArchived ? (
            <p className="text-center py-8 text-slate-500">Cargando...</p>
          ) : archivedError ? (
            <div role="alert" className="flex items-center gap-3 bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm font-medium">
              <span className="flex-1">No se pudieron cargar los productos dados de baja.</span>
              <button onClick={loadArchived} className="bg-red-600 text-white font-bold px-3 py-1.5 rounded-lg hover:bg-red-700 cursor-pointer">Reintentar</button>
            </div>
          ) : archived.length === 0 ? (
            <p className="text-center py-10 text-slate-400">No hay productos dados de baja.</p>
          ) : (
            <ul className="divide-y divide-slate-100 border border-slate-100 rounded-2xl overflow-hidden">
              {archived.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-4 px-5 py-4 bg-white hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{p.name}</p>
                    <p className="text-xs text-slate-500">{p.category?.name || "Sin categoría"} · {formatPYG(p.pricePerDay)} por día</p>
                  </div>
                  <button onClick={() => handleRestore(p)} aria-label={`Restaurar ${p.name}`} className="inline-flex items-center gap-2 shrink-0 bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-sm px-4 py-2 rounded-xl hover:bg-emerald-100 cursor-pointer">
                    <RotateCcw className="w-4 h-4" /> Restaurar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
      <>
      {/* Celular: tarjetas (la tabla de 5 columnas no entra en el ancho del teléfono) */}
      <ul className="sm:hidden divide-y divide-slate-100">
        {isLoadingData ? <li className="text-center py-8 text-slate-500">Cargando...</li> :
         filteredProducts.length === 0 ? <li className="text-center py-12 px-6 text-slate-400"><Filter className="w-8 h-8 mb-2 opacity-50 mx-auto"/>No se encontraron productos con estos filtros.</li> :
         filteredProducts.map((p) => (
          <li key={p.id} className="flex gap-3 px-4 py-4">
            <div className="w-16 h-16 bg-slate-100 rounded-xl overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element -- misma miniatura que la tabla de escritorio */}
              {p.imageUrl ? <img src={getImageUrl(p.imageUrl)} alt={p.name} className="w-full h-full object-contain mix-blend-multiply"/> : <ImageIcon className="w-6 h-6 text-slate-400"/>}
            </div>
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <p className="font-semibold text-slate-900 leading-snug">{p.name}</p>
              <p className="text-sm font-bold text-[#004080]">{formatPYG(p.pricePerDay)}</p>
              <p className="text-xs text-slate-500">
                <b className="text-slate-800">{p.totalStock}</b> en total{!p.isUnavailable && <> · {p.availableStock ?? p.totalStock} libres hoy</>}
                {(p.rentedCount ?? 0) > 0 && <span className="text-amber-600"> · {p.rentedCount} afuera</span>}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#e8f0f8] text-[#004080] border border-[#004080]/15 font-medium">{p.category?.name || 'N/A'}</span>
                {p.isUnavailable && <UnavailableBadge />}
                {p.lowStock && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full"><TriangleAlert className="w-3 h-3" /> Stock bajo</span>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-1 shrink-0">
              <button onClick={() => handleEditClick(p)} className="w-11 h-11 inline-flex items-center justify-center text-slate-500 hover:text-[#004080] hover:bg-[#e8f0f8] rounded-xl cursor-pointer" aria-label={`Editar ${p.name}`}><Edit className="w-5 h-5" /></button>
              <button onClick={() => handleDeleteClick(p.id)} className="w-11 h-11 inline-flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl cursor-pointer" aria-label={`Eliminar ${p.name}`}><Trash2 className="w-5 h-5" /></button>
            </div>
          </li>
        ))}
      </ul>
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 text-slate-500 text-sm uppercase"><th className="px-6 py-4">Producto</th><th className="px-6 py-4">Categoría</th><th className="px-6 py-4">Stock</th><th className="px-6 py-4">Precio Unit.</th><th className="px-6 py-4 text-right">Acciones</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoadingData ? <tr><td colSpan={5} className="text-center py-8 text-slate-500">Cargando...</td></tr> : 
             filteredProducts.length === 0 ? <tr><td colSpan={5} className="text-center py-16 text-slate-400 flex flex-col items-center justify-center w-full"><Filter className="w-8 h-8 mb-2 opacity-50"/>No se encontraron productos con estos filtros.</td></tr> : 
             filteredProducts.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                <td className="px-6 py-4"><div className="flex items-center space-x-3"><div className="w-10 h-10 bg-slate-100 rounded-lg overflow-hidden shrink-0 border border-slate-200">{p.imageUrl ? <img src={getImageUrl(p.imageUrl)} alt={p.name} className="w-full h-full object-contain mix-blend-multiply"/> : <ImageIcon className="w-5 h-5 m-auto text-slate-400 mt-2.5"/>}</div><p className="font-semibold text-slate-900">{p.name}</p></div></td>
                <td className="px-6 py-4"><span className="px-2.5 py-0.5 rounded-full text-xs bg-[#e8f0f8] text-[#004080] border border-[#004080]/15 font-medium">{p.category?.name || 'N/A'}</span></td>
                <td className="px-6 py-4">
                  <div className="flex flex-col">
                    <span className="font-bold text-lg text-slate-900">{p.totalStock} <span className="text-xs font-normal text-slate-500">en total</span></span>
                    <span className="text-xs text-slate-500 font-medium">{!p.isUnavailable && <>{p.availableStock ?? p.totalStock} libres hoy</>}{(p.rentedCount ?? 0) > 0 && <span className="text-amber-600"> · {p.rentedCount} afuera</span>}</span>
                    {p.isUnavailable && <UnavailableBadge />}
                    {p.lowStock && (
                      <span title="La demanda de las próximas semanas va a dejar pocas unidades libres" className="inline-flex items-center gap-1 mt-1 text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full w-fit">
                        <TriangleAlert className="w-3 h-3" /> Stock bajo
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-6 py-4 font-medium text-slate-900">{formatPYG(p.pricePerDay)}</td>
                <td className="px-6 py-4 text-right">
                  <div className="flex items-center justify-end space-x-2">
                    <button onClick={() => handleEditClick(p)} className="p-2 text-slate-400 hover:text-[#004080] hover:bg-[#e8f0f8] rounded-lg cursor-pointer transition-colors" title="Editar" aria-label={`Editar ${p.name}`}><Edit className="w-4 h-4" /></button>
                    <button onClick={() => handleDeleteClick(p.id)} className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer transition-colors" title="Eliminar" aria-label={`Eliminar ${p.name}`}><Trash2 className="w-4 h-4" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </>
      )}

      {isModalOpen && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <h3 className="text-xl font-bold text-slate-900">{editingId ? "Editar Producto" : "Agregar Producto"}</h3>
              <button onClick={closeModal} aria-label="Cerrar" className="text-slate-400 hover:text-slate-700 p-1 rounded-full hover:bg-slate-200 cursor-pointer"><X className="w-6 h-6" /></button>
            </div>
            <div className="p-6 overflow-y-auto custom-scrollbar">
              <form id="productForm" onSubmit={handleSaveProduct} className="space-y-4">
                <div><label className="block text-sm font-medium text-slate-700 mb-1">Nombre</label><input type="text" required value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#004080] outline-none text-slate-900" /></div>
                <div className="grid grid-cols-2 gap-4">
                  <div><label className="block text-sm font-medium text-slate-700 mb-1">Precio</label><div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">Gs.</span><input type="number" inputMode="numeric" required value={formData.price} onChange={onWholeNumber((v) => setFormData({...formData, price: v}))} className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#004080] outline-none text-slate-900" /></div></div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Stock Total (inventario físico)</label>
                    <input type="number" inputMode="numeric" required min={0} value={formData.totalStock} onChange={onWholeNumber((v) => setFormData({...formData, totalStock: v}))} className="w-full px-4 py-2 border border-slate-200 rounded-xl font-bold text-[#004080] outline-none" />
                    {editingId && (() => {
                      const editingProduct = products.find((p) => p.id === editingId);
                      return editingProduct ? (
                        <p className="text-xs text-slate-500 mt-1">
                          Lo libre en cada fecha se calcula solo según los alquileres.
                          {(editingProduct.rentedCount ?? 0) > 0 && <span className="text-amber-600"> Hoy hay {editingProduct.rentedCount} afuera.</span>}
                          {" "}El total no puede bajar de lo que tus reservas vigentes necesitan a la vez.
                        </p>
                      ) : null;
                    })()}
                  </div>
                </div>
                <div>
                  <label htmlFor="productStatus" className="block text-sm font-medium text-slate-700 mb-1">Estado</label>
                  <select id="productStatus" value={formData.isUnavailable ? "no" : "si"} onChange={(e) => handleStatusChange(e.target.value === "no")} className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#004080] outline-none bg-white cursor-pointer text-slate-900">
                    <option value="si">Disponible</option>
                    <option value="no">No disponible</option>
                  </select>
                  {formData.isUnavailable && <p className="text-xs text-slate-500 mt-1">Sigue apareciendo en el catálogo con el cartel &quot;No disponible&quot;, pero nadie puede agregarlo al carrito ni reservarlo.</p>}
                  {formData.isUnavailable && shownHolders?.rows === null && <p role="alert" className="text-xs font-medium text-red-600 mt-1">No se pudo comprobar si hay alquileres vigentes con este producto. Revisalo en Alquileres.</p>}
                  {formData.isUnavailable && !!shownHolders?.rows?.length && (
                    <div role="alert" className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <p className="font-bold">Ya está reservado en {shownHolders.rows.length === 1 ? "1 alquiler vigente" : `${shownHolders.rows.length} alquileres vigentes`}, que no se modifican:</p>
                      <ul className="mt-1 list-disc pl-4 max-h-28 overflow-y-auto">
                        {shownHolders.rows.map((h, i) => <li key={`${h.rentalId}-${i}`}>{h.clientName}: {h.quantity} para el {shortDate(dayOf(h.eventDate))}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
                <div><label className="block text-sm font-medium text-slate-700 mb-1">Categoría</label><select required value={formData.categoryId} onChange={(e) => setFormData({...formData, categoryId: e.target.value})} className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#004080] outline-none bg-white cursor-pointer text-slate-900"><option value="" disabled>Seleccionar...</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                <div><label className="block text-sm font-medium text-slate-700 mb-1">Descripción</label><textarea required rows={2} value={formData.description} onChange={(e) => setFormData({...formData, description: e.target.value})} className="w-full px-4 py-2 border border-slate-200 rounded-xl outline-none resize-none text-slate-900" /></div>
                <div><label className="block text-sm font-medium text-slate-700 mb-1">Foto</label><input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleImageChange} className="w-full text-sm text-slate-500 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:bg-[#e8f0f8] file:text-[#004080] hover:file:bg-[#d3e3f2] cursor-pointer" />{imagePreview && <div className="mt-3 relative w-full h-32 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 flex justify-center items-center"><img src={imagePreview} alt="Vista previa" className="max-h-full object-contain mix-blend-multiply" /></div>}</div>
              </form>
            </div>
            <div className="px-6 py-4 border-t border-slate-100 flex justify-end space-x-3 bg-slate-50/50"><button type="button" onClick={closeModal} className="px-5 py-2.5 text-slate-600 font-medium hover:bg-slate-200 rounded-xl cursor-pointer">Cancelar</button><button type="submit" form="productForm" disabled={isSaving} className="px-5 py-2.5 bg-[#004080] text-white font-medium rounded-xl hover:bg-[#00294f] shadow-md disabled:bg-[#004080]/50 cursor-pointer">{isSaving ? "Guardando..." : "Guardar Producto"}</button></div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}