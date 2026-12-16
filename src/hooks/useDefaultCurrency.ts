import { useLiveQuery } from 'drizzle-orm/expo-sqlite';

import { currencySettingQuery } from '@/db/queries';
import { DEFAULT_CURRENCY } from '@/db/seed';

/** Reactive default currency from the settings table (falls back to USD). */
export function useDefaultCurrency(): string {
  const { data } = useLiveQuery(currencySettingQuery(), []);
  return data[0]?.value ?? DEFAULT_CURRENCY;
}
