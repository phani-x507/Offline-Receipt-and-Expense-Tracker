import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import { initLlama, type LlamaContext } from 'llama.rn';

import type { ExtractedReceiptDraft } from './receiptParser';
import { mergeDrafts, parseLlmDraft } from './llmOutput';

export const MODEL_FILE_NAME = 'qwen2.5-1.5b-instruct-q4_k_m.gguf';
export const MODEL_DISPLAY_NAME = 'Qwen2.5-1.5B-Instruct (Q4_K_M)';
export const MODEL_DOWNLOAD_URL =
  'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf';
/** 1,117,320,736 bytes (~1.04 GB). */
export const MODEL_SIZE_BYTES = 1117320736;
export const MODEL_SHA256 =
  '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e';
export const MODEL_SIZE_LABEL = '1.04 GB';

export interface ModelProgress {
  phase: 'downloading' | 'verifying';
  /** 0..1 */
  ratio: number;
}

function getModelsDir(): string {
  if (!FileSystem.documentDirectory) {
    throw new Error('App document directory is unavailable on this device.');
  }
  return `${FileSystem.documentDirectory}models/`;
}

export function getModelUri(): string {
  return `${getModelsDir()}${MODEL_FILE_NAME}`;
}

function getTempDownloadUri(): string {
  return `${getModelUri()}.part`;
}

async function ensureModelsDir(): Promise<void> {
  await FileSystem.makeDirectoryAsync(getModelsDir(), { intermediates: true });
}

/** True when a file with the expected model name and exact byte size exists. */
export async function isModelInstalled(): Promise<boolean> {
  try {
    const file = new File(getModelUri());
    return file.exists && file.size === MODEL_SIZE_BYTES;
  } catch {
    return false;
  }
}

/** Size in bytes of the installed model file, or null when not present. */
export async function getInstalledModelSize(): Promise<number | null> {
  try {
    const file = new File(getModelUri());
    return file.exists ? file.size : null;
  } catch {
    return null;
  }
}

async function verifyAndInstallTempFile(tempUri: string): Promise<void> {
  const tempFile = new File(tempUri);
  if (!tempFile.exists) {
    throw new Error('The downloaded model file could not be found.');
  }
  if (tempFile.size !== MODEL_SIZE_BYTES) {
    throw new Error(
      `Model file size mismatch (got ${tempFile.size ?? 0} bytes, expected ${MODEL_SIZE_BYTES}). Make sure you selected ${MODEL_FILE_NAME}.`,
    );
  }
  const digest = (await tempFile.digest('SHA-256')).toLowerCase();
  if (digest !== MODEL_SHA256) {
    throw new Error('Model checksum verification failed. Please retry the download.');
  }
  const finalUri = getModelUri();
  await FileSystem.deleteAsync(finalUri, { idempotent: true });
  await FileSystem.moveAsync({ from: tempUri, to: finalUri });
}

/**
 * Downloads the GGUF model once into app-private storage, reporting progress
 * and verifying its SHA-256 before making it available.
 */
export async function downloadModel(
  onProgress?: (progress: ModelProgress) => void,
): Promise<void> {
  await ensureModelsDir();
  const tempUri = getTempDownloadUri();
  try {
    await FileSystem.deleteAsync(tempUri, { idempotent: true });
    const resumable = FileSystem.createDownloadResumable(
      MODEL_DOWNLOAD_URL,
      tempUri,
      {},
      (event) => {
        const total = event.totalBytesExpectedToWrite || MODEL_SIZE_BYTES;
        const ratio =
          total > 0 ? Math.min(event.totalBytesWritten / total, 1) : 0;
        onProgress?.({ phase: 'downloading', ratio });
      },
    );
    const result = await resumable.downloadAsync();
    if (
      !result ||
      (typeof result.status === 'number' &&
        (result.status < 200 || result.status >= 300))
    ) {
      throw new Error(`Model download failed (HTTP ${result?.status ?? 'unknown'}).`);
    }
    onProgress?.({ phase: 'verifying', ratio: 0 });
    await verifyAndInstallTempFile(tempUri);
    onProgress?.({ phase: 'verifying', ratio: 1 });
  } catch (error) {
    await FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => {});
    throw error;
  }
}

/**
 * Lets the user pick a previously downloaded GGUF file from device storage.
 * The file is validated with the same size + SHA-256 checks.
 * Returns true when a model was imported, false when the picker was cancelled.
 */
export async function importModelFromLocalFile(): Promise<boolean> {
  const picked = await File.pickFileAsync({ mimeTypes: ['*/*'] });
  if (picked.canceled) return false;
  await ensureModelsDir();
  const tempUri = getTempDownloadUri();
  try {
    await FileSystem.deleteAsync(tempUri, { idempotent: true });
    await FileSystem.copyAsync({ from: picked.result.uri, to: tempUri });
    await verifyAndInstallTempFile(tempUri);
    return true;
  } catch (error) {
    await FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => {});
    throw error;
  }
}

/** Removes the installed model and releases any loaded inference context. */
export async function deleteModel(): Promise<void> {
  await releaseModel();
  await FileSystem.deleteAsync(getModelUri(), { idempotent: true });
  await FileSystem.deleteAsync(getTempDownloadUri(), { idempotent: true }).catch(() => {});
}

/* -------------------------------------------------------------------------- */
/*  Local inference (llama.rn)                                                */
/* -------------------------------------------------------------------------- */

let contextPromise: Promise<LlamaContext> | null = null;

async function getLlamaContext(): Promise<LlamaContext> {
  if (!contextPromise) {
    contextPromise = (async () => {
      if (!(await isModelInstalled())) {
        throw new Error('The local AI model is not installed.');
      }
      return initLlama({
        model: getModelUri(),
        n_ctx: 2048,
        n_threads: 6,
        n_gpu_layers: 0,
        use_mlock: false,
      });
    })().catch((error) => {
      contextPromise = null;
      throw error;
    });
  }
  return contextPromise;
}

/** Releases the loaded model context (called on delete / before reinstall). */
export async function releaseModel(): Promise<void> {
  const pending = contextPromise;
  contextPromise = null;
  if (!pending) return;
  try {
    const context = await pending;
    await context.release();
  } catch {
    // Context may already be gone; nothing else to clean up.
  }
}

const SYSTEM_PROMPT = `You refine structured expense data from OCR text of a paper receipt.
Return ONLY a JSON object matching the required schema. Rules:
- Use only information present in the receipt text or preliminary parse. Never invent products, brands, sizes, quantities or prices.
- merchant: the store name as printed.
- date: the purchase date as YYYY-MM-DD (convert DD.MM.YYYY or DD.MM.YY).
- total: the final payable total as a decimal string with a dot (e.g. "28.30"). Not items, tax, cash tendered or change.
- currency: 3-letter code (e.g. EUR, USD).
- category: one of the allowed categories.
- items: the purchased product lines. A preliminary parse is provided; keep every product line from it in the same order (including code-like names such as "02-15 V246"), keep its quantities/weights (e.g. 0.684, 2), and keep its line totals exactly as decimal strings.
- For each item name, fix only obvious OCR errors (spacing, missing letters, case) and preserve brands, pack sizes and numbers that are part of the product description. If unsure, keep the preliminary name unchanged.
- Do not add discount lines (negative amounts like "-0,11"), subtotal/total/tax/VAT/MwSt rows, deposit returns, payment/card rows or footer text.`;

function buildUserPrompt(
  receiptText: string,
  categories: string[],
  hint?: ExtractedReceiptDraft,
): string {
  let text = receiptText.trim();
  if (text.length > 4500) {
    text = `${text.slice(0, 1500)}\n...\n${text.slice(-2800)}`;
  }
  const hintBlock = hint
    ? `\nPreliminary parse (authoritative for item rows, quantities and totals; refine names only):\n${JSON.stringify({
        merchant: hint.merchant ?? null,
        date: hint.date ?? null,
        total: hint.totalCents !== undefined ? (hint.totalCents / 100).toFixed(2) : null,
        currency: hint.currency ?? null,
        category: hint.categoryName ?? null,
        items: hint.items.map((item) => ({
          name: item.name,
          quantity: item.quantity,
          total: (item.totalCents / 100).toFixed(2),
        })),
      })}`
    : '';
  return `Allowed categories: ${categories.join(', ')}\n${hintBlock}\n\nReceipt OCR text:\n<<<RECEIPT\n${text}\nRECEIPT>>>`;
}

function buildResponseSchema(categories: string[]) {
  return {
    type: 'object',
    properties: {
      merchant: { type: 'string' },
      date: { type: 'string' },
      total: { type: 'string' },
      currency: { type: 'string' },
      category: { type: 'string', enum: categories },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            quantity: { type: 'number' },
            total: { type: 'string' },
          },
          required: ['name', 'quantity', 'total'],
          additionalProperties: false,
        },
      },
    },
    required: ['merchant', 'date', 'total', 'currency', 'category', 'items'],
    additionalProperties: false,
  };
}

const LLM_TIMEOUT_MS = 150000;

/**
 * Runs the local Qwen model over reconstructed receipt text with
 * schema-constrained JSON output and returns a validated draft.
 */
export async function extractReceiptWithLlm(
  receiptText: string,
  options: { categories: string[]; hint?: ExtractedReceiptDraft },
): Promise<ExtractedReceiptDraft> {
  const context = await getLlamaContext();
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(async () => {
      try {
        await context.stopCompletion();
      } catch {
        // Ignore stop failures.
      }
      reject(new Error('AI extraction timed out.'));
    }, LLM_TIMEOUT_MS);
  });

  try {
    const completionPromise = context.completion({
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: buildUserPrompt(
            receiptText,
            options.categories,
            options.hint,
          ),
        },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          strict: true,
          schema: buildResponseSchema(options.categories),
        },
      },
      n_predict: 512,
      temperature: 0.1,
      top_k: 20,
      top_p: 0.9,
      seed: 42,
      stop: ['</s>', '<|im_end|>', '<|endoftext|>'],
    });
    const result = await Promise.race([completionPromise, timeoutPromise]);
    return parseLlmDraft(result.text, options.categories);
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}

export function mergeWithHeuristic(
  primary: ExtractedReceiptDraft,
  fallback: ExtractedReceiptDraft,
): ExtractedReceiptDraft {
  return mergeDrafts(primary, fallback);
}
