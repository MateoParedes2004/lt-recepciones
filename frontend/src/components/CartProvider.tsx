"use client";

import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { usePathname } from "next/navigation"; 
import { ShoppingCart, X, Plus, Minus, Send, PackageOpen } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import CitySelector from "./CitySelector";
import { getApiUrl, getImageUrl } from "../lib/api";
import { firstTimeThisSession, track } from "../lib/track";
import { MAX_COLOR_LENGTH, acceptsColor, describeWithColor } from "../lib/manteles";
import { orderPhone } from "../lib/site";
import { reportClientError } from "../lib/error-reporting";
import type { CartItem, Product } from "../types";

// 👇 Importamos la fuente corporativa
import { Playfair_Display } from 'next/font/google';

const playfair = Playfair_Display({
    subsets: ['latin'],
    weight: ['400', '500', '600', '700'],
    display: 'swap',
});

interface CartContextType {
  cart: CartItem[];
  addToCart: (product: Product, quantity?: number) => void;
  removeFromCart: (productId: number) => void;
  updateQuantity: (productId: number, quantity: number) => void;
}

const CartContext = createContext<CartContextType | null>(null);

export const useCart = () => useContext(CartContext) as CartContextType;

export default function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<CartItem[]>([]);
  // El carrito guarda la página en la que se abrió: si cambia la ruta deja de
  // coincidir y se cierra solo (antes esto era un efecto que llamaba a setState).
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  
  const [selectedCityName, setSelectedCityName] = useState<string>("No seleccionada");
  const [selectedCityId, setSelectedCityId] = useState<number | null>(null);
  const [shippingCost, setShippingCost] = useState<number>(0);
  const [shippingIsFree, setShippingIsFree] = useState(false);
  const [cityError, setCityError] = useState(false);
  // WhatsApp del cliente: el sitio no puede saber desde qué número escribe, así
  // que se lo pide para poder contactarlo aunque se pierda la conversación.
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState(false);

  // Fechas opcionales que elige el cliente. Con ellas se consulta cuánto hay
  // libre en ESE período (el stock se reserva por fecha: que hoy haya sillas
  // afuera no significa que falten el mes que viene).
  const [eventDate, setEventDate] = useState("");
  const [returnDate, setReturnDate] = useState("");
  const [availability, setAvailability] = useState<{ key: string; map: Record<number, number> } | null>(null);
  const [availabilityError, setAvailabilityError] = useState(false);
  
  const pathname = usePathname() || "";
  const isOpen = openedAt === pathname;
  const setIsOpen = (open: boolean) => setOpenedAt(open ? pathname : null);

  // 📞 TU NÚMERO DE WHATSAPP
  const WHATSAPP_NUMBER = "595985867749";

  useEffect(() => {
    // localStorage solo existe en el navegador: el carrito guardado se lee
    // recién después de montar (leerlo antes desincroniza el HTML del servidor).
    // queueMicrotask: la regla más nueva de eslint-plugin-react-hooks ya no
    // deja actualizar estado de forma directa/síncrona dentro de un efecto
    // (antes de esta versión de Next no lo marcaba); sigue corriendo antes
    // del primer pintado, no hay ningún retraso real para quien mira la página.
    queueMicrotask(() => {
      setIsMounted(true);
      const savedCart = localStorage.getItem("lt_cart");
      if (savedCart) {
        try {
          const parsed = JSON.parse(savedCart);
          if (Array.isArray(parsed)) setCart(parsed);
        } catch {
          // localStorage corrupto (edición manual, versión vieja incompatible, etc.):
          // descartamos el carrito guardado en vez de romper toda la app.
          localStorage.removeItem("lt_cart");
        }
      }
    });
  }, []);

  useEffect(() => {
    if (isMounted) localStorage.setItem("lt_cart", JSON.stringify(cart));
  }, [cart, isMounted]);

  // El carrito guardado en el navegador conserva una "foto" de cada producto
  // (precio, stock) de cuando se agregó. Si el admin cambió el precio, dio de
  // baja el producto o se agotó, el visitante seguiría viendo — y enviando por
  // WhatsApp — datos viejos. Una vez por carga de página, con el primer carrito
  // no vacío, lo sincronizamos con el catálogo actual. Y de nuevo cada vez que
  // se abre la cotización: la página pudo quedar abierta desde antes del cambio.
  const reconciledRef = useRef(false);
  // Rubro de cada producto (del catálogo actual): los productos que llegan desde
  // las páginas del catálogo no traen su rubro, y hace falta para saber cuáles
  // son manteles (llevan color).
  const [categoryNames, setCategoryNames] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    if (!isMounted || cart.length === 0 || (reconciledRef.current && !isOpen)) return;
    reconciledRef.current = true;

    (async () => {
      try {
        const res = await fetch(`${getApiUrl()}/products`);
        if (!res.ok) return;
        const fresh: unknown = await res.json();
        if (!Array.isArray(fresh)) return;

        const byId = new Map<number, Product>((fresh as Product[]).map((p) => [p.id, p]));
        setCategoryNames(new Map((fresh as Product[]).flatMap((p) => (p.category?.name ? [[p.id, p.category.name] as const] : []))));
        setCart((prev) => {
          const next = prev.flatMap((item) => {
            const current = byId.get(item.product.id);
            // Ya no está en el catálogo (dado de baja/borrado) o se agotó. Uno marcado
            // "No disponible" se queda, avisado en rojo: el cliente tiene que enterarse.
            if (!current || current.totalStock <= 0) return [];
            // ...item: se conserva el color que ya había elegido.
            return [{ ...item, product: current, quantity: Math.min(item.quantity, current.totalStock) }];
          });
          // Sin cambios reales, devolvemos el mismo estado para no re-renderizar.
          return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
        });
      } catch {
        // Sin conexión con el catálogo: se conserva el carrito tal cual estaba.
      }
    })();
  }, [isMounted, cart.length, isOpen]);

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const datesValid = !!eventDate && !!returnDate && eventDate >= todayStr && returnDate >= eventDate;
  const datesKey = `${eventDate}|${returnDate}`;

  useEffect(() => {
    if (!datesValid) return;
    // Si el cliente cambia las fechas rápido, se cancela la consulta anterior.
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch(`${getApiUrl()}/availability?from=${eventDate}&to=${returnDate}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: { products: { id: number; available: number }[] } = await res.json();
        if (controller.signal.aborted) return;
        setAvailability({ key: datesKey, map: Object.fromEntries(data.products.map((p) => [p.id, p.available])) });
        setAvailabilityError(false);
        // Para el panel: qué fechas de evento consulta la gente (demanda futura).
        if (firstTimeThisSession(`avail_${eventDate}`)) track("availability_check", eventDate);
      } catch {
        if (!controller.signal.aborted) setAvailabilityError(true);
      }
    })();
    return () => controller.abort();
  }, [datesValid, eventDate, returnDate, datesKey]);

  // Solo vale la respuesta que corresponde a las fechas actuales.
  const activeAvailability = datesValid && availability?.key === datesKey ? availability.map : null;
  const limitFor = (product: Product): number => (activeAvailability ? activeAvailability[product.id] ?? 0 : product.totalStock ?? Infinity);
  const hasUnavailable = cart.some((item) => item.product.isUnavailable);
  const hasConflicts = hasUnavailable || (activeAvailability !== null && cart.some((item) => item.quantity > limitFor(item.product)));
  const formatDate = (iso: string) => iso.split('-').reverse().join('/');

  const handleEventDateChange = (value: string) => {
    setEventDate(value);
    // Comodidad: si todavía no hay devolución (o quedó antes), se propone el mismo día.
    if (value && (!returnDate || returnDate < value)) setReturnDate(value);
  };

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  const addToCart = (product: Product, quantity: number = 1) => {
    if (product.isUnavailable) return; // el botón ya está deshabilitado; por las dudas
    track("add_to_cart", product.id);
    setCart((prev) => {
      const exists = prev.find((item) => item.product.id === product.id);
      // El techo siempre es el stock disponible, restando lo que ya haya en
      // el carrito — si no, agregar el mismo producto en dos tandas (o desde
      // dos pestañas) podía superar el stock real aunque cada tanda por sí
      // sola pareciera válida.
      const maxQty = product.totalStock ?? Infinity;
      if (exists) {
        return prev.map((item) =>
          item.product.id === product.id ? { ...item, quantity: Math.min(item.quantity + quantity, maxQty) } : item
        );
      }
      return [...prev, { product, quantity: Math.min(quantity, maxQty) }];
    });
  };

  const removeFromCart = (productId: number) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const updateQuantity = (productId: number, quantity: number) => {
    if (quantity < 1) return;
    setCart((prev) => prev.map((item) => {
      if (item.product.id !== productId) return item;
      const maxQty = item.product.totalStock ?? Infinity;
      return { ...item, quantity: Math.min(quantity, maxQty) };
    }));
  };

  // Color de un mantel o de servilletas (texto libre, opcional).
  const updateColor = (productId: number, color: string) => {
    setCart((prev) => prev.map((item) => (item.product.id === productId ? { ...item, color: color.slice(0, MAX_COLOR_LENGTH) } : item)));
  };
  // El color que vale para el pedido: solo en manteles y servilletas, sin espacios de más.
  const takesColor = (product: Product) =>
    acceptsColor(product.category?.name ?? categoryNames.get(product.id), product.name);
  const colorOf = (item: CartItem): string | null =>
    takesColor(item.product) ? item.color?.replace(/\s+/g, " ").trim() || null : null;

  const subTotalAmount = cart.reduce((acc, item) => acc + item.product.pricePerDay * item.quantity, 0);
  const totalAmount = subTotalAmount + shippingCost; 
  const formatPYG = (amount: number) => `Gs. ${amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;

  const handleCitySelect = (cityId: number | null, cityName: string, cityPrice: number, freeShipping: boolean) => {
    setSelectedCityName(cityName);
    setSelectedCityId(cityId);
    setShippingCost(cityPrice);
    setShippingIsFree(freeShipping);
    setCityError(false);
  };
  // Con precio 0 el envío puede ser gratis (cerca del local) o a coordinar.
  const shippingLabel = shippingCost > 0 ? formatPYG(shippingCost) : shippingIsFree ? 'Gratis' : 'A coordinar';

  const sendToWhatsApp = () => {
    if (hasConflicts) return; // el botón ya está deshabilitado; por las dudas
    const cityMissing = shippingCost === 0 && selectedCityName === "No seleccionada";
    const clientPhone = orderPhone(phone);
    setCityError(cityMissing);
    setPhoneError(clientPhone === null);
    if (cityMissing || clientPhone === null) return;

    let message = `¡Hola *LT Recepciones*! ✨\nMe gustaría solicitar un presupuesto para el siguiente equipamiento:\n\n*🛒 DETALLE DEL PEDIDO:*\n┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈\n`;
    
    cart.forEach((item) => {
      const subtotal = item.product.pricePerDay * item.quantity;
      message += `▪ *${item.quantity}x ${describeWithColor(item.product.name, colorOf(item))}*\n  ${formatPYG(item.product.pricePerDay)} c/u ➔ _Subtotal: ${formatPYG(subtotal)}_\n`;
    });
    
    message += `┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈\n`;
    message += `📦 *Subtotal:* ${formatPYG(subTotalAmount)}\n`;
    message += `🚚 *Envío (${selectedCityName}):* ${shippingLabel}\n`;
    message += `*💰 TOTAL ESTIMADO: ${formatPYG(totalAmount)}*\n\n`;
    
    const dateLine = datesValid
      ? `📅 *Fecha del evento:* ${formatDate(eventDate)}\n🔁 *Devolución:* ${formatDate(returnDate)}`
      : `📅 *Fecha del evento:* [ Indicar fecha ]`;
    message += `${dateLine}\n📍 *Lugar/Zona:* ${selectedCityName}\n\n¡Quedo a la espera de su respuesta para coordinar! 🥂`;

    const encodedMessage = encodeURIComponent(message);

    // Señal de intención de compra para las estadísticas del panel: el
    // checkout público no crea un Rental (eso lo carga el admin a mano tras
    // la conversación de WhatsApp), así que esto es lo único que conecta
    // "visitó el sitio" con "llegó a intentar comprar". No debe demorar ni
    // bloquear la apertura de WhatsApp: no se espera, y si falla se avisa a Sentry.
    const order = {
      totalAmount: totalAmount,
      itemCount: cart.reduce((acc, item) => acc + item.quantity, 0),
      cityName: selectedCityName,
      ...(selectedCityId !== null ? { cityId: selectedCityId } : {}),
      // Qué productos pidió: así el panel sabe cuáles son los más pedidos.
      items: cart.map((item) => {
        const color = colorOf(item);
        return { productId: item.product.id, quantity: item.quantity, ...(color ? { color } : {}) };
      }),
      ...(datesValid ? { eventDate, returnDate } : {}),
    };
    const send = (body: object) =>
      fetch(`${getApiUrl()}/analytics/checkout-intent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        keepalive: true,
      });
    const registerOrder = async () => {
      let res = await send({ ...order, clientPhone });
      if (res.status === 400) {
        // El sitio se publica unos minutos antes que el servidor, y el servidor
        // anterior rechaza el teléfono: mejor un pedido sin teléfono que perderlo.
        reportClientError(new Error("El servidor rechazó el pedido con teléfono: se reintenta sin él"), "carrito");
        res = await send(order);
      }
      if (!res.ok) throw new Error(`El pedido no quedó guardado en el panel (HTTP ${res.status})`);
    };
    registerOrder().catch((error) => reportClientError(error, "carrito"));

    window.open(`https://api.whatsapp.com/send?phone=${WHATSAPP_NUMBER}&text=${encodedMessage}`, "_blank");
  };

  const showWhatsApp = !pathname.startsWith("/admin") && !pathname.startsWith("/iniciar-sesion") && !pathname.startsWith("/ingresar");
  const showCartButton = pathname.startsWith("/catalogos");

  return (
    <CartContext.Provider value={{ cart, addToCart, removeFromCart, updateQuantity }}>
      {children}

      {isMounted && (
        <>
          <div className="fixed bottom-6 right-6 flex flex-col gap-4 items-center z-40">
            {showWhatsApp && (
              <a
                href={`https://api.whatsapp.com/send?phone=${WHATSAPP_NUMBER}&text=${encodeURIComponent("¡Hola LT Recepciones! ✨ Me gustaría hacerles una consulta sobre sus servicios.")}`}
                target="_blank"
                rel="noopener noreferrer"
                data-wa="flotante"
                aria-label="Escribinos por WhatsApp"
                className="bg-[#25D366] text-white p-3.5 rounded-full shadow-2xl hover:bg-[#20b858] transition-transform hover:scale-110 group cursor-pointer flex items-center justify-center"
                title="Chatea directamente con nosotros"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 16 16" className="w-9 h-9 drop-shadow-sm">
                  <path d="M13.601 2.326A7.854 7.854 0 0 0 7.994 0C3.627 0 .068 3.558.064 7.926c0 1.399.366 2.76 1.057 3.965L0 16l4.204-1.102a7.933 7.933 0 0 0 3.79.965h.004c4.368 0 7.926-3.558 7.93-7.93A7.898 7.898 0 0 0 13.6 2.326zM7.994 14.521a6.573 6.573 0 0 1-3.356-.92l-.24-.144-2.494.654.666-2.433-.156-.251a6.56 6.56 0 0 1-1.007-3.505c0-3.626 2.957-6.584 6.591-6.584a6.56 6.56 0 0 1 4.66 1.931 6.557 6.557 0 0 1 1.928 4.66c-.004 3.639-2.961 6.592-6.592 6.592zm3.615-4.934c-.197-.099-1.17-.578-1.353-.646-.182-.065-.315-.099-.445.099-.133.197-.513.646-.627.775-.114.133-.232.148-.43.05-.197-.1-.836-.308-1.592-.985-.59-.525-.985-1.175-1.103-1.372-.114-.198-.011-.304.088-.403.087-.088.197-.232.296-.346.1-.114.133-.198.198-.33.065-.134.034-.248-.015-.347-.05-.099-.445-1.076-.612-1.47-.16-.389-.323-.335-.445-.34-.114-.007-.247-.007-.38-.007a.729.729 0 0 0-.529.247c-.182.198-.691.677-.691 1.654 0 .977.71 1.916.81 2.049.098.133 1.394 2.132 3.383 2.992.47.205.84.326 1.129.418.475.152.904.129 1.246.08.38-.058 1.171-.48 1.338-.943.164-.464.164-.86.114-.943-.049-.084-.182-.133-.38-.232z"/>
                </svg>
              </a>
            )}

            {showCartButton && (
              <button
                onClick={() => setIsOpen(true)}
                className="bg-blue-900 text-white p-4 rounded-full shadow-2xl hover:bg-blue-800 transition-transform hover:scale-110 group cursor-pointer"
                title="Ver mi cotización"
                aria-label={`Ver mi cotización (${cart.reduce((acc, item) => acc + item.quantity, 0)} unidades)`}
              >
                <div className="relative">
                  <ShoppingCart className="w-6 h-6" />
                  <AnimatePresence>
                    {cart.length > 0 && (
                      <motion.span 
                        initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}
                        className="absolute -top-2 -right-2 bg-red-500 text-white font-sans text-xs font-bold w-5 h-5 flex items-center justify-center rounded-full border-2 border-white"
                      >
                        {cart.reduce((acc, item) => acc + item.quantity, 0)}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </div>
              </button>
            )}
          </div>

          {showCartButton && (
            <div className={`fixed inset-y-0 right-0 w-full md:w-105 bg-white dark:bg-slate-900 shadow-2xl z-50 transform transition-transform duration-300 ease-in-out flex flex-col ${isOpen ? "translate-x-0" : "translate-x-full"}`}>
              <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-950">
                <h3 className={`text-2xl font-bold tracking-wide text-slate-900 dark:text-slate-100 flex items-center ${playfair.className}`}>
                  <ShoppingCart className="w-6 h-6 mr-3 text-blue-900 dark:text-[#3b9dff]" /> Cotización
                </h3>
                <button onClick={() => setIsOpen(false)} aria-label="Cerrar cotización" className="p-2 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 bg-white dark:bg-slate-800 rounded-full shadow-sm cursor-pointer"><X className="w-5 h-5" /></button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 bg-white dark:bg-slate-900">
                {cart.length === 0 ? (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 space-y-4">
                    <PackageOpen className="w-16 h-16 opacity-20" />
                    <p className="font-medium">Tu lista está vacía</p>
                  </motion.div>
                ) : (
                  <div className="flex flex-col">
                    <AnimatePresence initial={false}>
                      {cart.map((item) => (
                        <motion.div 
                          key={item.product.id} layout initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                          animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
                          exit={{ opacity: 0, height: 0, marginBottom: 0, paddingBottom: 0, borderBottomWidth: 0, overflow: "hidden" }}
                          transition={{ duration: 0.3, ease: "easeInOut" }}
                          className="flex gap-4 border-b border-slate-50 dark:border-slate-800 pb-4"
                        >
                          <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-hidden shrink-0">
                            {item.product.imageUrl ? (
                              <img src={getImageUrl(item.product.imageUrl)} alt={item.product.name} className="w-full h-full object-cover" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-300 dark:text-slate-600"><ShoppingCart className="w-6 h-6"/></div>
                            )}
                          </div>
                          <div className="flex-1">
                            <h4 className={`font-bold text-slate-900 dark:text-slate-100 text-sm leading-tight mb-1 ${playfair.className}`}>{item.product.name}</h4>
                            {/* 👇 Asegurado font-sans para el precio del producto */}
                            <p className="text-[#004080] dark:text-[#3b9dff] font-sans font-bold text-sm mb-2">{formatPYG(item.product.pricePerDay)}</p>
                            <div className="flex items-center space-x-3">
                              <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-lg">
                                <button onClick={() => updateQuantity(item.product.id, item.quantity - 1)} aria-label={`Una unidad menos de ${item.product.name}`} className="px-2 py-1 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"><Minus className="w-3 h-3" /></button>
                                {/* 👇 Asegurado font-sans para la cantidad */}
                                <span className="px-2 font-sans text-sm font-bold text-slate-700 dark:text-slate-300 w-8 text-center">{item.quantity}</span>
                                <button onClick={() => updateQuantity(item.product.id, item.quantity + 1)} disabled={item.product.isUnavailable || item.quantity >= limitFor(item.product)} aria-label={`Una unidad más de ${item.product.name}`} className="px-2 py-1 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"><Plus className="w-3 h-3" /></button>
                              </div>
                              <button onClick={() => removeFromCart(item.product.id)} aria-label={`Quitar ${item.product.name} de la cotización`} className="text-xs text-red-500 hover:text-red-700 font-medium underline cursor-pointer">Quitar</button>
                            </div>
                            {takesColor(item.product) && (
                              <label className="mt-3 flex flex-col gap-1 text-xs font-sans text-slate-500 dark:text-slate-400">
                                Color (opcional)
                                <input
                                  type="text"
                                  value={item.color ?? ""}
                                  maxLength={MAX_COLOR_LENGTH}
                                  onChange={(e) => updateColor(item.product.id, e.target.value)}
                                  placeholder="Ej. Blanco, Negro, Champagne"
                                  className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-base md:text-sm text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-900 focus:outline-none"
                                />
                              </label>
                            )}
                            {item.product.isUnavailable ? (
                              <p role="alert" className="text-xs font-sans font-medium text-red-600 mt-2">
                                No disponible por el momento. Quitalo para poder enviar el pedido.
                              </p>
                            ) : activeAvailability && item.quantity > limitFor(item.product) && (
                              <p role="alert" className="text-xs font-sans font-medium text-red-600 mt-2">
                                {limitFor(item.product) === 0
                                  ? "No hay unidades disponibles en esas fechas."
                                  : `En esas fechas solo hay ${limitFor(item.product)} disponibles.`}
                              </p>
                            )}
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </div>

              {cart.length > 0 && (
                <div className="border-t border-slate-200 dark:border-slate-800 p-6 bg-slate-50 dark:bg-slate-950 flex flex-col gap-4 max-h-[70vh] overflow-y-auto">

                  <div className="flex flex-col gap-2">
                    <p className={`${playfair.className} text-sm font-medium text-slate-800 dark:text-slate-200`}>¿Para qué fechas lo necesitás? <span className="font-sans font-normal text-slate-400 dark:text-slate-500">(opcional)</span></p>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1 text-xs font-sans text-slate-500 dark:text-slate-400">
                        Fecha del evento
                        <input type="date" min={todayStr} value={eventDate} onChange={(e) => handleEventDateChange(e.target.value)} className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-sm text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-900 focus:outline-none" />
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-sans text-slate-500 dark:text-slate-400">
                        Fecha de devolución
                        <input type="date" min={eventDate || todayStr} value={returnDate} onChange={(e) => setReturnDate(e.target.value)} className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-sm text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-900 focus:outline-none" />
                      </label>
                    </div>
                    <p aria-live="polite" className={`text-xs font-sans ${hasConflicts ? "text-red-600 font-medium" : datesValid && activeAvailability ? "text-emerald-600 font-medium" : "text-slate-400 dark:text-slate-500"}`}>
                      {hasUnavailable ? "Quitá los productos no disponibles para poder enviar el pedido." : <>
                      {!eventDate && !returnDate && "Con las fechas te mostramos al instante qué hay disponible."}
                      {(eventDate || returnDate) && !datesValid && (eventDate && eventDate < todayStr ? "Elegí una fecha desde hoy." : "Completá las dos fechas para comprobar la disponibilidad.")}
                      {datesValid && availabilityError && !activeAvailability && "No pudimos comprobar la disponibilidad ahora; la confirmamos por WhatsApp."}
                      {datesValid && !availabilityError && !activeAvailability && "Comprobando disponibilidad…"}
                      {datesValid && activeAvailability && (hasConflicts ? "Ajustá las cantidades marcadas en rojo o cambiá las fechas para poder enviar el pedido." : "Todo está disponible para esas fechas.")}
                      </>}
                    </p>
                  </div>

                  <CitySelector onCitySelect={handleCitySelect} />
                  {cityError && (
                    <p role="alert" className="text-sm font-medium text-red-600 -mt-2">
                      Elegí la ciudad de entrega para poder enviar tu pedido.
                    </p>
                  )}

                  <div className="flex flex-col gap-2">
                    <label htmlFor="cart-phone" className={`${playfair.className} text-sm font-medium text-slate-800 dark:text-slate-200`}>Tu número de WhatsApp</label>
                    <input
                      id="cart-phone"
                      type="tel"
                      autoComplete="tel"
                      maxLength={25}
                      value={phone}
                      onChange={(e) => { setPhone(e.target.value); setPhoneError(false); }}
                      placeholder="Ej. 0981 123 456"
                      aria-invalid={phoneError}
                      aria-describedby="cart-phone-help"
                      className={`w-full px-4 py-3 border rounded-xl bg-white dark:bg-slate-900 font-sans text-base md:text-sm text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-900 focus:outline-none ${phoneError ? "border-red-500" : "border-slate-200 dark:border-slate-700"}`}
                    />
                    <p id="cart-phone-help" role={phoneError ? "alert" : undefined} className={`text-xs font-sans ${phoneError ? "font-medium text-red-600" : "text-slate-500 dark:text-slate-400"}`}>
                      {phoneError
                        ? "Escribí tu número completo, por ejemplo 0981 123 456. Si es de otro país, empezá con + y el código."
                        : "Lo usamos solo para responderte por este pedido."}
                    </p>
                  </div>

                  <div className="flex flex-col gap-2 text-sm text-slate-600 dark:text-slate-400 mt-2 border-t border-slate-200 dark:border-slate-800 pt-4">
                    <div className="flex justify-between items-center">
                      <span className={`${playfair.className} font-medium`}>Subtotal</span>
                      {/* 👇 Asegurado font-sans para los números */}
                      <span className="font-sans font-bold text-slate-900 dark:text-slate-100">{formatPYG(subTotalAmount)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className={`${playfair.className} font-medium`}>Envío ({selectedCityName})</span>
                      {/* 👇 Asegurado font-sans para los números */}
                      <span className="font-sans font-bold text-slate-900 dark:text-slate-100">
                        {selectedCityName !== "No seleccionada" ? shippingLabel : '-'}
                      </span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center mb-2 mt-2">
                    <span className={`text-slate-800 dark:text-slate-200 font-bold text-lg ${playfair.className}`}>Total Estimado</span>
                    <motion.span 
                      key={totalAmount}
                      initial={{ scale: 1.1, color: "#004080" }}
                      animate={{ scale: 1, color: "#0f172a" }}
                      className="font-sans text-2xl font-bold text-slate-900 dark:text-slate-100"
                    >
                      {formatPYG(totalAmount)}
                    </motion.span>
                  </div>

                  <button 
                    onClick={sendToWhatsApp} 
                    disabled={cart.length === 0 || hasConflicts} 
                    className={`w-full py-3.5 text-white font-bold tracking-wide rounded-xl transition-colors flex items-center justify-center shadow-lg disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer ${playfair.className}`}
                    style={{ backgroundColor: cart.length === 0 || hasConflicts ? undefined : '#004080' }}
                    onMouseOver={(e) => {
                      if (cart.length > 0 && !hasConflicts) e.currentTarget.style.backgroundColor = '#002b5e'; 
                    }}
                    onMouseOut={(e) => {
                      if (cart.length > 0 && !hasConflicts) e.currentTarget.style.backgroundColor = '#004080';
                    }}
                  >
                    <Send className="w-5 h-5 mr-2" /> Enviar Pedido por WhatsApp
                  </button>
                </div>
              )}
            </div>
          )}

          {isOpen && showCartButton && <div onClick={() => setIsOpen(false)} className="fixed inset-0 bg-slate-900/20 backdrop-blur-sm z-40 transition-opacity"></div>}
        </>
      )}
    </CartContext.Provider>
  );
}