import type { Rental, RentalDamage } from "../types";

// Roturas y faltantes de la devolución (RentalDamage en el backend). Las
// unidades de otra empresa van aparte: no son nuestro stock y el servidor
// controla cada grupo por separado.

export interface DamageOption {
  /** "productId:own" o "productId:ext". */
  key: string;
  productId: number;
  external: boolean;
  label: string;
  /** Lo que se puede anotar todavía: lo que llevó el alquiler menos lo ya anotado. */
  left: number;
}

const keyOf = (productId: number, external: boolean) => `${productId}:${external ? "ext" : "own"}`;

/** Qué se puede anotar como roto o faltante en este alquiler (un renglón por producto y por dueño de las unidades). */
export function damageOptions(rental: Rental): DamageOption[] {
  const byKey = new Map<string, DamageOption>();
  const add = (productId: number, external: boolean, name: string, qty: number) => {
    if (qty <= 0) return;
    const key = keyOf(productId, external);
    const prev = byKey.get(key);
    if (prev) prev.left += qty;
    else byKey.set(key, { key, productId, external, label: name, left: qty });
  };
  for (const item of rental.items) {
    const external = Math.min(Math.max(item.externalQuantity ?? 0, 0), item.quantity);
    const name = item.product?.name ?? "Producto borrado";
    add(item.productId, false, name, item.quantity - external);
    add(item.productId, true, name, external);
  }
  for (const d of rental.damages ?? []) {
    const opt = byKey.get(keyOf(d.productId, d.external));
    if (opt) opt.left = Math.max(0, opt.left - d.quantity);
  }
  // Solo se aclara de quién son cuando el producto vino de los dos lados.
  const options = [...byKey.values()];
  for (const o of options) {
    if (byKey.has(keyOf(o.productId, !o.external))) o.label += o.external ? " · de otra empresa" : " · nuestras";
    else if (o.external) o.label += " · de otra empresa";
  }
  return options;
}

/** "2 × Copa" o "2 × Silla (de otra empresa)". */
export const damageLabel = (d: Pick<RentalDamage, "quantity" | "external" | "product">) =>
  `${d.quantity} × ${d.product?.name ?? "Producto borrado"}${d.external ? " (de otra empresa)" : ""}`;

/** Lo cobrado por roturas (ya está sumado en totalPrice). */
export const damageCharges = (rental: Pick<Rental, "damages">) =>
  (rental.damages ?? []).reduce((sum, d) => sum + d.charge, 0);
