export type ExpenseSort =
  | 'date_desc'
  | 'date_asc'
  | 'amount_desc'
  | 'amount_asc'
  | 'merchant_asc'
  | 'merchant_desc';

export type ExpenseSourceFilter = 'all' | 'manual' | 'scan';
export type ExpenseItemsFilter = 'any' | 'with' | 'without';

export interface ExpenseFilters {
  /** Normalized merchant keys (`lower(trim(merchant))`). Empty = any store. */
  stores: string[];
  /** Category ids. Empty = any type/category. */
  categoryIds: number[];
  /** YYYY-MM-DD or '' for no bound. */
  dateFrom: string;
  dateTo: string;
  /** Raw amount inputs in main units; '' = no bound. */
  minAmount: string;
  maxAmount: string;
  /** Currency codes; empty = any currency. */
  currencies: string[];
  source: ExpenseSourceFilter;
  itemsFilter: ExpenseItemsFilter;
  hasPhoto: boolean;
  /** Bills containing at least one line item whose name matches this text. */
  productQuery: string;
  sort: ExpenseSort;
}

export const DEFAULT_EXPENSE_FILTERS: ExpenseFilters = {
  stores: [],
  categoryIds: [],
  dateFrom: '',
  dateTo: '',
  minAmount: '',
  maxAmount: '',
  currencies: [],
  source: 'all',
  itemsFilter: 'any',
  hasPhoto: false,
  productQuery: '',
  sort: 'date_desc',
};

export const SORT_OPTIONS: { value: ExpenseSort; label: string }[] = [
  { value: 'date_desc', label: 'Newest first' },
  { value: 'date_asc', label: 'Oldest first' },
  { value: 'amount_desc', label: 'Highest amount' },
  { value: 'amount_asc', label: 'Lowest amount' },
  { value: 'merchant_asc', label: 'Store A–Z' },
  { value: 'merchant_desc', label: 'Store Z–A' },
];

export function sortLabel(sort: ExpenseSort): string {
  return SORT_OPTIONS.find((option) => option.value === sort)?.label ?? 'Newest first';
}

/** Number of active filter groups (used for the Filters badge). */
export function countActiveFilters(filters: ExpenseFilters): number {
  let count = 0;
  if (filters.stores.length > 0) count += 1;
  if (filters.categoryIds.length > 0) count += 1;
  if (filters.dateFrom.trim() || filters.dateTo.trim()) count += 1;
  if (filters.minAmount.trim() || filters.maxAmount.trim()) count += 1;
  if (filters.currencies.length > 0) count += 1;
  if (filters.source !== 'all') count += 1;
  if (filters.itemsFilter !== 'any') count += 1;
  if (filters.hasPhoto) count += 1;
  if (filters.productQuery.trim()) count += 1;
  return count;
}
