import * as FileSystem from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

const RECEIPTS_DIR_NAME = 'receipts';
/** Images narrower than this are upscaled before OCR for better accuracy. */
const OCR_MIN_WIDTH = 1000;
const OCR_MAX_WIDTH = 1240;
const OCR_MAX_SCALE = 4;

function getReceiptsDir(): string {
  if (!FileSystem.documentDirectory) {
    throw new Error('App document directory is unavailable on this device.');
  }
  return `${FileSystem.documentDirectory}${RECEIPTS_DIR_NAME}/`;
}

function guessExtension(uri: string): string {
  const withoutQuery = uri.split('?')[0].split('#')[0];
  const match = /\.(jpe?g|png|webp|heic|heif)$/i.exec(withoutQuery);
  return match ? `.${match[1].toLowerCase()}` : '.jpg';
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Copies a scanned/picked receipt photo into app-private document storage and
 * returns its persistent local `file://` URI. Works with content:// URIs from
 * Android's document scanner as well as file:// URIs from iOS.
 */
export async function saveReceiptImage(sourceUri: string): Promise<string> {
  if (!sourceUri) {
    throw new Error('No receipt image was provided.');
  }
  const dir = getReceiptsDir();
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const destination = `${dir}receipt-${Date.now()}-${randomSuffix()}${guessExtension(sourceUri)}`;
  await FileSystem.copyAsync({ from: sourceUri, to: destination });
  return destination;
}

export interface OcrPreparedImage {
  /** Temporary cached JPEG passed to the OCR engine. */
  uri: string;
  width: number;
  height: number;
  upscaled: boolean;
}

/**
 * Prepares a receipt photo for OCR: normalizes it to a JPEG and, for small
 * images (e.g. shared screenshots or thumbnails under 1000px wide), upscales
 * them up to 4x (max ~1240px wide) so ML Kit has enough pixel detail to read
 * small receipt fonts. The returned file is temporary and should be deleted
 * after OCR.
 */
export async function prepareImageForOcr(sourceUri: string): Promise<OcrPreparedImage> {
  let result = await manipulateAsync(sourceUri, [], {
    compress: 0.95,
    format: SaveFormat.JPEG,
  });
  let upscaled = false;

  if (result.width > 0 && result.width < OCR_MIN_WIDTH) {
    const scale = Math.min(OCR_MAX_SCALE, OCR_MAX_WIDTH / result.width);
    const targetWidth = Math.max(result.width, Math.round(result.width * scale));
    try {
      const resized = await manipulateAsync(
        result.uri,
        [{ resize: { width: targetWidth } }],
        { compress: 0.95, format: SaveFormat.JPEG },
      );
      await deleteReceiptImage(result.uri);
      result = resized;
      upscaled = true;
    } catch (error) {
      await deleteReceiptImage(result.uri);
      throw error;
    }
  }

  return {
    uri: result.uri,
    width: result.width,
    height: result.height,
    upscaled,
  };
}

/** Best-effort cleanup of a stored receipt photo. Safe to call on missing files. */
export async function deleteReceiptImage(
  uri: string | null | undefined,
): Promise<void> {
  if (!uri) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // Ignore cleanup failures; orphans do not affect app correctness.
  }
}
