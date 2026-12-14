import { AnimatePresence, motion } from 'framer-motion';
import { BRAND } from '../config/brand';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { QUICK_TOUR_STOPS, usePlayerStore } from '../store/playerStore';
import {
  MAX_QTY_PER_ITEM,
  calculateBill,
  canProceedToCheckout,
} from '../utils/billing';
import { formatCurrency } from '../utils/formatCurrency';
import { CloseIcon, MinusIcon, PlusIcon, TrashIcon } from './Icons';

/**
 * Slide-over Shopping Cart panel opened via [Tab] or the HUD Cart button.
 * Supports quantity adjustments (1..10), item removal, live INR subtotal & GST
 * preview, and enforces empty-cart checkout blocking.
 */
export function CartPanel() {
  const screen = useGameStore((s) => s.screen);
  const closeCart = useGameStore((s) => s.closeCart);
  const startCheckout = useGameStore((s) => s.startCheckout);
  const teleportTo = usePlayerStore((s) => s.teleportTo);

  const items = useCartStore((s) => s.items);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);
  const clearCart = useCartStore((s) => s.clearCart);

  const bill = calculateBill(items);
  const checkoutAllowed = canProceedToCheckout(items);

  return (
    <AnimatePresence>
      {screen === 'cart' && (
        <motion.div
          key="cart-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-40 flex justify-end"
          style={{ backgroundColor: 'rgba(12, 17, 20, 0.56)' }}
          onClick={closeCart}
        >
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full flex flex-col border-l border-white/12 text-[#F5F1E8]"
            style={{ backgroundColor: '#151D22' }}
            role="dialog"
            aria-modal="true"
            aria-label="Shopping Cart"
            data-testid="cart-panel"
          >
            {/* Header */}
            <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold tracking-tight">
                  Shopping Cart
                </h2>
                <div className="mt-0.5 text-xs text-[#9AA8B0]">
                  {BRAND.storeName} · {bill.itemCount} item{bill.itemCount === 1 ? '' : 's'}
                </div>
              </div>
              <button
                type="button"
                onClick={closeCart}
                className="w-9 h-9 rounded-md border border-white/14 flex items-center justify-center text-[#CBD5DC] hover:text-white hover:border-white/30 transition-colors cursor-pointer"
                aria-label="Close shopping cart"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            {/* Line Items List */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12">
                  <div className="font-display text-base font-semibold text-[#E7E3DA]">
                    Your shopping cart is empty
                  </div>
                  <p className="mt-2 text-xs text-[#98A6AE] max-w-xs leading-relaxed">
                    Walk up to any shelf across the 5 aisles, aim within 2.5m, and press E to place items into your cart.
                  </p>
                  <button
                    type="button"
                    onClick={closeCart}
                    className="mt-5 px-5 py-2.5 rounded-md text-xs font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: BRAND.primaryColor }}
                  >
                    Return to Aisles
                  </button>
                </div>
              ) : (
                items.map(({ product, quantity }) => (
                  <div
                    key={product.id}
                    className="p-3.5 rounded-md bg-[#1C262C] border border-white/8 flex items-center gap-3.5"
                    data-testid={`cart-item-${product.id}`}
                  >
                    {/* Packaging color swatch */}
                    <div
                      className="w-11 h-11 rounded shrink-0 flex flex-col overflow-hidden border border-white/12"
                      aria-hidden="true"
                    >
                      <div
                        className="flex-1"
                        style={{ backgroundColor: product.primaryColor }}
                      />
                      <div
                        className="h-3"
                        style={{ backgroundColor: product.accentColor }}
                      />
                    </div>

                    {/* Product details */}
                    <div className="flex-1 min-w-0">
                      <div className="font-display text-sm font-semibold text-[#F7F4ED] truncate">
                        {product.name}
                      </div>
                      <div className="mt-0.5 text-xs text-[#9BA9B1] flex items-center gap-1.5">
                        <span>{product.weight}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{formatCurrency(product.price, true)}</span>
                        {product.gstRate > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>GST {product.gstRate}%</span>
                          </>
                        )}
                      </div>

                      {/* Quantity stepper (max 10) */}
                      <div className="mt-2.5 flex items-center justify-between">
                        <div className="inline-flex items-center rounded border border-white/14 bg-[#141B20]">
                          <button
                            type="button"
                            onClick={() => updateQuantity(product.id, quantity - 1)}
                            className="w-7 h-7 flex items-center justify-center text-[#D8E0E5] hover:bg-white/8 cursor-pointer"
                            aria-label={`Decrease quantity of ${product.name}`}
                          >
                            <MinusIcon className="w-3 h-3" />
                          </button>
                          <span
                            className="w-8 text-center font-mono-num text-xs font-semibold"
                            data-testid={`cart-qty-${product.id}`}
                          >
                            {quantity}
                          </span>
                          <button
                            type="button"
                            disabled={quantity >= MAX_QTY_PER_ITEM}
                            onClick={() => updateQuantity(product.id, quantity + 1)}
                            className="w-7 h-7 flex items-center justify-center text-[#D8E0E5] hover:bg-white/8 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            aria-label={`Increase quantity of ${product.name}`}
                          >
                            <PlusIcon className="w-3 h-3" />
                          </button>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-mono-num text-sm font-bold text-[#FBBF24]">
                            {formatCurrency(product.price * quantity, true)}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeItem(product.id)}
                            className="p-1.5 rounded text-[#98A6AE] hover:text-[#FCA5A5] hover:bg-white/6 transition-colors cursor-pointer"
                            aria-label={`Remove ${product.name} from cart`}
                          >
                            <TrashIcon className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer Totals & Checkout Guard */}
            <div className="px-6 py-5 border-t border-white/10 bg-[#12191E]">
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-[#A8B5BC]">
                  <span>Taxable Value</span>
                  <span className="font-mono-num">{formatCurrency(bill.taxableTotal)}</span>
                </div>
                <div className="flex items-center justify-between text-[#A8B5BC]">
                  <span>Included GST (CGST + SGST)</span>
                  <span className="font-mono-num">{formatCurrency(bill.totalGst)}</span>
                </div>
                <div className="pt-2 mt-2 border-t border-white/10 flex items-center justify-between text-base font-bold text-[#F7F4ED]">
                  <span className="font-display">Subtotal</span>
                  <span className="font-mono-num text-[#FBBF24]" data-testid="cart-subtotal">
                    {formatCurrency(bill.subtotal)}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2.5">
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={clearCart}
                    className="px-3.5 py-2.5 rounded-md text-xs font-semibold text-[#C6D0D6] bg-[#1E282F] hover:bg-[#27343D] cursor-pointer whitespace-nowrap"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  disabled={!checkoutAllowed}
                  onClick={() => {
                    const posStop = QUICK_TOUR_STOPS[QUICK_TOUR_STOPS.length - 1];
                    teleportTo(posStop.x, posStop.z, posStop.yaw, posStop.pitch);
                    startCheckout();
                  }}
                  className="flex-1 py-2.5 rounded-md font-display text-sm font-bold text-white transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  style={{ backgroundColor: BRAND.primaryColor }}
                  data-testid="proceed-checkout-btn"
                >
                  {checkoutAllowed ? 'Proceed to POS Checkout' : 'Add Items to Checkout'}
                </button>
              </div>
              {!checkoutAllowed && (
                <p className="mt-2 text-[11px] text-[#8F9DA6] text-center">
                  Checkout is blocked until at least 1 product is added.
                </p>
              )}
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
