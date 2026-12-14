import test from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTS } from '../data/products';
import {
  MAX_QTY_PER_ITEM,
  calculateBill,
  calculateCashChange,
  canProceedToCheckout,
  clampItemQuantity,
  generateBillNumber,
  validateCoupon,
} from './billing';

const mango = PRODUCTS.find((p) => p.id === 'alphonso-mango')!; // ₹340, 0% GST
const butter = PRODUCTS.find((p) => p.id === 'amul-butter')!; // ₹285, 12% GST
const surf = PRODUCTS.find((p) => p.id === 'surf-excel-matic')!; // ₹245, 18% GST

test('empty cart blocks checkout and produces zero totals', () => {
  assert.equal(canProceedToCheckout([]), false);
  const bill = calculateBill([]);
  assert.equal(bill.itemCount, 0);
  assert.equal(bill.subtotal, 0);
  assert.equal(bill.totalGst, 0);
  assert.equal(bill.grandTotal, 0);
});

test('MRP-inclusive GST breakup splits CGST and SGST accurately', () => {
  const bill = calculateBill([
    { product: mango, quantity: 1 }, // 340 @ 0%
    { product: butter, quantity: 2 }, // 570 @ 12% -> taxable 508.93, tax 61.07
  ]);

  assert.equal(canProceedToCheckout([{ product: mango, quantity: 1 }]), true);
  assert.equal(bill.itemCount, 3);
  assert.equal(bill.subtotal, 910);
  assert.equal(bill.grandTotal, 910);
  assert.equal(bill.totalGst, 61.07);
  assert.equal(Number((bill.cgst + bill.sgst).toFixed(2)), bill.totalGst);
  assert.equal(Number((bill.taxableTotal + bill.totalGst).toFixed(2)), bill.grandTotal);
  assert.equal(bill.gstBreakup.length, 2);
});

test('WELCOME10 coupon applies 10% discount and recalculates GST on net price', () => {
  const bill = calculateBill([{ product: surf, quantity: 2 }], 'welcome10');
  assert.equal(bill.subtotal, 490);
  assert.equal(bill.appliedCoupon, 'WELCOME10');
  assert.equal(bill.discountAmount, 49);
  assert.equal(bill.grandTotal, 441);
  // 441 / 1.18 = 373.73 -> GST = 67.27
  assert.equal(bill.totalGst, 67.27);
});

test('coupon validation catches unknown codes and unmet minimums', () => {
  const invalid = validateCoupon('FAKE99', 500);
  assert.equal(invalid.valid, false);
  assert.ok(invalid.error);

  const belowMin = validateCoupon('FRESH50', 200);
  assert.equal(belowMin.valid, false);
  assert.match(belowMin.error ?? '', /300/);

  const metMin = validateCoupon('FRESH50', 350);
  assert.equal(metMin.valid, true);
  assert.equal(metMin.flatDiscount, 50);
});

test('clampItemQuantity enforces 0..10 bounds', () => {
  assert.equal(clampItemQuantity(-3), 0);
  assert.equal(clampItemQuantity(15), MAX_QTY_PER_ITEM);
  assert.equal(clampItemQuantity(4.9), 4);
});

test('generateBillNumber formats brand prefix and date deterministically', () => {
  const fixedDate = new Date('2026-08-15T10:30:00.123Z');
  const billNo = generateBillNumber('KIRANAM', fixedDate);
  assert.match(billNo, /^KIR-260815-\d{4}$/);
});

test('calculateCashChange reports exact change and insufficient shortfall', () => {
  const ok = calculateCashChange(441, 500);
  assert.equal(ok.sufficient, true);
  assert.equal(ok.change, 59);
  assert.equal(ok.shortfall, 0);

  const low = calculateCashChange(441, 400);
  assert.equal(low.sufficient, false);
  assert.equal(low.change, 0);
  assert.equal(low.shortfall, 41);
});
