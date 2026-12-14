import { AnimatePresence, motion } from 'framer-motion';
import { BRAND } from '../config/brand';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { QUICK_TOUR_STOPS, livePlayer, usePlayerStore } from '../store/playerStore';
import { calculateBill } from '../utils/billing';
import { formatCurrency } from '../utils/formatCurrency';
import { ArrowRightIcon, CartIcon, CompassIcon, PauseIcon, VolumeIcon } from './Icons';
import { Minimap } from './Minimap';

/**
 * Unobtrusive first-person supermarket HUD keeping >85% of the viewport clear:
 * - Top-left: brand wordmark + live store zone indicator
 * - Top-right: animated Cart badge (count + subtotal), Mute / Graphics / Pause buttons, and Minimap
 * - Center: crisp reticle + 2.5m product hover tooltip ("Name · ₹Price · Press E")
 * - Bottom: transient pickup toast & checkout zone guidance
 * - Pause overlay modal when paused
 */
export function HUD() {
  const screen = useGameStore((s) => s.screen);
  const hoveredProduct = useGameStore((s) => s.hoveredProduct);
  const inCheckoutZone = useGameStore((s) => s.inCheckoutZone);
  const muted = useGameStore((s) => s.muted);
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const pointerLocked = useGameStore((s) => s.pointerLocked);
  const isTouchDevice = useGameStore((s) => s.isTouchDevice);
  const toast = useGameStore((s) => s.toast);

  const openCart = useGameStore((s) => s.openCart);
  const pauseGame = useGameStore((s) => s.pauseGame);
  const resumeGame = useGameStore((s) => s.resumeGame);
  const returnToTitle = useGameStore((s) => s.returnToTitle);
  const toggleMuted = useGameStore((s) => s.toggleMuted);
  const toggleGraphicsQuality = useGameStore((s) => s.toggleGraphicsQuality);
  const startCheckout = useGameStore((s) => s.startCheckout);
  const showToast = useGameStore((s) => s.showToast);
  const advanceOnboardingTo = useGameStore((s) => s.advanceOnboardingTo);

  const items = useCartStore((s) => s.items);
  const lastAddedAt = useCartStore((s) => s.lastAddedAt);
  const clearCart = useCartStore((s) => s.clearCart);
  const zoneLabel = usePlayerStore((s) => s.zoneLabel);
  const tourIndex = usePlayerStore((s) => s.tourIndex);
  const advanceQuickTour = usePlayerStore((s) => s.advanceQuickTour);
  const resetPlayer = usePlayerStore((s) => s.resetPlayer);

  if (
    screen === 'loading' ||
    screen === 'title' ||
    screen === 'checkout' ||
    screen === 'receipt'
  ) {
    return null;
  }

  const bill = calculateBill(items);
  const nextTourStop = QUICK_TOUR_STOPS[tourIndex % QUICK_TOUR_STOPS.length];

  const handleQuickTour = () => {
    const stop = advanceQuickTour();
    if (stop.id === 'aisle') {
      advanceOnboardingTo(1);
      showToast(`Quick Tour · ${stop.label} — Press E to pick an item`, 'info');
    } else if (stop.id === 'bakery') {
      showToast(`Quick Tour · ${stop.label}`, 'info');
    } else if (stop.id === 'pos') {
      if (useCartStore.getState().items.length > 0) {
        startCheckout();
      } else {
        showToast(
          'Quick Tour · POS Checkout — Pick at least 1 product from an aisle to start billing.',
          'warning',
        );
      }
    }
  };

  return (
    <>
      {/* Main HUD Overlay (pointer-events-none wrapper, auto only on controls) */}
      <div
        className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 sm:p-5"
        data-testid="game-hud"
        data-cart-count={bill.itemCount}
        data-player-zone={zoneLabel}
        data-hovered-product={hoveredProduct?.product.id ?? ''}
      >
        {/* Top Row: Left Zone Anchor & Right Cart + Utility Cluster */}
        <div className="flex items-start justify-between gap-4">
          {/* Top-Left Brand + Current Aisle Zone + Quick Tour Teleport */}
          <div className="flex flex-col items-start gap-2">
            <div
              className="px-3.5 py-2.5 rounded-md border border-white/12 text-[#F5F1E8]"
              style={{ backgroundColor: 'rgba(18, 25, 29, 0.88)' }}
            >
              <div className="font-display text-sm font-bold tracking-tight leading-none">
                {BRAND.storeName}
              </div>
              <div className="mt-1.5 text-xs text-[#B7C3C9] leading-none">{zoneLabel}</div>
            </div>

            {screen === 'playing' && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleQuickTour();
                }}
                className="pointer-events-auto flex items-center gap-2 px-3 py-2 rounded-md border border-white/15 text-xs font-semibold text-[#F5F1E8] hover:border-white/35 transition-colors cursor-pointer whitespace-nowrap"
                style={{ backgroundColor: 'rgba(18, 25, 29, 0.9)' }}
                data-testid="quick-tour-btn"
                title="Auto-teleport through Aisle -> Bakery -> POS"
              >
                <CompassIcon className="w-3.5 h-3.5 text-[#5EEAD4]" />
                <span>Quick Tour: {nextTourStop.label}</span>
                <ArrowRightIcon className="w-3 h-3 text-[#9BAAB2]" />
              </button>
            )}
          </div>

          {/* Top-Right Cluster: Cart Button + Utility Square Controls + Minimap */}
          <div className="flex flex-col items-end gap-2.5">
            <div className="flex items-center gap-2 pointer-events-auto">
              {/* Cart Badge Button with Bump Animation on Pickup */}
              <motion.button
                key={lastAddedAt}
                initial={lastAddedAt > 0 ? { scale: 1.12 } : false}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 460, damping: 24 }}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  openCart();
                }}
                className="flex items-center gap-2.5 px-3.5 py-2 rounded-md border border-white/15 text-[#F5F1E8] hover:border-white/30 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'rgba(18, 25, 29, 0.92)' }}
                aria-label={`Open shopping cart, ${bill.itemCount} items, subtotal ${formatCurrency(bill.subtotal, true)}`}
              >
                <span
                  className="w-6 h-6 rounded flex items-center justify-center text-white"
                  style={{ backgroundColor: BRAND.primaryColor }}
                >
                  <CartIcon className="w-3.5 h-3.5" />
                </span>
                <span className="font-mono-num text-sm font-semibold">
                  {bill.itemCount}
                </span>
                <span className="text-[#6E7D85]" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono-num text-sm font-semibold text-[#F5E7C8]">
                  {formatCurrency(bill.subtotal, true)}
                </span>
                {!isTouchDevice && (
                  <span className="hidden sm:inline text-[11px] text-[#98A6AD] ml-0.5">
                    [Tab]
                  </span>
                )}
              </motion.button>

              {/* Mute Toggle Button */}
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  toggleMuted();
                }}
                className="w-9 h-9 rounded-md border border-white/14 flex items-center justify-center text-[#E4E1D8] hover:border-white/30 transition-colors cursor-pointer shrink-0"
                style={{ backgroundColor: 'rgba(18, 25, 29, 0.9)' }}
                aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
                title={muted ? 'Unmute (M)' : 'Mute (M)'}
              >
                <VolumeIcon muted={muted} className="w-4 h-4" />
              </button>

              {/* Pause Button */}
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  pauseGame();
                }}
                className="w-9 h-9 rounded-md border border-white/14 flex items-center justify-center text-[#E4E1D8] hover:border-white/30 transition-colors cursor-pointer shrink-0"
                style={{ backgroundColor: 'rgba(18, 25, 29, 0.9)' }}
                aria-label="Pause and settings"
                title="Pause (P / Esc)"
              >
                <PauseIcon className="w-4 h-4" />
              </button>
            </div>

            {screen === 'playing' && <Minimap />}
          </div>
        </div>

        {/* Center Reticle + 2.5m Product Tooltip */}
        {screen === 'playing' && (
          <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center">
            <div
              className="rounded-full transition-transform duration-150"
              style={{
                width: hoveredProduct ? 12 : 6,
                height: hoveredProduct ? 12 : 6,
                border: hoveredProduct ? `2px solid ${BRAND.accentColor}` : '1.5px solid rgba(255,255,255,0.85)',
                backgroundColor: hoveredProduct ? 'rgba(217, 119, 6, 0.25)' : 'rgba(16, 22, 26, 0.5)',
              }}
            />

            <AnimatePresence>
              {hoveredProduct && (
                <motion.div
                  key={hoveredProduct.slotId}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.12 }}
                  className="mt-4 px-4 py-2.5 rounded-md border border-white/18 text-left min-w-[210px] max-w-[270px]"
                  style={{ backgroundColor: 'rgba(16, 22, 26, 0.94)' }}
                  data-testid="product-tooltip"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-display text-sm font-bold text-[#F7F4ED] leading-snug">
                        {hoveredProduct.product.name}
                      </div>
                      <div className="mt-0.5 text-xs text-[#A3B1B8]">
                        {hoveredProduct.product.brand} · {hoveredProduct.product.weight}
                      </div>
                    </div>
                    <div className="font-mono-num text-sm font-bold text-[#FBBF24] shrink-0">
                      {formatCurrency(hoveredProduct.product.price, true)}
                    </div>
                  </div>
                  <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between text-xs">
                    <span className="text-[#CBD5DB]">
                      {isTouchDevice ? 'Tap Pick to add' : 'Press E to pick up'}
                    </span>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.currentTarget.blur();
                        livePlayer.pickRequested = true;
                      }}
                      className="pointer-events-auto px-2 py-0.5 rounded text-[11px] font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: BRAND.primaryColor }}
                    >
                      Pick [E]
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Bottom Area: Checkout Zone Notice, Toast, and Subtle Look Hint */}
        <div className="flex flex-col items-center gap-2 pb-1">
          <AnimatePresence>
            {toast && (
              <motion.div
                key={toast.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.16 }}
                className="px-4 py-2 rounded-md border text-xs font-medium"
                style={{
                  backgroundColor: 'rgba(18, 25, 29, 0.94)',
                  borderColor:
                    toast.tone === 'warning'
                      ? 'rgba(217, 119, 6, 0.55)'
                      : 'rgba(255, 255, 255, 0.16)',
                  color: toast.tone === 'warning' ? '#FCD34D' : '#F5F1E8',
                }}
              >
                {toast.text}
              </motion.div>
            )}
          </AnimatePresence>

          {screen === 'playing' && inCheckoutZone && (
            <div
              className="px-4 py-2.5 rounded-md border border-white/16 text-xs text-[#E8F5F3] flex items-center gap-3 pointer-events-auto"
              style={{ backgroundColor: 'rgba(13, 38, 36, 0.92)' }}
              data-testid="checkout-zone-banner"
            >
              {bill.itemCount === 0 ? (
                <span>
                  POS Checkout Zone · Pick at least one item from the aisles before billing.
                </span>
              ) : (
                <>
                  <span>
                    POS Checkout Zone · {bill.itemCount} item{bill.itemCount > 1 ? 's' : ''} ready ({formatCurrency(bill.grandTotal, true)})
                  </span>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      startCheckout();
                    }}
                    className="px-3 py-1 rounded text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                    style={{ backgroundColor: BRAND.primaryColor }}
                  >
                    Start Billing
                  </button>
                </>
              )}
            </div>
          )}

          {screen === 'playing' && !isTouchDevice && !pointerLocked && (
            <div
              className="hidden sm:block fixed left-5 bottom-4 px-3.5 py-1.5 rounded text-xs text-[#CFD8DD] border border-white/10"
              style={{ backgroundColor: 'rgba(18, 25, 29, 0.82)' }}
            >
              Click store to look · WASD Move · E Pick · Tab Cart · P Pause
            </div>
          )}
        </div>
      </div>

      {/* Focused Pause Modal */}
      <AnimatePresence>
        {screen === 'paused' && (
          <motion.div
            key="pause-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-40 flex items-center justify-center p-4"
            style={{ backgroundColor: 'rgba(12, 17, 20, 0.72)' }}
            role="dialog"
            aria-modal="true"
            aria-label="Store Paused"
          >
            <div
              className="w-full max-w-sm rounded-lg border border-white/14 p-6 text-[#F5F1E8]"
              style={{ backgroundColor: '#161E23' }}
            >
              <h2 className="font-display text-xl font-bold tracking-tight">Store Paused</h2>
              <p className="mt-1 text-xs text-[#9EABB3]">
                {BRAND.storeName} · {bill.itemCount} item{bill.itemCount === 1 ? '' : 's'} in cart
              </p>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="p-3 rounded-md bg-[#1E292F] border border-white/8">
                  <div className="text-[11px] text-[#98A6AE]">Items Picked</div>
                  <div className="mt-1 font-mono-num text-lg font-bold">{bill.itemCount}</div>
                </div>
                <div className="p-3 rounded-md bg-[#1E292F] border border-white/8">
                  <div className="text-[11px] text-[#98A6AE]">Cart Subtotal</div>
                  <div className="mt-1 font-mono-num text-lg font-bold text-[#FBBF24]">
                    {formatCurrency(bill.subtotal, true)}
                  </div>
                </div>
              </div>

              <div className="mt-5 space-y-2.5">
                <div className="flex items-center justify-between py-2 border-b border-white/10 text-sm">
                  <span className="text-[#CBD4D9]">Graphics Quality</span>
                  <button
                    type="button"
                    onClick={toggleGraphicsQuality}
                    className="px-3 py-1 rounded text-xs font-semibold bg-[#243138] hover:bg-[#2D3C45] text-[#F5F1E8] cursor-pointer"
                  >
                    {graphicsQuality === 'high' ? 'High' : 'Low'}
                  </button>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-white/10 text-sm">
                  <span className="text-[#CBD4D9]">Sound Effects</span>
                  <button
                    type="button"
                    onClick={toggleMuted}
                    className="px-3 py-1 rounded text-xs font-semibold bg-[#243138] hover:bg-[#2D3C45] text-[#F5F1E8] cursor-pointer"
                  >
                    {muted ? 'Muted' : 'On'}
                  </button>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={resumeGame}
                  className="w-full py-2.5 rounded-md font-display text-sm font-bold text-white cursor-pointer"
                  style={{ backgroundColor: BRAND.primaryColor }}
                >
                  Resume Shopping
                </button>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearCart();
                      resetPlayer();
                      resumeGame();
                    }}
                    className="py-2 rounded-md text-xs font-semibold text-[#E2E8F0] bg-[#222E35] hover:bg-[#2A3840] cursor-pointer"
                  >
                    Restart Walk
                  </button>
                  <button
                    type="button"
                    onClick={returnToTitle}
                    className="py-2 rounded-md text-xs font-semibold text-[#E2E8F0] bg-[#222E35] hover:bg-[#2A3840] cursor-pointer"
                  >
                    Title Screen
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
