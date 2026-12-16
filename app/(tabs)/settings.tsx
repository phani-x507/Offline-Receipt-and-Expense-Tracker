import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import {
  Check,
  CloudOff,
  Cpu,
  Database,
  DatabaseBackup,
  DollarSign,
  Download,
  FileDown,
  FileUp,
  Info,
  ScanLine,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react-native';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBackground } from '@/components/AppBackground';
import {
  aiExtractionSettingQuery,
  currencySettingQuery,
  setAiExtractionEnabled,
  setDefaultCurrency,
} from '@/db/queries';
import { DEFAULT_CURRENCY } from '@/db/seed';
import {
  applyBackupImport,
  exportBackupToShare,
  pickBackupFile,
  summarizeBackup,
  type BackupFile,
} from '@/services/backupService';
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
  const insets = useSafeAreaInsets();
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
    setDefaultCurrency(code, { userInitiated: true }).catch((e) => {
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

  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const dataBusy = exporting || importing;

  const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

  const handleExportData = () => {
    if (dataBusy) return;
    setExporting(true);
    exportBackupToShare()
      .catch((e) => Alert.alert('Export failed', errorMessage(e)))
      .finally(() => setExporting(false));
  };

  const applyImport = async (backup: BackupFile) => {
    setImporting(true);
    try {
      const summary = await applyBackupImport(backup);
      Alert.alert(
        'Import complete',
        `Restored ${summary.expenses} ${summary.expenses === 1 ? 'expense' : 'expenses'}, ${summary.items} ${summary.items === 1 ? 'item' : 'items'} and ${summary.categories} categories. Receipt photos are not part of backups.`,
      );
    } catch (e) {
      Alert.alert('Import failed', errorMessage(e));
    } finally {
      setImporting(false);
    }
  };

  const handleImportData = () => {
    if (dataBusy) return;
    setImporting(true);
    pickBackupFile()
      .then((backup) => {
        setImporting(false);
        if (!backup) return;
        const summary = summarizeBackup(backup);
        Alert.alert(
          'Import backup?',
          `This backup contains ${summary.expenses} ${summary.expenses === 1 ? 'expense' : 'expenses'}, ${summary.items} ${summary.items === 1 ? 'item' : 'items'} and ${summary.categories} categories. It will replace all current expenses, items, categories and preferences on this device. Receipt photos are not included in backups.`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Replace data',
              style: 'destructive',
              onPress: () => {
                void applyImport(backup);
              },
            },
          ],
        );
      })
      .catch((e) => {
        setImporting(false);
        Alert.alert('Import failed', errorMessage(e));
      });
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
    <View style={styles.screen}>
      <AppBackground />
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.md },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle}>Settings</Text>
        </View>

        <View style={styles.sectionHeaderRow}>
          <DollarSign size={17} color={colors.primary} strokeWidth={2.2} />
          <Text style={styles.sectionTitle}>Default currency</Text>
        </View>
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
                <View style={styles.currencyTopRow}>
                  <Text
                    style={[
                      styles.currencyCode,
                      selected && styles.currencyCodeSelected,
                    ]}
                  >
                    {option.code}
                  </Text>
                  {selected && (
                    <Check size={15} color={colors.text} strokeWidth={2.6} />
                  )}
                </View>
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

        <View style={styles.sectionHeaderRow}>
          <Sparkles size={17} color={colors.primary} strokeWidth={2.2} />
          <Text style={styles.sectionTitle}>On-device AI extraction</Text>
        </View>
        <Text style={styles.sectionHint}>
          {MODEL_DISPLAY_NAME} ({MODEL_SIZE_LABEL}) runs fully on-device via
          llama.rn to clean up product names and structured fields from scanned
          receipts. Optional — manual entry and heuristic scanning work without
          it. Download once over Wi-Fi; everything stays offline afterwards.
        </Text>
        <View style={styles.card}>
          <View style={styles.modelHeaderRow}>
            <View style={styles.modelIconBadge}>
              <Cpu size={20} color={colors.primary} strokeWidth={2} />
            </View>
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
              trackColor={{ false: 'rgba(255,255,255,0.16)', true: 'rgba(139,92,246,0.6)' }}
              thumbColor={aiEnabled ? colors.text : '#E5E7EB'}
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
                <Trash2 size={16} color={colors.danger} strokeWidth={2.2} />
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
                  <Download size={16} color={colors.onPrimary} strokeWidth={2.4} />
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
                  <Upload size={16} color={colors.text} strokeWidth={2.2} />
                  <Text style={styles.modelButtonSecondaryText}>
                    Import local .gguf file
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </View>

        <View style={styles.sectionHeaderRow}>
          <DatabaseBackup size={17} color={colors.primary} strokeWidth={2.2} />
          <Text style={styles.sectionTitle}>Backup &amp; data</Text>
        </View>
        <Text style={styles.sectionHint}>
          Export all expenses, line items, categories and preferences as a JSON
          backup to move them to any device. Receipt photos and the AI model file
          are not included. Importing a backup replaces the data currently on
          this device.
        </Text>
        <View style={styles.card}>
          <View style={styles.backupActions}>
            <Pressable
              style={({ pressed }) => [
                styles.backupButtonPrimary,
                dataBusy && styles.backupButtonDisabled,
                pressed && styles.pressed,
              ]}
              onPress={handleExportData}
              disabled={dataBusy}
              accessibilityRole="button"
              accessibilityLabel="Export data"
            >
              {exporting ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <FileDown size={16} color={colors.onPrimary} strokeWidth={2.3} />
              )}
              <Text style={styles.backupButtonPrimaryText}>
                {exporting ? 'Exporting…' : 'Export data'}
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.backupButtonSecondary,
                dataBusy && styles.backupButtonDisabled,
                pressed && styles.pressed,
              ]}
              onPress={handleImportData}
              disabled={dataBusy}
              accessibilityRole="button"
              accessibilityLabel="Import data"
            >
              {importing ? (
                <ActivityIndicator size="small" color={colors.text} />
              ) : (
                <FileUp size={16} color={colors.text} strokeWidth={2.3} />
              )}
              <Text style={styles.backupButtonSecondaryText}>
                {importing ? 'Importing…' : 'Import data'}
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.sectionHeaderRow}>
          <Info size={17} color={colors.primary} strokeWidth={2.2} />
          <Text style={styles.sectionTitle}>Coming in later phases</Text>
        </View>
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

        <View style={styles.sectionHeaderRow}>
          <Database size={17} color={colors.primary} strokeWidth={2.2} />
          <Text style={styles.sectionTitle}>Storage &amp; privacy</Text>
        </View>
        <View style={styles.card}>
          <View style={styles.infoRow}>
            <View style={styles.infoLeft}>
              <ScanLine size={16} color={colors.muted} strokeWidth={2} />
              <Text style={styles.infoLabel}>Receipt scanning</Text>
            </View>
            <Text style={styles.infoValue}>On-device OCR · ready</Text>
          </View>
          <View style={[styles.infoRow, styles.featureRowDivider]}>
            <View style={styles.infoLeft}>
              <Cpu size={16} color={colors.muted} strokeWidth={2} />
              <Text style={styles.infoLabel}>AI extraction</Text>
            </View>
            <Text style={styles.infoValue}>
              {modelStatus === 'ready' && aiEnabled
                ? 'On-device model · ready'
                : modelStatus === 'ready'
                  ? 'Model installed · turned off'
                  : 'Heuristic parser'}
            </Text>
          </View>
          <View style={[styles.infoRow, styles.featureRowDivider]}>
            <View style={styles.infoLeft}>
              <Database size={16} color={colors.muted} strokeWidth={2} />
              <Text style={styles.infoLabel}>Database</Text>
            </View>
            <Text style={styles.infoValue}>SQLite · on device</Text>
          </View>
          <View style={[styles.infoRow, styles.featureRowDivider]}>
            <View style={styles.infoLeft}>
              <CloudOff size={16} color={colors.muted} strokeWidth={2} />
              <Text style={styles.infoLabel}>Cloud sync</Text>
            </View>
            <Text style={styles.infoValue}>None</Text>
          </View>
          <View style={[styles.infoRow, styles.featureRowDivider]}>
            <View style={styles.infoLeft}>
              <Info size={16} color={colors.muted} strokeWidth={2} />
              <Text style={styles.infoLabel}>Version</Text>
            </View>
            <Text style={styles.infoValue}>0.1.0 · Phase 4</Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: spacing.md,
    paddingBottom: 170,
  },
  pageHeader: {
    marginBottom: spacing.md,
  },
  pageTitle: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -0.3,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xl,
    marginBottom: spacing.xs,
  },
  sectionTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: colors.text,
  },
  sectionHint: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 18,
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
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm + 3,
    paddingHorizontal: spacing.md,
  },
  currencyChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  currencyTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pressed: {
    opacity: 0.78,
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
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 20,
    marginTop: spacing.xs,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md + 2,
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
    backgroundColor: colors.interactive,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
  },
  phaseBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.muted,
  },
  modelHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md + 2,
  },
  modelIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  aiToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md + 2,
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
    backgroundColor: colors.successSoft,
  },
  modelBadgeReadyText: {
    color: colors.success,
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
    borderRadius: radius.pill,
    backgroundColor: colors.interactive,
    overflow: 'hidden',
  },
  modelProgressFill: {
    height: '100%',
    borderRadius: radius.pill,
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
    paddingBottom: spacing.md + 2,
  },
  modelButtonPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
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
    marginTop: spacing.sm + 2,
    marginBottom: spacing.sm,
  },
  modelButtonSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.interactive,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm + 4,
  },
  modelButtonSecondaryText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  modelButtonDanger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.pill,
    paddingVertical: spacing.md,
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
    paddingVertical: spacing.md + 2,
    gap: spacing.sm,
  },
  infoLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1,
  },
  infoLabel: {
    fontSize: 14,
    color: colors.muted,
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    textAlign: 'right',
    flexShrink: 1,
  },
  backupActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.md + 2,
  },
  backupButtonPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
  },
  backupButtonPrimaryText: {
    color: colors.onPrimary,
    fontSize: 14,
    fontWeight: '700',
    includeFontPadding: false,
    lineHeight: 18,
  },
  backupButtonSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.interactive,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md - 1,
    paddingHorizontal: spacing.sm,
  },
  backupButtonSecondaryText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
    includeFontPadding: false,
    lineHeight: 18,
  },
  backupButtonDisabled: {
    opacity: 0.55,
  },
});
