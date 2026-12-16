/** Dates are stored as local calendar days ("YYYY-MM-DD") with no timezone. */

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function parseISODateLocal(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const [, y, m, d] = match;
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function isValidISODate(iso: string): boolean {
  return parseISODateLocal(iso) !== null;
}

export function formatDateHuman(iso: string): string {
  const date = parseISODateLocal(iso);
  if (!date) return iso;
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export interface MonthRange {
  /** First day of the month, inclusive, YYYY-MM-DD */
  start: string;
  /** Last day of the month, inclusive, YYYY-MM-DD */
  end: string;
  /** Human label such as "December 2026" */
  label: string;
}

export function getMonthRange(reference: Date = new Date()): MonthRange {
  const startDate = new Date(reference.getFullYear(), reference.getMonth(), 1);
  const endDate = new Date(reference.getFullYear(), reference.getMonth() + 1, 0);
  return {
    start: toISODate(startDate),
    end: toISODate(endDate),
    label: startDate.toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
    }),
  };
}

export type DateRangePreset =
  | 'all'
  | 'this_month'
  | 'last_month'
  | 'last_30_days'
  | 'last_3_months'
  | 'this_year';

export const DATE_RANGE_PRESETS: { value: DateRangePreset; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'last_30_days', label: 'Last 30 days' },
  { value: 'last_3_months', label: 'Last 3 months' },
  { value: 'this_year', label: 'This year' },
];

/** Returns the inclusive ISO date range for a preset (null for "All time"). */
export function getDatePresetRange(
  preset: DateRangePreset,
  reference: Date = new Date(),
): { from: string; to: string } | null {
  const year = reference.getFullYear();
  const month = reference.getMonth();
  switch (preset) {
    case 'all':
      return null;
    case 'this_month': {
      const range = getMonthRange(reference);
      return { from: range.start, to: range.end };
    }
    case 'last_month': {
      const range = getMonthRange(new Date(year, month - 1, 1));
      return { from: range.start, to: range.end };
    }
    case 'last_30_days': {
      const from = new Date(year, month, reference.getDate() - 29);
      return { from: toISODate(from), to: toISODate(reference) };
    }
    case 'last_3_months': {
      const from = new Date(year, month - 2, 1);
      return { from: toISODate(from), to: toISODate(reference) };
    }
    case 'this_year':
      return { from: toISODate(new Date(year, 0, 1)), to: toISODate(new Date(year, 11, 31)) };
    default:
      return null;
  }
}
