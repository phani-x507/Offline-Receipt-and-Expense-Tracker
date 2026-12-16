import { Stack, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Camera,
  CameraOff,
  PencilLine,
  RefreshCw,
  ScanLine,
  SearchX,
  Settings,
  TriangleAlert,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  PermissionsAndroid,
  Platform,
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
import { AppBackground } from '@/components/AppBackground';
import { colors, gradients, radius, spacing } from '@/theme';
import { centsToInput } from '@/utils/money';

type ScanStatus =
  | 'starting'
  | 'processing'
  | 'cancelled'
  | 'error'
  | 'ocr-failed'
  | 'permission-denied';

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
      if (Platform.OS === 'android') {
        const hasPermission = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.CAMERA,
        );
        if (!hasPermission) {
          const result = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.CAMERA,
            {
              title: 'Allow camera access?',
              message:
                'Receipt Tracker uses the camera only to scan paper receipts. Photos and OCR stay on this device.',
              buttonPositive: 'Allow',
              buttonNegative: 'Not now',
            },
          );
          if (result !== PermissionsAndroid.RESULTS.GRANTED) {
            if (!mountedRef.current) return;
            setStatus('permission-denied');
            setMessage(
              result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
                ? 'Camera access is blocked. Enable Camera for Receipt Tracker in system settings, then try again.'
                : 'Camera access is needed to scan receipts. Allow camera permission to continue, or enter the expense manually.',
            );
            return;
          }
        }
      }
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
        <AppBackground />
        <View style={styles.card}>
          {busy ? (
            <View style={styles.iconBadge}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : (
            <View
              style={[
                styles.iconBadge,
                (status === 'ocr-failed' || status === 'permission-denied') &&
                  styles.iconBadgeWarning,
                status === 'error' && styles.iconBadgeDanger,
              ]}
            >
              {status === 'cancelled' ? (
                <CameraOff size={32} color={colors.muted} strokeWidth={1.8} />
              ) : status === 'ocr-failed' ? (
                <SearchX size={32} color={colors.warning} strokeWidth={1.8} />
              ) : status === 'permission-denied' ? (
                <CameraOff size={32} color={colors.warning} strokeWidth={1.8} />
              ) : (
                <TriangleAlert size={32} color={colors.danger} strokeWidth={1.8} />
              )}
            </View>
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

          {status === 'permission-denied' && (
            <>
              <Text style={styles.title}>Camera permission needed</Text>
              <Text style={styles.body}>
                {message ??
                  'Allow camera access to scan a paper receipt on this device.'}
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
                <LinearGradient
                  colors={[...gradients.primary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <View style={styles.primaryButtonContent}>
                  <ScanLine size={18} color={colors.text} strokeWidth={2.2} />
                  <Text style={styles.primaryButtonText}>
                    Use photo &amp; enter manually
                  </Text>
                </View>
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
              {status !== 'ocr-failed' && (
                <LinearGradient
                  colors={[...gradients.primary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
              )}
              <View style={styles.primaryButtonContent}>
                {status === 'ocr-failed' ? (
                  <RefreshCw size={17} color={colors.text} strokeWidth={2.2} />
                ) : (
                  <Camera size={18} color={colors.text} strokeWidth={2.2} />
                )}
                <Text
                  style={[
                    styles.primaryButtonText,
                    status === 'ocr-failed' && styles.secondaryButtonText,
                  ]}
                >
                  {status === 'permission-denied'
                    ? 'Allow camera'
                    : status === 'cancelled' || status === 'ocr-failed'
                      ? 'Scan again'
                      : 'Try again'}
                </Text>
              </View>
            </Pressable>

            {status === 'permission-denied' && (
              <Pressable
                style={({ pressed }) => [
                  styles.linkButton,
                  pressed && styles.pressed,
                ]}
                onPress={() => {
                  Linking.openSettings().catch(() => {});
                }}
              >
                <Settings size={15} color="#A78BFA" strokeWidth={2.2} />
                <Text style={styles.linkButtonText}>Open system settings</Text>
              </Pressable>
            )}

            <Pressable
              style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
              onPress={goToManual}
            >
              <PencilLine size={15} color="#A78BFA" strokeWidth={2.2} />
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
    paddingHorizontal: 20,
    justifyContent: 'center',
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.xl,
    paddingVertical: 32,
    alignItems: 'center',
  },
  iconBadge: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  iconBadgeWarning: {
    backgroundColor: colors.warningSoft,
  },
  iconBadgeDanger: {
    backgroundColor: colors.dangerSoft,
  },
  title: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.md,
    textAlign: 'center',
  },
  body: {
    fontSize: 14,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: spacing.xs + 2,
  },
  actions: {
    marginTop: spacing.xl,
  },
  primaryButton: {
    borderRadius: radius.pill,
    overflow: 'hidden',
    marginBottom: spacing.sm + 2,
  },
  primaryButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md + 3,
    paddingHorizontal: spacing.lg,
  },
  primaryButtonText: {
    color: colors.onPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    backgroundColor: colors.interactive,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryButtonText: {
    color: colors.text,
  },
  linkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.md,
  },
  linkButtonText: {
    color: '#A78BFA',
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
