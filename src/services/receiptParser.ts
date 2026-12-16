import { isValidISODate } from '@/utils/dates';
import { parseAmountToCents } from '@/utils/money';

export interface ParsedReceiptItem {
  name: string;
  quantity: number;
  totalCents: number;
}

export interface ExtractedReceiptDraft {
  merchant?: string;
  /** YYYY-MM-DD */
  date?: string;
  totalCents?: number;
  /** 3-letter uppercase code when detected in the receipt text. */
  currency?: string;
  /** One of the seeded category names (falls back to "Other"). */
  categoryName?: string;
  items: ParsedReceiptItem[];
}

const CURRENCY_CODES = [
  'USD',
  'EUR',
  'GBP',
  'INR',
  'CAD',
  'AUD',
  'SGD',
  'AED',
  'JPY',
  'CNY',
  'CHF',
  'NZD',
  'ZAR',
  'BRL',
  'MXN',
];

const SYMBOL_TO_CURRENCY: Record<string, string> = {
  '€': 'EUR',
  '£': 'GBP',
  '₹': 'INR',
  '¥': 'JPY',
  $: 'USD',
};

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const MONTH_WORD =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

/**
 * Amount at the end of a line. Supports optional sign, prefix/suffix currency
 * symbol or code, a trailing single-letter tax class (e.g. `0,69 B`,
 * `15,00 C*`) and trailing asterisks.
 */
const TRAILING_AMOUNT =
  /(?:^|[\s:])(?:[€$£₹¥]\s*)?(-?(?:\d{1,3}(?:[.,\s]\d{3})*[.,]\d{2}|\d+[.,]\d{2}))(?:\s*(?:[€$£₹¥]|[A-Z]{3}))?(?:\s+[A-Z0-9])?(?:\s*\*)*\s*$/;

const TOTAL_KEYWORDS: { regex: RegExp; weight: number }[] = [
  {
    regex:
      /\b(grand\s*total|total\s*amount|amount\s*due|balance\s*due|total\s*to\s*pay|total\s*due|gesamt(?:betrag|summe)?|summe|endbetrag|zahlbetrag|zu\s*(?:be)?zahlen)\b/i,
    weight: 3,
  },
  { regex: /\b(total|betrag)\b/i, weight: 2 },
];

const TOTAL_EXCLUDE =
  /sub\s*-?\s*total|zwischen\s*-?\s*summe|total\s*(?:tax|vat|gst|savings?|discount|items?|qty|quantity|units?)|tax\s*total|vat\s*total|\bcash\b|\bchange\b|\btendered?\b|\btips?\b|\brounding\b/i;

const ITEM_EXCLUDE =
  /\b(sub\s*-?\s*total|total|summe|gesamt(?:betrag|summe)?|endbetrag|zwischen\s*-?\s*summe|amount\s*due|balance\s*due|tax|vat|gst|mwst|ust|steuer|netto|brutto|discount|rabatt|savings?|rounding|rundung|cash|change|r(?:ü|ue)ckgeld|tendered?|tips?|trinkgeld|card|karte|\w*karte|kredit\w*|kartenzahlung|ec-?karte|girocard|maestro|barzahlung|lastschrift|visa|mastercard|debit|credit|approved|genehmigt|thank|danke|vielen|bitte|receipt|quittung|rechnung|invoice|kundenbeleg|beleg-?nr|trace-?nr|aufbewahren|angebot|angebote|sparen|gutschein|payback|punkte|happyhours|online|date|datum|uhrzeit|time|tel|telefon|phone|www|http|order|table|server|cashier|kasse|till|store|branch|filiale|items?|qty|quantity|betrag|geg\.?|gegeben|bezahl\w*|zu\s*(?:be)?zahlen|zahlung|contactless|kontaktlos)\b/i;

const MERCHANT_SKIP =
  /^(?:receipt|tax\s*invoice|invoice|bill|rechnung|quittung|beleg|kassenbon|kassenbeleg|store\s*copy|customer\s*copy|duplicate|copy|original)$/i;

const MERCHANT_REJECT =
  /\b(tel|phone|fax|www\.|http|@|vat|tax\s*id|receipt\s*(?:no|#)|invoice\s*(?:no|#)|date|time|order\s*(?:no|#))\b/i;

const CATEGORY_KEYWORDS: { name: string; keywords: string[] }[] = [
  {
    name: 'Groceries',
    keywords: [
      'lidl',
      'rewe',
      'aldi',
      'tesco',
      'walmart',
      'carrefour',
      'supermarket',
      'market',
      'grocery',
      'groceries',
      'milk',
      'milch',
      'bread',
      'brot',
      'brötchen',
      'eggs?',
      'eier',
      'cheese',
      'käse',
      'butter',
      'banana',
      'bananen?',
      'kirschen',
      'mineralwasser',
      'apple',
      'fruit',
      'vegetable',
      'gemüse',
      'rice',
      'pasta',
      'yogurt',
      'lebensmittel',
    ],
  },
  {
    name: 'Dining',
    keywords: [
      'restaurant',
      'cafe',
      'café',
      'coffee',
      'pizza',
      'burger',
      'bistro',
      'bakery',
      'diner',
      'kitchen',
      'grill',
      'sushi',
      'menu',
      'bar',
      'pub',
      'brasserie',
    ],
  },
  {
    name: 'Transport',
    keywords: [
      'fuel',
      'petrol',
      'diesel',
      'gas\\s*station',
      'shell',
      'metro',
      'transit',
      'taxi',
      'uber',
      'bus',
      'train',
      'railway',
      'parking',
      'toll',
      'airline',
      'flight',
    ],
  },
  {
    name: 'Shopping',
    keywords: [
      'book',
      'books',
      'clothes',
      'clothing',
      'fashion',
      'mall',
      'electronics',
      'shoe',
      'shoes',
      'home',
      'furniture',
      'toy',
      'toys',
      'cosmetics',
      'amazon',
      'ikea',
    ],
  },
  {
    name: 'Bills & Utilities',
    keywords: [
      'electric',
      'electricity',
      'water',
      'power',
      'utility',
      'utilities',
      'internet',
      'broadband',
      'mobile',
      'phone',
      'bill',
      'energy',
    ],
  },
  {
    name: 'Health',
    keywords: [
      'pharmacy',
      'medical',
      'clinic',
      'hospital',
      'doctor',
      'health',
      'medicine',
      'drug',
      'dental',
      'chemist',
    ],
  },
  {
    name: 'Entertainment',
    keywords: [
      'cinema',
      'movie',
      'theatre',
      'theater',
      'concert',
      'game',
      'ticket',
      'museum',
      'bowling',
      'streaming',
    ],
  },
];

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function extractTrailingAmountCents(line: string): number | null {
  const match = TRAILING_AMOUNT.exec(line);
  if (!match) return null;
  const cents = parseAmountToCents(match[1]);
  if (cents === null || cents <= 0) return null;
  return cents;
}

export function extractDate(text: string): string | undefined {
  // ISO-ish: YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD
  const iso = /\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/.exec(text);
  if (iso) {
    const candidate = `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
    if (isValidISODate(candidate)) return candidate;
  }

  // Numeric day/month/year: DD/MM/YYYY, DD.MM.YYYY, MM/DD/YYYY, DD-MM-YYYY
  const numeric = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g;
  let match: RegExpExecArray | null;
  while ((match = numeric.exec(text)) !== null) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    const year = Number(match[3]);
    let day: number;
    let month: number;
    if (first > 12) {
      day = first;
      month = second;
    } else if (second > 12) {
      month = first;
      day = second;
    } else {
      // Ambiguous (both <= 12): default to DD/MM, the most common receipt format.
      day = first;
      month = second;
    }
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (isValidISODate(candidate)) return candidate;
  }

  // Short numeric day/month/year with 2-digit year: 07.06.17 -> 2017-06-07
  const shortNumeric = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{2})\b/g;
  while ((match = shortNumeric.exec(text)) !== null) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    const yy = Number(match[3]);
    const year = yy <= 69 ? 2000 + yy : 1900 + yy;
    let day: number;
    let month: number;
    if (first > 12) {
      day = first;
      month = second;
    } else if (second > 12) {
      month = first;
      day = second;
    } else {
      day = first;
      month = second;
    }
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (isValidISODate(candidate)) return candidate;
  }

  // Month-name formats: 15 Dec 2026 / 15 December 2026
  const dmyName = new RegExp(
    `\\b(\\d{1,2})[\\s.-]+${MONTH_WORD}[\\s.,-]+(\\d{4})\\b`,
    'i',
  ).exec(text);
  if (dmyName) {
    const month = MONTHS[dmyName[2].slice(0, 3).toLowerCase()];
    const candidate = `${dmyName[3]}-${String(month).padStart(2, '0')}-${dmyName[1].padStart(2, '0')}`;
    if (month && isValidISODate(candidate)) return candidate;
  }

  // Month-name formats: Dec 15, 2026 / December 15 2026
  const mdyName = new RegExp(
    `\\b${MONTH_WORD}[\\s.-]+(\\d{1,2})[\\s,.]+(\\d{4})\\b`,
    'i',
  ).exec(text);
  if (mdyName) {
    const month = MONTHS[mdyName[1].slice(0, 3).toLowerCase()];
    const candidate = `${mdyName[3]}-${String(month).padStart(2, '0')}-${mdyName[2].padStart(2, '0')}`;
    if (month && isValidISODate(candidate)) return candidate;
  }

  return undefined;
}

export function extractTotalCents(lines: string[]): number | undefined {
  let best: { cents: number; weight: number; index: number } | undefined;
  lines.forEach((line, index) => {
    if (TOTAL_EXCLUDE.test(line)) return;
    const weight = TOTAL_KEYWORDS.find((keyword) => keyword.regex.test(line))?.weight;
    if (!weight) return;
    const cents = extractTrailingAmountCents(line);
    if (cents === null) return;
    if (
      !best ||
      weight > best.weight ||
      (weight === best.weight && index > best.index)
    ) {
      best = { cents, weight, index };
    }
  });
  return best?.cents;
}

export function extractCurrency(text: string): string | undefined {
  const upper = text.toUpperCase();
  for (const code of CURRENCY_CODES) {
    if (new RegExp(`\\b${code}\\b`).test(upper)) return code;
  }
  for (const symbol of ['€', '£', '₹', '¥', '$']) {
    if (text.includes(symbol)) return SYMBOL_TO_CURRENCY[symbol];
  }
  return undefined;
}

export function extractMerchant(lines: string[]): string | undefined {
  for (const line of lines.slice(0, 8)) {
    const cleaned = normalizeSpaces(line)
      // Common OCR confusion in logos/short merchant names (e.g. L¢DL -> LIDL).
      .replace(/¢/g, 'I')
      .replace(/^[\s*#\-–—]+|[\s*#\-–—]+$/g, '');
    if (cleaned.length < 2 || cleaned.length > 48) continue;
    const letters = (cleaned.match(/[A-Za-zÀ-ÿ]/g) ?? []).length;
    if (letters < 2) continue;
    if (MERCHANT_SKIP.test(cleaned)) continue;
    if (MERCHANT_REJECT.test(cleaned)) continue;
    if (extractTrailingAmountCents(cleaned) !== null) continue;
    const digits = (cleaned.match(/\d/g) ?? []).length;
    if (digits > letters) continue;
    return cleaned;
  }
  return undefined;
}

export function guessCategory(text: string): string {
  const lower = text.toLowerCase();
  let bestName = 'Other';
  let bestScore = 0;
  for (const group of CATEGORY_KEYWORDS) {
    let score = 0;
    for (const keyword of group.keywords) {
      const matches = lower.match(new RegExp(`\\b${keyword}\\b`, 'gi'));
      if (matches) score += matches.length;
    }
    if (score > bestScore) {
      bestScore = score;
      bestName = group.name;
    }
  }
  return bestName;
}

function parseQuantity(raw: string | undefined): number {
  if (!raw) return 1;
  const value = Number(raw.replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0 || value > 9999) return 1;
  return value;
}

/**
 * Matches a line that contains only a price (optionally quantity and/or
 * currency), e.g. "4.25", "EUR 4.25", "2 x 1.40 2.80", "2 x 4.25".
 */
function parsePriceOnlyLine(
  line: string,
): { quantity: number; totalCents: number } | null {
  const normalized = normalizeSpaces(line);
  const currencyPrefix = '(?:[€$£₹¥]\\s*)?';
  const currencySuffix = '(?:\\s*(?:[€$£₹¥]|[A-Z]{3}))?';
  const amount = '(\\d{1,3}(?:[.,\\s]\\d{3})*[.,]\\d{2}|\\d+[.,]\\d{2})';

  // "2 x 1.40 2.80" -> quantity 2, line total 2.80
  let match = new RegExp(
    `^(\\d+(?:[.,]\\d+)?)\\s*[xX×*]\\s*${currencyPrefix}\\d+[.,]\\d{2}\\s+${currencyPrefix}${amount}${currencySuffix}$`,
  ).exec(normalized);
  if (match) {
    const cents = parseAmountToCents(match[2]);
    if (cents !== null && cents > 0) {
      return { quantity: parseQuantity(match[1]), totalCents: cents };
    }
  }

  // "2 x 4.25" -> quantity 2, line total 4.25
  match = new RegExp(
    `^(\\d+(?:[.,]\\d+)?)\\s*[xX×*]\\s*${currencyPrefix}${amount}${currencySuffix}$`,
  ).exec(normalized);
  if (match) {
    const cents = parseAmountToCents(match[2]);
    if (cents !== null && cents > 0) {
      return { quantity: parseQuantity(match[1]), totalCents: cents };
    }
  }

  // "4.25" or "EUR 4.25"
  match = new RegExp(`^${currencyPrefix}${amount}${currencySuffix}$`).exec(
    normalized,
  );
  if (match) {
    const cents = parseAmountToCents(match[1]);
    if (cents !== null && cents > 0) {
      return { quantity: 1, totalCents: cents };
    }
  }
  return null;
}

/**
 * Matches a qty/unit-price line such as "0,684 kg x 1,79 EUR/kg" or
 * "2 Stk X 1,11" (no line total on this line).
 */
function parseQuantityDetailLine(
  line: string,
): { quantity: number; unitCents: number } | null {
  const match =
    /^(\d+(?:[.,]\d+)?)\s*(kg|g|stk\.?|stück|stueck|pcs?|pc|pieces?|l|ml|[a-z]{1,2})?\s*[xX×*]\s*(?:[€$£₹¥]\s*)?(\d+(?:[.,]\d+)?)(?:\s*(?:[€$£₹¥]|[A-Za-z]{2,4})(?:\s*\/\s*[A-Za-z]+)?)?\s*$/i.exec(
      line,
    );
  if (!match) return null;
  const quantity = parseQuantity(match[1]);
  const unitCents = parseAmountToCents(match[3]);
  if (unitCents === null || unitCents <= 0) return null;
  return { quantity, unitCents };
}

function cleanItemName(raw: string): string {
  return normalizeSpaces(raw)
    .replace(
      /\s+\d{1,3}(?:[.,]\d{3})*[.,]\d{2}\s*(?:EUROS?|[A-Za-z]{2,3})\s*$/i,
      '',
    )
    .replace(/^[\s.:;,/\\-]+|[\s.:;,/\\-]+$/g, '')
    .trim();
}

const CURRENCY_ONLY =
  /^(?:EUR|EURO|EUROS|USD|GBP|INR|CAD|AUD|SGD|AED|JPY|CNY|CHF|NZD|ZAR|BRL|MXN|[€$£₹¥])$/i;

/** Tax table / summary rows such as "A 7% 0,31 4,38 4,69" or "A7X ...". */
const TAX_TABLE_ROW = /^[A-Z]\s*\d{0,2}\s*[%xX]/;

/** True when a candidate name is clearly a non-product receipt row. */
export function isNonProductName(name: string): boolean {
  const normalized = normalizeSpaces(name);
  return (
    normalized.length === 0 ||
    ITEM_EXCLUDE.test(normalized) ||
    CURRENCY_ONLY.test(normalized) ||
    TAX_TABLE_ROW.test(normalized) ||
    /\s\d{1,4}[.,]\d{2}\b/.test(normalized)
  );
}

export function extractItems(lines: string[]): ParsedReceiptItem[] {
  const items: ParsedReceiptItem[] = [];
  let lastItemIndex = -1;
  let lastItemLineIndex = -2;

  for (let index = 0; index < lines.length; index++) {
    const line = normalizeSpaces(lines[index]);
    if (line.length < 2) continue;

    // Quantity/unit-price detail line: attach quantity to the item right above
    // it when qty × unit price matches the item's line total.
    const quantityDetail = parseQuantityDetailLine(line);
    if (quantityDetail) {
      if (lastItemIndex >= 0 && lastItemLineIndex === index - 1) {
        const previousItem = items[lastItemIndex];
        const expectedCents =
          quantityDetail.quantity * quantityDetail.unitCents;
        if (Math.abs(expectedCents - previousItem.totalCents) <= 2) {
          previousItem.quantity = quantityDetail.quantity;
        }
      }
      continue;
    }

    if (ITEM_EXCLUDE.test(line)) continue;
    if (TAX_TABLE_ROW.test(line)) continue;

    const trailingMatch = TRAILING_AMOUNT.exec(line);
    if (trailingMatch && trailingMatch.index !== undefined) {
      const totalCents = parseAmountToCents(trailingMatch[1]);
      // Zero/negative lines are discounts, deposits-return etc. — not products.
      if (totalCents === null || totalCents <= 0) continue;

      let description = line
        .slice(0, trailingMatch.index)
        .trim()
        .replace(/[.:;,/\\-]+$/, '')
        .trim();
      if (!description) continue;

      let quantity = 1;
      // "Milk 2 x 1.50" (line total was already stripped above). Spaced `x`
      // is required so pack sizes like "Pils 6x0,5l" stay part of the name.
      const trailingQtyUnit =
        /^(.*?)\s+(\d+(?:[.,]\d+)?)\s+[xX×*]\s+[€$£₹¥]?\s*\d+[.,]\d{2}$/.exec(
          description,
        );
      if (trailingQtyUnit) {
        description = trailingQtyUnit[1];
        quantity = parseQuantity(trailingQtyUnit[2]);
      } else {
        // "2 x Milk" or "2 x Milk 3.50"
        const leadingQty = /^(\d+(?:[.,]\d+)?)\s*[xX×*]\s*(.+)$/.exec(description);
        if (leadingQty) {
          quantity = parseQuantity(leadingQty[1]);
          description = leadingQty[2];
        } else {
          // "Milk x 2"
          const trailingQty = /^(.+?)\s+[xX×*]\s*(\d+(?:[.,]\d+)?)$/.exec(
            description,
          );
          if (trailingQty) {
            description = trailingQty[1];
            quantity = parseQuantity(trailingQty[2]);
          }
        }
      }

      const name = cleanItemName(description);
      if (name.length < 2) continue;
      const letters = (name.match(/[A-Za-zÀ-ÿ]/g) ?? []).length;
      // Allow code-style product lines (e.g. "02-15 V246") as long as there is
      // at least one letter; pure numbers/punctuation are never products.
      if (letters < 1) continue;
      if (ITEM_EXCLUDE.test(name)) continue;
      if (CURRENCY_ONLY.test(name)) continue;
      // Leftover summary-table rows like "0,71 6,46" (amounts left in the
      // description after stripping the last column) are not product names.
      if (/\s\d{1,4}[.,]\d{2}\b/.test(name)) continue;

      items.push({ name, quantity, totalCents });
      lastItemIndex = items.length - 1;
      lastItemLineIndex = index;
      if (items.length >= 25) break;
      continue;
    }

    // Multi-line layout: item name on this line, price-only line right after.
    if (line.length > 60) continue;
    const letters = (line.match(/[A-Za-zÀ-ÿ]/g) ?? []).length;
    if (letters < 2) continue;
    const digits = (line.match(/\d/g) ?? []).length;
    if (digits > letters) continue;
    if (/^(?:receipt|invoice|tel|phone|www\.|http|@|date|time)\b/i.test(line)) {
      continue;
    }
    const nextLine = lines[index + 1] ? normalizeSpaces(lines[index + 1]) : '';
    if (!nextLine) continue;
    const priceOnly = parsePriceOnlyLine(nextLine);
    if (!priceOnly) continue;
    const name = cleanItemName(line);
    if (name.length < 2 || name.length > 60) continue;
    if (ITEM_EXCLUDE.test(name)) continue;

    items.push({
      name,
      quantity: priceOnly.quantity,
      totalCents: priceOnly.totalCents,
    });
    lastItemIndex = items.length - 1;
    lastItemLineIndex = index + 1;
    index += 1; // consume the price-only line
    if (items.length >= 25) break;
  }
  return items;
}

/**
 * Extracts a best-effort expense draft from reconstructed receipt text.
 * All values are pre-filled into the confirmation screen and remain editable;
 * nothing is saved automatically.
 */
export function extractReceiptDraft(text: string): ExtractedReceiptDraft {
  const lines = text
    .split(/\r?\n/)
    .map(normalizeSpaces)
    .filter((line) => line.length > 0);
  const joined = lines.join('\n');

  const draft: ExtractedReceiptDraft = {
    items: extractItems(lines),
  };

  const merchant = extractMerchant(lines);
  if (merchant) draft.merchant = merchant;

  const date = extractDate(joined);
  if (date) draft.date = date;

  const totalCents = extractTotalCents(lines);
  if (totalCents !== undefined) draft.totalCents = totalCents;

  const currency = extractCurrency(joined);
  if (currency) draft.currency = currency;

  const categoryName = guessCategory(joined);
  if (categoryName) draft.categoryName = categoryName;

  return draft;
}
