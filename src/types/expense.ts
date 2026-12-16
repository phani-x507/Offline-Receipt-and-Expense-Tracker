export type ExpenseSource = 'manual' | 'scan';

/** A single line item on a bill (product bought, quantity, line total). */
export interface ExpenseItemInput {
  name: string;
  quantity: number;
  /** Line total in integer hundredths. */
  totalCents: number;
}

export interface ExpenseItemDto extends ExpenseItemInput {
  id: number;
  position: number;
}

/** Editable fields captured by the confirmation form (and later by the scan pipeline). */
export interface ExpenseInput {
  merchant: string;
  /** Local calendar date in ISO format: YYYY-MM-DD */
  date: string;
  /** Integer minor units (e.g. cents) to avoid floating-point errors. */
  totalCents: number;
  /** ISO 4217 currency code, e.g. "USD". */
  currency: string;
  categoryId: number;
  receiptImageUri?: string | null;
  source?: ExpenseSource;
  /** Line items on the bill; omitted on update means "leave items untouched". */
  items?: ExpenseItemInput[];
}

export interface ExpenseWithCategory {
  id: number;
  merchant: string;
  date: string;
  totalCents: number;
  currency: string;
  categoryId: number;
  categoryName: string;
  categoryColor: string;
  categoryIcon: string;
  receiptImageUri: string | null;
  source: ExpenseSource;
  itemCount: number;
  createdAt: Date;
  updatedAt: Date;
}
