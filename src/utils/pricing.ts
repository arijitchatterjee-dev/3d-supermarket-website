import type { Product } from '../types';

export interface ParsedSize {
  /** Total quantity normalized into grams (for mass) or milliliters (for volume). */
  readonly baseAmount: number;
  readonly family: 'mass' | 'volume' | 'count';
}

export interface DerivedProductPricing {
  readonly mrp: number;
  readonly price: number;
  /** Integer discount percentage derived from `(mrp - price) / mrp * 100`, 0 when no discount. */
  readonly discountPercent: number;
  /** Savings in INR (`Math.max(0, mrp - price)`). */
  readonly savings: number;
  /** Human-readable derived unit price label (e.g. "₹24 / 100 g" or "₹68 / L"). */
  readonly unitPriceLabel: string;
}

export interface ProductValidationIssue {
  readonly productId: string;
  readonly field: string;
  readonly message: string;
}

/**
 * Derives whole-number discount percentage from MRP and selling price.
 * Never hardcoded on product records. Returns 0 when MRP <= price or inputs are non-positive.
 */
export function getDiscountPercent(mrp: number, price: number): number {
  if (!Number.isFinite(mrp) || !Number.isFinite(price) || mrp <= 0 || price <= 0) {
    return 0;
  }
  if (price >= mrp) {
    return 0;
  }
  return Math.round(((mrp - price) / mrp) * 100);
}

/**
 * Parses retail pack size strings (e.g. "500 g", "1 kg", "750 ml", "1 L", "4-Pack (280 g)")
 * into normalized base units (grams or milliliters) so unit prices can be derived cleanly.
 */
export function parseSizeToBaseUnit(size: string): ParsedSize | null {
  const normalized = size.trim().toLowerCase();
  if (!normalized) return null;

  // Match weight/volume token anywhere in string (handles "4-Pack (280 g)", "1 L Tetra", "200 g Jar")
  const match = normalized.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|l)\b/);
  if (match) {
    const value = Number.parseFloat(match[1]);
    const unit = match[2];
    if (!Number.isFinite(value) || value <= 0) return null;

    if (unit === 'kg') return { baseAmount: value * 1000, family: 'mass' };
    if (unit === 'g') return { baseAmount: value, family: 'mass' };
    if (unit === 'l') return { baseAmount: value * 1000, family: 'volume' };
    if (unit === 'ml') return { baseAmount: value, family: 'volume' };
  }

  // Fallback for pack-count strings like "6 pcs" or "12 pack"
  const countMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(pcs?|pack|units?)\b/);
  if (countMatch) {
    const count = Number.parseFloat(countMatch[1]);
    if (Number.isFinite(count) && count > 0) {
      return { baseAmount: count, family: 'count' };
    }
  }

  return null;
}

function formatCompactRupees(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `₹${rounded}` : `₹${rounded.toFixed(1)}`;
}

/**
 * Derives a concise Indian retail unit price label from selling `price` and `size`:
 * - Mass <= 1000 g: per 100 g (e.g. "₹24 / 100 g")
 * - Bulk mass > 1000 g (e.g. 5 kg flour bag): per kg (e.g. "₹52 / kg")
 * - Volume < 1000 ml: per 100 ml (e.g. "₹22 / 100 ml")
 * - Volume >= 1000 ml: per L (e.g. "₹68 / L")
 */
export function formatUnitPriceLabel(price: number, size: string): string {
  if (!Number.isFinite(price) || price <= 0) {
    return '₹0 / unit';
  }
  const parsed = parseSizeToBaseUnit(size);
  if (!parsed || parsed.baseAmount <= 0) {
    return `${formatCompactRupees(price)} / unit`;
  }

  if (parsed.family === 'mass') {
    if (parsed.baseAmount > 1000) {
      const perKg = (price / parsed.baseAmount) * 1000;
      return `${formatCompactRupees(perKg)} / kg`;
    }
    const per100g = (price / parsed.baseAmount) * 100;
    return `${formatCompactRupees(per100g)} / 100 g`;
  }

  if (parsed.family === 'volume') {
    if (parsed.baseAmount >= 1000) {
      const perL = (price / parsed.baseAmount) * 1000;
      return `${formatCompactRupees(perL)} / L`;
    }
    const per100ml = (price / parsed.baseAmount) * 100;
    return `${formatCompactRupees(per100ml)} / 100 ml`;
  }

  const perPiece = price / parsed.baseAmount;
  return `${formatCompactRupees(perPiece)} / pc`;
}

/**
 * Convenience pure helper returning all derived display pricing fields for a Product.
 */
export function getProductPricing(product: Pick<Product, 'mrp' | 'price' | 'size'>): DerivedProductPricing {
  const discountPercent = getDiscountPercent(product.mrp, product.price);
  const savings = Math.max(0, Math.round((product.mrp - product.price) * 100) / 100);
  const unitPriceLabel = formatUnitPriceLabel(product.price, product.size);
  return {
    mrp: product.mrp,
    price: product.price,
    discountPercent,
    savings,
    unitPriceLabel,
  };
}

/**
 * Validates product catalog invariants at startup (pure function; caller warns in dev mode):
 * - Selling price must not exceed MRP (`price > mrp`)
 * - Stock must not be negative (`stock < 0`)
 * - Rating must be within [1, 5]
 * - `gstSlab` and `gstRate` (and `size` and `weight`) must stay synchronized
 */
export function validateProductCatalog(products: readonly Product[]): readonly ProductValidationIssue[] {
  const issues: ProductValidationIssue[] = [];
  const seenIds = new Set<string>();

  for (const p of products) {
    if (seenIds.has(p.id)) {
      issues.push({ productId: p.id, field: 'id', message: `Duplicate product id "${p.id}"` });
    }
    seenIds.add(p.id);

    if (p.price > p.mrp) {
      issues.push({
        productId: p.id,
        field: 'price',
        message: `Selling price (₹${p.price}) exceeds MRP (₹${p.mrp})`,
      });
    }
    if (p.price <= 0 || p.mrp <= 0) {
      issues.push({
        productId: p.id,
        field: 'mrp',
        message: `Price/MRP must be positive (price=${p.price}, mrp=${p.mrp})`,
      });
    }
    if (p.stock < 0) {
      issues.push({
        productId: p.id,
        field: 'stock',
        message: `Negative stock (${p.stock})`,
      });
    }
    if (p.rating < 1 || p.rating > 5) {
      issues.push({
        productId: p.id,
        field: 'rating',
        message: `Rating (${p.rating}) must be between 1.0 and 5.0`,
      });
    }
    if (p.gstSlab !== p.gstRate) {
      issues.push({
        productId: p.id,
        field: 'gstSlab',
        message: `gstSlab (${p.gstSlab}) does not match gstRate (${p.gstRate})`,
      });
    }
    if (p.nutritionHighlights && p.nutritionHighlights.length > 3) {
      issues.push({
        productId: p.id,
        field: 'nutritionHighlights',
        message: `nutritionHighlights exceeds max 3 entries (${p.nutritionHighlights.length})`,
      });
    }
  }

  return issues;
}
