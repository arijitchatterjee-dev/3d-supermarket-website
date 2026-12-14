import { AnimatePresence, motion } from 'framer-motion';
import { BRAND } from '../config/brand';
import { useGameStore } from '../store/gameStore';
import { BrandCrest } from './Icons';

/**
 * Asymmetric editorial Start Screen anchored on the left third over the live
 * cinematic 3D camera drift through the supermarket.
 */
export function StartScreen() {
  const screen = useGameStore((s) => s.screen);
  const startGame = useGameStore((s) => s.startGame);
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const toggleGraphicsQuality = useGameStore((s) => s.toggleGraphicsQuality);
  const isTouchDevice = useGameStore((s) => s.isTouchDevice);

  return (
    <AnimatePresence>
      {screen === 'title' && (
        <motion.div
          key="start-screen"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="fixed inset-0 z-30 flex flex-col justify-between p-6 sm:p-10 lg:p-14"
          style={{
            background:
              'linear-gradient(90deg, rgba(16, 22, 26, 0.88) 0%, rgba(16, 22, 26, 0.62) 44%, rgba(16, 22, 26, 0.14) 100%)',
          }}
        >
          {/* Top-left subtle brand identifier */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandCrest className="w-10 h-10 shrink-0" />
              <div>
                <div className="font-display text-sm font-bold tracking-wider text-[#F5F1E8]">
                  {BRAND.logoText}
                </div>
                <div className="text-xs text-[#A9B7BE]">{BRAND.storeAddress}</div>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleGraphicsQuality}
              className="px-3.5 py-2 text-xs font-medium text-[#E6E2D9] bg-[#182227]/90 border border-white/15 rounded-md hover:bg-[#223037] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label={`Switch graphics quality, currently ${graphicsQuality}`}
            >
              Graphics: {graphicsQuality === 'high' ? 'High' : 'Low'}
            </button>
          </div>

          {/* Left-Third Editorial Title Lockup & Single Primary Action */}
          <div className="max-w-lg my-auto">
            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-[#F7F4ED] leading-[1.06] [text-wrap:balance]">
              {BRAND.storeName}
            </h1>
            <p className="mt-4 text-base sm:text-lg text-[#D5D1C8] leading-relaxed max-w-md">
              {BRAND.tagline}. Walk five stocked aisles, inspect everyday Indian groceries, and fill your cart in real time.
            </p>

            <div className="mt-4 flex items-center gap-2.5 text-xs text-[#B3BEC4]">
              <span>5 Aisles</span>
              <span aria-hidden="true">·</span>
              <span>24 Indian Groceries</span>
              <span aria-hidden="true">·</span>
              <span>Artisan Bakery</span>
              <span aria-hidden="true">·</span>
              <span>INR &amp; GST</span>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                data-start="true"
                onClick={(e) => {
                  e.currentTarget.blur();
                  startGame();
                }}
                className="px-7 py-3.5 rounded-md font-display text-sm font-bold tracking-wide text-white transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
                style={{ backgroundColor: BRAND.primaryColor }}
              >
                Enter Store
              </button>
              <span className="text-xs text-[#A8B4BA]">
                Press Enter or Space to start
              </span>
            </div>
          </div>

          {/* Flat Single-Line Control Hint in Bottom Safe Margin */}
          <div className="text-xs text-[#B4BEC4] tracking-wide">
            {isTouchDevice ? (
              <span>Joystick Move · Drag to Look · Tap Pick within 2.5m · Cart to Review</span>
            ) : (
              <span>
                WASD / Arrows Move · Click &amp; Mouse Look · E Pick Up · Shift Sprint · Tab Cart · Esc Pause
              </span>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
