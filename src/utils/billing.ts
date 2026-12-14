import type { BillLineItem, BillSummary, CartItem, CouponResult } from '../types';

export const MAX_QTY_PER_ITEM = 10;

interface CouponDefinition {
  readonly code: string;
  readonly discountPercent: number;
  readonly flatDiscount: number;
  readonly minSubtotal: number;
  readonly label: string;
}

export const AVAILABLE_COUPONS: readonly CouponDefinition[] = [
  {
    code: 'WELCOME10',
    discountPercent: 10,
    flatDiscount: 0,
    minSubtotal: 0,
    label: '10% Welcome Discount',
  },
  {
    code: 'FRESH50',
    discountPercent: 0,
    flatDiscount: 50,
    minSubtotal: 300,
    label: '₹50 Off on ₹300+',
  },
  {
    code: 'DEMO15',
    discountPercent: 15,
    flatDiscount: 0,
    minSubtotal: 500,
    label: '15% Retail Demo Offer',
  },
];

function roundPaise(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Validates a coupon code against the current cart subtotal.
 * Pure function suitable for direct UI feedback and unit tests.
 */
export function validateCoupon(rawCode: string, subtotal: number): CouponResult {
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized) {
    return {
      valid: false,
      code: '',
      discountPercent: 0,
      flatDiscount: 0,
      label: '',
      error: 'Enter a coupon code first.',
    };
  }

  const match = AVAILABLE_COUPONS.find((coupon) => coupon.code === normalized);
  if (!match) {
    return {
      valid: false,
      code: normalized,
      discountPercent: 0,
      flatDiscount: 0,
      label: '',
      error: `Coupon "${normalized}" is not recognized. Try WELCOME10.`,
    };
  }

  if (subtotal < match.minSubtotal) {
    return {
      valid: false,
      code: normalized,
      discountPercent: 0,
      flatDiscount: 0,
      label: match.label,
      error: `${match.code} requires a minimum basket of ₹${match.minSubtotal}.`,
    };
  }

  return {
    valid: true,
    code: match.code,
    discountPercent: match.discountPercent,
    flatDiscount: match.flatDiscount,
    label: match.label,
  };
}

/**
 * Clamps item quantity into valid bounds [0, MAX_QTY_PER_ITEM].
 */
export function clampItemQuantity(quantity: number): number {
  if (!Number.isFinite(quantity)) return 0;
  return Math.max(0, Math.min(MAX_QTY_PER_ITEM, Math.floor(quantity)));
}

/**
 * Computes an Indian GST-inclusive retail bill from cart items and an optional coupon code.
 * In Indian retail (MRP pricing), shelf prices are GST-inclusive:
 *   taxableValue = netLineAmount / (1 + gstRate / 100)
 *   gstAmount = netLineAmount - taxableValue
 * CGST and SGST split total GST evenly (50% / 50%).
 */
export function calculateBill(
  cartItems: readonly CartItem[],
  couponCode: string | null = null,
): BillSummary {
  const validItems = cartItems.filter((entry) => entry.quantity > 0);
  const rawSubtotal = roundPaise(
    validItems.reduce((sum, entry) => sum + entry.product.price * entry.quantity, 0),
  );

  let discountAmount = 0;
  let appliedCoupon: string | null = null;

  if (couponCode && rawSubtotal > 0) {
    const check = validateCoupon(couponCode, rawSubtotal);
    if (check.valid) {
      appliedCoupon = check.code;
      if (check.discountPercent > 0) {
        discountAmount = roundPaise((rawSubtotal * check.discountPercent) / 100);
      } else if (check.flatDiscount > 0) {
        discountAmount = roundPaise(Math.min(rawSubtotal, check.flatDiscount));
      }
    }
  }

  const discountRatio = rawSubtotal > 0 ? discountAmount / rawSubtotal : 0;
  const gstMap = new Map<number, { taxable: number; tax: number }>();

  const items: BillLineItem[] = validItems.map((entry) => {
    const lineSubtotal = roundPaise(entry.product.price * entry.quantity);
    const netLine = roundPaise(lineSubtotal * (1 - discountRatio));
    const rate = entry.product.gstRate;
    const taxableValue = rate > 0 ? roundPaise(netLine / (1 + rate / 100)) : netLine;
    const gstAmount = roundPaise(netLine - taxableValue);

    const existing = gstMap.get(rate) ?? { taxable: 0, tax: 0 };
    gstMap.set(rate, {
      taxable: roundPaise(existing.taxable + taxableValue),
      tax: roundPaise(existing.tax + gstAmount),
    });

    return {
      productId: entry.product.id,
      name: entry.product.name,
      weight: entry.product.weight,
      quantity: entry.quantity,
      unitPrice: entry.product.price,
      gstRate: rate,
      lineSubtotal,
      taxableValue,
      gstAmount,
    };
  });

  const gstBreakup = Array.from(gstMap.entries())
    .sort(([a], [b]) => a - b)
    .map(([rate, totals]) => ({
      rate,
      taxable: totals.taxable,
      tax: totals.tax,
    }));

  const grandTotal = roundPaise(Math.max(0, rawSubtotal - discountAmount));
  const totalGst = roundPaise(items.reduce((sum, item) => sum + item.gstAmount, 0));
  const taxableTotal = roundPaise(grandTotal - totalGst);
  const cgst = roundPaise(totalGst / 2);
  const sgst = roundPaise(totalGst - cgst);
  const itemCount = validItems.reduce((sum, entry) => sum + entry.quantity, 0);

  return {
    items,
    itemCount,
    subtotal: rawSubtotal,
    discountAmount,
    appliedCoupon,
    taxableTotal,
    cgst,
    sgst,
    totalGst,
    grandTotal,
    gstBreakup,
  };
}

/**
 * Checkout guard: prevents entering checkout when the cart has zero items.
 */
export function canProceedToCheckout(cartItems: readonly CartItem[]): boolean {
  return cartItems.some((entry) => entry.quantity > 0);
}

/**
 * Generates a formatted retail GST invoice number using the brand prefix and timestamp.
 */
export function generateBillNumber(brandPrefix: string, date: Date = new Date()): string {
  const letters = brandPrefix
    .replace(/[^A-Za-z]/g, '')
    .toUpperCase()
    .slice(0, 3) || 'INV';
  const yy = String(date.getFullYear()).slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const suffix = String(date.getTime() % 10000).padStart(4, '0');
  return `${letters}-${yy}${mm}${dd}-${suffix}`;
}

/**
 * Computes change due for cash payments, clamping invalid or insufficient cash safely.
 */
export function calculateCashChange(
  grandTotal: number,
  cashTendered: number,
): { readonly sufficient: boolean; readonly change: number; readonly shortfall: number } {
  const safeTotal = Math.max(0, roundPaise(grandTotal));
  const safeTendered = Math.max(0, roundPaise(cashTendered));
  if (safeTendered >= safeTotal) {
    return {
      sufficient: true,
      change: roundPaise(safeTendered - safeTotal),
      shortfall: 0,
    };
  }
  return {
    sufficient: false,
    change: 0,
    shortfall: roundPaise(safeTotal - safeTendered),
  };
}

/**
 * Formats an ISO timestamp into a clean Indian retail receipt date/time string.
 */
export function formatInvoiceDate(isoString: string, locale = 'en-IN'): string {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString;
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}
