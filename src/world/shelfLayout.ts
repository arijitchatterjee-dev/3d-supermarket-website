import { AISLES, PRODUCTS } from '../data/products';
import type { AisleCategory, Product, ShelfSlot } from '../types';

export interface BaySegment {
  readonly id: string;
  readonly zStart: number;
  readonly zEnd: number;
  readonly centerZ: number;
  readonly length: number;
}

export const AISLE_BAYS: readonly BaySegment[] = [
  { id: 'north', zStart: -10.5, zEnd: -2.8, centerZ: -6.65, length: 7.7 },
  { id: 'south', zStart: -0.4, zEnd: 6.5, centerZ: 3.05, length: 6.9 },
];

// Vertical shelf deck heights (meters above floor) per tier for gondolas/chillers
export const GONDOLA_TIER_Y: readonly [number, number, number] = [0.46, 1.04, 1.56];
// Produce tables sit at accessible waist height across two angled tiers
export const PRODUCE_TIER_Y: readonly [number, number, number] = [0.76, 0.92, 0.92];

/**
 * Deterministically populates all 5 aisles (both north & south bays, west & east
 * faces) with all 24 Indian grocery products in multi-facing supermarket rows.
 * Total stocked slots: ~260 instances rendered via InstancedMesh.
 */
export function buildShelfSlots(): readonly ShelfSlot[] {
  const slots: ShelfSlot[] = [];

  for (const aisle of AISLES) {
    const aisleProducts = PRODUCTS.filter((p) => p.category === aisle.id);
    if (aisleProducts.length === 0) continue;

    // Group products by shelf tier so each tier shows coherent product lines
    for (const bay of AISLE_BAYS) {
      const bayIndex = bay.id === 'north' ? 0 : 1;
      const faces: readonly (-1 | 1)[] = [-1, 1]; // west (-1) and east (+1) sides of fixture

      for (const face of faces) {
        const faceOffsetX = aisle.style === 'produce' ? face * 0.36 : face * 0.42;
        const rotY = face === -1 ? -Math.PI / 2 : Math.PI / 2;

        // Distribute products along the bay Z length
        const usableStart = bay.zStart + 0.55;
        const usableEnd = bay.zEnd - 0.55;
        const span = usableEnd - usableStart;

        if (aisle.style === 'produce') {
          // Produce islands: lush crates lined tightly along both sides
          const cols = 8;
          for (let c = 0; c < cols; c++) {
            const t = cols > 1 ? c / (cols - 1) : 0.5;
            const z = usableStart + t * span;
            const prodIdx = (c + bayIndex * 2 + (face === 1 ? 1 : 0)) % aisleProducts.length;
            const product = aisleProducts[prodIdx];
            const tierY = PRODUCE_TIER_Y[product.shelfTier];
            const y = tierY + product.dimensions[1] * 0.5;

            slots.push({
              slotId: `${aisle.id}-${bay.id}-${face > 0 ? 'e' : 'w'}-${c}`,
              productId: product.id,
              position: [aisle.centerX + faceOffsetX, y, z],
              rotationY: rotY,
              scale: 1,
            });
          }
        } else {
          // Gondolas & Dairy Chillers: 3 tiers x 8 facings per side
          const tiers: readonly (0 | 1 | 2)[] = [0, 1, 2];
          for (const tier of tiers) {
            const tierProducts = aisleProducts.filter((p) => p.shelfTier === tier);
            const sourcePool: readonly Product[] =
              tierProducts.length > 0 ? tierProducts : aisleProducts;

            const cols = 8;
            for (let c = 0; c < cols; c++) {
              const t = cols > 1 ? c / (cols - 1) : 0.5;
              const z = usableStart + t * span;
              // Group 3 adjacent facings of the same product just like real retail planograms
              const blockIdx = Math.floor(c / 3) + bayIndex + (face === 1 ? 1 : 0);
              const product = sourcePool[blockIdx % sourcePool.length];
              const deckY = GONDOLA_TIER_Y[tier];
              const y = deckY + product.dimensions[1] * 0.5 + 0.015;

              slots.push({
                slotId: `${aisle.id}-${bay.id}-${face > 0 ? 'e' : 'w'}-t${tier}-${c}`,
                productId: product.id,
                position: [aisle.centerX + faceOffsetX, y, z],
                rotationY: rotY,
                scale: 1,
              });
            }
          }
        }
      }
    }
  }

  return slots;
}

export const SHELF_SLOTS: readonly ShelfSlot[] = buildShelfSlots();

export function getAisleProducts(category: AisleCategory): readonly Product[] {
  return PRODUCTS.filter((p) => p.category === category);
}
