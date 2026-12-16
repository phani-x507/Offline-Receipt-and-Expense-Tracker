/** Exact-product matching key: trimmed and lower-cased. */
export function normalizeProductName(name: string): string {
  return name.trim().toLowerCase();
}

export interface PriceHistoryRow {
  merchant: string;
  quantity: number;
  totalCents: number;
  date?: string;
}

export interface StoreBestPrice {
  merchant: string;
  merchantKey: string;
  quantity: number;
  totalCents: number;
  /** Price per unit in hundredths (can be fractional when quantity is not 1). */
  unitCents: number;
  date?: string;
}

/**
 * Collapses purchase history into one best (lowest unit-price) entry per store,
 * sorted from cheapest to most expensive. Store matching is case-insensitive and
 * trimmed.
 */
export function findCheapestPerStore(rows: PriceHistoryRow[]): StoreBestPrice[] {
  const byStore = new Map<string, StoreBestPrice>();
  for (const row of rows) {
    const merchantKey = normalizeProductName(row.merchant);
    if (!merchantKey) continue;
    if (!Number.isFinite(row.quantity) || row.quantity <= 0) continue;
    if (!Number.isFinite(row.totalCents) || row.totalCents < 0) continue;
    const unitCents = row.totalCents / row.quantity;
    const existing = byStore.get(merchantKey);
    if (!existing || unitCents < existing.unitCents) {
      byStore.set(merchantKey, {
        merchant: row.merchant.trim(),
        merchantKey,
        quantity: row.quantity,
        totalCents: row.totalCents,
        unitCents,
        date: row.date,
      });
    }
  }
  return [...byStore.values()].sort((a, b) => a.unitCents - b.unitCents);
}

export interface CurrentPriceInput {
  merchant: string;
  quantity: number;
  totalCents: number;
}

export interface PriceComparison {
  cheapest: StoreBestPrice | null;
  currentStoreKey: string | null;
  currentUnitCents: number | null;
  isMoreExpensive: boolean;
  /** Percentage above the cheapest known unit price (0 when not more expensive). */
  percentMore: number;
  sameStoreAsCheapest: boolean;
}

/**
 * Compares the item currently being entered against the cheapest known store
 * price for the exact same product name.
 */
export function comparePrice(
  stores: StoreBestPrice[],
  current: CurrentPriceInput | null,
): PriceComparison {
  const cheapest = stores[0] ?? null;
  const currentStoreKey = current ? normalizeProductName(current.merchant) || null : null;
  let currentUnitCents: number | null = null;
  let isMoreExpensive = false;
  let percentMore = 0;

  if (
    current &&
    Number.isFinite(current.quantity) &&
    current.quantity > 0 &&
    Number.isFinite(current.totalCents) &&
    current.totalCents >= 0
  ) {
    currentUnitCents = current.totalCents / current.quantity;
    if (cheapest) {
      if (currentUnitCents > cheapest.unitCents + 1e-6) {
        isMoreExpensive = true;
        percentMore =
          cheapest.unitCents > 0
            ? ((currentUnitCents - cheapest.unitCents) / cheapest.unitCents) * 100
            : 0;
      }
    }
  }

  return {
    cheapest,
    currentStoreKey,
    currentUnitCents,
    isMoreExpensive,
    percentMore,
    sameStoreAsCheapest:
      cheapest !== null &&
      currentStoreKey !== null &&
      cheapest.merchantKey === currentStoreKey,
  };
}
