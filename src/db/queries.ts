import { and, asc, desc, eq, gte, inArray, like, lt, lte, ne, or, sql } from 'drizzle-orm';

import type { ExpenseInput, ExpenseItemDto, ExpenseItemInput } from '@/types/expense';
import type { ExpenseFilters } from '@/types/filters';
import { parseAmountToCents } from '@/utils/money';
import { normalizeProductName } from '@/utils/products';

import { db } from './client';
import { categories, expenseItems, expenses, settings } from './schema';
import {
  AI_EXTRACTION_SETTING_KEY,
  CURRENCY_SETTING_KEY,
  CURRENCY_USER_SELECTED_SETTING_KEY,
  DEFAULT_CURRENCY,
} from './seed';

/* -------------------------------------------------------------------------- */
/*  Live queries (used with drizzle's useLiveQuery)                           */
/* -------------------------------------------------------------------------- */

export function categoriesQuery() {
  return db.select().from(categories).orderBy(categories.id);
}

export function expensesListQuery(search: string) {
  const term = search.trim();
  const base = db
    .select({
      id: expenses.id,
      merchant: expenses.merchant,
      date: expenses.date,
      totalCents: expenses.totalCents,
      currency: expenses.currency,
      categoryId: expenses.categoryId,
      categoryName: categories.name,
      categoryColor: categories.color,
      categoryIcon: categories.icon,
      receiptImageUri: expenses.receiptImageUri,
      source: expenses.source,
      itemCount: sql<number>`(select count(*) from ${expenseItems} where ${expenseItems.expenseId} = ${expenses.id})`.mapWith(Number),
      createdAt: expenses.createdAt,
      updatedAt: expenses.updatedAt,
    })
    .from(expenses)
    .innerJoin(categories, eq(expenses.categoryId, categories.id));

  const filtered = term
    ? base.where(
        or(
          like(expenses.merchant, `%${term}%`),
          like(categories.name, `%${term}%`),
        ),
      )
    : base;

  return filtered.orderBy(desc(expenses.date), desc(expenses.id));
}

/**
 * Full filtering/sorting query used by the Expenses screen. All provided
 * filter groups are combined with AND; values inside a multi-select group
 * (stores/categories/currencies) are combined with OR.
 */
export function expensesFilteredListQuery(search: string, filters: ExpenseFilters) {
  const conditions: ReturnType<typeof sql>[] = [];

  const term = search.trim().toLowerCase();
  if (term) {
    const pattern = `%${term}%`;
    const searchCondition = or(
      sql`lower(${expenses.merchant}) like ${pattern}`,
      sql`lower(${categories.name}) like ${pattern}`,
      sql`exists (select 1 from ${expenseItems} where ${expenseItems.expenseId} = ${expenses.id} and lower(${expenseItems.name}) like ${pattern})`,
    );
    if (searchCondition) conditions.push(searchCondition);
  }

  const selectedStores = filters.stores
    .map((store) => normalizeProductName(store))
    .filter((store) => store.length > 0);
  if (selectedStores.length > 0) {
    const storeCondition = or(
      ...selectedStores.map(
        (store) => sql`lower(trim(${expenses.merchant})) = ${store}`,
      ),
    );
    if (storeCondition) conditions.push(storeCondition);
  }

  if (filters.categoryIds.length > 0) {
    conditions.push(inArray(expenses.categoryId, filters.categoryIds));
  }

  const dateFrom = filters.dateFrom.trim();
  const dateTo = filters.dateTo.trim();
  if (dateFrom) conditions.push(gte(expenses.date, dateFrom));
  if (dateTo) conditions.push(lte(expenses.date, dateTo));

  if (filters.minAmount.trim()) {
    const minCents = parseAmountToCents(filters.minAmount);
    if (minCents !== null && minCents >= 0) {
      conditions.push(gte(expenses.totalCents, minCents));
    }
  }
  if (filters.maxAmount.trim()) {
    const maxCents = parseAmountToCents(filters.maxAmount);
    if (maxCents !== null && maxCents >= 0) {
      conditions.push(lte(expenses.totalCents, maxCents));
    }
  }

  if (filters.currencies.length > 0) {
    conditions.push(inArray(expenses.currency, filters.currencies));
  }

  if (filters.source !== 'all') {
    conditions.push(eq(expenses.source, filters.source));
  }

  if (filters.itemsFilter === 'with') {
    conditions.push(
      sql`exists (select 1 from ${expenseItems} where ${expenseItems.expenseId} = ${expenses.id})`,
    );
  } else if (filters.itemsFilter === 'without') {
    conditions.push(
      sql`not exists (select 1 from ${expenseItems} where ${expenseItems.expenseId} = ${expenses.id})`,
    );
  }

  if (filters.hasPhoto) {
    conditions.push(
      sql`${expenses.receiptImageUri} is not null and ${expenses.receiptImageUri} != ''`,
    );
  }

  const productTerm = filters.productQuery.trim().toLowerCase();
  if (productTerm) {
    const productPattern = `%${productTerm}%`;
    conditions.push(
      sql`exists (select 1 from ${expenseItems} where ${expenseItems.expenseId} = ${expenses.id} and lower(${expenseItems.name}) like ${productPattern})`,
    );
  }

  const base = db
    .select({
      id: expenses.id,
      merchant: expenses.merchant,
      date: expenses.date,
      totalCents: expenses.totalCents,
      currency: expenses.currency,
      categoryId: expenses.categoryId,
      categoryName: categories.name,
      categoryColor: categories.color,
      categoryIcon: categories.icon,
      receiptImageUri: expenses.receiptImageUri,
      source: expenses.source,
      itemCount: sql<number>`(select count(*) from ${expenseItems} where ${expenseItems.expenseId} = ${expenses.id})`.mapWith(Number),
      createdAt: expenses.createdAt,
      updatedAt: expenses.updatedAt,
    })
    .from(expenses)
    .innerJoin(categories, eq(expenses.categoryId, categories.id));

  const filtered =
    conditions.length > 0 ? base.where(and(...conditions)) : base;

  switch (filters.sort) {
    case 'date_asc':
      return filtered.orderBy(asc(expenses.date), asc(expenses.id));
    case 'amount_desc':
      return filtered.orderBy(
        desc(expenses.totalCents),
        desc(expenses.date),
        desc(expenses.id),
      );
    case 'amount_asc':
      return filtered.orderBy(
        asc(expenses.totalCents),
        desc(expenses.date),
        desc(expenses.id),
      );
    case 'merchant_asc':
      return filtered.orderBy(
        asc(sql`lower(${expenses.merchant})`),
        desc(expenses.date),
        desc(expenses.id),
      );
    case 'merchant_desc':
      return filtered.orderBy(
        desc(sql`lower(${expenses.merchant})`),
        desc(expenses.date),
        desc(expenses.id),
      );
    case 'date_desc':
    default:
      return filtered.orderBy(desc(expenses.date), desc(expenses.id));
  }
}

/** Distinct stores (normalized key, display name, count) for filter choices. */
export function filterStoresQuery() {
  const merchantKey = sql<string>`lower(trim(${expenses.merchant}))`;
  return db
    .select({
      key: merchantKey,
      name: sql<string>`min(${expenses.merchant})`,
      count: sql<number>`count(*)`.mapWith(Number),
    })
    .from(expenses)
    .groupBy(merchantKey)
    .orderBy(asc(sql`lower(min(${expenses.merchant}))`));
}

/** Distinct currencies present in saved expenses for filter choices. */
export function filterCurrenciesQuery() {
  return db
    .selectDistinct({ currency: expenses.currency })
    .from(expenses)
    .orderBy(asc(expenses.currency));
}

export function currencySettingQuery() {
  return db
    .select()
    .from(settings)
    .where(eq(settings.key, CURRENCY_SETTING_KEY));
}

export function aiExtractionSettingQuery() {
  return db
    .select()
    .from(settings)
    .where(eq(settings.key, AI_EXTRACTION_SETTING_KEY));
}

export function periodSummaryQuery(start: string, end: string, currency: string) {
  return db
    .select({
      totalCents: sql<number>`coalesce(sum(${expenses.totalCents}), 0)`.mapWith(Number),
      count: sql<number>`count(${expenses.id})`.mapWith(Number),
    })
    .from(expenses)
    .where(
      and(
        gte(expenses.date, start),
        lte(expenses.date, end),
        eq(expenses.currency, currency),
      ),
    );
}

export function categoryBreakdownQuery(start: string, end: string, currency: string) {
  return db
    .select({
      categoryId: categories.id,
      name: categories.name,
      color: categories.color,
      icon: categories.icon,
      totalCents: sql<number>`coalesce(sum(${expenses.totalCents}), 0)`.mapWith(Number),
      count: sql<number>`count(${expenses.id})`.mapWith(Number),
    })
    .from(expenses)
    .innerJoin(categories, eq(expenses.categoryId, categories.id))
    .where(
      and(
        gte(expenses.date, start),
        lte(expenses.date, end),
        eq(expenses.currency, currency),
      ),
    )
    .groupBy(categories.id)
    .orderBy(desc(sql`sum(${expenses.totalCents})`));
}

/** Currencies other than the selected one that have recorded expenses. */
export function otherCurrenciesQuery(currency: string) {
  return db
    .selectDistinct({ currency: expenses.currency })
    .from(expenses)
    .where(ne(expenses.currency, currency));
}

/**
 * Monthly spending buckets between two ISO dates (inclusive), keyed by
 * "YYYY-MM". Months with no expenses are simply absent from the result.
 */
export function monthlyTrendQuery(start: string, end: string, currency: string) {
  const monthKey = sql<string>`substr(${expenses.date}, 1, 7)`;
  return db
    .select({
      month: monthKey,
      totalCents: sql<number>`coalesce(sum(${expenses.totalCents}), 0)`.mapWith(Number),
      count: sql<number>`count(${expenses.id})`.mapWith(Number),
    })
    .from(expenses)
    .where(
      and(
        gte(expenses.date, start),
        lte(expenses.date, end),
        eq(expenses.currency, currency),
      ),
    )
    .groupBy(monthKey)
    .orderBy(monthKey);
}

/**
 * Top merchants for a period, grouping case-insensitively / ignoring
 * surrounding whitespace while displaying one canonical spelling.
 */
export function topMerchantsQuery(
  start: string,
  end: string,
  currency: string,
  limit = 5,
) {
  const normalizedMerchant = sql`lower(trim(${expenses.merchant}))`;
  return db
    .select({
      merchant: sql<string>`min(${expenses.merchant})`,
      totalCents: sql<number>`coalesce(sum(${expenses.totalCents}), 0)`.mapWith(Number),
      count: sql<number>`count(${expenses.id})`.mapWith(Number),
    })
    .from(expenses)
    .where(
      and(
        gte(expenses.date, start),
        lte(expenses.date, end),
        eq(expenses.currency, currency),
      ),
    )
    .groupBy(normalizedMerchant)
    .orderBy(
      desc(sql`sum(${expenses.totalCents})`),
      desc(sql`count(${expenses.id})`),
      asc(sql`lower(min(${expenses.merchant}))`),
    )
    .limit(limit);
}

/* -------------------------------------------------------------------------- */
/*  Product catalog (learned automatically from saved line items)             */
/* -------------------------------------------------------------------------- */

const normalizedItemNameSql = sql`lower(trim(${expenseItems.name}))`;

/**
 * Previously saved product names starting with the given prefix, most recently
 * used first. Empty prefix returns no rows.
 */
export function productSuggestionsQuery(prefix: string) {
  const normalizedPrefix = normalizeProductName(prefix);
  const condition =
    normalizedPrefix.length === 0
      ? sql`1 = 0`
      : sql`substr(${normalizedItemNameSql}, 1, ${normalizedPrefix.length}) = ${normalizedPrefix}`;
  return db
    .select({
      name: sql<string>`min(${expenseItems.name})`,
    })
    .from(expenseItems)
    .where(condition)
    .groupBy(normalizedItemNameSql)
    .orderBy(desc(sql`max(${expenseItems.createdAt})`))
    .limit(6);
}

/**
 * Every saved purchase of the exact product (same normalized name) in the
 * selected currency, with store, quantity and line total for price comparison.
 */
export function productPriceHistoryQuery(normalizedName: string, currency: string) {
  return db
    .select({
      merchant: expenses.merchant,
      quantity: expenseItems.quantity,
      totalCents: expenseItems.totalCents,
      date: expenses.date,
    })
    .from(expenseItems)
    .innerJoin(expenses, eq(expenseItems.expenseId, expenses.id))
    .where(
      and(
        sql`${normalizedItemNameSql} = ${normalizedName}`,
        eq(expenses.currency, currency),
      ),
    )
    .orderBy(desc(expenses.date), desc(expenseItems.id));
}

/** Latest saved purchase of a product (used to prefill price on selection). */
export async function getLatestProductPurchase(
  normalizedName: string,
  currency: string,
) {
  const rows = await productPriceHistoryQuery(normalizedName, currency).limit(1);
  return rows[0] ?? null;
}

const normalizedMerchantSql = sql`lower(trim(${expenses.merchant}))`;

/**
 * Previously saved merchant names starting with the given prefix, most
 * recently entered first. Empty prefix returns no rows.
 */
export function merchantSuggestionsQuery(prefix: string) {
  const normalizedPrefix = normalizeProductName(prefix);
  const condition =
    normalizedPrefix.length === 0
      ? sql`1 = 0`
      : sql`substr(${normalizedMerchantSql}, 1, ${normalizedPrefix.length}) = ${normalizedPrefix}`;
  return db
    .select({
      name: sql<string>`min(${expenses.merchant})`,
    })
    .from(expenses)
    .where(condition)
    .groupBy(normalizedMerchantSql)
    .orderBy(desc(sql`max(${expenses.createdAt})`))
    .limit(6);
}

/* -------------------------------------------------------------------------- */
/*  Settings                                                                  */
/* -------------------------------------------------------------------------- */

export async function getDefaultCurrency(): Promise<string> {
  const rows = await db
    .select()
    .from(settings)
    .where(eq(settings.key, CURRENCY_SETTING_KEY))
    .limit(1);
  return rows[0]?.value ?? DEFAULT_CURRENCY;
}

export async function setDefaultCurrency(
  code: string,
  options?: { userInitiated?: boolean },
): Promise<void> {
  // Record an explicit user choice before changing the currency so the
  // dashboard's first-currency auto-adoption can never race with this write.
  if (options?.userInitiated) {
    await db
      .insert(settings)
      .values({ key: CURRENCY_USER_SELECTED_SETTING_KEY, value: '1' })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: '1' },
      });
  }
  await db
    .insert(settings)
    .values({ key: CURRENCY_SETTING_KEY, value: code })
    .onConflictDoUpdate({ target: settings.key, set: { value: code } });
}

/** Live setting row marking that the user picked a default currency explicitly. */
export function currencyUserSelectedQuery() {
  return db
    .select()
    .from(settings)
    .where(eq(settings.key, CURRENCY_USER_SELECTED_SETTING_KEY));
}

/** Per-currency expense counts across all time (used to adopt a first currency). */
export function currencyUsageQuery() {
  return db
    .select({
      currency: expenses.currency,
      count: sql<number>`count(${expenses.id})`.mapWith(Number),
      totalCents: sql<number>`coalesce(sum(${expenses.totalCents}), 0)`.mapWith(Number),
    })
    .from(expenses)
    .groupBy(expenses.currency);
}

/** Latest month before `beforeDate` that has expenses in the given currency. */
export function latestEarlierMonthQuery(currency: string, beforeDate: string) {
  const month = sql<string>`substr(${expenses.date}, 1, 7)`;
  return db
    .select({
      month,
      count: sql<number>`count(${expenses.id})`.mapWith(Number),
      totalCents: sql<number>`coalesce(sum(${expenses.totalCents}), 0)`.mapWith(Number),
    })
    .from(expenses)
    .where(and(eq(expenses.currency, currency), lt(expenses.date, beforeDate)))
    .groupBy(sql`substr(${expenses.date}, 1, 7)`)
    .orderBy(desc(sql`substr(${expenses.date}, 1, 7)`))
    .limit(1);
}

/** Whether the local AI model should be used for scanning (default: enabled). */
export async function isAiExtractionEnabled(): Promise<boolean> {
  const rows = await aiExtractionSettingQuery().limit(1);
  // Missing row defaults to enabled; explicit '0' disables AI extraction.
  return rows[0]?.value !== '0';
}

export async function setAiExtractionEnabled(enabled: boolean): Promise<void> {
  await db
    .insert(settings)
    .values({ key: AI_EXTRACTION_SETTING_KEY, value: enabled ? '1' : '0' })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: enabled ? '1' : '0' },
    });
}

/* -------------------------------------------------------------------------- */
/*  Expense CRUD                                                              */
/* -------------------------------------------------------------------------- */

/** Live single-bill detail (with category info) for the read-only bill view. */
export function expenseDetailQuery(id: number) {
  return db
    .select({
      id: expenses.id,
      merchant: expenses.merchant,
      date: expenses.date,
      totalCents: expenses.totalCents,
      currency: expenses.currency,
      categoryId: expenses.categoryId,
      categoryName: categories.name,
      categoryColor: categories.color,
      categoryIcon: categories.icon,
      receiptImageUri: expenses.receiptImageUri,
      source: expenses.source,
      createdAt: expenses.createdAt,
      updatedAt: expenses.updatedAt,
    })
    .from(expenses)
    .innerJoin(categories, eq(expenses.categoryId, categories.id))
    .where(eq(expenses.id, id))
    .limit(1);
}

/** Live line items for a bill, in receipt order. */
export function expenseItemsLiveQuery(expenseId: number) {
  return db
    .select({
      id: expenseItems.id,
      name: expenseItems.name,
      quantity: expenseItems.quantity,
      totalCents: expenseItems.totalCents,
      position: expenseItems.position,
    })
    .from(expenseItems)
    .where(eq(expenseItems.expenseId, expenseId))
    .orderBy(expenseItems.position, expenseItems.id);
}

export async function getExpenseById(id: number) {
  const rows = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getExpenseItems(expenseId: number): Promise<ExpenseItemDto[]> {
  const rows = await db
    .select()
    .from(expenseItems)
    .where(eq(expenseItems.expenseId, expenseId))
    .orderBy(expenseItems.position, expenseItems.id);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    quantity: row.quantity,
    totalCents: row.totalCents,
    position: row.position,
  }));
}

function toExpenseValues(input: ExpenseInput) {
  return {
    merchant: input.merchant.trim(),
    date: input.date,
    totalCents: Math.round(input.totalCents),
    currency: input.currency,
    categoryId: input.categoryId,
    receiptImageUri: input.receiptImageUri ?? null,
    source: input.source ?? ('manual' as const),
  };
}

function toItemValues(expenseId: number, items: ExpenseItemInput[]) {
  return items.map((item, index) => ({
    expenseId,
    name: item.name.trim(),
    quantity: item.quantity,
    totalCents: Math.round(item.totalCents),
    position: index,
  }));
}

export async function createExpense(input: ExpenseInput): Promise<number> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(expenses)
      .values(toExpenseValues(input))
      .returning({ id: expenses.id });
    const expenseId = row.id;
    const items = input.items ?? [];
    if (items.length > 0) {
      await tx.insert(expenseItems).values(toItemValues(expenseId, items));
    }
    return expenseId;
  });
}

export async function updateExpense(id: number, input: ExpenseInput): Promise<void> {
  const values = toExpenseValues(input);
  await db.transaction(async (tx) => {
    await tx
      .update(expenses)
      .set({
        merchant: values.merchant,
        date: values.date,
        totalCents: values.totalCents,
        currency: values.currency,
        categoryId: values.categoryId,
        receiptImageUri: values.receiptImageUri,
        ...(input.source ? { source: input.source } : {}),
        updatedAt: new Date(),
      })
      .where(eq(expenses.id, id));
    if (input.items !== undefined) {
      await tx.delete(expenseItems).where(eq(expenseItems.expenseId, id));
      if (input.items.length > 0) {
        await tx.insert(expenseItems).values(toItemValues(id, input.items));
      }
    }
  });
}

export async function deleteExpenseById(id: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(expenseItems).where(eq(expenseItems.expenseId, id));
    await tx.delete(expenses).where(eq(expenses.id, id));
  });
}
