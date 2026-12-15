import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BRAND } from '../config/brand';
import { requestCanvasPointerLock } from '../game/Controls';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { QUICK_TOUR_STOPS, livePlayer, usePlayerStore } from '../store/playerStore';
import { calculateBill } from '../utils/billing';
import { formatCurrency } from '../utils/formatCurrency';
import { getProductPricing } from '../utils/pricing';
import { ArrowRightIcon, CartIcon, CompassIcon, PauseIcon, VolumeIcon } from './Icons';
import { Minimap } from './Minimap';

/**
 * Compact FSSAI Veg / Non-Veg dietary square-dot indicator rendered inside the aim tooltip.
 */
function VegDotBadge({ isVeg }: { readonly isVeg: boolean | null }) {
  if (isVeg === null) return null;
  const color = isVeg ? '#22C55E' : '#EF4444';
  return (
    <span
      className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-[2px] shrink-0 bg-white/95"
      style={{ border: `1.5px solid ${color}` }}
      title={isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
      aria-label={isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
    </span>
  );
}

/**
 * Compact 5-star rating strip with one-decimal numeric rating (e.g. 4.8).
 */
function RatingStars({ rating }: { readonly rating: number }) {
  const filledCount = Math.round(rating);
  return (
    <span
      className="inline-flex items-center gap-0.5 text-[11px]"
      aria-label={`Rated ${rating.toFixed(1)} out of 5`}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <svg
          key={star}
          viewBox="0 0 16 16"
          className="w-3 h-3"
          fill={star <= filledCount ? '#FBBF24' : 'rgba(255, 255, 255, 0.2)'}
          aria-hidden="true"
        >
          <path d="M8 1.3l2.06 4.18 4.61.67-3.34 3.25.79 4.6L8 11.83 3.88 14l.79-4.6-3.34-3.25 4.61-.67L8 1.3z" />
        </svg>
      ))}
      <span className="ml-1 font-mono-num font-semibold text-[#E2E8F0]">{rating.toFixed(1)}</span>
    </span>
  );
}

// ============================================================================
// TEMPORARY DEV-ONLY DEBUG OVERLAY (toggle with F3 — safe to delete later)
// ============================================================================
function DevDebugOverlay() {
  const open = useGameStore((s) => s.devDebugOpen);
  const pointerLocked = useGameStore((s) => s.pointerLocked);
  const [snap, setSnap] = useState(() => ({
    hitName: 'none',
    hitDistance: null as number | null,
    hitStatus: 'idle',
    usedAimAssist: false,
    bodyYawDeg: 0,
    lookYawDeg: 0,
    yawDiffDeg: 0,
    isColliding: false,
    stuckTimer: 0,
  }));

  useEffect(() => {
    if (!open) return;
    const radToDeg = (r: number) => Math.round(((r * 180) / Math.PI) * 10) / 10;
    const timer = window.setInterval(() => {
      let diff = livePlayer.lookYaw - livePlayer.bodyYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      setSnap({
        hitName: livePlayer.debugRay.hitName,
        hitDistance: livePlayer.debugRay.hitDistance,
        hitStatus: livePlayer.debugRay.hitStatus,
        usedAimAssist: livePlayer.debugRay.usedAimAssist,
        bodyYawDeg: radToDeg(livePlayer.bodyYaw),
        lookYawDeg: radToDeg(livePlayer.lookYaw),
        yawDiffDeg: radToDeg(diff),
        isColliding: livePlayer.isColliding,
        stuckTimer: Math.round(livePlayer.stuckTimer * 1000),
      });
    }, 80);
    return () => window.clearInterval(timer);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed left-4 top-32 z-40 pointer-events-none rounded-md border border-amber-400/40 px-3 py-2.5 font-mono-num text-[11px] leading-relaxed text-[#E5EDF2] min-w-[260px]"
      style={{ backgroundColor: 'rgba(11, 16, 20, 0.92)' }}
      data-testid="dev-debug-overlay"
    >
      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300 border-b border-white/12 pb-1 mb-1.5">
        TEMP DEV DEBUG [F3 to hide]
      </div>
      <div>
        Ray Hit: <span className="text-white font-semibold">{snap.hitName}</span>
        {snap.usedAimAssist ? <span className="text-teal-300"> [cone]</span> : null}
      </div>
      <div>
        Distance:{' '}
        <span className="text-white">
          {snap.hitDistance !== null ? `${snap.hitDistance.toFixed(2)}m` : '—'}
        </span>{' '}
        <span className="text-[#9AA8B1]">({snap.hitStatus})</span>
      </div>
      <div>
        Pointer Lock:{' '}
        <span className={pointerLocked ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
          {pointerLocked ? 'LOCKED' : 'UNLOCKED'}
        </span>
      </div>
      <div>
        lookYaw: <span className="text-white">{snap.lookYawDeg}°</span> · bodyYaw:{' '}
        <span className="text-white">{snap.bodyYawDeg}°</span> (Δ {snap.yawDiffDeg}°)
      </div>
      <div>
        Colliding:{' '}
        <span className={snap.isColliding ? 'text-rose-400 font-semibold' : 'text-emerald-300'}>
          {snap.isColliding ? 'YES' : 'NO'}
        </span>
        {snap.stuckTimer > 0 ? <span className="text-amber-300"> · stuck {snap.stuckTimer}ms</span> : null}
      </div>
    </div>
  );
}
// ============================================================================
// END TEMPORARY DEV-ONLY DEBUG OVERLAY
// ============================================================================

/**
 * Unobtrusive first-person supermarket HUD keeping >85% of the viewport clear:
 * - Top-left: brand wordmark + live store zone indicator + Quick Tour
 * - Top-right: animated Cart badge (count + subtotal), Mute / Pause buttons, and Minimap
 * - Center: two-tone high-contrast HTML crosshair (3px white dot + 1px dark outline)
 *   with idle, pickable (brand teal ring + rich product tooltip), out-of-range ("Move closer"),
 *   and out-of-stock (red) states
 * - Centered "Click to play" prompt whenever desktop pointer lock is inactive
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

  const productDepleted = hoveredProduct !== null && hoveredProduct.product.stock <= 0;
  const hoverStatus = productDepleted ? 'out-of-stock' : (hoveredProduct?.status ?? 'idle');
  const isPickable = hoverStatus === 'pickable';
  const isOutOfRange = hoverStatus === 'out-of-range';
  const isOutOfStock = hoverStatus === 'out-of-stock';
  const hoveredPricing = hoveredProduct ? getProductPricing(hoveredProduct.product) : null;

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
        data-crosshair-state={hoverStatus}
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

        {/* Always-Centered High-Contrast HTML Crosshair & Rich Product Tooltip */}
        {screen === 'playing' && (
          <div
            className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none flex flex-col items-center"
            data-testid="crosshair-overlay"
          >
            {/* Outer expanding ring + Two-tone center dot (3px white dot + 1px dark outline) */}
            <div
              className="relative flex items-center justify-center transition-all duration-150"
              style={{
                width: isPickable ? 22 : isOutOfStock ? 20 : isOutOfRange ? 14 : 11,
                height: isPickable ? 22 : isOutOfStock ? 20 : isOutOfRange ? 14 : 11,
                borderRadius: '9999px',
                border: isPickable
                  ? `2px solid ${BRAND.primaryColor}`
                  : isOutOfStock
                    ? '2px solid #EF4444'
                    : isOutOfRange
                      ? '1.5px solid rgba(255, 255, 255, 0.45)'
                      : '1px solid rgba(11, 15, 19, 0.35)',
                backgroundColor: isPickable
                  ? 'rgba(15, 118, 110, 0.22)'
                  : isOutOfStock
                    ? 'rgba(239, 68, 68, 0.22)'
                    : 'transparent',
                opacity: isOutOfRange ? 0.55 : 1,
                boxShadow: isPickable
                  ? '0 0 0 1px rgba(10, 14, 18, 0.7)'
                  : isOutOfStock
                    ? '0 0 0 1px rgba(10, 14, 18, 0.8)'
                    : 'none',
              }}
            >
              {/* Core 3px white dot with 1px dark outline for readability on any background */}
              <span
                className="block rounded-full"
                style={{
                  width: 3,
                  height: 3,
                  backgroundColor: isOutOfStock ? '#FCA5A5' : '#FFFFFF',
                  boxShadow: '0 0 0 1px rgba(10, 14, 18, 0.95)',
                }}
              />
            </div>

            {/* Rich Aim Tooltip: Pickable / Out-of-Stock (red) / Out-of-Range ("Move closer") */}
            <AnimatePresence>
              {hoveredProduct && hoveredPricing && (isPickable || isOutOfStock) && (
                <motion.div
                  key={`${isOutOfStock ? 'oos' : 'pick'}-${hoveredProduct.slotId}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.12 }}
                  className="mt-4 px-4 py-3 rounded-md border text-left w-[286px]"
                  style={{
                    backgroundColor: isOutOfStock
                      ? 'rgba(38, 14, 16, 0.95)'
                      : 'rgba(16, 22, 26, 0.95)',
                    borderColor: isOutOfStock
                      ? 'rgba(239, 68, 68, 0.55)'
                      : 'rgba(94, 234, 212, 0.4)',
                  }}
                  data-testid={isOutOfStock ? 'out-of-stock-tooltip' : 'product-tooltip'}
                >
                  {/* Header: Veg Dot + Name + Tag */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <div className="mt-0.5">
                        <VegDotBadge isVeg={hoveredProduct.product.isVeg} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-display text-sm font-bold text-[#F7F4ED] leading-snug">
                          {hoveredProduct.product.name}
                        </div>
                        <div className="mt-0.5 text-xs text-[#A3B1B8]">
                          {hoveredProduct.product.brand} · {hoveredProduct.product.size}
                        </div>
                      </div>
                    </div>
                    {hoveredProduct.product.tags[0] && !isOutOfStock && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide shrink-0 bg-amber-400/18 text-amber-300 border border-amber-400/30">
                        {hoveredProduct.product.tags[0]}
                      </span>
                    )}
                  </div>

                  {/* Rating Stars Row */}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <RatingStars rating={hoveredProduct.product.rating} />
                    <span className="font-mono-num text-[11px] text-[#98A8B2]">
                      {hoveredPricing.unitPriceLabel}
                    </span>
                  </div>

                  {/* Pricing Row: Selling Price + MRP struck through + Discount Badge */}
                  <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                    <span className="font-mono-num text-lg font-bold text-[#5EEAD4] leading-none">
                      {formatCurrency(hoveredPricing.price, true)}
                    </span>
                    {hoveredPricing.discountPercent > 0 && (
                      <>
                        <span className="font-mono-num text-xs text-[#8D9CA6] line-through">
                          {formatCurrency(hoveredPricing.mrp, true)}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                          {hoveredPricing.discountPercent}% OFF
                        </span>
                      </>
                    )}
                  </div>

                  {/* Action / Stock Footer */}
                  {isOutOfStock ? (
                    <div className="mt-2.5 pt-2 border-t border-red-400/25 flex items-center justify-between text-xs">
                      <span className="font-bold text-red-300">Out of stock</span>
                      <span className="text-[11px] text-red-200/80">
                        {productDepleted ? 'Currently unavailable' : 'Max 10 in cart'}
                      </span>
                    </div>
                  ) : (
                    <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center justify-between text-xs">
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
                  )}
                </motion.div>
              )}

              {hoveredProduct && isOutOfRange && (
                <motion.div
                  key={`range-${hoveredProduct.slotId}`}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.1 }}
                  className="mt-3.5 px-3 py-1.5 rounded-md border border-white/15 text-center"
                  style={{ backgroundColor: 'rgba(16, 22, 26, 0.84)' }}
                  data-testid="out-of-range-tooltip"
                >
                  <div className="text-xs font-semibold text-[#D5DEE4]">Move closer</div>
                  <div className="text-[11px] text-[#97A6AF]">
                    {hoveredProduct.product.name} · {hoveredProduct.distance.toFixed(1)}m
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Centered "Click to play" Pointer-Lock Prompt (desktop unlocked state, normal cursor) */}
        {screen === 'playing' && !isTouchDevice && !pointerLocked && !hoveredProduct && (
          <div className="fixed left-1/2 top-[60%] -translate-x-1/2 -translate-y-1/2 z-25 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                requestCanvasPointerLock();
              }}
              className="px-5 py-2.5 rounded-md border border-white/22 text-sm font-display font-semibold text-[#F7F4ED] hover:border-white/45 transition-colors cursor-pointer flex items-center gap-2.5"
              style={{ backgroundColor: 'rgba(16, 22, 26, 0.9)' }}
              data-testid="click-to-play-overlay"
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: BRAND.primaryColor }}
              />
              <span>Click to play</span>
              <span className="text-xs font-normal text-[#9FAEB7]">(Lock mouse)</span>
            </button>
          </div>
        )}

        {/* Bottom Area: Checkout Zone Notice, Toast, and Subtle Controls Key */}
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
              WASD Move · Mouse Look · E Pick · Tab Cart · P Pause · F3 Debug
            </div>
          )}
        </div>
      </div>

      {/* TEMPORARY Dev-Only F3 Debug Overlay */}
      <DevDebugOverlay />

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
