import { AISLES, PRODUCTS } from '../data/products';
import type { AisleCategory, Product, ShelfSlot } from '../types';
import { getDiscountPercent } from '../utils/pricing';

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
 * Deterministic 32-bit FNV-1a string hash + float mapper in [0, 1).
 * Guarantees identical micro-jitter, fruit color variation, empty shelf gaps,
 * and SALE wobbler placements across reloads.
 */
function seededUnitFloat(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

// Keep Quick Tour's Aisle 3 target slots guaranteed stocked so the demo flow always hits an item
const GUARANTEED_STOCKED_SLOTS = new Set<string>([
  'snacks-south-w-t2-3',
  'snacks-south-w-t2-4',
  'snacks-south-w-t2-5',
]);

/**
 * Deterministically populates all 5 aisles (both north & south bays, west & east
 * faces) with all stocked Indian grocery products in multi-facing supermarket rows.
 * - Applies slight seeded Y-rotation and Z-offset per instance for lived-in realism.
 * - Leaves ~10% of non-critical shelf slots partly empty so shelves look authentically shopped.
 * - Computes shelf-edge price tag coordinates and seeded "SALE" wobbler flags on discounted items.
 */
export function buildShelfSlots(): readonly ShelfSlot[] {
  const slots: ShelfSlot[] = [];

  for (const aisle of AISLES) {
    const aisleProducts = PRODUCTS.filter((p) => p.category === aisle.id);
    if (aisleProducts.length === 0) continue;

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
          const cols = 8;
          for (let c = 0; c < cols; c++) {
            const slotId = `${aisle.id}-${bay.id}-${face > 0 ? 'e' : 'w'}-${c}`;
            const emptyRoll = seededUnitFloat(`${slotId}:empty`);
            // Leave ~8% of produce slots lightly shopped-out for realism
            if (emptyRoll < 0.08 && c !== 0 && c !== cols - 1) {
              continue;
            }

            const t = cols > 1 ? c / (cols - 1) : 0.5;
            const baseZ = usableStart + t * span;
            const prodIdx = (c + bayIndex * 2 + (face === 1 ? 1 : 0)) % aisleProducts.length;
            const product = aisleProducts[prodIdx];
            const tierY = PRODUCE_TIER_Y[product.shelfTier];
            const y = tierY + product.dimensions[1] * 0.5;

            const jitterRotY = (seededUnitFloat(`${slotId}:rot`) - 0.5) * 0.22;
            const jitterOffsetZ = (seededUnitFloat(`${slotId}:offz`) - 0.5) * 0.04;
            const colorVariant = seededUnitFloat(`${slotId}:col`);
            const discount = getDiscountPercent(product.mrp, product.price);
            const hasSaleWobbler =
              discount >= 12 && seededUnitFloat(`${slotId}:sale`) < 0.14;

            slots.push({
              slotId,
              productId: product.id,
              position: [aisle.centerX + faceOffsetX, y, baseZ + jitterOffsetZ],
              rotationY: rotY,
              scale: 1,
              jitterRotY,
              jitterOffsetZ,
              colorVariant,
              // Produce wooden rim sits at +/-0.67m; place tag at +/-0.682m angled slightly up
              tagPosition: [aisle.centerX + face * 0.682, 0.67, baseZ],
              tagRotationY: rotY,
              tagTiltX: -0.22,
              hasSaleWobbler,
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
              const slotId = `${aisle.id}-${bay.id}-${face > 0 ? 'e' : 'w'}-t${tier}-${c}`;
              const emptyRoll = seededUnitFloat(`${slotId}:empty`);
              // Leave ~11% of non-critical slots partly empty to look realistically shopped
              if (
                !GUARANTEED_STOCKED_SLOTS.has(slotId) &&
                emptyRoll < 0.11 &&
                c % 3 === 2
              ) {
                continue;
              }

              const t = cols > 1 ? c / (cols - 1) : 0.5;
              const baseZ = usableStart + t * span;
              // Group 3 adjacent facings of the same product just like real retail planograms
              const blockIdx = Math.floor(c / 3) + bayIndex + (face === 1 ? 1 : 0);
              const product = sourcePool[blockIdx % sourcePool.length];
              const deckY = GONDOLA_TIER_Y[tier];
              const y = deckY + product.dimensions[1] * 0.5 + 0.015;

              const jitterRotY = (seededUnitFloat(`${slotId}:rot`) - 0.5) * 0.14;
              const jitterOffsetZ = (seededUnitFloat(`${slotId}:offz`) - 0.5) * 0.035;
              const colorVariant = seededUnitFloat(`${slotId}:col`);
              const discount = getDiscountPercent(product.mrp, product.price);
              const isQuickTourHero = slotId === 'snacks-south-w-t2-4';
              const hasSaleWobbler =
                isQuickTourHero ||
                (discount >= 10 && c % 3 === 1 && seededUnitFloat(`${slotId}:sale`) < 0.24);

              slots.push({
                slotId,
                productId: product.id,
                position: [aisle.centerX + faceOffsetX, y, baseZ + jitterOffsetZ],
                rotationY: rotY,
                scale: 1,
                jitterRotY,
                jitterOffsetZ,
                colorVariant,
                // Place shelf-edge tag 6mm proud of the shelf rail & legacy tags (+/-0.632) -> zero Z-fighting
                tagPosition: [aisle.centerX + face * 0.638, deckY - 0.004, baseZ],
                tagRotationY: rotY,
                tagTiltX: 0,
                hasSaleWobbler,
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
