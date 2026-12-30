// Tipos compartidos del dominio, espejo de los modelos de Prisma (backend/prisma/schema.prisma).

export interface Category {
  id: number;
  name: string;
  description?: string | null;
  /** Posición en el catálogo: menor número primero. */
  sortOrder?: number;
  products?: Product[];
}

export interface Product {
  id: number;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  /** Inventario FÍSICO: cuántas unidades tiene el negocio en total. */
  totalStock: number;
  /** Unidades libres HOY (se calcula en el servidor desde los alquileres activos). Solo lo trae el listado del panel. */
  availableStock?: number;
  /** Unidades ocupadas HOY (total - libres hoy). */
  rentedCount?: number;
  /** Si la demanda de las próximas semanas va a dejar pocas unidades libres (ver AvailabilityService.withAvailability). */
  lowStock?: boolean;
  pricePerDay: number;
  categoryId: number;
  category?: Category;
  isArchived?: boolean;
  /** "No disponible" (ej. en reparación): se ve en el catálogo, pero no se puede pedir ni reservar. */
  isUnavailable?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface City {
  id: number;
  name: string;
  price: number;
  isActive: boolean;
  /** Km por ruta desde el local (null = sin cargar). */
  distanceKm?: number | null;
  /** true: el precio lo calcula la fórmula de envío; false: puesto a mano. */
  priceFromFormula?: boolean;
  /** price = 0 por estar dentro del radio de envío gratis (si no, 0 = a coordinar). */
  freeShipping?: boolean;
}

/** Fórmula del costo de envío por km (GET/PUT /shipping/settings). */
export interface ShippingSettings {
  pricePerKm: number;
  freeUnderKm: number;
  longDistanceFromKm: number;
  longDistancePricePerKm: number;
  /** null = sin límite. */
  maxKm: number | null;
  roundTo: number;
}

/** POST /routing/locate: ubicación pegada (link o coordenadas) → punto exacto + km por calle desde el depósito. */
export interface LocateResult {
  point: { lat: number; lng: number };
  origin: { lat: number; lng: number; label: string };
  distanceKm: number;
  durationMinutes: number | null;
  /** 'route' = km por calle; 'estimate' = aproximados (línea recta × 1,3). */
  method: "route" | "estimate";
  /** Servicio que calculó la ruta (se muestra su crédito, lo pide la licencia). */
  provider: string | null;
  warning: string | null;
}

export interface RentalItem {
  id: number;
  quantity: number;
  unitPrice?: number | null;
  /** Color elegido por el cliente (solo manteles y servilletas; null = sin elegir). */
  color?: string | null;
  /** Unidades de este renglón que se traen de OTRA empresa (no ocupan nuestro stock). 0/ausente = todas nuestras. */
  externalQuantity?: number;
  externalSupplier?: string | null;
  externalPhone?: string | null;
  /** Lo pagado EN TOTAL por esas unidades, en Gs. (null = todavía sin cargar). */
  externalCost?: number | null;
  externalNote?: string | null;
  rentalId: number;
  productId: number;
  product?: Product;
}

// PRESUPUESTO = cotización sin confirmar (no ocupa stock ni suma ingresos).
// ACTIVO = vigente (reservado, en uso o atrasado según las fechas). Solo los ACTIVO ocupan unidades.
export type RentalStatus = "PRESUPUESTO" | "ACTIVO" | "DEVUELTO" | "CANCELADO";
export type RentalPhase = "PRESUPUESTO" | "RESERVADO" | "EN_USO" | "ATRASADO" | "DEVUELTO" | "CANCELADO";

/** Lo mínimo de una factura que viaja con cada alquiler (para mostrar su número o el botón "Realizar factura"). */
export interface RentalInvoiceSummary {
  id: number;
  establishment: string;
  expeditionPoint: string;
  number: number;
  status: InvoiceStatus;
  environment: InvoiceEnvironment;
}

export type PaymentMethod = "EFECTIVO" | "TRANSFERENCIA";

/** Un pago del cliente por un alquiler. */
export interface Payment {
  id: number;
  rentalId: number;
  /** Gs. enteros. */
  amount: number;
  /** null = seña cargada antes del registro de pagos (no se sabe cómo se pagó). */
  method: PaymentMethod | null;
  /** Día del pago: fecha de calendario pura (medianoche UTC). */
  paidAt: string;
  note?: string | null;
  createdAt: string;
  createdBy?: { name: string } | null;
}

/** Algo que volvió roto o faltante en la devolución. Las unidades nuestras bajaron del stock; charge se sumó al total. */
export interface RentalDamage {
  id: number;
  productId: number;
  quantity: number;
  /** Unidades de otra empresa (no son nuestro stock). */
  external: boolean;
  /** Lo que se le cobra al cliente, en Gs. (0 = no se cobra). */
  charge: number;
  note?: string | null;
  createdAt: string;
  product?: { name: string } | null;
  createdBy?: { name: string } | null;
}

export interface Rental {
  id: number;
  /** Alquiler Nº (1, 2, 3…): se asigna al confirmarlo y no cambia. null = todavía es presupuesto. */
  rentalNumber?: number | null;
  /** Presupuesto Nº (serie aparte): se asigna al cargarlo como presupuesto. null = se cargó directo como alquiler. */
  quoteNumber?: number | null;
  clientName: string;
  clientPhone?: string | null;
  eventDate: string;
  returnDate: string;
  status: RentalStatus;
  /** Etapa calculada por fecha en el servidor (no se guarda). */
  phase?: RentalPhase;
  /** Días de atraso: solo > 0 cuando phase es ATRASADO. */
  daysOverdue?: number;
  returnedAt?: string | null;
  cancelledAt?: string | null;
  /** Productos + envío. El envío queda congelado al precio de la ciudad en el momento de elegirla. */
  totalPrice: number;
  shippingPrice?: number;
  /**
   * OBSOLETO: la seña vieja (un solo número). Desde el registro de pagos se usa
   * `payments`; solo se lee si el servidor todavía no manda pagos (el panel
   * nuevo publicado antes que el backend, durante el deploy).
   */
  depositAmount?: number | null;
  /** Pagos del cliente (seña, saldo…), del más viejo al más nuevo. */
  payments?: Payment[];
  /** Lo que pagó el cliente en total (suma de `payments`). Nunca supera totalPrice. */
  paidAmount?: number;
  createdAt: string;
  updatedAt: string;
  cityId?: number | null;
  city?: City | null;
  /** Lugar exacto de entrega (null = no cargado). Coordenadas como en Google Maps. */
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  /** Referencia escrita para el que entrega. */
  deliveryAddress?: string | null;
  /** El link de la ubicación tal cual se pegó (Google Maps, WhatsApp…). */
  deliveryUrl?: string | null;
  /** Km por calle desde el depósito, calculados al cargar la ubicación. */
  deliveryKm?: number | null;
  /** Horario en que el cliente espera la entrega y el retiro ("HH:MM", hora de Paraguay). */
  deliveryWindowFrom?: string | null;
  deliveryWindowTo?: string | null;
  pickupWindowFrom?: string | null;
  pickupWindowTo?: string | null;
  /** Notas internas del pedido (lo que pidió el cliente: horarios, a quién llamar…). No salen en el PDF. */
  notes?: string | null;
  items: RentalItem[];
  /** Quién lo cargó en el panel (null en los cargados antes de que existiera el dato). */
  createdBy?: { name: string } | null;
  /** Facturas emitidas por este alquiler, la más nueva primero. */
  invoices?: RentalInvoiceSummary[];
  /** Lo roto o faltante en la devolución (el cobro ya está en totalPrice). */
  damages?: RentalDamage[];
  /** Cuándo aceptó el cliente el presupuesto desde el link (null = no lo aceptó). */
  quoteAcceptedAt?: string | null;
  /** true: después de que lo aceptó cambió algo de lo que vio (productos, precios, fechas…): tiene que aceptarlo de nuevo. */
  quoteChangedSinceAccepted?: boolean;
}
/** Lo que ve el cliente al abrir el link de su presupuesto (GET /quotes/:clave). */
export interface PublicQuote {
  number: number | null;
  /** ACTIVO = el dueño ya lo confirmó. */
  status: "PRESUPUESTO" | "ACTIVO";
  clientName: string;
  eventDate: string;
  returnDate: string;
  city: { name: string } | null;
  shippingPrice: number;
  items: { productId: number; quantity: number; unitPrice: number; color: string | null; product: { name: string } }[];
  acceptedAt: string | null;
  changedSinceAccepted: boolean;
  /** Huella de lo que se muestra: viaja al aceptar, para no aceptar a ciegas algo que cambió. */
  version: string;
}

// ==========================================
// FACTURACIÓN ELECTRÓNICA
// ==========================================

export type InvoiceStatus = "PENDIENTE" | "APROBADA" | "RECHAZADA" | "ANULADA";
/** PRUEBA = sin validez fiscal (todavía sin conexión con la DNIT). */
export type InvoiceEnvironment = "PRUEBA" | "PRODUCCION";
export type CustomerType = "RUC" | "CI" | "SIN_NOMBRE";
export type IvaRate = 10 | 5 | 0;

/** Datos del emisor que salen impresos en la factura (GET/PUT /invoices/settings). */
export interface InvoiceSettings {
  businessName: string;
  tradeName: string;
  slogan: string;
  ruc: string;
  /** Actividades económicas, una por línea. */
  activities: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  establishment: string;
  expeditionPoint: string;
  /** Timbrado electrónico (vacío = todavía sin habilitar). */
  timbrado: string;
  timbradoStart: string | null;
}

export interface InvoiceSettingsView {
  settings: InvoiceSettings;
  provider: { isTest: boolean; label: string };
}

/** Copia de los datos del emisor guardada en cada factura al emitirla. */
export type InvoiceIssuer = Omit<InvoiceSettings, "establishment" | "expeditionPoint" | "timbrado">;

export interface InvoiceItem {
  id: number;
  description: string;
  quantity: number;
  unitPrice: number;
  ivaRate: IvaRate;
  total: number;
  productId?: number | null;
}

export interface Invoice {
  id: number;
  environment: InvoiceEnvironment;
  timbrado: string;
  establishment: string;
  expeditionPoint: string;
  number: number;
  issuedAt: string;
  condition: "CONTADO" | "CREDITO";
  customerType: CustomerType;
  customerDocument: string | null;
  customerName: string;
  customerAddress: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  total: number;
  taxed10: number;
  taxed5: number;
  exempt: number;
  iva10: number;
  iva5: number;
  status: InvoiceStatus;
  cdc: string | null;
  qrUrl: string | null;
  statusMessage: string | null;
  approvedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  issuer: InvoiceIssuer;
  rentalId: number | null;
  createdBy?: { name: string } | null;
  items: InvoiceItem[];
}

/** Una de las demás fotos de un evento de la galería: solo se ve al abrirlo. */
export interface GalleryPhoto {
  id: number;
  imageUrl: string;
}

/** Un evento de la galería. `imageUrl` es su portada, la única que se ve en la grilla. */
export interface GalleryImage {
  id: number;
  imageUrl: string;
  title?: string | null;
  /** Qué se ve en la foto: colores de copas, platos, mantelería, sillas... */
  description?: string | null;
  // Ver lib/gallery.ts para la lista válida. null = sirve para todo tipo de
  // eventos, que es lo normal.
  eventType?: string | null;
  isVisible: boolean;
  /** Las demás fotos del evento. No viene si el servidor todavía es la versión anterior. */
  photos?: GalleryPhoto[];
}

export interface CartItem {
  product: Product;
  quantity: number;
  /** Color elegido (solo manteles y servilletas; opcional). */
  color?: string;
}

export interface CheckoutIntentItem {
  id: number;
  productId: number;
  productName: string;
  quantity: number;
  /** Color que eligió el cliente en el carrito (manteles y servilletas). */
  color?: string | null;
}

// Pedido por WhatsApp (se registra cuando el cliente aprieta "Enviar pedido"
// en el carrito). "Pendiente" = todavía sin revisar; el panel lo muestra en
// Alquileres para convertirlo en un alquiler real o descartarlo.
export interface CheckoutIntent {
  id: number;
  totalAmount: number;
  itemCount: number;
  cityName?: string | null;
  cityId?: number | null;
  eventDate?: string | null;
  returnDate?: string | null;
  /** WhatsApp que escribió en el carrito: "595981123456", o "+549…" si es de otro país. */
  clientPhone?: string | null;
  createdAt: string;
  items: CheckoutIntentItem[];
}

// ==========================================
// RUTAS DE REPARTO (espejo de backend/src/routing/dispatch/dispatch.types.ts)
// ==========================================
export type StopKind = "ENTREGA" | "RETIRO";

export interface PlanStop {
  /** Identificador estable dentro del plan: "ENTREGA-12" o "RETIRO-12". */
  key: string;
  kind: StopKind;
  rentalId: number;
  clientName: string;
  clientPhone: string | null;
  address: string | null;
  /** Notas internas del pedido (opcional: un servidor sin actualizar no las manda). */
  notes?: string | null;
  cityName: string | null;
  lat: number;
  lng: number;
  units: number;
  /** Retiro atrasado: días desde la fecha de devolución (0 si no). */
  overdueDays: number;
  windowFrom: string | null;
  windowTo: string | null;
  serviceMin: number;
  /** Hora estimada de llegada, "HH:MM". */
  arrive: string;
  arriveMin: number;
  /** El plan se pasó de la medianoche: esta parada cae al día siguiente. */
  nextDay: boolean;
  waitMin: number;
  lateMin: number;
  legMin: number;
  legKm: number;
  pointUrl: string;
  directionsUrl: string;
  /** Solo si la ruta está guardada. */
  stopId?: number;
  arrivedAt?: string | null;
  completedAt?: string | null;
}

export interface PlanRoute {
  vehicle: number;
  stops: PlanStop[];
  travelMin: number;
  km: number;
  serviceMin: number;
  waitMin: number;
  lateMin: number;
  endTime: string;
  endMin: number;
  durationMin: number;
  mapsUrls: string[];
}

export interface PlanSkipped {
  rentalId: number;
  kind: StopKind;
  clientName: string;
  reason: string;
}

export interface DispatchPlan {
  date: string;
  startTime: string;
  vehicles: number;
  trafficFactor: number;
  matrix: { method: "route" | "estimate"; provider: string | null; warning: string | null };
  solver: { optimal: boolean; method: "exact" | "heuristic"; iterations: number; elapsedMs: number };
  totals: { stops: number; deliveries: number; pickups: number; km: number; travelMin: number; serviceMin: number; waitMin: number; lateMin: number; finishTime: string };
  routes: PlanRoute[];
  skipped: PlanSkipped[];
  warnings: string[];
  saved: { runId: number } | null;
}
