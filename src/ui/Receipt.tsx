import { AnimatePresence, motion } from 'framer-motion';
import { BRAND } from '../config/brand';
import { useGameStore } from '../store/gameStore';
import { usePlayerStore } from '../store/playerStore';
import { formatInvoiceDate } from '../utils/billing';
import { formatCurrency } from '../utils/formatCurrency';
import { downloadReceiptPdf } from '../utils/receiptPdf';
import { soundEngine } from '../utils/sound';
import { CTACard } from './CTACard';
import { CheckCircleIcon, DownloadIcon, PrintIcon } from './Icons';

/**
 * Post-payment Tax Invoice Receipt & Retail Demo Lead-Conversion screen.
 * Supports browser Print (`@media print` isolates the paper invoice),
 * PDF invoice export via `jsPDF`, and a full zero-reload "Shop Again" reset.
 */
export function Receipt() {
  const screen = useGameStore((s) => s.screen);
  const receiptData = useGameStore((s) => s.receiptData);
  const shopAgain = useGameStore((s) => s.shopAgain);
  const showToast = useGameStore((s) => s.showToast);
  const resetPlayer = usePlayerStore((s) => s.resetPlayer);

  const handlePrint = () => {
    soundEngine.playClick();
    window.print();
  };

  const handleDownloadPdf = async () => {
    if (!receiptData) return;
    soundEngine.playClick();
    try {
      await downloadReceiptPdf(receiptData);
      showToast(`Saved ${receiptData.billNumber}.pdf`, 'info');
    } catch {
      showToast('Could not generate PDF invoice', 'warning');
    }
  };

  const handleShopAgain = () => {
    soundEngine.playClick();
    resetPlayer();
    shopAgain();
  };

  return (
    <AnimatePresence>
      {screen === 'receipt' && receiptData && (
        <motion.div
          key="receipt-screen"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          className="fixed inset-0 z-40 overflow-y-auto p-4 sm:p-6 flex items-start lg:items-center justify-center"
          style={{ backgroundColor: 'rgba(12, 18, 22, 0.84)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Tax Invoice Receipt"
          data-testid="receipt-screen"
        >
          <motion.div
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.24, ease: 'easeOut' }}
            className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch my-auto"
          >
            {/* Left Column: Printable Thermal GST Tax Invoice */}
            <div className="lg:col-span-7 flex flex-col gap-3">
              <article
                className="printable-receipt rounded-lg bg-[#FAF7F0] text-[#1A2026] border border-[#DDD5C4] p-5 sm:p-6 shadow-sm"
                data-testid="printable-receipt"
              >
                {/* Store Header */}
                <div className="flex items-start justify-between gap-4 border-b border-dashed border-[#C7BEB0] pb-4">
                  <div>
                    <div
                      className="font-display text-lg font-extrabold tracking-tight"
                      style={{ color: BRAND.primaryDark }}
                    >
                      {BRAND.storeName}
                    </div>
                    <div className="mt-0.5 text-xs text-[#4B5560]">{BRAND.storeAddress}</div>
                    <div className="mt-0.5 font-mono-num text-[11px] text-[#5B6570]">
                      GSTIN: {BRAND.gstin}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E]">
                      <CheckCircleIcon className="w-4 h-4" />
                      <span>PAID</span>
                    </div>
                    <div
                      className="mt-1 font-mono-num text-xs font-bold text-[#1A2026]"
                      data-testid="receipt-bill-number"
                    >
                      {receiptData.billNumber}
                    </div>
                  </div>
                </div>

                {/* Metadata Grid */}
                <div className="mt-3 grid grid-cols-2 gap-y-1 text-[11px] text-[#4B5560] border-b border-dashed border-[#C7BEB0] pb-3">
                  <div>
                    Date:{' '}
                    <span className="font-mono-num text-[#1A2026]">
                      {formatInvoiceDate(receiptData.timestampIso, BRAND.locale)}
                    </span>
                  </div>
                  <div className="text-right">
                    Mode:{' '}
                    <span className="font-semibold text-[#1A2026]" data-testid="receipt-payment-mode">
                      {receiptData.paymentMode}
                    </span>
                  </div>
                  <div>
                    Cashier: <span className="text-[#1A2026]">{receiptData.cashierName}</span>
                  </div>
                  <div className="text-right">
                    Counter:{' '}
                    <span className="font-mono-num text-[#1A2026]">
                      POS 0{receiptData.laneNumber}
                    </span>
                  </div>
                </div>

                {/* Itemized Lines */}
                <div className="mt-3">
                  <div className="grid grid-cols-12 text-[10px] font-semibold uppercase tracking-wider text-[#64707C] pb-1.5 border-b border-[#E3DDD0]">
                    <span className="col-span-6">Description</span>
                    <span className="col-span-2 text-center">Qty</span>
                    <span className="col-span-2 text-right">Rate</span>
                    <span className="col-span-2 text-right">Amount</span>
                  </div>

                  <div className="divide-y divide-[#ECE7DC] max-h-[175px] overflow-y-auto">
                    {receiptData.bill.items.map((item) => (
                      <div
                        key={item.productId}
                        className="py-1.5 grid grid-cols-12 items-center text-xs"
                      >
                        <div className="col-span-6 pr-2">
                          <div className="font-medium text-[#182026]">{item.name}</div>
                          <div className="text-[10px] text-[#64707C]">
                            {item.weight} · GST {item.gstRate}%
                          </div>
                        </div>
                        <div className="col-span-2 text-center font-mono-num">{item.quantity}</div>
                        <div className="col-span-2 text-right font-mono-num text-[#4B5560]">
                          {formatCurrency(item.unitPrice, true)}
                        </div>
                        <div className="col-span-2 text-right font-mono-num font-semibold">
                          {formatCurrency(item.lineSubtotal)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Totals */}
                <div className="mt-3 pt-3 border-t border-dashed border-[#C7BEB0] space-y-1 text-xs">
                  <div className="flex justify-between text-[#4B5560]">
                    <span>Subtotal ({receiptData.bill.itemCount} items)</span>
                    <span className="font-mono-num">
                      {formatCurrency(receiptData.bill.subtotal)}
                    </span>
                  </div>
                  {receiptData.bill.discountAmount > 0 && (
                    <div className="flex justify-between text-[#0F766E] font-medium">
                      <span>Discount ({receiptData.bill.appliedCoupon})</span>
                      <span className="font-mono-num">
                        -{formatCurrency(receiptData.bill.discountAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-extrabold text-[#111827] pt-1.5 border-t border-[#E3DDD0]">
                    <span className="font-display">Grand Total</span>
                    <span className="font-mono-num" data-testid="receipt-grand-total">
                      {formatCurrency(receiptData.bill.grandTotal)}
                    </span>
                  </div>
                  {receiptData.paymentMode === 'Cash' &&
                    receiptData.cashTendered !== undefined &&
                    receiptData.cashChange !== undefined && (
                      <div className="flex justify-between text-[11px] text-[#4B5560] pt-0.5">
                        <span>Cash Tendered: {formatCurrency(receiptData.cashTendered)}</span>
                        <span>Change Returned: {formatCurrency(receiptData.cashChange)}</span>
                      </div>
                    )}
                </div>

                {/* GST Slab Breakup */}
                <div className="mt-3 pt-3 border-t border-dashed border-[#C7BEB0]">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64707C] mb-1">
                    GST Breakup (MRP Inclusive)
                  </div>
                  <div className="grid grid-cols-4 text-[10px] font-semibold text-[#5A6570] pb-1">
                    <span>Slab</span>
                    <span className="text-right">Taxable</span>
                    <span className="text-right">CGST</span>
                    <span className="text-right">SGST</span>
                  </div>
                  {receiptData.bill.gstBreakup.map((slab) => (
                    <div
                      key={slab.rate}
                      className="grid grid-cols-4 text-[11px] font-mono-num text-[#263038]"
                    >
                      <span>{slab.rate}%</span>
                      <span className="text-right">{formatCurrency(slab.taxable)}</span>
                      <span className="text-right">{formatCurrency(slab.tax / 2)}</span>
                      <span className="text-right">{formatCurrency(slab.tax / 2)}</span>
                    </div>
                  ))}
                </div>
              </article>

              {/* Receipt Action Controls */}
              <div className="no-print grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={handlePrint}
                  className="py-2.5 px-3 rounded-md bg-[#1C262C] hover:bg-[#25323A] border border-white/14 text-xs font-semibold text-[#F5F1E8] flex items-center justify-center gap-2 cursor-pointer"
                  data-testid="receipt-print-btn"
                >
                  <PrintIcon className="w-4 h-4" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="py-2.5 px-3 rounded-md bg-[#1C262C] hover:bg-[#25323A] border border-white/14 text-xs font-semibold text-[#F5F1E8] flex items-center justify-center gap-2 cursor-pointer"
                  data-testid="receipt-pdf-btn"
                >
                  <DownloadIcon className="w-4 h-4" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleShopAgain}
                  className="py-2.5 px-3 rounded-md font-display text-xs font-bold text-white cursor-pointer"
                  style={{ backgroundColor: BRAND.primaryColor }}
                  data-testid="shop-again-btn"
                >
                  Shop Again
                </button>
              </div>
            </div>

            {/* Right Column: Lead-Conversion CTA Card */}
            <div className="lg:col-span-5 flex flex-col">
              <CTACard />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
