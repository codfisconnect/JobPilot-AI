import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  detectViewerCurrency,
  formatLocalizedSalary
} from '../../../frontend/src/utils/currencyLocalization.js';

const MOCK_RATES: Record<string, number> = {
  USD: 1,
  INR: 95,
  AED: 3.67,
  GBP: 0.79
};

describe('currencyLocalization', () => {
  it('converts USD to INR and preserves hourly period and original amount', () => {
    const res = formatLocalizedSalary({
      min: 5,
      max: null,
      originalCurrency: 'USD',
      period: 'hour',
      viewerCurrency: 'INR',
      rates: MOCK_RATES
    });
    assert.strictEqual(res.isConverted, true);
    assert.ok(res.display.includes('475/hour'));
    assert.ok(res.display.includes('originally $5/hour'));
  });

  it('converts INR to USD and preserves range and monthly period', () => {
    const res = formatLocalizedSalary({
      min: 95000,
      max: 190000,
      originalCurrency: 'INR',
      period: 'month',
      viewerCurrency: 'USD',
      rates: MOCK_RATES
    });
    assert.strictEqual(res.isConverted, true);
    assert.ok(res.display.includes('$1,000 - $2,000/month'));
    assert.ok(res.display.includes('originally'));
  });

  it('converts AED to INR and preserves annual period', () => {
    const res = formatLocalizedSalary({
      min: 36700,
      max: null,
      originalCurrency: 'AED',
      period: 'year',
      viewerCurrency: 'INR',
      rates: MOCK_RATES
    });
    assert.strictEqual(res.isConverted, true);
    assert.ok(res.display.includes('/year'));
    assert.ok(res.display.includes('originally'));
  });

  it('falls back to original currency when exchange rates are missing', () => {
    const res = formatLocalizedSalary({
      min: 5,
      max: 10,
      originalCurrency: 'USD',
      period: 'hour',
      viewerCurrency: 'INR',
      rates: null
    });
    assert.strictEqual(res.isConverted, false);
    assert.strictEqual(res.display, '$5 - $10/hour');
  });

  it('detects viewer currency from country or ISO code', () => {
    assert.strictEqual(detectViewerCurrency('India'), 'INR');
    assert.strictEqual(detectViewerCurrency('AE'), 'AED');
    assert.strictEqual(detectViewerCurrency('USD'), 'USD');
  });
});
