import { create } from 'zustand';
import { BRAND } from '../config/brand';
import type {
  CheckoutPhase,
  GameScreen,
  GraphicsQuality,
  HoveredProductInfo,
  PaymentMode,
  ReceiptData,
} from '../types';
import { calculateBill, calculateCashChange, generateBillNumber } from '../utils/billing';
import { soundEngine } from '../utils/sound';
import { detectSoftwareWebGL, detectTouchDevice } from '../utils/webgl';
import { useCartStore } from './cartStore';

interface ToastMessage {
  readonly id: number;
  readonly text: string;
  readonly tone: 'info' | 'warning';
}

interface GameState {
  screen: GameScreen;
  loadingProgress: number;
  loadingStage: string;
  graphicsQuality: GraphicsQuality;
  isSoftwareGl: boolean;
  isTouchDevice: boolean;
  muted: boolean;
  pointerLocked: boolean;
  hoveredProduct: HoveredProductInfo | null;
  inCheckoutZone: boolean;
  checkoutSuppressedUntilExit: boolean;
  toast: ToastMessage | null;
  webglLost: boolean;
  // TEMPORARY dev-only F3 debug overlay flag (safe to remove later)
  devDebugOpen: boolean;

  // Phase 3: POS Checkout & Receipt state
  checkoutPhase: CheckoutPhase;
  scannedLineCount: number;
  lastScanPulseAt: number;
  appliedCoupon: string | null;
  paymentMode: PaymentMode;
  receiptData: ReceiptData | null;

  // Phase 3: Guided 3-step onboarding (0 = Move, 1 = Pick, 2 = POS, 3 = Complete)
  onboardingStep: number;
  onboardingDismissed: boolean;

  setLoadingProgress: (progress: number, stage: string) => void;
  finishLoading: (autostart: boolean) => void;
  startGame: () => void;
  openCart: () => void;
  closeCart: () => void;
  pauseGame: () => void;
  resumeGame: () => void;
  returnToTitle: () => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  toggleGraphicsQuality: () => void;
  toggleMuted: () => void;
  setPointerLocked: (locked: boolean) => void;
  setHoveredProduct: (info: HoveredProductInfo | null) => void;
  setInCheckoutZone: (inside: boolean) => void;
  showToast: (text: string, tone?: 'info' | 'warning') => void;
  setWebglLost: (lost: boolean) => void;
  toggleDevDebug: () => void;

  // POS Checkout actions
  startCheckout: () => boolean;
  advanceScanLine: (totalLines: number) => void;
  skipScanning: (totalLines: number) => void;
  setAppliedCoupon: (code: string | null) => void;
  setPaymentMode: (mode: PaymentMode) => void;
  beginPaymentProcessing: () => void;
  finalizePayment: (cashTendered?: number) => void;
  cancelCheckout: () => void;
  shopAgain: () => void;

  // Onboarding actions
  advanceOnboardingTo: (step: number) => void;
  dismissOnboarding: () => void;
}

let toastTimer: number | null = null;
let receiptTransitionTimer: number | null = null;
const initialSoftwareGl = detectSoftwareWebGL();
const initialTouch = detectTouchDevice();

export const useGameStore = create<GameState>((set, get) => ({
  screen: 'loading',
  loadingProgress: 0,
  loadingStage: 'Preparing floorplan',
  graphicsQuality: initialSoftwareGl || initialTouch ? 'low' : 'high',
  isSoftwareGl: initialSoftwareGl,
  isTouchDevice: initialTouch,
  muted: false,
  pointerLocked: false,
  hoveredProduct: null,
  inCheckoutZone: false,
  checkoutSuppressedUntilExit: false,
  toast: null,
  webglLost: false,
  devDebugOpen: false,

  checkoutPhase: 'scanning',
  scannedLineCount: 0,
  lastScanPulseAt: 0,
  appliedCoupon: null,
  paymentMode: 'UPI',
  receiptData: null,

  onboardingStep: 0,
  onboardingDismissed: false,

  setLoadingProgress: (progress, stage) =>
    set({ loadingProgress: Math.min(100, Math.max(0, progress)), loadingStage: stage }),

  finishLoading: (autostart) =>
    set({
      loadingProgress: 100,
      loadingStage: 'Store Ready',
      screen: autostart ? 'playing' : 'title',
    }),

  startGame: () => set({ screen: 'playing', hoveredProduct: null }),

  openCart: () => {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    set({ screen: 'cart', pointerLocked: false });
  },

  closeCart: () => set({ screen: 'playing' }),

  pauseGame: () => {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    set({ screen: 'paused', pointerLocked: false });
  },

  resumeGame: () => set({ screen: 'playing' }),

  returnToTitle: () => {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    set({
      screen: 'title',
      pointerLocked: false,
      hoveredProduct: null,
      checkoutSuppressedUntilExit: false,
    });
  },

  setGraphicsQuality: (quality) => set({ graphicsQuality: quality }),

  toggleGraphicsQuality: () =>
    set((state) => ({
      graphicsQuality: state.graphicsQuality === 'high' ? 'low' : 'high',
    })),

  toggleMuted: () => {
    const next = !get().muted;
    soundEngine.setMuted(next);
    set({ muted: next });
  },

  setPointerLocked: (locked) => set({ pointerLocked: locked }),

  setHoveredProduct: (info) => {
    const prev = get().hoveredProduct;
    if (
      prev?.slotId === info?.slotId &&
      prev?.product.id === info?.product.id &&
      prev?.status === info?.status
    ) {
      return;
    }
    set({ hoveredProduct: info });
  },

  setInCheckoutZone: (inside) => {
    const state = get();
    if (state.inCheckoutZone === inside) return;

    // Clear suppression once the player steps back out of the checkout lane
    const nextSuppressed = inside ? state.checkoutSuppressedUntilExit : false;
    set({
      inCheckoutZone: inside,
      checkoutSuppressedUntilExit: nextSuppressed,
    });

    // Entering the glowing checkout zone with a non-empty cart smoothly starts POS checkout
    if (
      inside &&
      !nextSuppressed &&
      state.screen === 'playing' &&
      useCartStore.getState().items.length > 0
    ) {
      get().startCheckout();
    }
  },

  showToast: (text, tone = 'info') => {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    const id = Date.now();
    set({ toast: { id, text, tone } });
    toastTimer = window.setTimeout(() => {
      if (get().toast?.id === id) {
        set({ toast: null });
      }
    }, 2400);
  },

  setWebglLost: (lost) => set({ webglLost: lost }),
  toggleDevDebug: () => set((state) => ({ devDebugOpen: !state.devDebugOpen })),

  startCheckout: () => {
    const items = useCartStore.getState().items;
    if (items.length === 0) {
      soundEngine.playLimitTone();
      get().showToast('Add at least 1 product before checking out.', 'warning');
      return false;
    }
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    set({
      screen: 'checkout',
      pointerLocked: false,
      hoveredProduct: null,
      checkoutPhase: 'scanning',
      scannedLineCount: 0,
      lastScanPulseAt: 0,
      appliedCoupon: null,
      paymentMode: 'UPI',
      onboardingStep: 3,
      onboardingDismissed: true,
    });
    return true;
  },

  advanceScanLine: (totalLines) => {
    const state = get();
    if (state.screen !== 'checkout' || state.checkoutPhase !== 'scanning') return;
    const nextCount = Math.min(totalLines, state.scannedLineCount + 1);
    soundEngine.playScanBeep();
    set({
      scannedLineCount: nextCount,
      lastScanPulseAt: performance.now(),
      checkoutPhase: nextCount >= totalLines ? 'review' : 'scanning',
    });
  },

  skipScanning: (totalLines) => {
    soundEngine.playClick();
    set({
      scannedLineCount: totalLines,
      checkoutPhase: 'review',
    });
  },

  setAppliedCoupon: (code) => set({ appliedCoupon: code }),

  setPaymentMode: (mode) => {
    soundEngine.playClick();
    set({ paymentMode: mode });
  },

  beginPaymentProcessing: () => {
    soundEngine.playClick();
    set({ checkoutPhase: 'processing' });
  },

  finalizePayment: (cashTendered) => {
    const state = get();
    const items = useCartStore.getState().items;
    const bill = calculateBill(items, state.appliedCoupon);
    const cashInfo =
      state.paymentMode === 'Cash' && cashTendered !== undefined
        ? calculateCashChange(bill.grandTotal, cashTendered)
        : null;

    const receipt: ReceiptData = {
      billNumber: generateBillNumber(BRAND.logoText),
      timestampIso: new Date().toISOString(),
      cashierName: 'Ananya S.',
      laneNumber: 1,
      paymentMode: state.paymentMode,
      cashTendered: cashInfo ? cashTendered : undefined,
      cashChange: cashInfo ? cashInfo.change : undefined,
      bill,
    };

    soundEngine.playPaymentSuccess();
    set({
      checkoutPhase: 'success',
      receiptData: receipt,
    });

    // AUDIT FIX: Track receipt transition timeout so cancel/reset never triggers stale transitions
    if (receiptTransitionTimer !== null) {
      window.clearTimeout(receiptTransitionTimer);
    }
    receiptTransitionTimer = window.setTimeout(() => {
      receiptTransitionTimer = null;
      if (get().screen === 'checkout' && get().checkoutPhase === 'success') {
        set({ screen: 'receipt' });
      }
    }, 900);
  },

  cancelCheckout: () => {
    if (receiptTransitionTimer !== null) {
      window.clearTimeout(receiptTransitionTimer);
      receiptTransitionTimer = null;
    }
    soundEngine.playClick();
    set({
      screen: 'playing',
      checkoutPhase: 'scanning',
      scannedLineCount: 0,
      checkoutSuppressedUntilExit: true,
    });
  },

  shopAgain: () => {
    if (receiptTransitionTimer !== null) {
      window.clearTimeout(receiptTransitionTimer);
      receiptTransitionTimer = null;
    }
    useCartStore.getState().clearCart();
    set({
      screen: 'playing',
      hoveredProduct: null,
      inCheckoutZone: false,
      checkoutSuppressedUntilExit: false,
      checkoutPhase: 'scanning',
      scannedLineCount: 0,
      appliedCoupon: null,
      paymentMode: 'UPI',
      receiptData: null,
      onboardingStep: 3,
      onboardingDismissed: true,
    });
  },

  advanceOnboardingTo: (step) =>
    set((state) =>
      step > state.onboardingStep
        ? {
            onboardingStep: step,
            onboardingDismissed: step >= 3 ? true : state.onboardingDismissed,
          }
        : state,
    ),

  dismissOnboarding: () => set({ onboardingDismissed: true, onboardingStep: 3 }),
}));
