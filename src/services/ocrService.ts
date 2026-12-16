import { isSupported, recognizeText, type RecognitionResult } from 'expo-mlkit-ocr';

import { deleteReceiptImage, prepareImageForOcr } from './imageService';
import {
  reconstructReceiptRows,
  type ReconstructedReceipt,
} from './rowReconstructor';

export type { RecognitionResult };
export {
  reconstructReceiptRows,
  type ReconstructedReceipt,
  type ReceiptRow,
} from './rowReconstructor';

export interface RecognizedReceipt {
  result: RecognitionResult;
  receipt: ReconstructedReceipt;
}

/**
 * Runs on-device OCR on a local `file://` image URI and reconstructs receipt
 * rows. Uses ML Kit on Android and Apple Vision (or ML Kit if forced via the
 * expo-mlkit-ocr plugin option iosEngine) on iOS.
 */
export async function recognizeReceiptText(uri: string): Promise<RecognizedReceipt> {
  if (!isSupported()) {
    throw new Error('On-device text recognition is not supported on this device.');
  }

  // Normalize/upscale the image for OCR. If preprocessing fails for any
  // reason, fall back to running OCR on the stored image directly.
  let ocrUri = uri;
  let temporaryUri: string | null = null;
  try {
    const prepared = await prepareImageForOcr(uri);
    ocrUri = prepared.uri;
    temporaryUri = prepared.uri;
  } catch {
    // Keep original URI.
  }

  try {
    const result = await recognizeText(ocrUri);
    const receipt = reconstructReceiptRows(result.blocks);
    if (!receipt.text && result.text) {
      return {
        result,
        receipt: {
          rows: [],
          text: result.text,
          rawText: result.text,
        },
      };
    }
    return { result, receipt };
  } finally {
    if (temporaryUri) {
      await deleteReceiptImage(temporaryUri);
    }
  }
}
