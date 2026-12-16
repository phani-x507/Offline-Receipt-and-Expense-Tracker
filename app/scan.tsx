import { Stack, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import DocumentScanner, {
  ResponseType,
  ScanDocumentResponseStatus,
} from 'react-native-document-scanner-plugin';

import { isAiExtractionEnabled } from '@/db/queries';
import { DEFAULT_CATEGORIES } from '@/db/seed';
import { deleteReceiptImage, saveReceiptImage } from '@/services/imageService';
import {
  extractReceiptWithLlm,
  isModelInstalled,
  mergeWithHeuristic,
} from '@/services/llmService';
import { recognizeReceiptText } from '@/services/ocrService';
import { extractReceiptDraft } from '@/services/receiptParser';
import { colors, radius, spacing } from '@/theme';
import { centsToInput } from '@/utils/money';

type ScanStatus = 'starting' | 'processing' | 'cancelled' | 'error' | 'ocr-failed';

const OCR_PROCESSING_NOTE =
  'Running on-device OCR and sorting the receipt rows. Nothing leaves your phone.';
const AI_PROCESSING_NOTE =
  'Asking the on-device AI to read the receipt… this may take a few seconds.';

export default function ScanScreen() {
  const router = useRouter();
  const [status, setStatus] = useState<ScanStatus>('starting');
  const [message, setMessage] = useState<string | null>(null);
  const [failedImageUri, setFailedImageUri] = useState<string | null>(null);
  const [processingNote, setProcessingNote] = useState(OCR_PROCESSING_NOTE);

  const pendingImageRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  // If the screen is left without saving or handing the photo to the form,
  // remove the copied image so no orphan files accumulate.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const uri = pendingImageRef.current;
      pendingImageRef.current = null;
      if (uri) deleteReceiptImage(uri).catch(() => {});
    };
  }, []);

  const discardPendingImage = useCallback(async () => {
    const stale = pendingImageRef.current;
    pendingImageRef.current = null;
    if (stale) await deleteReceiptImage(stale);
  }, []);

  const runScan = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setMessage(null);
    setFailedImageUri(null);
    setProcessingNote(OCR_PROCESSING_NOTE);
    await discardPendingImage();

    try {
      setStatus('starting');
      const response = await DocumentScanner.scanDocument({
        maxNumDocuments: 1,
        croppedImageQuality: 90,
        responseType: ResponseType.ImageFilePath,
      });
      if (!mountedRef.current) return;

      const scannedUri = response.scannedImages?.[0];
      if (
        !scannedUri ||
        response.status === ScanDocumentResponseStatus.Cancel
      ) {
        setStatus('cancelled');
        return;
      }

      setStatus('processing');
      const localUri = await saveReceiptImage(scannedUri);
      pendingImageRef.current = localUri;
      if (!mountedRef.current) {
        await discardPendingImage();
        return;
      }

      let receiptText = '';
      let ocrError: string | null = null;
      try {
        const { receipt } = await recognizeReceiptText(localUri);
        receiptText = (receipt.text || '').trim();
      } catch (e) {
        ocrError = e instanceof Error ? e.message : String(e);
      }
      if (!mountedRef.current) return;

      if (ocrError || !receiptText) {
        setFailedImageUri(localUri);
        setMessage(
          ocrError ?? "No text was detected in the scanned photo.",
        );
        setStatus('ocr-failed');
        return;
      }

      const heuristicDraft = extractReceiptDraft(receiptText);
      let draft = heuristicDraft;

      // If the local model is installed AND AI scanning is enabled in
      // Settings, let it extract/normalize the receipt with schema-constrained
      // JSON. Otherwise (or on failure/timeout) use the heuristic draft; the
      // user always confirms the result.
      let modelReady = false;
      try {
        modelReady = (await isModelInstalled()) && (await isAiExtractionEnabled());
      } catch {
        modelReady = false;
      }
      if (modelReady) {
        if (!mountedRef.current) return;
        setProcessingNote(AI_PROCESSING_NOTE);
        try {
          const llmDraft = await extractReceiptWithLlm(receiptText, {
            categories: DEFAULT_CATEGORIES.map((category) => category.name),
          });
          draft = mergeWithHeuristic(llmDraft, heuristicDraft);
        } catch {
          draft = heuristicDraft;
        }
      }
      if (!mountedRef.current) return;

      const params: Record<string, string> = {
        source: 'scan',
        receiptImageUri: localUri,
      };
      if (draft.merchant) params.merchant = draft.merchant;
      if (draft.date) params.date = draft.date;
      if (draft.totalCents !== undefined) {
        params.total = centsToInput(draft.totalCents);
      }
      if (draft.currency) params.currency = draft.currency;
      if (draft.categoryName) params.category = draft.categoryName;
      if (draft.items.length > 0) {
        params.items = JSON.stringify(
          draft.items.map((item) => ({
            name: item.name,
            quantity: item.quantity,
            total: centsToInput(item.totalCents),
          })),
        );
      }

      // Ownership of the stored image passes to the confirmation screen now.
      pendingImageRef.current = null;
      router.replace({ pathname: '/confirm', params });
    } catch (e) {
      if (!mountedRef.current) return;
      setStatus('error');
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      busyRef.current = false;
    }
  }, [discardPendingImage, router]);

  useEffect(() => {
    runScan();
  }, [runScan]);

  const goToManual = () => {
    discardPendingImage().catch(() => {});
    router.replace({ pathname: '/confirm' });
  };

  const usePhotoAndContinue = () => {
    const uri = failedImageUri ?? pendingImageRef.current;
    if (!uri) {
      router.replace({ pathname: '/confirm' });
      return;
    }
    pendingImageRef.current = null;
    router.replace({
      pathname: '/confirm',
      params: { source: 'scan', receiptImageUri: uri },
    });
  };

  const busy = status === 'starting' || status === 'processing';
  const showActions = !busy;

  return (
    <>
      <Stack.Screen options={{ title: 'Scan receipt' }} />
      <View style={styles.screen}>
        <View style={styles.card}>
          {busy ? (
            <ActivityIndicator size="large" color={colors.primary} />
          ) : (
            <Text style={styles.emoji}>
              {status === 'cancelled' ? '📷' : status === 'ocr-failed' ? '🔍' : '⚠️'}
            </Text>
          )}

          {status === 'starting' && (
            <>
              <Text style={styles.title}>Opening camera…</Text>
              <Text style={styles.body}>
                Position the receipt inside the frame. The scanner crops and
                straightens it automatically.
              </Text>
            </>
          )}

          {status === 'processing' && (
            <>
              <Text style={styles.title}>Reading receipt…</Text>
              <Text style={styles.body}>{processingNote}</Text>
            </>
          )}

          {status === 'cancelled' && (
            <>
              <Text style={styles.title}>Scan cancelled</Text>
              <Text style={styles.body}>
                No photo was taken. Try again or enter the expense manually.
              </Text>
            </>
          )}

          {status === 'error' && (
            <>
              <Text style={styles.title}>Scanner unavailable</Text>
              <Text style={styles.body}>
                {message ?? 'The document scanner could not be opened.'}
              </Text>
            </>
          )}

          {status === 'ocr-failed' && (
            <>
              <Text style={styles.title}>Couldn&apos;t read the receipt</Text>
              <Text style={styles.body}>
                {message ?? 'No text was detected.'} You can keep this photo
                attached and fill in the details manually.
              </Text>
            </>
          )}
        </View>

        {showActions && (
          <View style={styles.actions}>
            {status === 'ocr-failed' && failedImageUri && (
              <Pressable
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
                onPress={usePhotoAndContinue}
              >
                <Text style={styles.primaryButtonText}>
                  Use photo &amp; enter manually
                </Text>
              </Pressable>
            )}

            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                status === 'ocr-failed' && styles.secondaryButton,
                pressed && styles.pressed,
              ]}
              onPress={runScan}
            >
              <Text
                style={[
                  styles.primaryButtonText,
                  status === 'ocr-failed' && styles.secondaryButtonText,
                ]}
              >
                {status === 'cancelled' || status === 'ocr-failed'
                  ? 'Scan again'
                  : 'Try again'}
              </Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
              onPress={goToManual}
            >
              <Text style={styles.linkButtonText}>Enter manually instead</Text>
            </Pressable>
          </View>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
    padding: spacing.lg,
    justifyContent: 'center',
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
  },
  emoji: {
    fontSize: 36,
    marginBottom: spacing.sm,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.md,
    textAlign: 'center',
  },
  body: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 19,
    marginTop: spacing.xs,
  },
  actions: {
    marginTop: spacing.xl,
  },
  primaryButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.md + 2,
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  primaryButtonText: {
    color: colors.onPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryButtonText: {
    color: colors.text,
  },
  linkButton: {
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  linkButtonText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.75,
  },
});
