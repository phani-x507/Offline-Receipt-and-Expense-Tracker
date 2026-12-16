export interface CurrencyOption {
  code: string;
  label: string;
}

/**
 * Currency is treated as a plain label: amounts are always stored as integer
 * hundredths ("number x 100") and formatted with two decimals, regardless of
 * the currency's real-world minor-unit convention. No FX conversion is done.
 */
export const SUPPORTED_CURRENCIES: CurrencyOption[] = [
  { code: 'USD', label: 'US Dollar' },
  { code: 'EUR', label: 'Euro' },
  { code: 'GBP', label: 'British Pound' },
  { code: 'INR', label: 'Indian Rupee' },
  { code: 'CAD', label: 'Canadian Dollar' },
  { code: 'AUD', label: 'Australian Dollar' },
  { code: 'SGD', label: 'Singapore Dollar' },
  { code: 'AED', label: 'UAE Dirham' },
  { code: 'JPY', label: 'Japanese Yen' },
  { code: 'CNY', label: 'Chinese Yuan' },
  { code: 'CHF', label: 'Swiss Franc' },
  { code: 'NZD', label: 'New Zealand Dollar' },
  { code: 'ZAR', label: 'South African Rand' },
  { code: 'BRL', label: 'Brazilian Real' },
  { code: 'MXN', label: 'Mexican Peso' },
];

export const CURRENCY_CODES = SUPPORTED_CURRENCIES.map((c) => c.code);

/** Any three-letter currency label is accepted (e.g. codes supplied by OCR). */
export function isSupportedCurrency(code: string): boolean {
  return /^[A-Z]{3}$/.test(code);
}

/** Formats integer hundredths as a grouped decimal number without a currency label. */
export function formatAmount(cents: number): string {
  const value = cents / 100;
  try {
    return new Intl.NumberFormat(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return value.toFixed(2);
  }
}

export function formatCents(cents: number, currency: string): string {
  return `${currency} ${formatAmount(cents)}`;
}

/** 1250 -> "12.50" for pre-filling amount text inputs. */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

/**
 * Parses user-entered amounts into integer hundredths.
 * Tolerates currency symbols, spaces, and both "1,234.56" and "1.234,56"
 * as well as decimal-comma input like "12,50".
 * Returns null when the text is not a valid number.
 */
export function parseAmountToCents(raw: string): number | null {
  const s = raw.trim().replace(/[^\d.,-]/g, '');
  if (!s || s === '-' || s === '.' || s === ',') return null;

  let normalized = s;
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > lastDot) {
      // 1.234,56 -> 1234.56
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else {
      // 1,234.56 -> 1234.56
      normalized = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    if (/^-?\d{1,3}(,\d{3})+$/.test(s)) {
      // Thousands separators: 1,234 or 12,345,678
      normalized = s.replace(/,/g, '');
    } else if (/^-?\d+,\d{1,2}$/.test(s)) {
      // Decimal comma: 12,50
      normalized = s.replace(',', '.');
    } else {
      return null;
    }
  } else if (hasDot) {
    const parts = s.split('.');
    if (parts.length > 2) {
      // e.g. 1.234.567 -> treat the last dot as decimal only if 1-2 digits follow
      const last = parts[parts.length - 1];
      if (last.length <= 2) {
        const decimals = parts.pop();
        normalized = parts.join('') + '.' + decimals;
      } else {
        normalized = s.replace(/\./g, '');
      }
    }
  }

  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100);
}
