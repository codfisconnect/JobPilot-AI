/**
 * Dynamic Currency Localization Utility
 * Uses free open.er-api.com rates cached in localStorage for 12 hours.
 * Never overwrites original job compensation; labels converted values as approximate.
 */

export interface CachedExchangeRates {
  base: string;
  rates: Record<string, number>;
  fetchedAt: number;
}

const FX_CACHE_KEY = 'pilotmama_fx_rates_v1';
const FX_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const COUNTRY_TO_CURRENCY: Record<string, string> = {
  IN: 'INR',
  INDIA: 'INR',
  US: 'USD',
  USA: 'USD',
  'UNITED STATES': 'USD',
  AE: 'AED',
  UAE: 'AED',
  GB: 'GBP',
  UK: 'GBP',
  'UNITED KINGDOM': 'GBP',
  CA: 'CAD',
  AU: 'AUD',
  SG: 'SGD',
  EU: 'EUR',
  DE: 'EUR',
  FR: 'EUR'
};

export function detectViewerCurrency(savedCountryOrCurrency?: string | null): string {
  if (savedCountryOrCurrency) {
    const upper = savedCountryOrCurrency.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(upper)) return upper;
    if (COUNTRY_TO_CURRENCY[upper]) return COUNTRY_TO_CURRENCY[upper];
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    const region = navigator.language.split('-')[1]?.toUpperCase();
    if (region && COUNTRY_TO_CURRENCY[region]) return COUNTRY_TO_CURRENCY[region];
  }
  return 'USD';
}

export async function getExchangeRates(): Promise<CachedExchangeRates | null> {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(FX_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CachedExchangeRates;
        if (parsed?.rates && Date.now() - parsed.fetchedAt < FX_CACHE_TTL_MS) {
          return parsed;
        }
      }
    }
    const resp = await fetch('https://open.er-api.com/v6/latest/USD');
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!data?.rates) return null;
    const payload: CachedExchangeRates = {
      base: 'USD',
      rates: data.rates,
      fetchedAt: Date.now()
    };
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FX_CACHE_KEY, JSON.stringify(payload));
    }
    return payload;
  } catch {
    return null;
  }
}

export function formatCurrencyAmount(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0
    }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount)}`;
  }
}

export function formatLocalizedSalary(params: {
  min?: number | null;
  max?: number | null;
  originalCurrency?: string | null;
  period?: string | null;
  viewerCurrency: string;
  rates?: Record<string, number> | null;
}): { display: string; isConverted: boolean } {
  const origCurr = (params.originalCurrency || 'USD').toUpperCase();
  const periodSuffix = params.period ? `/${params.period.toLowerCase()}` : '';
  const min = params.min ?? null;
  const max = params.max ?? null;

  if (min === null && max === null) {
    return { display: 'Compensation not specified', isConverted: false };
  }

  const formatRange = (a: number | null, b: number | null, curr: string) => {
    if (a !== null && b !== null && a !== b) {
      return `${formatCurrencyAmount(a, curr)} - ${formatCurrencyAmount(b, curr)}${periodSuffix}`;
    }
    const val = a ?? b ?? 0;
    return `${formatCurrencyAmount(val, curr)}${periodSuffix}`;
  };

  const originalDisplay = formatRange(min, max, origCurr);

  if (
    !params.rates ||
    origCurr === params.viewerCurrency ||
    !params.rates[origCurr] ||
    !params.rates[params.viewerCurrency]
  ) {
    return { display: originalDisplay, isConverted: false };
  }

  const factor = params.rates[params.viewerCurrency] / params.rates[origCurr];
  const convMin = min !== null ? Math.round(min * factor) : null;
  const convMax = max !== null ? Math.round(max * factor) : null;
  const convertedDisplay = formatRange(convMin, convMax, params.viewerCurrency);

  return {
    display: `~${convertedDisplay} (originally ${originalDisplay})`,
    isConverted: true
  };
}
