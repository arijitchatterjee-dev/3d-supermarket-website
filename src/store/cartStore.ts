import { create } from 'zustand';
import type { CartItem, FlyToCartEvent, Product } from '../types';
import { MAX_QTY_PER_ITEM, clampItemQuantity } from '../utils/billing';
import { soundEngine } from '../utils/sound';

const ADD_DEBOUNCE_MS = 220;
const FLY_DURATION_MS = 420;
const pendingLandTimers = new Set<number>();

interface AddItemResult {
  readonly added: boolean;
  readonly reason?: 'debounced' | 'max-limit';
}

interface CartState {
  items: readonly CartItem[];
  flyEvents: readonly FlyToCartEvent[];
  lastAddedAt: number;
  lastAddedProductId: string | null;

  addItem: (
    product: Product,
    worldStartPos?: readonly [number, number, number],
  ) => AddItemResult;
  updateQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
  pruneExpiredFlyEvents: (now: number) => void;
}

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  flyEvents: [],
  lastAddedAt: 0,
  lastAddedProductId: null,

  addItem: (product, worldStartPos) => {
    const now = performance.now();
    const state = get();

    // Debounce accidental rapid double-presses on E / Pick button
    if (
      state.lastAddedProductId === product.id &&
      now - state.lastAddedAt < ADD_DEBOUNCE_MS
    ) {
      return { added: false, reason: 'debounced' };
    }

    const existingIndex = state.items.findIndex((i) => i.product.id === product.id);
    if (existingIndex !== -1 && state.items[existingIndex].quantity >= MAX_QTY_PER_ITEM) {
      soundEngine.playLimitTone();
      return { added: false, reason: 'max-limit' };
    }

    const nextItems: CartItem[] =
      existingIndex === -1
        ? [...state.items, { product, quantity: 1 }]
        : state.items.map((item, idx) =>
            idx === existingIndex
              ? { ...item, quantity: clampItemQuantity(item.quantity + 1) }
              : item,
          );

    const nextFlyEvents = worldStartPos
      ? [
          ...state.flyEvents.slice(-5),
          {
            id: `${product.id}-${Math.round(now)}-${Math.random().toString(36).slice(2, 6)}`,
            product,
            startPos: worldStartPos,
            startedAt: now,
            durationMs: FLY_DURATION_MS,
          },
        ]
      : state.flyEvents;

    soundEngine.playPickup();
    // AUDIT FIX: Track landing-cue timers so clearCart() cancels pending audio cleanly
    const timerId = window.setTimeout(() => {
      pendingLandTimers.delete(timerId);
      soundEngine.playCartLand();
    }, Math.round(FLY_DURATION_MS * 0.85));
    pendingLandTimers.add(timerId);

    set({
      items: nextItems,
      flyEvents: nextFlyEvents,
      lastAddedAt: now,
      lastAddedProductId: product.id,
    });

    return { added: true };
  },

  updateQuantity: (productId, quantity) => {
    const clamped = clampItemQuantity(quantity);
    soundEngine.playClick();
    set((state) => ({
      items:
        clamped <= 0
          ? state.items.filter((item) => item.product.id !== productId)
          : state.items.map((item) =>
              item.product.id === productId ? { ...item, quantity: clamped } : item,
            ),
    }));
  },

  removeItem: (productId) => {
    soundEngine.playClick();
    set((state) => ({
      items: state.items.filter((item) => item.product.id !== productId),
    }));
  },

  clearCart: () => {
    pendingLandTimers.forEach((id) => window.clearTimeout(id));
    pendingLandTimers.clear();
    set({ items: [], flyEvents: [], lastAddedProductId: null });
  },

  pruneExpiredFlyEvents: (now) => {
    const current = get().flyEvents;
    if (current.length === 0) return;
    const active = current.filter((ev) => now - ev.startedAt < ev.durationMs + 40);
    if (active.length !== current.length) {
      set({ flyEvents: active });
    }
  },
}));
