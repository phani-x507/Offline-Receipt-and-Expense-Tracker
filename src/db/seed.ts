import { db } from './client';
import { categories, settings } from './schema';

export const DEFAULT_CURRENCY = 'USD';

export const DEFAULT_CATEGORIES = [
  { name: 'Groceries', color: '#2E7D32', icon: '🛒' },
  { name: 'Dining', color: '#EF6C00', icon: '🍽️' },
  { name: 'Transport', color: '#1565C0', icon: '🚕' },
  { name: 'Shopping', color: '#8E24AA', icon: '🛍️' },
  { name: 'Bills & Utilities', color: '#00838F', icon: '🧾' },
  { name: 'Health', color: '#C62828', icon: '💊' },
  { name: 'Entertainment', color: '#F9A825', icon: '🎬' },
  { name: 'Other', color: '#616161', icon: '📦' },
] as const;

export const CURRENCY_SETTING_KEY = 'currency';
export const CURRENCY_USER_SELECTED_SETTING_KEY = 'currency_user_selected';
export const AI_EXTRACTION_SETTING_KEY = 'ai_extraction_enabled';

/** Idempotent: safe to run on every launch. */
export async function seedDatabase(): Promise<void> {
  await db.insert(categories).values([...DEFAULT_CATEGORIES]).onConflictDoNothing();
  await db
    .insert(settings)
    .values([
      { key: CURRENCY_SETTING_KEY, value: DEFAULT_CURRENCY },
      { key: AI_EXTRACTION_SETTING_KEY, value: '1' },
    ])
    .onConflictDoNothing();
}
