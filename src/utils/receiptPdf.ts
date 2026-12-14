import { BRAND } from '../config/brand';
import type { ReceiptData } from '../types';
import { formatInvoiceDate } from './billing';

function formatPdfAmount(amount: number): string {
  // Use "Rs." in standard Helvetica PDF font so glyph encoding never breaks on ₹
  return `Rs. ${amount.toFixed(2)}`;
}

/**
 * Generates and downloads a formatted thermal-style Indian retail GST Tax Invoice PDF
 * using jsPDF (lazy-loaded on demand) with zero external font or network dependencies.
 */
export async function downloadReceiptPdf(receipt: ReceiptData): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const { bill } = receipt;
  const estimatedHeight = 148 + bill.items.length * 8 + bill.gstBreakup.length * 6;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [90, Math.max(175, estimatedHeight)],
  });

  const left = 7;
  const right = 83;
  const center = 45;
  let y = 11;

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(BRAND.storeName.toUpperCase(), center, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(BRAND.storeAddress, center, y, { align: 'center' });
  y += 4;
  doc.text(`GSTIN: ${BRAND.gstin}`, center, y, { align: 'center' });
  y += 4;
  doc.text('TAX INVOICE (MRP INCLUSIVE OF GST)', center, y, { align: 'center' });
  y += 4;

  doc.setLineDashPattern([1, 1], 0);
  doc.line(left, y, right, y);
  y += 5;

  // Invoice metadata
  doc.setFontSize(7.5);
  doc.text(`Bill No: ${receipt.billNumber}`, left, y);
  y += 4;
  doc.text(`Date: ${formatInvoiceDate(receipt.timestampIso, BRAND.locale)}`, left, y);
  y += 4;
  doc.text(`Cashier: ${receipt.cashierName} (Lane 0${receipt.laneNumber})`, left, y);
  y += 4;
  doc.text(`Payment: ${receipt.paymentMode}`, left, y);
  y += 4;

  doc.line(left, y, right, y);
  y += 5;

  // Table header
  doc.setFont('helvetica', 'bold');
  doc.text('ITEM', left, y);
  doc.text('QTY', 50, y, { align: 'right' });
  doc.text('RATE', 65, y, { align: 'right' });
  doc.text('AMT', right, y, { align: 'right' });
  y += 3.5;
  doc.line(left, y, right, y);
  y += 4.5;

  // Line items
  doc.setFont('helvetica', 'normal');
  for (const item of bill.items) {
    const label = `${item.name} (${item.weight})`;
    const truncated = label.length > 26 ? `${label.slice(0, 25)}...` : label;
    doc.text(truncated, left, y);
    doc.text(String(item.quantity), 50, y, { align: 'right' });
    doc.text(item.unitPrice.toFixed(0), 65, y, { align: 'right' });
    doc.text(item.lineSubtotal.toFixed(2), right, y, { align: 'right' });
    y += 5;
  }

  y += 1;
  doc.line(left, y, right, y);
  y += 5;

  // Summary totals
  doc.text(`Items (${bill.itemCount}) Subtotal`, left, y);
  doc.text(formatPdfAmount(bill.subtotal), right, y, { align: 'right' });
  y += 4.5;

  if (bill.discountAmount > 0 && bill.appliedCoupon) {
    doc.text(`Coupon (${bill.appliedCoupon})`, left, y);
    doc.text(`- ${formatPdfAmount(bill.discountAmount)}`, right, y, { align: 'right' });
    y += 4.5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('GRAND TOTAL', left, y + 1);
  doc.text(formatPdfAmount(bill.grandTotal), right, y + 1, { align: 'right' });
  y += 6.5;

  if (receipt.paymentMode === 'Cash' && receipt.cashTendered !== undefined) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(`Cash Tendered: ${formatPdfAmount(receipt.cashTendered)}`, left, y);
    doc.text(`Change: ${formatPdfAmount(receipt.cashChange ?? 0)}`, right, y, { align: 'right' });
    y += 5;
  }

  doc.line(left, y, right, y);
  y += 5;

  // GST Breakup
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('GST BREAKUP', left, y);
  y += 4;
  doc.text('SLAB', left, y);
  doc.text('TAXABLE', 42, y, { align: 'right' });
  doc.text('CGST', 62, y, { align: 'right' });
  doc.text('SGST', right, y, { align: 'right' });
  y += 4;

  doc.setFont('helvetica', 'normal');
  for (const row of bill.gstBreakup) {
    const halfTax = row.tax / 2;
    doc.text(`${row.rate}%`, left, y);
    doc.text(row.taxable.toFixed(2), 42, y, { align: 'right' });
    doc.text(halfTax.toFixed(2), 62, y, { align: 'right' });
    doc.text((row.tax - halfTax).toFixed(2), right, y, { align: 'right' });
    y += 4.2;
  }

  y += 2;
  doc.line(left, y, right, y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.text(`Thank you for shopping at ${BRAND.storeName}!`, center, y, { align: 'center' });
  y += 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.text(BRAND.tagline, center, y, { align: 'center' });

  doc.save(`${receipt.billNumber}.pdf`);
}
