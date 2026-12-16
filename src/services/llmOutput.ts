import type { ExtractedReceiptDraft, ParsedReceiptItem } from './receiptParser';
import {
  extractCurrency,
  extractDate,
  isNonProductName,
} from './receiptParser';
import { isValidISODate } from '@/utils/dates';
import { parseAmountToCents } from '@/utils/money';

function parseAmountField(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0 || value > 999999999) return null;
    return Math.round(value * 100);
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/[^\d.,-]/g, '');
    if (!cleaned) return null;
    const cents = parseAmountToCents(cleaned);
    if (cents !== null && cents > 0 && cents <= 99999999999) return cents;
  }
  return null;
}

function parseQuantityField(value: unknown): number {
  let numeric: number | null = null;
  if (typeof value === 'number') numeric = value;
  else if (typeof value === 'string') numeric = Number(value.trim().replace(',', '.'));
  if (numeric !== null && Number.isFinite(numeric) && numeric > 0 && numeric <= 9999) {
    return numeric;
  }
  return 1;
}

/**
 * Validates and normalizes the JSON returned by the local LLM. Throws when the
 * output is not a JSON object at all; individual invalid fields are dropped so
 * the heuristic draft can fill them in during merging.
 */
export function parseLlmDraft(
  rawText: string,
  categories: string[],
): ExtractedReceiptDraft {
  let jsonText = rawText.trim();
  jsonText = jsonText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    const start = jsonText.indexOf('{');
    const end = jsonText.lastIndexOf('}');
    if (start < 0 || end <= start) {
      throw new Error('AI did not return valid JSON.');
    }
    parsed = JSON.parse(jsonText.slice(start, end + 1));
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI returned an unexpected JSON shape.');
  }

  const obj = parsed as Record<string, unknown>;
  const draft: ExtractedReceiptDraft = { items: [] };

  if (typeof obj.merchant === 'string' && obj.merchant.trim()) {
    draft.merchant = obj.merchant.replace(/¢/g, 'I').replace(/\s+/g, ' ').trim();
  }

  if (typeof obj.date === 'string' && obj.date.trim()) {
    const value = obj.date.trim();
    if (isValidISODate(value)) {
      draft.date = value;
    } else {
      const parsedDate = extractDate(value);
      if (parsedDate) draft.date = parsedDate;
    }
  }

  const totalCents = parseAmountField(obj.total);
  if (totalCents !== null) draft.totalCents = totalCents;

  if (typeof obj.currency === 'string' && obj.currency.trim()) {
    const upper = obj.currency.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(upper)) {
      draft.currency = upper;
    } else {
      const detected = extractCurrency(obj.currency);
      if (detected) draft.currency = detected;
    }
  }

  if (typeof obj.category === 'string' && obj.category.trim()) {
    const wanted = obj.category.trim().toLowerCase();
    const match =
      categories.find((category) => category.toLowerCase() === wanted) ??
      categories.find(
        (category) =>
          category.toLowerCase().includes(wanted) ||
          wanted.includes(category.toLowerCase()),
      );
    if (match) draft.categoryName = match;
  }

  if (Array.isArray(obj.items)) {
    const items: ParsedReceiptItem[] = [];
    for (const rawItem of obj.items) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const record = rawItem as Record<string, unknown>;
      const name =
        typeof record.name === 'string'
          ? record.name.replace(/\s+/g, ' ').trim()
          : '';
      if (!name || isNonProductName(name)) continue;
      const itemCents = parseAmountField(record.total ?? record.totalCents ?? record.price);
      if (itemCents === null || itemCents <= 0) continue;
      items.push({
        name,
        quantity: parseQuantityField(record.quantity),
        totalCents: itemCents,
      });
      if (items.length >= 25) break;
    }
    draft.items = items;
  }

  return draft;
}

/**
 * AI draft is primary for scalar fields (merchant/date/total/currency/category)
 * with heuristic fallback. For items, the heuristic rows are the verified line
 * structure (quantities, weights, no discount/payment rows); AI output only
 * refines product names (and a quantity when the heuristic left it at 1) for
 * rows with the same line total. If the heuristic found no items, AI items are
 * used directly.
 */
export function mergeDrafts(
  primary: ExtractedReceiptDraft,
  fallback: ExtractedReceiptDraft,
): ExtractedReceiptDraft {
  let items: ParsedReceiptItem[];

  if (fallback.items.length === 0) {
    items = primary.items;
  } else if (primary.items.length === 0) {
    items = fallback.items;
  } else {
    const usedPrimary = new Set<number>();
    items = fallback.items.map((item) => {
      const index = primary.items.findIndex(
        (candidate, candidateIndex) =>
          !usedPrimary.has(candidateIndex) &&
          candidate.totalCents === item.totalCents,
      );
      if (index === -1) return item;
      usedPrimary.add(index);
      const refined = primary.items[index];
      const name = refined.name.trim() ? refined.name : item.name;
      const quantity =
        item.quantity !== 1
          ? item.quantity
          : refined.quantity !== 1
            ? refined.quantity
            : item.quantity;
      return { name, quantity, totalCents: item.totalCents };
    });
  }

  return {
    merchant: primary.merchant ?? fallback.merchant,
    date: primary.date ?? fallback.date,
    totalCents: primary.totalCents ?? fallback.totalCents,
    currency: primary.currency ?? fallback.currency,
    categoryName: primary.categoryName ?? fallback.categoryName,
    items,
  };
}
