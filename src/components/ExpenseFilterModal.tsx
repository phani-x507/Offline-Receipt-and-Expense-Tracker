import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { LinearGradient } from 'expo-linear-gradient';
import { X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { CategoryIcon } from '@/components/CategoryIcon';
import {
  categoriesQuery,
  expensesFilteredListQuery,
  filterCurrenciesQuery,
  filterStoresQuery,
} from '@/db/queries';
import {
  colors,
  getCategoryColor,
  gradients,
  radius,
  spacing,
} from '@/theme';
import {
  DATE_RANGE_PRESETS,
  getDatePresetRange,
  isValidISODate,
} from '@/utils/dates';
import { parseAmountToCents } from '@/utils/money';
import {
  DEFAULT_EXPENSE_FILTERS,
  SORT_OPTIONS,
  type ExpenseFilters,
  type ExpenseItemsFilter,
  type ExpenseSourceFilter,
} from '@/types/filters';

interface Props {
  search: string;
  filters: ExpenseFilters;
  onApply: (filters: ExpenseFilters) => void;
  onClose: () => void;
}

const SOURCE_OPTIONS: { value: ExpenseSourceFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'manual', label: 'Manual' },
  { value: 'scan', label: 'Scanned' },
];

const ITEMS_OPTIONS: { value: ExpenseItemsFilter; label: string }[] = [
  { value: 'any', label: 'Any' },
  { value: 'with', label: 'With items' },
  { value: 'without', label: 'Without items' },
];

export function ExpenseFilterModal({ search, filters, onApply, onClose }: Props) {
  const { data: categoryRows } = useLiveQuery(categoriesQuery(), []);
  const categories = categoryRows ?? [];
  const { data: storeRows } = useLiveQuery(filterStoresQuery(), []);
  const stores = storeRows ?? [];
  const { data: currencyRows } = useLiveQuery(filterCurrenciesQuery(), []);
  const currencies = (currencyRows ?? []).map((row) => row.currency);

  const [draft, setDraft] = useState<ExpenseFilters>(() => ({
    ...filters,
    stores: [...filters.stores],
    categoryIds: [...filters.categoryIds],
    currencies: [...filters.currencies],
  }));
  const [storeSearch, setStoreSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { data: previewRows } = useLiveQuery(
    expensesFilteredListQuery(search, draft),
    [search, JSON.stringify(draft)],
  );
  const previewCount = previewRows?.length ?? 0;

  const presets = useMemo(
    () =>
      DATE_RANGE_PRESETS.map((preset) => ({
        ...preset,
        range: getDatePresetRange(preset.value),
      })),
    [],
  );

  const activePreset = presets.find((preset) =>
    preset.range
      ? draft.dateFrom === preset.range.from && draft.dateTo === preset.range.to
      : draft.dateFrom === '' && draft.dateTo === '',
  )?.value;

  const visibleStores = useMemo(() => {
    const query = storeSearch.trim().toLowerCase();
    if (!query) return stores;
    return stores.filter(
      (store) =>
        store.name.toLowerCase().includes(query) ||
        store.key.includes(query),
    );
  }, [storeSearch, stores]);

  const toggleStore = (key: string) => {
    setDraft((current) => ({
      ...current,
      stores: current.stores.includes(key)
        ? current.stores.filter((store) => store !== key)
        : [...current.stores, key],
    }));
  };

  const toggleCategory = (id: number) => {
    setDraft((current) => ({
      ...current,
      categoryIds: current.categoryIds.includes(id)
        ? current.categoryIds.filter((categoryId) => categoryId !== id)
        : [...current.categoryIds, id],
    }));
  };

  const toggleCurrency = (code: string) => {
    setDraft((current) => ({
      ...current,
      currencies: current.currencies.includes(code)
        ? current.currencies.filter((currency) => currency !== code)
        : [...current.currencies, code],
    }));
  };

  const applyPreset = (range: { from: string; to: string } | null) => {
    setDraft((current) => ({
      ...current,
      dateFrom: range ? range.from : '',
      dateTo: range ? range.to : '',
    }));
  };

  const handleReset = () => {
    setDraft({
      ...DEFAULT_EXPENSE_FILTERS,
      stores: [],
      categoryIds: [],
      currencies: [],
    });
    setStoreSearch('');
    setError(null);
  };

  const handleApply = () => {
    const dateFrom = draft.dateFrom.trim();
    const dateTo = draft.dateTo.trim();
    if (dateFrom && !isValidISODate(dateFrom)) {
      setError('Start date must be a valid date in YYYY-MM-DD format.');
      return;
    }
    if (dateTo && !isValidISODate(dateTo)) {
      setError('End date must be a valid date in YYYY-MM-DD format.');
      return;
    }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setError('Start date must be on or before the end date.');
      return;
    }

    const minAmount = draft.minAmount.trim();
    const maxAmount = draft.maxAmount.trim();
    let minCents: number | null = null;
    let maxCents: number | null = null;
    if (minAmount) {
      minCents = parseAmountToCents(minAmount);
      if (minCents === null || minCents < 0) {
        setError('Enter a valid minimum amount, e.g. 10 or 25.50.');
        return;
      }
    }
    if (maxAmount) {
      maxCents = parseAmountToCents(maxAmount);
      if (maxCents === null || maxCents < 0) {
        setError('Enter a valid maximum amount, e.g. 10 or 25.50.');
        return;
      }
    }
    if (minCents !== null && maxCents !== null && minCents > maxCents) {
      setError('Minimum amount cannot be greater than maximum amount.');
      return;
    }

    setError(null);
    onApply({
      ...draft,
      dateFrom,
      dateTo,
      minAmount,
      maxAmount,
      productQuery: draft.productQuery.trim(),
      stores: [...draft.stores],
      categoryIds: [...draft.categoryIds],
      currencies: [...draft.currencies],
    });
  };

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <KeyboardAvoidingView
          style={styles.keyboardAvoid}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityLabel="Close filters"
          />
          <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerTextCol}>
              <Text style={styles.title}>Filter &amp; sort expenses</Text>
              <Text style={styles.subtitle}>
                Combine any filters — results update live.
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              style={styles.closeButton}
              hitSlop={8}
              accessibilityLabel="Close filters"
            >
              <X size={18} color={colors.text} strokeWidth={2.2} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.sectionTitle}>Sort by</Text>
            <View style={styles.chipWrap}>
              {SORT_OPTIONS.map((option) => {
                const selected = draft.sort === option.value;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() =>
                      setDraft((current) => ({ ...current, sort: option.value }))
                    }
                    style={({ pressed }) => [
                      styles.chip,
                      selected && styles.chipSelected,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.sectionTitle}>Date range</Text>
            <View style={styles.chipWrap}>
              {presets.map((preset) => {
                const selected = activePreset === preset.value;
                return (
                  <Pressable
                    key={preset.value}
                    onPress={() => applyPreset(preset.range)}
                    style={({ pressed }) => [
                      styles.chip,
                      selected && styles.chipSelected,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {!activePreset &&
              (draft.dateFrom.trim() !== '' || draft.dateTo.trim() !== '') && (
                <Text style={styles.customRangeNote}>Custom date range</Text>
              )}
            <View style={styles.rangeRow}>
              <View style={styles.rangeField}>
                <Text style={styles.fieldLabel}>From</Text>
                <TextInput
                  style={styles.input}
                  value={draft.dateFrom}
                  onChangeText={(text) =>
                    setDraft((current) => ({ ...current, dateFrom: text }))
                  }
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.faint}
                  autoCorrect={false}
                  maxLength={10}
                  accessibilityLabel="Start date"
                />
              </View>
              <View style={styles.rangeField}>
                <Text style={styles.fieldLabel}>To</Text>
                <TextInput
                  style={styles.input}
                  value={draft.dateTo}
                  onChangeText={(text) =>
                    setDraft((current) => ({ ...current, dateTo: text }))
                  }
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.faint}
                  autoCorrect={false}
                  maxLength={10}
                  accessibilityLabel="End date"
                />
              </View>
            </View>

            <Text style={styles.sectionTitle}>Store</Text>
            {stores.length === 0 ? (
              <Text style={styles.emptyText}>
                No saved stores yet — add or scan an expense first.
              </Text>
            ) : (
              <>
                {stores.length > 4 && (
                  <TextInput
                    style={styles.searchInput}
                    value={storeSearch}
                    onChangeText={setStoreSearch}
                    placeholder="Search stores"
                    placeholderTextColor={colors.faint}
                    autoCorrect={false}
                    autoCapitalize="none"
                    accessibilityLabel="Search stores"
                  />
                )}
                <View style={styles.chipWrap}>
                  {visibleStores.map((store) => {
                    const selected = draft.stores.includes(store.key);
                    return (
                      <Pressable
                        key={store.key}
                        onPress={() => toggleStore(store.key)}
                        style={({ pressed }) => [
                          styles.chip,
                          selected && styles.chipSelected,
                          pressed && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            selected && styles.chipTextSelected,
                          ]}
                        >
                          {store.name} ({store.count})
                        </Text>
                      </Pressable>
                    );
                  })}
                  {visibleStores.length === 0 && (
                    <Text style={styles.emptyText}>No stores match that text.</Text>
                  )}
                </View>
              </>
            )}

            <Text style={styles.sectionTitle}>Type / category</Text>
            <View style={styles.chipWrap}>
              {categories.map((category) => {
                const selected = draft.categoryIds.includes(category.id);
                const accent = getCategoryColor(category.name);
                return (
                  <Pressable
                    key={category.id}
                    onPress={() => toggleCategory(category.id)}
                    style={({ pressed }) => [
                      styles.categoryChip,
                      selected && {
                        backgroundColor: accent,
                        borderColor: accent,
                      },
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <CategoryIcon
                      name={category.name}
                      size={15}
                      color={selected ? colors.text : accent}
                      strokeWidth={2.2}
                    />
                    <Text
                      style={[
                        styles.categoryChipText,
                        selected && styles.categoryChipTextSelected,
                      ]}
                    >
                      {category.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.sectionTitle}>Amount range</Text>
            <View style={styles.rangeRow}>
              <View style={styles.rangeField}>
                <Text style={styles.fieldLabel}>Minimum</Text>
                <TextInput
                  style={styles.input}
                  value={draft.minAmount}
                  onChangeText={(text) =>
                    setDraft((current) => ({ ...current, minAmount: text }))
                  }
                  placeholder="e.g. 10"
                  placeholderTextColor={colors.faint}
                  keyboardType="decimal-pad"
                  accessibilityLabel="Minimum amount"
                />
              </View>
              <View style={styles.rangeField}>
                <Text style={styles.fieldLabel}>Maximum</Text>
                <TextInput
                  style={styles.input}
                  value={draft.maxAmount}
                  onChangeText={(text) =>
                    setDraft((current) => ({ ...current, maxAmount: text }))
                  }
                  placeholder="e.g. 100"
                  placeholderTextColor={colors.faint}
                  keyboardType="decimal-pad"
                  accessibilityLabel="Maximum amount"
                />
              </View>
            </View>
            <Text style={styles.helperText}>
              Matches the bill total numerically (numbers are compared as entered,
              regardless of currency label).
            </Text>

            <Text style={styles.sectionTitle}>Currency</Text>
            {currencies.length === 0 ? (
              <Text style={styles.emptyText}>No expenses saved yet.</Text>
            ) : (
              <View style={styles.chipWrap}>
                {currencies.map((code) => {
                  const selected = draft.currencies.includes(code);
                  return (
                    <Pressable
                      key={code}
                      onPress={() => toggleCurrency(code)}
                      style={({ pressed }) => [
                        styles.chip,
                        selected && styles.chipSelected,
                        pressed && styles.pressed,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          selected && styles.chipTextSelected,
                        ]}
                      >
                        {code}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            <Text style={styles.sectionTitle}>Entry source</Text>
            <View style={styles.segmentRow}>
              {SOURCE_OPTIONS.map((option) => {
                const selected = draft.source === option.value;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() =>
                      setDraft((current) => ({
                        ...current,
                        source: option.value,
                      }))
                    }
                    style={({ pressed }) => [
                      styles.segment,
                      selected && styles.segmentSelected,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        selected && styles.segmentTextSelected,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.sectionTitle}>Line items</Text>
            <View style={styles.segmentRow}>
              {ITEMS_OPTIONS.map((option) => {
                const selected = draft.itemsFilter === option.value;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() =>
                      setDraft((current) => ({
                        ...current,
                        itemsFilter: option.value,
                      }))
                    }
                    style={({ pressed }) => [
                      styles.segment,
                      selected && styles.segmentSelected,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        selected && styles.segmentTextSelected,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.fieldLabel}>Contains product</Text>
            <TextInput
              style={styles.input}
              value={draft.productQuery}
              onChangeText={(text) =>
                setDraft((current) => ({ ...current, productQuery: text }))
              }
              placeholder="e.g. Milk, Bread, Cola"
              placeholderTextColor={colors.faint}
              autoCorrect={false}
              autoCapitalize="none"
              accessibilityLabel="Contains product"
            />

            <View style={styles.switchRow}>
              <View style={styles.switchTextCol}>
                <Text style={styles.switchLabel}>Only bills with receipt photo</Text>
                <Text style={styles.switchHint}>
                  Scanned bills keep their receipt image attached.
                </Text>
              </View>
              <Switch
                value={draft.hasPhoto}
                onValueChange={(value) =>
                  setDraft((current) => ({ ...current, hasPhoto: value }))
                }
                trackColor={{ false: 'rgba(255,255,255,0.16)', true: 'rgba(139,92,246,0.6)' }}
                thumbColor={draft.hasPhoto ? colors.text : '#E5E7EB'}
                accessibilityLabel="Only bills with receipt photo"
              />
            </View>
          </ScrollView>

          {error && <Text style={styles.errorText}>{error}</Text>}

          <View style={styles.footer}>
            <Pressable
              style={({ pressed }) => [
                styles.resetButton,
                pressed && styles.pressed,
              ]}
              onPress={handleReset}
            >
              <Text style={styles.resetButtonText}>Reset all</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.applyButton,
                pressed && styles.pressed,
              ]}
              onPress={handleApply}
            >
              <LinearGradient
                colors={[...gradients.primary]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <Text style={styles.applyButtonText}>
                Show {previewCount} {previewCount === 1 ? 'result' : 'results'}
              </Text>
            </Pressable>
          </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
  },
  keyboardAvoid: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: colors.border,
    maxHeight: '92%',
    paddingTop: spacing.md,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerTextCol: {
    flex: 1,
    marginRight: spacing.sm,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.interactive,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    marginTop: spacing.lg + 2,
    marginBottom: spacing.sm,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    backgroundColor: colors.interactive,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  chipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  chipTextSelected: {
    color: colors.onPrimary,
  },
  pressed: {
    opacity: 0.75,
  },
  customRangeNote: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primary,
    marginTop: spacing.sm,
  },
  rangeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  rangeField: {
    flex: 1,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.muted,
    marginBottom: 4,
    marginTop: spacing.xs,
  },
  input: {
    backgroundColor: colors.canvasInput,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: 14,
    color: colors.text,
  },
  searchInput: {
    backgroundColor: colors.canvasInput,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 13,
    color: colors.text,
    marginBottom: spacing.sm,
  },
  emptyText: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 17,
  },
  helperText: {
    fontSize: 11,
    color: colors.muted,
    lineHeight: 16,
    marginTop: spacing.xs,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.interactive,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  categoryChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  categoryChipTextSelected: {
    color: colors.onPrimary,
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: colors.interactive,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
    gap: 3,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  segmentSelected: {
    backgroundColor: colors.text,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
  segmentTextSelected: {
    color: colors.onWhite,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    backgroundColor: colors.interactive,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  switchTextCol: {
    flex: 1,
    marginRight: spacing.sm,
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  switchHint: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
    lineHeight: 15,
  },
  errorText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  resetButton: {
    flex: 1,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.interactive,
    alignItems: 'center',
  },
  resetButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  applyButton: {
    flex: 1.6,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
    overflow: 'hidden',
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  applyButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.onPrimary,
  },
});
