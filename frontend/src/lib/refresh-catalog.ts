"use server";

import { updateTag } from "next/cache";
import { getApiUrl } from "./api";

/**
 * Descarta la copia guardada del catálogo (y de la ficha del producto) después
 * de un cambio en el panel. Sin esto, el primer cliente que entra ve todavía la
 * versión anterior: por ejemplo, un producto "No disponible" que se deja agregar.
 * Solo con una sesión del panel válida: esta función se puede llamar desde afuera.
 */
export async function refreshCatalog(token: string | null, productId?: number): Promise<boolean> {
  if (!token) return false;
  const me = await fetch(`${getApiUrl()}/auth/me`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!me.ok) return false;
  updateTag("/categories");
  if (productId !== undefined) updateTag(`/products/${Number(productId)}`);
  return true;
}
