import { BRAND } from '../config/brand';

/**
 * Formats an INR amount cleanly using the configured brand locale and currency symbol.
 * Whole numbers omit trailing ".00" when `compact` is true; billing lines always show two decimals.
 */
export function formatCurrency(amount: number, compact = false): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat(BRAND.locale, {
    minimumFractionDigits: compact && Number.isInteger(safeAmount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safeAmount);
  return `${BRAND.currencySymbol}${formatted}`;
}
