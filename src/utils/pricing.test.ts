import test from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTS } from '../data/products';
import {
  formatUnitPriceLabel,
  getDiscountPercent,
  getProductPricing,
  parseSizeToBaseUnit,
  validateProductCatalog,
} from './pricing';

test('getDiscountPercent derives accurate rounded percentage and handles edge cases', () => {
  assert.equal(getDiscountPercent(100, 80), 20);
  assert.equal(getDiscountPercent(120, 115), 4);
  assert.equal(getDiscountPercent(60, 50), 17);
  assert.equal(getDiscountPercent(68, 68), 0);
  assert.equal(getDiscountPercent(50, 60), 0);
  assert.equal(getDiscountPercent(0, 50), 0);
});

test('parseSizeToBaseUnit handles g, kg, ml, L, and multi-pack strings', () => {
  assert.deepEqual(parseSizeToBaseUnit('500 g'), { baseAmount: 500, family: 'mass' });
  assert.deepEqual(parseSizeToBaseUnit('1 kg'), { baseAmount: 1000, family: 'mass' });
  assert.deepEqual(parseSizeToBaseUnit('5 kg'), { baseAmount: 5000, family: 'mass' });
  assert.deepEqual(parseSizeToBaseUnit('250 ml'), { baseAmount: 250, family: 'volume' });
  assert.deepEqual(parseSizeToBaseUnit('1 L Tetra'), { baseAmount: 1000, family: 'volume' });
  assert.deepEqual(parseSizeToBaseUnit('4-Pack (280 g)'), { baseAmount: 280, family: 'mass' });
});

test('formatUnitPriceLabel formats mass and volume cleanly in INR', () => {
  assert.equal(formatUnitPriceLabel(120, '500 g'), '₹24 / 100 g');
  assert.equal(formatUnitPriceLabel(260, '5 kg'), '₹52 / kg');
  assert.equal(formatUnitPriceLabel(68, '1 L'), '₹68 / L');
  assert.equal(formatUnitPriceLabel(165, '750 ml'), '₹22 / 100 ml');
  assert.equal(formatUnitPriceLabel(35, '250 ml'), '₹14 / 100 ml');
});

test('getProductPricing combines derived discount, savings, and unit price label', () => {
  const derived = getProductPricing({ mrp: 60, price: 50, size: '100 g' });
  assert.equal(derived.discountPercent, 17);
  assert.equal(derived.savings, 10);
  assert.equal(derived.unitPriceLabel, '₹50 / 100 g');
});

test('validateProductCatalog flags price > mrp and negative stock', () => {
  const sample = PRODUCTS[0];
  const broken = [
    { ...sample, price: sample.mrp + 10 },
    { ...sample, id: 'neg-stock', stock: -2 },
  ];
  const issues = validateProductCatalog(broken);
  assert.ok(issues.some((i) => i.field === 'price'));
  assert.ok(issues.some((i) => i.field === 'stock'));
});

test('all Kiranam Fresh catalog products pass startup validation with fictional brands only', () => {
  const issues = validateProductCatalog(PRODUCTS);
  assert.deepEqual(issues, []);

  // Ensure no real trademarked brands remain in the catalog
  const forbiddenRealBrands = /\b(amul|epigamia|mother dairy|britannia|haldiram|lay'?s|parle|nestle|maggi|tata|bru|dabur|paper boat|bisleri|hul|surf excel|vim|dettol|colgate)\b/i;
  for (const product of PRODUCTS) {
    assert.equal(
      forbiddenRealBrands.test(`${product.brand} ${product.name}`),
      false,
      `Real brand name found in "${product.brand} — ${product.name}"`,
    );
  }
});
