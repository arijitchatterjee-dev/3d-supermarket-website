import { useEffect, useRef, useState } from 'react';
import { BRAND } from '../config/brand';
import { useGameStore } from '../store/gameStore';
import { livePlayer } from '../store/playerStore';

const JOYSTICK_RADIUS = 44;

/**
 * Auto-detected mobile touch interface:
 * - Bottom-left virtual thumb joystick (smooth analog movement)
 * - Right-side touch-drag look pad
 * - Prominent "Pick" button enabled when aiming at a shelf product within 2.5m
 * - Compact Sprint toggle
 *
 * AUDIT FIXES:
 * 1. Resets `livePlayer.joyX/Y`, `touchLookDeltaX/Y`, and active touch IDs on
 *    unmount, window blur, visibilitychange, and whenever `screen !== 'playing'`
 *    so opening Cart or entering POS while holding the joystick never causes stuck walk.
 * 2. Updates the joystick knob via direct DOM ref (`translate3d`) instead of React
 *    `useState`, eliminating 60Hz React re-renders during touch movement.
 * 3. Calls `stopPropagation()` on touch pads to avoid conflicts with canvas pointer listeners.
 */
export function MobileControls() {
  const screen = useGameStore((s) => s.screen);
  const isTouchDevice = useGameStore((s) => s.isTouchDevice);
  const hoveredProduct = useGameStore((s) => s.hoveredProduct);

  const [sprinting, setSprinting] = useState(false);

  const knobRef = useRef<HTMLDivElement>(null);
  const joyTouchIdRef = useRef<number | null>(null);
  const joyOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lookTouchIdRef = useRef<number | null>(null);
  const lookLastRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const resetTouchInputs = () => {
    joyTouchIdRef.current = null;
    lookTouchIdRef.current = null;
    livePlayer.joyX = 0;
    livePlayer.joyY = 0;
    livePlayer.touchLookDeltaX = 0;
    livePlayer.touchLookDeltaY = 0;
    if (knobRef.current) {
      knobRef.current.style.transform = 'translate3d(0px, 0px, 0px)';
    }
  };

  // AUDIT FIX: Reset stuck touch vectors whenever gameplay pauses, opens overlays, blurs, or unmounts
  useEffect(() => {
    if (screen !== 'playing') {
      resetTouchInputs();
    }
    const onBlurOrHidden = () => resetTouchInputs();
    window.addEventListener('blur', onBlurOrHidden);
    document.addEventListener('visibilitychange', onBlurOrHidden);
    return () => {
      window.removeEventListener('blur', onBlurOrHidden);
      document.removeEventListener('visibilitychange', onBlurOrHidden);
      resetTouchInputs();
    };
  }, [screen]);

  if (!isTouchDevice || screen !== 'playing') return null;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Right-half invisible touch-drag look surface */}
      <div
        className="absolute right-0 top-16 bottom-36 w-1/2 pointer-events-auto touch-none"
        onTouchStart={(e) => {
          e.stopPropagation();
          if (lookTouchIdRef.current !== null) return;
          const touch = e.changedTouches[0];
          if (!touch || touch.identifier === joyTouchIdRef.current) return;
          lookTouchIdRef.current = touch.identifier;
          lookLastRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchMove={(e) => {
          e.stopPropagation();
          for (let i = 0; i < e.changedTouches.length; i++) {
            const touch = e.changedTouches[i];
            if (touch.identifier === lookTouchIdRef.current) {
              const dx = Math.max(-60, Math.min(60, touch.clientX - lookLastRef.current.x));
              const dy = Math.max(-60, Math.min(60, touch.clientY - lookLastRef.current.y));
              lookLastRef.current = { x: touch.clientX, y: touch.clientY };
              livePlayer.touchLookDeltaX += dx;
              livePlayer.touchLookDeltaY += dy;
            }
          }
        }}
        onTouchEnd={(e) => {
          e.stopPropagation();
          for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === lookTouchIdRef.current) {
              lookTouchIdRef.current = null;
            }
          }
        }}
        onTouchCancel={() => {
          lookTouchIdRef.current = null;
        }}
      />

      {/* Bottom-Left Virtual Joystick */}
      <div
        className="absolute left-5 bottom-6 w-28 h-28 rounded-full border border-white/22 flex items-center justify-center pointer-events-auto touch-none"
        style={{ backgroundColor: 'rgba(18, 25, 29, 0.72)' }}
        onTouchStart={(e) => {
          e.stopPropagation();
          if (joyTouchIdRef.current !== null) return;
          const touch = e.changedTouches[0];
          if (!touch || touch.identifier === lookTouchIdRef.current) return;
          const rect = e.currentTarget.getBoundingClientRect();
          joyTouchIdRef.current = touch.identifier;
          joyOriginRef.current = {
            x: rect.left + rect.width * 0.5,
            y: rect.top + rect.height * 0.5,
          };
        }}
        onTouchMove={(e) => {
          e.stopPropagation();
          for (let i = 0; i < e.changedTouches.length; i++) {
            const touch = e.changedTouches[i];
            if (touch.identifier !== joyTouchIdRef.current) continue;
            const rawDx = touch.clientX - joyOriginRef.current.x;
            const rawDy = touch.clientY - joyOriginRef.current.y;
            const dist = Math.hypot(rawDx, rawDy);
            const clampedDist = Math.min(JOYSTICK_RADIUS, dist);
            const angle = Math.atan2(rawDy, rawDx);
            const nx = Math.cos(angle) * clampedDist;
            const ny = Math.sin(angle) * clampedDist;

            // Mutate DOM transform directly for 0 React re-renders during drag
            if (knobRef.current) {
              knobRef.current.style.transform = `translate3d(${nx}px, ${ny}px, 0px)`;
            }
            livePlayer.joyX = nx / JOYSTICK_RADIUS;
            livePlayer.joyY = -ny / JOYSTICK_RADIUS; // up on screen = forward (+1)
          }
        }}
        onTouchEnd={(e) => {
          e.stopPropagation();
          for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === joyTouchIdRef.current) {
              joyTouchIdRef.current = null;
              if (knobRef.current) {
                knobRef.current.style.transform = 'translate3d(0px, 0px, 0px)';
              }
              livePlayer.joyX = 0;
              livePlayer.joyY = 0;
            }
          }
        }}
        onTouchCancel={() => {
          joyTouchIdRef.current = null;
          if (knobRef.current) {
            knobRef.current.style.transform = 'translate3d(0px, 0px, 0px)';
          }
          livePlayer.joyX = 0;
          livePlayer.joyY = 0;
        }}
        aria-label="Movement joystick"
      >
        <div
          ref={knobRef}
          className="w-11 h-11 rounded-full border border-white/30 will-change-transform"
          style={{
            backgroundColor: BRAND.primaryColor,
            transform: 'translate3d(0px, 0px, 0px)',
          }}
        />
      </div>

      {/* Bottom-Right Pick & Sprint Controls */}
      <div className="absolute right-5 bottom-6 flex flex-col items-end gap-2.5 pointer-events-auto">
        <button
          type="button"
          onTouchStart={(e) => e.stopPropagation()}
          onClick={() => {
            const next = !sprinting;
            setSprinting(next);
            livePlayer.mobileSprinting = next;
          }}
          className="px-4 py-2 rounded-md border text-xs font-semibold text-[#F5F1E8]"
          style={{
            backgroundColor: sprinting ? BRAND.accentColor : 'rgba(18, 25, 29, 0.85)',
            borderColor: 'rgba(255,255,255,0.2)',
          }}
          aria-pressed={sprinting}
        >
          {sprinting ? 'Sprint: On' : 'Sprint'}
        </button>

        <button
          type="button"
          disabled={!hoveredProduct}
          onTouchStart={(e) => e.stopPropagation()}
          onClick={() => {
            livePlayer.pickRequested = true;
          }}
          className="w-20 h-20 rounded-full font-display text-sm font-bold text-white border-2 border-white/25 disabled:opacity-40 transition-transform active:scale-95"
          style={{
            backgroundColor: hoveredProduct ? BRAND.accentColor : 'rgba(18, 25, 29, 0.85)',
          }}
          aria-label="Pick targeted grocery item"
        >
          Pick
        </button>
      </div>
    </div>
  );
}
