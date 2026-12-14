import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { useGameStore } from '../store/gameStore';
import { livePlayer } from '../store/playerStore';

/**
 * Shared held-key map read inside useFrame at 60Hz with zero React overhead.
 */
export const heldKeys = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  sprint: false,
};

/**
 * Pending desktop look deltas consumed inside Player's useFrame.
 * Look yaw (`lookYaw`) is ALWAYS free and never blocked by cart collision.
 */
export const pendingLook = {
  yawDelta: 0,
  pitchDelta: 0,
};

let activeCanvasElement: HTMLCanvasElement | null = null;

/**
 * Requests pointer lock on the active WebGL canvas cleanly (callable from the
 * centered "Click to play" overlay as well as direct canvas clicks).
 */
export function requestCanvasPointerLock(): void {
  const dom = activeCanvasElement;
  if (!dom || document.pointerLockElement === dom) return;
  if (typeof dom.requestPointerLock !== 'function') return;
  try {
    const maybePromise = dom.requestPointerLock() as unknown as Promise<void> | undefined;
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {
        // Sandboxed iframes or rapid re-lock cooldowns may reject PointerLock; drag-look remains active
      });
    }
  } catch {
    // Graceful fallback to drag-look
  }
}

export function clearHeldKeys(): void {
  heldKeys.forward = false;
  heldKeys.backward = false;
  heldKeys.left = false;
  heldKeys.right = false;
  heldKeys.sprint = false;
  pendingLook.yawDelta = 0;
  pendingLook.pitchDelta = 0;
}

const MOUSE_SENSITIVITY = 0.0022;
const DRAG_SENSITIVITY = 0.0036;

/**
 * Desktop & fallback drag-look input controller:
 * - WASD / Arrow keys + Shift sprint on `window`
 * - PointerLock mouse-look with full `pointerlockchange` & `pointerlockerror` handling
 * - Click-drag look fallback when PointerLock is unavailable
 * - `KeyE` pick (ignores form inputs & key-repeat), `Tab` cart, `P`/`Esc` pause, `M` mute, `F3` dev debug
 */
export function Controls() {
  const { gl } = useThree();
  const screen = useGameStore((s) => s.screen);

  // Clear held movement keys whenever gameplay pauses or opens UI
  useEffect(() => {
    if (screen !== 'playing') {
      clearHeldKeys();
      livePlayer.pickRequested = false;
    }
  }, [screen]);

  useEffect(() => {
    const dom = gl.domElement;
    activeCanvasElement = dom;
    let dragging = false;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let pointerLockGraceUntil = 0;

    const applyLookDelta = (dx: number, dy: number, sensitivity: number) => {
      pendingLook.yawDelta -= dx * sensitivity;
      pendingLook.pitchDelta -= dy * sensitivity;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // Never intercept typing inside form inputs (e.g., POS coupon or cash fields)
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        if (e.code === 'Escape') {
          target.blur();
        }
        return;
      }

      const store = useGameStore.getState();

      // TEMPORARY dev-only F3 debug overlay toggle (safe to remove later)
      if (e.code === 'F3' && !e.repeat) {
        e.preventDefault();
        store.toggleDevDebug();
        return;
      }

      // Allow Enter or Space on the Title screen to enter the store immediately
      if (store.screen === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        store.startGame();
        return;
      }

      // Mute toggle works anywhere once loaded
      if (e.code === 'KeyM' && !e.repeat && store.screen !== 'loading') {
        store.toggleMuted();
        return;
      }

      // Tab toggles the Cart Panel cleanly without shifting browser focus
      if (e.code === 'Tab' && !e.repeat) {
        if (store.screen === 'playing') {
          e.preventDefault();
          clearHeldKeys();
          store.openCart();
          return;
        }
        if (store.screen === 'cart') {
          e.preventDefault();
          store.closeCart();
          return;
        }
      }

      // Pause / resume via P or Escape
      if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) {
        if (store.screen === 'cart') {
          e.preventDefault();
          store.closeCart();
          return;
        }
        if (store.screen === 'paused') {
          e.preventDefault();
          store.resumeGame();
          return;
        }
        if (store.screen === 'playing' && e.code === 'KeyP') {
          e.preventDefault();
          clearHeldKeys();
          store.pauseGame();
          return;
        }
      }

      if (store.screen !== 'playing') return;

      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          heldKeys.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          heldKeys.backward = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          heldKeys.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          heldKeys.right = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          heldKeys.sprint = true;
          break;
        case 'KeyE':
          // Strict KeyE handling: ignore key-repeat; 150ms debounce enforced in Interaction.tsx
          if (!e.repeat) {
            livePlayer.pickRequested = true;
          }
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          heldKeys.forward = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          heldKeys.backward = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          heldKeys.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          heldKeys.right = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          heldKeys.sprint = false;
          break;
      }
    };

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === dom;
      useGameStore.getState().setPointerLocked(locked);
      if (locked) {
        // Ignore the synthetic movement spike browsers emit on the frame PointerLock engages
        pointerLockGraceUntil = performance.now() + 90;
      } else {
        // Always clear held movement keys & drag state on PointerLock exit (Esc / Alt+Tab)
        clearHeldKeys();
        dragging = false;
      }
    };

    const onPointerLockError = () => {
      // Handle browser pointer lock denials (e.g. rapid re-click right after Esc or iframe restriction)
      useGameStore.getState().setPointerLocked(false);
      dragging = false;
    };

    const onMouseMove = (e: MouseEvent) => {
      const store = useGameStore.getState();
      if (store.screen !== 'playing' || store.isTouchDevice) return;

      if (document.pointerLockElement === dom) {
        if (performance.now() < pointerLockGraceUntil) return;
        const dx = Math.max(-60, Math.min(60, e.movementX));
        const dy = Math.max(-60, Math.min(60, e.movementY));
        applyLookDelta(dx, dy, MOUSE_SENSITIVITY);
      } else if (dragging) {
        const dx = Math.max(-80, Math.min(80, e.clientX - lastPointerX));
        const dy = Math.max(-80, Math.min(80, e.clientY - lastPointerY));
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        applyLookDelta(dx, dy, DRAG_SENSITIVITY);
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      const store = useGameStore.getState();
      if (store.screen !== 'playing' || store.isTouchDevice || e.button !== 0) return;

      dragging = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      requestCanvasPointerLock();
    };

    const onMouseUp = () => {
      dragging = false;
    };

    const onBlurOrHidden = () => {
      clearHeldKeys();
      dragging = false;
      livePlayer.pickRequested = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('blur', onBlurOrHidden);
    document.addEventListener('visibilitychange', onBlurOrHidden);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    document.addEventListener('pointerlockerror', onPointerLockError);
    dom.addEventListener('mousedown', onMouseDown);

    return () => {
      if (activeCanvasElement === dom) {
        activeCanvasElement = null;
      }
      clearHeldKeys();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', onBlurOrHidden);
      document.removeEventListener('visibilitychange', onBlurOrHidden);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      document.removeEventListener('pointerlockerror', onPointerLockError);
      dom.removeEventListener('mousedown', onMouseDown);
    };
  }, [gl]);

  return null;
}
