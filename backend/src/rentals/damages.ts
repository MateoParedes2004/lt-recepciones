import { BadRequestException } from '@nestjs/common';

// Roturas y faltantes de la devolución (ver RentalDamage en schema.prisma).

type Line = {
  productId: number;
  quantity: number;
  externalQuantity?: number | null;
};
type Damage = { productId: number; quantity: number; external?: boolean };

const keyOf = (productId: number, external: boolean) =>
  `${productId}:${external ? 'ext' : 'own'}`;

/**
 * Lo anotado como roto o faltante nunca supera lo que llevó el alquiler, por
 * producto y separando nuestras unidades de las de otra empresa (esas no son
 * nuestro stock). `damages` son todas: las ya anotadas y las nuevas.
 */
export function assertDamagesFit(
  items: Line[],
  damages: Damage[],
  nameOf: (productId: number) => string,
): void {
  const rented = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, qty: number) =>
    map.set(key, (map.get(key) ?? 0) + qty);
  for (const item of items) {
    const external = Math.min(
      Math.max(item.externalQuantity ?? 0, 0),
      item.quantity,
    );
    add(rented, keyOf(item.productId, false), item.quantity - external);
    add(rented, keyOf(item.productId, true), external);
  }
  const damaged = new Map<string, Damage>();
  for (const d of damages) {
    const key = keyOf(d.productId, d.external === true);
    const prev = damaged.get(key);
    damaged.set(key, { ...d, quantity: (prev?.quantity ?? 0) + d.quantity });
  }
  for (const [key, d] of damaged) {
    const had = rented.get(key) ?? 0;
    if (d.quantity <= had) continue;
    const whose = d.external ? ' de otra empresa' : ' nuestras';
    const name = nameOf(d.productId);
    throw new BadRequestException(
      had === 0
        ? `El alquiler no llevó unidades${whose} de "${name}".`
        : `Hay ${d.quantity} unidades${whose} de "${name}" anotadas como rotas o faltantes, pero el alquiler llevó ${had}.`,
    );
  }
}

/** Unidades nuestras rotas o faltantes por producto (las que bajan del stock). */
export function ownUnitsByProduct(damages: Damage[]): Map<number, number> {
  const units = new Map<number, number>();
  for (const d of damages) {
    if (d.external === true) continue;
    units.set(d.productId, (units.get(d.productId) ?? 0) + d.quantity);
  }
  return units;
}

/** Lo que se le cobra al cliente por roturas (está incluido en el total del alquiler). */
export const chargesOf = (damages: { charge: number }[]): number =>
  damages.reduce((sum, d) => sum + d.charge, 0);
