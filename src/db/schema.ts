import { relations, sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const createdAtColumn = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`);

const updatedAtColumn = () =>
  integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`);

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  color: text('color').notNull(),
  icon: text('icon').notNull(),
  createdAt: createdAtColumn(),
});

export const expenses = sqliteTable('expenses', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  merchant: text('merchant').notNull(),
  /** Local calendar date, stored as YYYY-MM-DD (timezone-free on purpose). */
  date: text('date').notNull(),
  /** Total in integer minor units (cents / paise) to avoid float drift. */
  totalCents: integer('total_cents').notNull(),
  currency: text('currency').notNull(),
  categoryId: integer('category_id')
    .notNull()
    .references(() => categories.id, { onDelete: 'restrict' }),
  receiptImageUri: text('receipt_image_uri'),
  source: text('source', { enum: ['manual', 'scan'] }).notNull().default('manual'),
  createdAt: createdAtColumn(),
  updatedAt: updatedAtColumn(),
});

/** Line items / products bought on a bill. */
export const expenseItems = sqliteTable(
  'expense_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    expenseId: integer('expense_id')
      .notNull()
      .references(() => expenses.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Quantity bought (supports decimals such as 0.5 kg); defaults to 1. */
    quantity: real('quantity').notNull().default(1),
    /** Line total in integer hundredths. */
    totalCents: integer('total_cents').notNull(),
    /** Order of the item as shown on the receipt. */
    position: integer('position').notNull().default(0),
    createdAt: createdAtColumn(),
  },
  (table) => [index('expense_items_expense_id_idx').on(table.expenseId)],
);

/** Simple key/value store for app preferences such as the default currency. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const categoriesRelations = relations(categories, ({ many }) => ({
  expenses: many(expenses),
}));

export const expensesRelations = relations(expenses, ({ one, many }) => ({
  category: one(categories, {
    fields: [expenses.categoryId],
    references: [categories.id],
  }),
  items: many(expenseItems),
}));

export const expenseItemsRelations = relations(expenseItems, ({ one }) => ({
  expense: one(expenses, {
    fields: [expenseItems.expenseId],
    references: [expenses.id],
  }),
}));

export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;
export type Expense = typeof expenses.$inferSelect;
export type NewExpense = typeof expenses.$inferInsert;
export type ExpenseItem = typeof expenseItems.$inferSelect;
export type NewExpenseItem = typeof expenseItems.$inferInsert;
export type Setting = typeof settings.$inferSelect;
