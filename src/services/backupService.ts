import { File, Paths } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import { sqliteDb } from '@/db/client';

export const BACKUP_APP_ID = 'offline-receipt-expense-tracker';
export const BACKUP_FORMAT_VERSION = 1;

export interface BackupCategoryRow {
  id: number;
  name: string;
  color: string;
  icon: string;
  created_at: number;
}

export interface BackupExpenseRow {
  id: number;
  merchant: string;
  date: string;
  total_cents: number;
  currency: string;
  category_id: number;
  /** Media is never exported; always null in a backup. */
  receipt_image_uri: null;
  source: 'manual' | 'scan';
  created_at: number;
  updated_at: number;
}

export interface BackupExpenseItemRow {
  id: number;
  expense_id: number;
  name: string;
  quantity: number;
  total_cents: number;
  position: number;
  created_at: number;
}

export interface BackupSettingRow {
  key: string;
  value: string;
}

export interface BackupData {
  categories: BackupCategoryRow[];
  expenses: BackupExpenseRow[];
  expense_items: BackupExpenseItemRow[];
  settings: BackupSettingRow[];
}

export interface BackupFile {
  app: string;
  formatVersion: number;
  exportedAt: string;
  includesMedia: false;
  data: BackupData;
}

export interface BackupSummary {
  categories: number;
  expenses: number;
  items: number;
}

function summarize(backup: BackupFile): BackupSummary {
  return {
    categories: backup.data.categories.length,
    expenses: backup.data.expenses.length,
    items: backup.data.expense_items.length,
  };
}

export function summarizeBackup(backup: BackupFile): BackupSummary {
  return summarize(backup);
}

/* -------------------------------------------------------------------------- */
/*  Export                                                                    */
/* -------------------------------------------------------------------------- */

export async function createBackup(): Promise<{
  backup: BackupFile;
  json: string;
  filename: string;
}> {
  const categories = await sqliteDb.getAllAsync<BackupCategoryRow>(
    'SELECT id, name, color, icon, created_at FROM categories ORDER BY id',
  );
  const expenseRows = await sqliteDb.getAllAsync<Omit<BackupExpenseRow, 'receipt_image_uri'>>(
    `SELECT id, merchant, date, total_cents, currency, category_id, source, created_at, updated_at
       FROM expenses ORDER BY id`,
  );
  const items = await sqliteDb.getAllAsync<BackupExpenseItemRow>(
    `SELECT id, expense_id, name, quantity, total_cents, position, created_at
       FROM expense_items ORDER BY id`,
  );
  const settings = await sqliteDb.getAllAsync<BackupSettingRow>(
    'SELECT key, value FROM settings ORDER BY key',
  );

  const backup: BackupFile = {
    app: BACKUP_APP_ID,
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    includesMedia: false,
    data: {
      categories,
      // Receipt photos live only on the original device, so their local URIs
      // are stripped rather than exported as broken paths.
      expenses: expenseRows.map((row) => ({
        ...row,
        source: row.source === 'scan' ? 'scan' : 'manual',
        receipt_image_uri: null,
      })),
      expense_items: items,
      settings,
    },
  };

  return {
    backup,
    json: JSON.stringify(backup, null, 2),
    filename: buildBackupFilename(),
  };
}

function buildBackupFilename(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}-${pad(now.getMinutes())}`;
  return `receipt-tracker-backup-${date}_${time}.json`;
}

/** Writes a JSON backup to the cache folder and opens the system share sheet. */
export async function exportBackupToShare(): Promise<{
  filename: string;
  summary: BackupSummary;
}> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing files is not available on this device.');
  }
  const { backup, json, filename } = await createBackup();
  const file = new File(Paths.cache, filename);
  if (file.exists) file.delete();
  file.create();
  await file.write(json);
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Export receipt data',
    UTI: 'public.json',
  });
  return { filename, summary: summarize(backup) };
}

/* -------------------------------------------------------------------------- */
/*  Import                                                                    */
/* -------------------------------------------------------------------------- */

/** Opens the system file picker, parses and validates a backup. Null if canceled. */
export async function pickBackupFile(): Promise<BackupFile | null> {
  const picked = await File.pickFileAsync({
    mimeTypes: ['*/*'],
    multipleFiles: false,
  });
  if (picked.canceled || !picked.result) return null;

  const tempFile = new File(Paths.cache, 'receipt-tracker-import-temp.json');
  try {
    if (tempFile.exists) tempFile.delete();
    await FileSystem.copyAsync({ from: picked.result.uri, to: tempFile.uri });
    const raw = await tempFile.text();
    return parseBackup(raw);
  } finally {
    if (tempFile.exists) tempFile.delete();
  }
}

function parseBackup(raw: string): BackupFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('This file is not a valid backup (expected JSON).');
  }
  const root = asObject(parsed, 'backup');
  if (root.app !== BACKUP_APP_ID) {
    throw new Error('This file is not a Receipt Tracker backup.');
  }
  if (typeof root.formatVersion !== 'number' || !Number.isInteger(root.formatVersion)) {
    throw new Error('The backup file is missing a valid format version.');
  }
  if (root.formatVersion > BACKUP_FORMAT_VERSION) {
    throw new Error('This backup was created by a newer version of the app.');
  }
  if (root.formatVersion < 1) {
    throw new Error('The backup format version is not supported.');
  }

  const data = asObject(root.data, 'backup data');
  const rawCategories = asArray(data.categories, 'categories');
  const rawExpenses = asArray(data.expenses, 'expenses');
  const rawItems = asArray(data.expense_items, 'expense_items');
  const rawSettings = asArray(data.settings, 'settings');

  const categories: BackupCategoryRow[] = rawCategories.map((entry, index) => {
    const row = asObject(entry, `category ${index + 1}`);
    return {
      id: requireInt(row.id, `category ${index + 1} id`),
      name: requireString(row.name, `category ${index + 1} name`),
      color: typeof row.color === 'string' ? row.color : '#8B5CF6',
      icon: typeof row.icon === 'string' ? row.icon : '📦',
      created_at: optionalTimestamp(row.created_at),
    };
  });

  const expenses: BackupExpenseRow[] = rawExpenses.map((entry, index) => {
    const row = asObject(entry, `expense ${index + 1}`);
    const source = row.source === 'scan' ? 'scan' : 'manual';
    return {
      id: requireInt(row.id, `expense ${index + 1} id`),
      merchant: requireString(row.merchant, `expense ${index + 1} merchant`),
      date: requireString(row.date, `expense ${index + 1} date`),
      total_cents: requireInt(row.total_cents, `expense ${index + 1} total`),
      currency: requireString(row.currency, `expense ${index + 1} currency`),
      category_id: requireInt(row.category_id, `expense ${index + 1} category`),
      receipt_image_uri: null,
      source,
      created_at: optionalTimestamp(row.created_at),
      updated_at: optionalTimestamp(row.updated_at),
    };
  });

  const items: BackupExpenseItemRow[] = rawItems.map((entry, index) => {
    const row = asObject(entry, `item ${index + 1}`);
    return {
      id: requireInt(row.id, `item ${index + 1} id`),
      expense_id: requireInt(row.expense_id, `item ${index + 1} expense`),
      name: requireString(row.name, `item ${index + 1} name`),
      quantity: requireNumber(row.quantity, `item ${index + 1} quantity`) || 1,
      total_cents: requireInt(row.total_cents, `item ${index + 1} total`),
      position: optionalInt(row.position) ?? 0,
      created_at: optionalTimestamp(row.created_at),
    };
  });

  const settings: BackupSettingRow[] = rawSettings.map((entry, index) => {
    const row = asObject(entry, `setting ${index + 1}`);
    return {
      key: requireString(row.key, `setting ${index + 1} key`),
      value: requireString(row.value, `setting ${index + 1} value`),
    };
  });

  const categoryIds = new Set(categories.map((row) => row.id));
  for (const expense of expenses) {
    if (!categoryIds.has(expense.category_id)) {
      throw new Error(
        `The backup references a category (${expense.category_id}) that is missing from the file.`,
      );
    }
  }
  const expenseIds = new Set(expenses.map((row) => row.id));
  for (const item of items) {
    if (!expenseIds.has(item.expense_id)) {
      throw new Error(
        `The backup references an expense (${item.expense_id}) that is missing from the file.`,
      );
    }
  }

  return {
    app: BACKUP_APP_ID,
    formatVersion: root.formatVersion,
    exportedAt: typeof root.exportedAt === 'string' ? root.exportedAt : '',
    includesMedia: false,
    data: { categories, expenses, expense_items: items, settings },
  };
}

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`The backup file is malformed (${label}).`);
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`The backup file is missing its ${label} list.`);
  }
  return value;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`The backup file has an invalid ${label}.`);
  }
  return value;
}

function requireNumber(value: unknown, label: string): number {
  const num = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isFinite(num)) {
    throw new Error(`The backup file has an invalid ${label}.`);
  }
  return num;
}

function requireInt(value: unknown, label: string): number {
  const num = requireNumber(value, label);
  if (!Number.isInteger(num)) {
    throw new Error(`The backup file has an invalid ${label}.`);
  }
  return num;
}

function optionalInt(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  const num = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof num === 'number' && Number.isFinite(num) ? Math.trunc(num) : null;
}

function optionalTimestamp(value: unknown): number {
  const num = optionalInt(value);
  return num !== null && num > 0 ? num : Date.now();
}

/**
 * Replaces all local data (categories, expenses, line items, settings) with the
 * backup's contents in a single transaction. Receipt photos are left out of
 * backups, so imported expenses start without attached images.
 */
export async function applyBackupImport(backup: BackupFile): Promise<BackupSummary> {
  const { categories, expenses, expense_items: items, settings } = backup.data;

  await sqliteDb.withTransactionAsync(async () => {
    await sqliteDb.execAsync(`
      DELETE FROM expense_items;
      DELETE FROM expenses;
      DELETE FROM categories;
      DELETE FROM settings;
      DELETE FROM sqlite_sequence WHERE name IN ('categories', 'expenses', 'expense_items');
    `);

    for (const row of categories) {
      await sqliteDb.runAsync(
        'INSERT INTO categories (id, name, color, icon, created_at) VALUES (?, ?, ?, ?, ?)',
        row.id,
        row.name,
        row.color,
        row.icon,
        row.created_at,
      );
    }
    for (const row of expenses) {
      await sqliteDb.runAsync(
        `INSERT INTO expenses
           (id, merchant, date, total_cents, currency, category_id, receipt_image_uri, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        row.id,
        row.merchant,
        row.date,
        row.total_cents,
        row.currency,
        row.category_id,
        null,
        row.source,
        row.created_at,
        row.updated_at,
      );
    }
    for (const row of items) {
      await sqliteDb.runAsync(
        `INSERT INTO expense_items (id, expense_id, name, quantity, total_cents, position, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        row.id,
        row.expense_id,
        row.name,
        row.quantity,
        row.total_cents,
        row.position,
        row.created_at,
      );
    }
    for (const row of settings) {
      await sqliteDb.runAsync(
        'INSERT INTO settings (key, value) VALUES (?, ?)',
        row.key,
        row.value,
      );
    }
    // Make sure the core preference keys always exist after a restore.
    await sqliteDb.runAsync(
      "INSERT OR IGNORE INTO settings (key, value) VALUES ('currency', 'USD')",
    );
    await sqliteDb.runAsync(
      "INSERT OR IGNORE INTO settings (key, value) VALUES ('ai_extraction_enabled', '1')",
    );
  });

  return summarize(backup);
}