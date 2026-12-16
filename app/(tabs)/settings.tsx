import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import {
  aiExtractionSettingQuery,
  currencySettingQuery,
  setAiExtractionEnabled,
  setDefaultCurrency,
} from '@/db/queries';
import { DEFAULT_CURRENCY } from '@/db/seed';
import {
  MODEL_DISPLAY_NAME,
  MODEL_SIZE_LABEL,
  deleteModel,
  downloadModel,
  importModelFromLocalFile,
  isModelInstalled,
} from '@/services/llmService';
import { colors, radius, spacing } from '@/theme';
import { SUPPORTED_CURRENCIES } from '@/utils/money';

const UPCOMING_FEATURES = [
  { title: 'CSV export & duplicate detection', detail: 'Export history and flag repeat receipts', phase: 'Phase 5' },
];

type ModelUiStatus =
  | 'checking'
  | 'not_installed'
  | 'downloading'
  | 'verifying'
  | 'ready'
  | 'error';

export default function SettingsScreen() {
  const { data } = useLiveQuery(currencySettingQuery(), []);
  const currentCurrency = data[0]?.value ?? DEFAULT_CURRENCY;
  const { data: aiRows } = useLiveQuery(aiExtractionSettingQuery(), []);
  const aiEnabled = aiRows?.[0]?.value !== '0';

  const handleToggleAi = (enabled: boolean) => {
    setAiExtractionEnabled(enabled).catch((e) => {
      Alert.alert(
        'Could not save AI setting',
        e instanceof Error ? e.message : String(e),
      );
    });
  };

  const [modelStatus, setModelStatus] = useState<ModelUiStatus>('checking');
  const [modelProgress, setModelProgress] = useState(0);
  const [modelError, setModelError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    isModelInstalled()
      .then((installed) => {
        if (!cancelled) setModelStatus(installed ? 'ready' : 'not_installed');
      })
      .catch(() => {
        if (!cancelled) setModelStatus('not_installed');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const chooseCurrency = (code: string) => {
    setDefaultCurrency(code).catch((e) => {
      Alert.alert(
        'Could not save currency',
        e instanceof Error ? e.message : String(e),
      );
    });
  };

  const handleDownloadModel = async () => {
    setModelError(null);
    setModelProgress(0);
    setModelStatus('downloading');
    try {
      await downloadModel((progress) => {
        setModelStatus(
          progress.phase === 'verifying' ? 'verifying' : 'downloading',
        );
        setModelProgress(progress.ratio);
      });
      setModelProgress(1);
      setModelStatus('ready');
    } catch (e) {
      setModelStatus('error');
      setModelError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleImportModel = async () => {
    setModelError(null);
    setModelProgress(0);
    const previousStatus = modelStatus;
    setModelStatus('verifying');
    try {
      const imported = await importModelFromLocalFile();
      if (imported) {
        setModelProgress(1);
        setModelStatus('ready');
      } else {
        setModelStatus(
          previousStatus === 'error' ? 'not_installed' : previousStatus,
        );
      }
    } catch (e) {
      setModelStatus('error');
      setModelError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDeleteModel = () => {
    Alert.alert(
      'Delete AI model?',
      'Scanning will use the built-in heuristic parser until you download or import the model again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteModel();
              setModelProgress(0);
              setModelError(null);
              setModelStatus('not_installed');
            } catch (e) {
              setModelError(e instanceof Error ? e.message : String(e));
            }
          },
        },
      ],
    );
  };

  const modelStatusLabel =
    modelStatus === 'checking'
      ? 'Checking…'
      : modelStatus === 'ready'
        ? 'Ready'
        : modelStatus === 'downloading'
          ? 'Downloading'
          : modelStatus === 'verifying'
            ? 'Verifying'
            : modelStatus === 'error'
              ? 'Error'
              : 'Not installed';
  const modelProgressPercent =
    modelStatus === 'verifying'
      ? 100
      : Math.round(Math.min(Math.max(modelProgress, 0), 1) * 100);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.sectionTitle}>Default currency</Text>
      <Text style={styles.sectionHint}>
        Used for dashboard totals and pre-filled on new expenses. Each expense
        keeps its own currency in the database.
      </Text>
      <View style={styles.chipGrid}>
        {SUPPORTED_CURRENCIES.map((option) => {
          const selected = option.code === currentCurrency;
          return (
            <Pressable
              key={option.code}
              onPress={() => chooseCurrency(option.code)}
              style={({ pressed }) => [
                styles.currencyChip,
                selected && styles.currencyChipSelected,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text
                style={[
                  styles.currencyCode,
                  selected && styles.currencyCodeSelected,
                ]}
              >
                {option.code}
              </Text>
              <Text
                style={[
                  styles.currencyLabel,
                  selected && styles.currencyLabelSelected,
                ]}
                numberOfLines={1}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.sectionTitle}>On-device AI extraction</Text>
      <Text style={styles.sectionHint}>
        {MODEL_DISPLAY_NAME} ({MODEL_SIZE_LABEL}) runs fully on-device via
        llama.rn to clean up product names and structured fields from scanned
        receipts. Optional — manual entry and heuristic scanning work without
        it. Download once over Wi-Fi; everything stays offline afterwards.
      </Text>
      <View style={styles.card}>
        <View style={styles.modelHeaderRow}>
          <View style={styles.featureTextCol}>
            <Text style={styles.featureTitle}>{MODEL_DISPLAY_NAME}</Text>
            <Text style={styles.featureDetail}>
              Schema-constrained JSON · {MODEL_SIZE_LABEL}
            </Text>
          </View>
          <View
            style={[
              styles.phaseBadge,
              modelStatus === 'ready' && styles.modelBadgeReady,
              modelStatus === 'error' && styles.modelBadgeError,
            ]}
          >
            <Text
              style={[
                styles.phaseBadgeText,
                modelStatus === 'ready' && styles.modelBadgeReadyText,
                modelStatus === 'error' && styles.modelBadgeErrorText,
              ]}
            >
              {modelStatusLabel}
            </Text>
          </View>
        </View>

        <View style={styles.aiToggleRow}>
          <View style={styles.aiToggleTextCol}>
            <Text style={styles.aiToggleLabel}>Use AI model for scanning</Text>
            <Text style={styles.aiToggleHint}>
              {aiEnabled
                ? modelStatus === 'ready'
                  ? 'On — scanned receipts use the local model to refine product names and fields.'
                  : 'On — but no model is installed yet, so scans use the built-in heuristic parser.'
                : 'Off — scanned receipts use the built-in heuristic parser even if a model is installed.'}
            </Text>
          </View>
          <Switch
            value={aiEnabled}
            onValueChange={handleToggleAi}
            trackColor={{ false: '#D1D5DB', true: '#93C5FD' }}
            thumbColor={aiEnabled ? colors.primary : '#FFFFFF'}
            accessibilityLabel="Use AI model for scanning"
          />
        </View>

        {(modelStatus === 'downloading' || modelStatus === 'verifying') && (
          <View style={styles.modelProgressWrap}>
            <View style={styles.modelProgressTrack}>
              <View
                style={[
                  styles.modelProgressFill,
                  { width: `${modelProgressPercent}%` },
                ]}
              />
            </View>
            <Text style={styles.modelProgressText}>
              {modelStatus === 'verifying'
                ? 'Verifying size and SHA-256 checksum…'
                : `${modelProgressPercent}% of ${MODEL_SIZE_LABEL} downloaded`}
            </Text>
          </View>
        )}

        {modelStatus === 'error' && modelError && (
          <Text style={styles.modelErrorText}>{modelError}</Text>
        )}

        <View style={styles.modelActions}>
          {modelStatus === 'ready' ? (
            <Pressable
              style={({ pressed }) => [
                styles.modelButtonDanger,
                pressed && styles.pressed,
              ]}
              onPress={handleDeleteModel}
            >
              <Text style={styles.modelButtonDangerText}>Delete model</Text>
            </Pressable>
          ) : modelStatus === 'checking' ||
            modelStatus === 'downloading' ||
            modelStatus === 'verifying' ? (
            <View style={styles.modelBusyRow}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.modelBusyText}>
                {modelStatus === 'checking'
                  ? 'Checking model…'
                  : modelStatus === 'verifying'
                    ? 'Verifying model… keep the app open'
                    : 'Downloading model… keep the app open'}
              </Text>
            </View>
          ) : (
            <>
              <Pressable
                style={({ pressed }) => [
                  styles.modelButtonPrimary,
                  pressed && styles.pressed,
                ]}
                onPress={handleDownloadModel}
              >
                <Text style={styles.modelButtonPrimaryText}>
                  Download model ({MODEL_SIZE_LABEL})
                </Text>
              </Pressable>
              <Text style={styles.modelOrText}>
                Already have the GGUF file? Import it instead.
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.modelButtonSecondary,
                  pressed && styles.pressed,
                ]}
                onPress={handleImportModel}
              >
                <Text style={styles.modelButtonSecondaryText}>
                  Import local .gguf file
                </Text>
              </Pressable>
            </>
          )}
        </View>
      </View>

      <Text style={styles.sectionTitle}>Coming in later phases</Text>
      <View style={styles.card}>
        {UPCOMING_FEATURES.map((feature) => (
          <View key={feature.phase} style={styles.featureRow}>
            <View style={styles.featureTextCol}>
              <Text style={styles.featureTitle}>{feature.title}</Text>
              <Text style={styles.featureDetail}>{feature.detail}</Text>
            </View>
            <View style={styles.phaseBadge}>
              <Text style={styles.phaseBadgeText}>{feature.phase}</Text>
            </View>
          </View>
        ))}
      </View>

      <Text style={styles.sectionTitle}>Storage & privacy</Text>
      <View style={styles.card}>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Receipt scanning</Text>
          <Text style={styles.infoValue}>On-device OCR · ready</Text>
        </View>
        <View style={[styles.infoRow, styles.featureRowDivider]}>
          <Text style={styles.infoLabel}>AI extraction</Text>
          <Text style={styles.infoValue}>
            {modelStatus === 'ready' && aiEnabled
              ? 'On-device model · ready'
              : modelStatus === 'ready'
                ? 'Model installed · turned off'
                : 'Heuristic parser'}
          </Text>
        </View>
        <View style={[styles.infoRow, styles.featureRowDivider]}>
          <Text style={styles.infoLabel}>Database</Text>
          <Text style={styles.infoValue}>SQLite · on device</Text>
        </View>
        <View style={[styles.infoRow, styles.featureRowDivider]}>
          <Text style={styles.infoLabel}>Cloud sync</Text>
          <Text style={styles.infoValue}>None</Text>
        </View>
        <View style={[styles.infoRow, styles.featureRowDivider]}>
          <Text style={styles.infoLabel}>Version</Text>
          <Text style={styles.infoValue}>0.1.0 · Phase 4</Text>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xl * 2,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
  },
  sectionHint: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 17,
    marginBottom: spacing.md,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  currencyChip: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
  },
  currencyChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  pressed: {
    opacity: 0.75,
  },
  currencyCode: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  currencyCodeSelected: {
    color: colors.onPrimary,
  },
  currencyLabel: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  currencyLabelSelected: {
    color: 'rgba(255,255,255,0.85)',
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    marginTop: spacing.xs,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  featureRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  featureTextCol: {
    flex: 1,
    marginRight: spacing.sm,
  },
  featureTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  featureDetail: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  phaseBadge: {
    backgroundColor: '#EEF0F3',
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  phaseBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.muted,
  },
  modelHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  aiToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  aiToggleTextCol: {
    flex: 1,
    marginRight: spacing.sm,
  },
  aiToggleLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  aiToggleHint: {
    fontSize: 11,
    color: colors.muted,
    lineHeight: 16,
    marginTop: 2,
  },
  modelBadgeReady: {
    backgroundColor: '#DCFCE7',
  },
  modelBadgeReadyText: {
    color: '#166534',
  },
  modelBadgeError: {
    backgroundColor: colors.dangerSoft,
  },
  modelBadgeErrorText: {
    color: colors.danger,
  },
  modelProgressWrap: {
    paddingBottom: spacing.md,
  },
  modelProgressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EEF0F3',
    overflow: 'hidden',
  },
  modelProgressFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  modelProgressText: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 6,
  },
  modelErrorText: {
    fontSize: 12,
    color: colors.danger,
    lineHeight: 17,
    marginBottom: spacing.md,
  },
  modelActions: {
    paddingBottom: spacing.md,
  },
  modelButtonPrimary: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  modelButtonPrimaryText: {
    color: colors.onPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  modelOrText: {
    fontSize: 11,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  modelButtonSecondary: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm + 3,
    alignItems: 'center',
  },
  modelButtonSecondaryText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  modelButtonDanger: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  modelButtonDangerText: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '700',
  },
  modelBusyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  modelBusyText: {
    fontSize: 12,
    color: colors.muted,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  infoLabel: {
    fontSize: 14,
    color: colors.muted,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
});
