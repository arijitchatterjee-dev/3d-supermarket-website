import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BRAND } from '../config/brand';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import type { PaymentMode } from '../types';
import {
  calculateBill,
  calculateCashChange,
  validateCoupon,
} from '../utils/billing';
import { formatCurrency } from '../utils/formatCurrency';
import { soundEngine } from '../utils/sound';
import { CheckCircleIcon } from './Icons';
import { computeScanIntervalMs } from '../characters/kinematics';

const PAYMENT_PROCESSING_MS = 2000;
const PAYMENT_MODES: readonly PaymentMode[] = ['UPI', 'Card', 'Cash'];

/**
 * Deterministic 21x21 procedural SVG QR matrix for the simulated UPI payment view.
 * Produces an authentic-looking QR layout with three finder squares and data modules
 * seeded from the brand + payable amount so no external image assets are needed.
 */
function SimulatedUpiQr({ seed }: { readonly seed: string }) {
  const modules = useMemo(() => {
    const size = 21;
    const grid: boolean[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => false),
    );

    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 7; r += 1) {
        for (let c = 0; c < 7; c += 1) {
          const border = r === 0 || r === 6 || c === 0 || c === 6;
          const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[r0 + r][c0 + c] = border || core;
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    let hash = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const inTopLeft = r < 8 && c < 8;
        const inTopRight = r < 8 && c >= size - 8;
        const inBottomLeft = r >= size - 8 && c < 8;
        const inCenter = r >= 8 && r <= 12 && c >= 8 && c <= 12;
        if (inTopLeft || inTopRight || inBottomLeft || inCenter) continue;
        hash = Math.imul(hash ^ (r * 31 + c * 17), 16777619);
        grid[r][c] = (hash & 1) === 1;
      }
    }

    return grid;
  }, [seed]);

  return (
    <div className="p-2.5 bg-white rounded-md border border-[#D8D3C6] inline-flex items-center justify-center relative shrink-0">
      <svg
        viewBox="0 0 21 21"
        className="w-28 h-28"
        shapeRendering="crispEdges"
        role="img"
        aria-label="Simulated UPI payment QR code"
      >
        <rect width="21" height="21" fill="#FFFFFF" />
        {modules.map((row, r) =>
          row.map((on, c) =>
            on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#141A1E" /> : null,
          ),
        )}
        <rect x="8.2" y="8.2" width="4.6" height="4.6" rx="0.8" fill={BRAND.primaryColor} />
        <rect x="9.6" y="9.6" width="1.8" height="1.8" rx="0.3" fill="#F5F1E8" />
      </svg>
    </div>
  );
}

/**
 * Interactive POS Billing Terminal displayed on the right side of the viewport
 * during checkout so the player can watch the 3D Cashier NPC scan items on the
 * conveyor belt while totals, GST, coupon discounts, and payment run live.
 */
export function POSScreen() {
  const screen = useGameStore((s) => s.screen);
  const checkoutPhase = useGameStore((s) => s.checkoutPhase);
  const scannedLineCount = useGameStore((s) => s.scannedLineCount);
  const appliedCoupon = useGameStore((s) => s.appliedCoupon);
  const paymentMode = useGameStore((s) => s.paymentMode);

  const advanceScanLine = useGameStore((s) => s.advanceScanLine);
  const skipScanning = useGameStore((s) => s.skipScanning);
  const setAppliedCoupon = useGameStore((s) => s.setAppliedCoupon);
  const setPaymentMode = useGameStore((s) => s.setPaymentMode);
  const beginPaymentProcessing = useGameStore((s) => s.beginPaymentProcessing);
  const finalizePayment = useGameStore((s) => s.finalizePayment);
  const cancelCheckout = useGameStore((s) => s.cancelCheckout);

  const items = useCartStore((s) => s.items);

  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponMessage, setCouponMessage] = useState<string | null>(null);
  const [cashTenderedStr, setCashTenderedStr] = useState('');

  // Reset local form inputs each time checkout starts fresh
  useEffect(() => {
    if (screen === 'checkout' && checkoutPhase === 'scanning' && scannedLineCount === 0) {
      setCouponInput('');
      setCouponError(null);
      setCouponMessage(null);
      setCashTenderedStr('');
    }
  }, [screen, checkoutPhase, scannedLineCount]);

  // Cashier scans items one-by-one with a beep + counter; long carts speed up smoothly (<= 12s total)
  useEffect(() => {
    if (screen !== 'checkout' || checkoutPhase !== 'scanning') return;
    if (items.length === 0) return;

    const timer = window.setTimeout(() => {
      advanceScanLine(items.length);
    }, computeScanIntervalMs(items.length));

    return () => window.clearTimeout(timer);
  }, [screen, checkoutPhase, scannedLineCount, items.length, advanceScanLine]);

  // 2-second simulated payment processing sequence before approved confirmation
  useEffect(() => {
    if (screen !== 'checkout' || checkoutPhase !== 'processing') return;

    const parsedCash = Number.parseFloat(cashTenderedStr);
    const timer = window.setTimeout(() => {
      finalizePayment(
        paymentMode === 'Cash' && Number.isFinite(parsedCash) ? parsedCash : undefined,
      );
    }, PAYMENT_PROCESSING_MS);

    return () => window.clearTimeout(timer);
  }, [screen, checkoutPhase, paymentMode, cashTenderedStr, finalizePayment]);

  const scannedItems = useMemo(
    () => items.slice(0, Math.min(scannedLineCount, items.length)),
    [items, scannedLineCount],
  );
  const liveBill = useMemo(
    () => calculateBill(scannedItems, appliedCoupon),
    [scannedItems, appliedCoupon],
  );
  const fullBill = useMemo(
    () => calculateBill(items, appliedCoupon),
    [items, appliedCoupon],
  );

  // Default cash tendered to exact rounded rupee once review starts
  useEffect(() => {
    if (screen === 'checkout' && checkoutPhase === 'review' && !cashTenderedStr) {
      setCashTenderedStr(String(Math.ceil(fullBill.grandTotal)));
    }
  }, [screen, checkoutPhase, fullBill.grandTotal, cashTenderedStr]);

  const parsedCashTendered = Number.parseFloat(cashTenderedStr);
  const cashInfo = calculateCashChange(
    fullBill.grandTotal,
    Number.isFinite(parsedCashTendered) ? parsedCashTendered : 0,
  );

  const handleApplyCoupon = (codeOverride?: string) => {
    const raw = codeOverride ?? couponInput;
    const result = validateCoupon(raw, fullBill.subtotal);
    if (!result.valid) {
      soundEngine.playLimitTone();
      setCouponError(result.error ?? 'Invalid coupon code.');
      setCouponMessage(null);
      return;
    }
    soundEngine.playClick();
    setAppliedCoupon(result.code);
    setCouponInput(result.code);
    setCouponError(null);
    setCouponMessage(`${result.code} applied · ${result.label}`);
  };

  const handleRemoveCoupon = () => {
    soundEngine.playClick();
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
    setCouponMessage(null);
  };

  const canPay =
    checkoutPhase === 'review' &&
    fullBill.grandTotal > 0 &&
    (paymentMode !== 'Cash' || cashInfo.sufficient);

  const upiHandle = `pay@${BRAND.logoText.toLowerCase().replace(/[^a-z0-9]/g, '')}.upi`;

  return (
    <AnimatePresence>
      {screen === 'checkout' && (
        <motion.div
          key="pos-screen-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-30 flex items-stretch justify-end pointer-events-none"
          data-testid="pos-screen"
          data-checkout-phase={checkoutPhase}
        >
          {/* Left-side Cashier Counter Caption (leaves 3D Cashier + Conveyor fully unobstructed) */}
          <div className="hidden lg:flex flex-1 flex-col justify-between p-6 pointer-events-none">
            <div
              className="self-start px-4 py-2.5 rounded-md border border-white/14 text-[#F5F1E8]"
              style={{ backgroundColor: 'rgba(18, 25, 29, 0.9)' }}
            >
              <div className="font-display text-sm font-bold tracking-tight">
                {BRAND.storeName} · Counter 01
              </div>
              <div className="mt-0.5 text-xs text-[#A8B6BD]">
                Cashier Ananya S. ·{' '}
                {checkoutPhase === 'scanning'
                  ? `Scanning item ${Math.min(scannedLineCount + 1, items.length)} of ${items.length}`
                  : checkoutPhase === 'review'
                    ? 'All items scanned · Ready for payment'
                    : checkoutPhase === 'processing'
                      ? `Authorizing ${paymentMode} payment`
                      : 'Payment approved'}
              </div>
            </div>

            {(checkoutPhase === 'scanning' || checkoutPhase === 'review') && (
              <button
                type="button"
                onClick={cancelCheckout}
                className="self-start pointer-events-auto px-4 py-2 rounded-md border border-white/16 text-xs font-semibold text-[#E5E2D8] hover:border-white/35 transition-colors cursor-pointer"
                style={{ backgroundColor: 'rgba(18, 25, 29, 0.9)' }}
              >
                Back to Store Aisles
              </button>
            )}
          </div>

          {/* Right-side Realistic POS Terminal Panel */}
          <motion.section
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            transition={{ duration: 0.24, ease: 'easeOut' }}
            className="pointer-events-auto w-full lg:w-[520px] xl:w-[550px] h-full flex flex-col border-l border-white/14 text-[#F5F1E8]"
            style={{ backgroundColor: '#131B20' }}
            aria-label="POS Billing Terminal"
          >
            {/* POS Header Bar */}
            <header
              className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3"
              style={{ backgroundColor: BRAND.primaryDark }}
            >
              <div>
                <div className="font-display text-base font-bold tracking-tight text-white">
                  {BRAND.logoText} POS Terminal
                </div>
                <div className="text-[11px] text-[#CBE6E2] font-mono-num">
                  LANE 01 · GSTIN {BRAND.gstin}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div
                  className="px-2.5 py-1 rounded text-xs font-mono-num font-semibold text-[#F5F1E8] border border-white/16"
                  style={{ backgroundColor: 'rgba(14, 23, 27, 0.55)' }}
                  data-testid="pos-scan-counter"
                >
                  {scannedLineCount}/{items.length} SCANNED
                </div>
                {(checkoutPhase === 'scanning' || checkoutPhase === 'review') && (
                  <button
                    type="button"
                    onClick={cancelCheckout}
                    className="lg:hidden px-2.5 py-1 rounded text-xs font-semibold text-white bg-black/25 hover:bg-black/40 cursor-pointer"
                  >
                    Back
                  </button>
                )}
              </div>
            </header>

            {/* Scanned Itemized Tape */}
            <div className="flex-1 min-h-0 flex flex-col overflow-y-auto px-5 py-3.5 gap-3">
              {/* Item Table */}
              <div className="shrink-0 rounded-md border border-white/10 bg-[#192329] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-white/10 bg-[#151E23] grid grid-cols-12 text-[11px] font-semibold text-[#97A6AE] uppercase tracking-wider">
                  <span className="col-span-5">Item</span>
                  <span className="col-span-2 text-center">Qty</span>
                  <span className="col-span-2 text-right">Rate</span>
                  <span className="col-span-3 text-right">Total</span>
                </div>

                <div className="divide-y divide-white/8 max-h-[210px] overflow-y-auto">
                  {liveBill.items.length === 0 ? (
                    <div className="px-3.5 py-6 text-center text-xs text-[#9AA8B0]">
                      Place basket on conveyor · Starting barcode scan...
                    </div>
                  ) : (
                    liveBill.items.map((line) => (
                      <motion.div
                        key={line.productId}
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.18 }}
                        className="px-3.5 py-2.5 grid grid-cols-12 items-center text-xs"
                        data-testid={`pos-line-${line.productId}`}
                      >
                        <div className="col-span-5 pr-2 min-w-0">
                          <div className="font-medium text-[#F5F1E8] truncate">{line.name}</div>
                          <div className="text-[11px] text-[#8FA0A8]">
                            {line.weight} · GST {line.gstRate}%
                          </div>
                        </div>
                        <div className="col-span-2 text-center font-mono-num text-[#DCE4E8]">
                          ×{line.quantity}
                        </div>
                        <div className="col-span-2 text-right font-mono-num text-[#A9B7BE]">
                          {formatCurrency(line.unitPrice, true)}
                        </div>
                        <div className="col-span-3 text-right font-mono-num font-semibold text-[#F5E8CE]">
                          {formatCurrency(line.lineSubtotal)}
                        </div>
                      </motion.div>
                    ))
                  )}
                </div>

                {checkoutPhase === 'scanning' && (
                  <div className="px-3.5 py-2 border-t border-white/10 bg-[#141D22] flex items-center justify-between text-xs">
                    <span className="text-[#CBD5DB]">
                      Scanning barcode ({scannedLineCount} of {items.length})...
                    </span>
                    <button
                      type="button"
                      onClick={() => skipScanning(items.length)}
                      className="text-xs font-semibold underline underline-offset-2 text-[#5EEAD4] hover:text-white cursor-pointer"
                    >
                      Skip Scan
                    </button>
                  </div>
                )}
              </div>

              {/* Coupon Field */}
              <div className="shrink-0 rounded-md border border-white/10 bg-[#192329] p-3">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="pos-coupon-input" className="font-semibold text-[#E2E8EC]">
                    Promo Coupon
                  </label>
                  <button
                    type="button"
                    disabled={checkoutPhase !== 'review'}
                    onClick={() => handleApplyCoupon('WELCOME10')}
                    className="text-[11px] font-mono-num text-[#5EEAD4] hover:underline disabled:opacity-45 cursor-pointer"
                  >
                    Try WELCOME10
                  </button>
                </div>

                <div className="mt-2 flex items-center gap-2">
                  <input
                    id="pos-coupon-input"
                    type="text"
                    value={couponInput}
                    disabled={checkoutPhase !== 'review'}
                    onChange={(e) => {
                      setCouponInput(e.target.value.toUpperCase());
                      if (couponError) setCouponError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && checkoutPhase === 'review') {
                        e.preventDefault();
                        handleApplyCoupon();
                      }
                    }}
                    placeholder="WELCOME10 / FRESH50 / DEMO15"
                    className="flex-1 min-w-0 px-3 py-2 rounded bg-[#10171B] border border-white/14 text-xs font-mono-num uppercase text-[#F5F1E8] placeholder:text-[#687882] focus:outline-none focus:border-[#2DD4BF] disabled:opacity-50"
                    data-testid="coupon-input"
                  />
                  {appliedCoupon ? (
                    <button
                      type="button"
                      disabled={checkoutPhase !== 'review'}
                      onClick={handleRemoveCoupon}
                      className="px-3.5 py-2 rounded text-xs font-semibold text-[#FCA5A5] bg-[#2B1F22] hover:bg-[#3A272B] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={checkoutPhase !== 'review'}
                      onClick={() => handleApplyCoupon()}
                      className="px-4 py-2 rounded text-xs font-semibold text-white disabled:opacity-45 cursor-pointer whitespace-nowrap"
                      style={{ backgroundColor: BRAND.primaryColor }}
                      data-testid="coupon-apply-btn"
                    >
                      Apply
                    </button>
                  )}
                </div>

                {couponError && (
                  <p
                    className="mt-1.5 text-xs text-[#FCA5A5]"
                    role="alert"
                    data-testid="coupon-error"
                  >
                    {couponError}
                  </p>
                )}
                {couponMessage && !couponError && (
                  <p className="mt-1.5 text-xs text-[#6EE7B7]" data-testid="coupon-success">
                    {couponMessage}
                  </p>
                )}
              </div>

              {/* Totals Summary */}
              <div className="shrink-0 rounded-md border border-white/10 bg-[#192329] p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-[#A8B5BC]">
                  <span>Subtotal ({liveBill.itemCount} units)</span>
                  <span className="font-mono-num">{formatCurrency(liveBill.subtotal)}</span>
                </div>
                {liveBill.discountAmount > 0 && (
                  <div
                    className="flex items-center justify-between text-[#6EE7B7]"
                    data-testid="pos-discount-row"
                  >
                    <span>Coupon Discount ({liveBill.appliedCoupon})</span>
                    <span className="font-mono-num">
                      -{formatCurrency(liveBill.discountAmount)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between text-[#A8B5BC]">
                  <span>Taxable Value</span>
                  <span className="font-mono-num">{formatCurrency(liveBill.taxableTotal)}</span>
                </div>
                <div className="flex items-center justify-between text-[#A8B5BC]">
                  <span>GST Included (CGST {formatCurrency(liveBill.cgst)} + SGST {formatCurrency(liveBill.sgst)})</span>
                  <span className="font-mono-num">{formatCurrency(liveBill.totalGst)}</span>
                </div>
                <div className="pt-2 mt-2 border-t border-white/12 flex items-center justify-between text-base font-bold text-white">
                  <span className="font-display">Grand Total</span>
                  <span className="font-mono-num text-[#FBBF24]" data-testid="pos-grand-total">
                    {formatCurrency(liveBill.grandTotal)}
                  </span>
                </div>
              </div>

              {/* Payment Section */}
              {checkoutPhase === 'processing' ? (
                <div
                  className="rounded-md border border-white/14 bg-[#172228] p-5 text-center"
                  data-testid="payment-processing"
                >
                  <div className="font-display text-sm font-bold text-[#F5F1E8]">
                    Processing {paymentMode} Payment
                  </div>
                  <p className="mt-1 text-xs text-[#9AA9B1]">
                    Authorizing {formatCurrency(fullBill.grandTotal)} with {BRAND.storeName} POS...
                  </p>
                  <div className="mt-4 h-2 w-full rounded bg-[#0E1519] overflow-hidden">
                    <motion.div
                      initial={{ width: '6%' }}
                      animate={{ width: '100%' }}
                      transition={{ duration: PAYMENT_PROCESSING_MS / 1000, ease: 'easeInOut' }}
                      className="h-full"
                      style={{ backgroundColor: BRAND.primaryColor }}
                    />
                  </div>
                </div>
              ) : checkoutPhase === 'success' ? (
                <motion.div
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="rounded-md border border-[#34D399]/40 bg-[#102A24] p-5 flex items-center gap-3.5"
                  data-testid="payment-success"
                >
                  <span className="text-[#34D399] shrink-0">
                    <CheckCircleIcon className="w-8 h-8" />
                  </span>
                  <div>
                    <div className="font-display text-base font-bold text-[#ECFDF5]">
                      Payment Approved
                    </div>
                    <div className="mt-0.5 text-xs text-[#A7F3D0]">
                      {formatCurrency(fullBill.grandTotal)} received via {paymentMode}. Printing GST receipt...
                    </div>
                  </div>
                </motion.div>
              ) : (
                <div className="shrink-0 rounded-md border border-white/10 bg-[#192329] p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#E2E8EC]">Payment Method</span>
                    <div className="grid grid-cols-3 gap-1 bg-[#10171B] p-1 rounded border border-white/10">
                      {PAYMENT_MODES.map((mode) => {
                        const active = paymentMode === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            disabled={checkoutPhase !== 'review'}
                            onClick={() => setPaymentMode(mode)}
                            className={`px-3 py-1 rounded text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                              active
                                ? 'text-white'
                                : 'text-[#9BA9B1] hover:text-white'
                            }`}
                            style={active ? { backgroundColor: BRAND.primaryColor } : undefined}
                            data-testid={`pay-mode-${mode.toLowerCase()}`}
                          >
                            {mode}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {paymentMode === 'UPI' && (
                    <div className="flex items-center gap-4 pt-1" data-testid="upi-payment-panel">
                      <SimulatedUpiQr seed={`${upiHandle}-${fullBill.grandTotal}`} />
                      <div className="text-xs space-y-1.5 min-w-0">
                        <div className="font-display text-sm font-bold text-[#F5F1E8]">
                          Scan & Pay via UPI
                        </div>
                        <div className="font-mono-num text-[11px] text-[#9EB0B8] truncate">
                          {upiHandle}
                        </div>
                        <div className="text-[#B8C5CC]">
                          Payable:{' '}
                          <span className="font-mono-num font-semibold text-[#FBBF24]">
                            {formatCurrency(fullBill.grandTotal)}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#84959E]">
                          Simulated instant confirmation (2s)
                        </div>
                      </div>
                    </div>
                  )}

                  {paymentMode === 'Card' && (
                    <div
                      className="p-3.5 rounded bg-[#11191E] border border-white/10 flex items-center justify-between gap-3"
                      data-testid="card-payment-panel"
                    >
                      <div>
                        <div className="font-display text-sm font-bold text-[#F5F1E8]">
                          Contactless Card Terminal
                        </div>
                        <div className="mt-1 font-mono-num text-xs text-[#A5B4BC]">
                          VISA DEBIT · •••• 4821 · NFC READY
                        </div>
                      </div>
                      <div className="font-mono-num text-sm font-bold text-[#FBBF24]">
                        {formatCurrency(fullBill.grandTotal)}
                      </div>
                    </div>
                  )}

                  {paymentMode === 'Cash' && (
                    <div className="space-y-2.5 pt-1" data-testid="cash-payment-panel">
                      <div className="flex items-center gap-2">
                        <label htmlFor="cash-tendered-input" className="text-xs text-[#B3C0C7] shrink-0">
                          Cash Tendered ({BRAND.currencySymbol})
                        </label>
                        <input
                          id="cash-tendered-input"
                          type="number"
                          min={0}
                          step="1"
                          disabled={checkoutPhase !== 'review'}
                          value={cashTenderedStr}
                          onChange={(e) => setCashTenderedStr(e.target.value)}
                          className="w-28 ml-auto px-2.5 py-1.5 rounded bg-[#10171B] border border-white/14 text-right font-mono-num text-xs text-white focus:outline-none focus:border-[#2DD4BF]"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          Math.ceil(fullBill.grandTotal),
                          Math.ceil(fullBill.grandTotal / 100) * 100,
                          500,
                          1000,
                          2000,
                        ]
                          .filter((v, idx, arr) => v >= fullBill.grandTotal && arr.indexOf(v) === idx)
                          .slice(0, 4)
                          .map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              disabled={checkoutPhase !== 'review'}
                              onClick={() => setCashTenderedStr(String(preset))}
                              className="px-2.5 py-1 rounded bg-[#11191E] border border-white/12 text-[11px] font-mono-num text-[#D7E0E5] hover:border-white/30 cursor-pointer"
                            >
                              {formatCurrency(preset, true)}
                            </button>
                          ))}
                      </div>
                      <div className="flex items-center justify-between text-xs pt-1 border-t border-white/8">
                        <span className="text-[#9BA9B1]">
                          {cashInfo.sufficient ? 'Change to Return' : 'Remaining Shortfall'}
                        </span>
                        <span
                          className={`font-mono-num font-semibold ${
                            cashInfo.sufficient ? 'text-[#6EE7B7]' : 'text-[#FCA5A5]'
                          }`}
                        >
                          {formatCurrency(
                            cashInfo.sufficient ? cashInfo.change : cashInfo.shortfall,
                          )}
                        </span>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!canPay}
                    onClick={beginPaymentProcessing}
                    className="w-full py-3 rounded-md font-display text-sm font-bold text-white transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    style={{ backgroundColor: BRAND.primaryColor }}
                    data-testid="pay-now-btn"
                  >
                    {checkoutPhase === 'scanning'
                      ? 'Scanning Items...'
                      : `Pay ${formatCurrency(fullBill.grandTotal)} via ${paymentMode}`}
                  </button>
                </div>
              )}
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
