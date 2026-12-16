import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ExpenseFilterModal } from '@/components/ExpenseFilterModal';
import {
  categoriesQuery,
  expensesFilteredListQuery,
  filterStoresQuery,
} from '@/db/queries';
import { colors, radius, spacing } from '@/theme';
import {
  DEFAULT_EXPENSE_FILTERS,
  countActiveFilters,
  sortLabel,
  type ExpenseFilters,
} from '@/types/filters';
import { formatDateHuman } from '@/utils/dates';
import { formatCents } from '@/utils/money';

interface ActiveChip {
  key: string;
  label: string;
  onRemove: () => void;
}

export default function ExpensesScreen() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ExpenseFilters>(DEFAULT_EXPENSE_FILTERS);
  const [filtersVisible, setFiltersVisible] = useState(false);

  const { data } = useLiveQuery(
    expensesFilteredListQuery(search, filters),
    [search, JSON.stringify(filters)],
  );
  const rows = data ?? [];

  const { data: categoryRows } = useLiveQuery(categoriesQuery(), []);
  const categories = categoryRows ?? [];
  const { data: storeRows } = useLiveQuery(filterStoresQuery(), []);
  const stores = storeRows ?? [];

  const activeFilterCount = countActiveFilters(filters);
  const isFiltering = search.trim().length > 0 || activeFilterCount > 0;

  const storeNames = useMemo(
    () => new Map(stores.map((store) => [store.key, store.name])),
    [stores],
  );
  const categoryNames = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories],
  );

  const totalsByCurrency = useMemo(() => {
    const totals = new Map<string, number>();
    for (const row of rows) {
      totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.totalCents);
    }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);

  const summaryText = `${rows.length} ${rows.length === 1 ? 'expense' : 'expenses'}`;
  const totalsText = totalsByCurrency
    .map(([currency, cents]) => formatCents(cents, currency))
    .join(' · ');

  const clearAll = () => {
    setFilters({
      ...DEFAULT_EXPENSE_FILTERS,
      stores: [],
      categoryIds: [],
      currencies: [],
    });
    setSearch('');
  };

  const filterChips: ActiveChip[] = [];
  for (const storeKey of filters.stores) {
    filterChips.push({
      key: `store-${storeKey}`,
      label: `Store: ${storeNames.get(storeKey) ?? storeKey}`,
      onRemove: () =>
        setFilters((current) => ({
          ...current,
          stores: current.stores.filter((key) => key !== storeKey),
        })),
    });
  }
  for (const categoryId of filters.categoryIds) {
    filterChips.push({
      key: `category-${categoryId}`,
      label: `Type: ${categoryNames.get(categoryId) ?? `#${categoryId}`}`,
      onRemove: () =>
        setFilters((current) => ({
          ...current,
          categoryIds: current.categoryIds.filter((id) => id !== categoryId),
        })),
    });
  }
  if (filters.dateFrom.trim() || filters.dateTo.trim()) {
    filterChips.push({
      key: 'date-range',
      label: `Date: ${
        filters.dateFrom.trim() ? formatDateHuman(filters.dateFrom.trim()) : 'Any'
      } → ${filters.dateTo.trim() ? formatDateHuman(filters.dateTo.trim()) : 'Any'}`,
      onRemove: () =>
        setFilters((current) => ({ ...current, dateFrom: '', dateTo: '' })),
    });
  }
  if (filters.minAmount.trim()) {
    filterChips.push({
      key: 'min-amount',
      label: `Min: ${filters.minAmount.trim()}`,
      onRemove: () =>
        setFilters((current) => ({ ...current, minAmount: '' })),
    });
  }
  if (filters.maxAmount.trim()) {
    filterChips.push({
      key: 'max-amount',
      label: `Max: ${filters.maxAmount.trim()}`,
      onRemove: () =>
        setFilters((current) => ({ ...current, maxAmount: '' })),
    });
  }
  for (const code of filters.currencies) {
    filterChips.push({
      key: `currency-${code}`,
      label: `Currency: ${code}`,
      onRemove: () =>
        setFilters((current) => ({
          ...current,
          currencies: current.currencies.filter((currency) => currency !== code),
        })),
    });
  }
  if (filters.source !== 'all') {
    filterChips.push({
      key: 'source',
      label: `Source: ${filters.source === 'scan' ? 'Scanned' : 'Manual'}`,
      onRemove: () =>
        setFilters((current) => ({ ...current, source: 'all' })),
    });
  }
  if (filters.itemsFilter !== 'any') {
    filterChips.push({
      key: 'items-filter',
      label: filters.itemsFilter === 'with' ? 'With items' : 'Without items',
      onRemove: () =>
        setFilters((current) => ({ ...current, itemsFilter: 'any' })),
    });
  }
  if (filters.hasPhoto) {
    filterChips.push({
      key: 'has-photo',
      label: 'With receipt photo',
      onRemove: () =>
        setFilters((current) => ({ ...current, hasPhoto: false })),
    });
  }
  if (filters.productQuery.trim()) {
    filterChips.push({
      key: 'product',
      label: `Item contains: ${filters.productQuery.trim()}`,
      onRemove: () =>
        setFilters((current) => ({ ...current, productQuery: '' })),
    });
  }

  return (
    <View style={styles.screen}>
      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Search merchant, category or item"
            placeholderTextColor={colors.faint}
            autoCorrect={false}
            returnKeyType="search"
          />
          {search.length > 0 && (
            <Pressable
              onPress={() => setSearch('')}
              hitSlop={10}
              style={styles.clearSearchButton}
              accessibilityLabel="Clear search"
            >
              <Text style={styles.clearSearchText}>✕</Text>
            </Pressable>
          )}
        </View>
        <Pressable
          style={({ pressed }) => [
            styles.filterButton,
            activeFilterCount > 0 && styles.filterButtonActive,
            pressed && styles.pressed,
          ]}
          onPress={() => setFiltersVisible(true)}
          accessibilityLabel="Open filters"
        >
          <Text
            style={[
              styles.filterButtonText,
              activeFilterCount > 0 && styles.filterButtonTextActive,
            ]}
          >
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </Text>
        </Pressable>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[
          styles.listContent,
          rows.length === 0 && !isFiltering && styles.listContentEmpty,
        ]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            {filterChips.length > 0 && (
              <View style={styles.activeChipsWrap}>
                {filterChips.map((chip) => (
                  <Pressable
                    key={chip.key}
                    style={({ pressed }) => [
                      styles.activeChip,
                      pressed && styles.pressed,
                    ]}
                    onPress={chip.onRemove}
                    accessibilityLabel={`Remove filter ${chip.label}`}
                  >
                    <Text style={styles.activeChipText} numberOfLines={1}>
                      {chip.label}
                    </Text>
                    <Text style={styles.activeChipRemove}>✕</Text>
                  </Pressable>
                ))}
                {filterChips.length > 1 && (
                  <Pressable
                    style={({ pressed }) => [
                      styles.clearAllChip,
                      pressed && styles.pressed,
                    ]}
                    onPress={clearAll}
                  >
                    <Text style={styles.clearAllChipText}>Clear all</Text>
                  </Pressable>
                )}
              </View>
            )}
            {rows.length > 0 && (
              <View style={styles.summaryRow}>
                <View style={styles.summaryTextCol}>
                  <Text style={styles.summaryCount}>
                    {summaryText}
                    {isFiltering ? ' found' : ''}
                  </Text>
                  {totalsText !== '' && (
                    <Text style={styles.summaryTotal} numberOfLines={2}>
                      {totalsText}
                    </Text>
                  )}
                </View>
                <Pressable
                  style={({ pressed }) => [
                    styles.sortButton,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => setFiltersVisible(true)}
                  accessibilityLabel="Change sort order"
                >
                  <Text style={styles.sortButtonText}>
                    {sortLabel(filters.sort)} ▾
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          isFiltering ? (
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyEmoji}>🔍</Text>
              <Text style={styles.emptyTitle}>No matching expenses</Text>
              <Text style={styles.emptyBody}>
                Try removing a filter or changing your search.
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.clearFiltersButton,
                  pressed && styles.pressed,
                ]}
                onPress={clearAll}
              >
                <Text style={styles.clearFiltersButtonText}>
                  Clear all filters
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyEmoji}>🧾</Text>
              <Text style={styles.emptyTitle}>No expenses yet</Text>
              <Text style={styles.emptyBody}>
                Tap the + button to record or scan your first expense.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            style={({ pressed }) => [styles.rowCard, pressed && styles.pressed]}
            onPress={() => router.push(`/expense/${item.id}`)}
            accessibilityLabel={`Open bill from ${item.merchant}`}
          >
            <View
              style={[styles.categoryBadge, { backgroundColor: `${item.categoryColor}22` }]}
            >
              <Text style={styles.categoryEmoji}>{item.categoryIcon}</Text>
            </View>
            <View style={styles.rowTextCol}>
              <Text style={styles.merchant} numberOfLines={1}>
                {item.merchant}
              </Text>
              <Text style={styles.rowSub} numberOfLines={1}>
                {item.categoryName} · {formatDateHuman(item.date)}
                {item.itemCount > 0
                  ? ` · ${item.itemCount} ${item.itemCount === 1 ? 'item' : 'items'}`
                  : ''}
                {item.source === 'scan' ? ' · 📷' : ''}
              </Text>
            </View>
            <Text style={styles.amount}>
              {formatCents(item.totalCents, item.currency)}
            </Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        )}
      />

      <Pressable
        style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
        onPress={() => router.push('/confirm')}
        accessibilityLabel="Add expense manually"
      >
        <Text style={styles.fabText}>＋</Text>
      </Pressable>

      {filtersVisible && (
        <ExpenseFilterModal
          search={search}
          filters={filters}
          onApply={(nextFilters) => {
            setFilters(nextFilters);
            setFiltersVisible(false);
          }}
          onClose={() => setFiltersVisible(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  searchInput: {
    flex: 1,
    paddingVertical: spacing.sm + 2,
    fontSize: 15,
    color: colors.text,
  },
  clearSearchButton: {
    paddingLeft: spacing.sm,
    paddingVertical: spacing.xs,
  },
  clearSearchText: {
    fontSize: 14,
    color: colors.muted,
  },
  filterButton: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
  },
  filterButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  filterButtonTextActive: {
    color: colors.onPrimary,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: 110,
  },
  listContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  activeChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
    marginBottom: spacing.sm,
  },
  activeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primarySoft,
    borderRadius: 999,
    paddingLeft: spacing.sm + 2,
    paddingRight: spacing.sm,
    paddingVertical: 5,
    maxWidth: '100%',
  },
  activeChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
    marginRight: 6,
    flexShrink: 1,
  },
  activeChipRemove: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
  },
  clearAllChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
  },
  clearAllChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.muted,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  summaryTextCol: {
    flex: 1,
    marginRight: spacing.sm,
  },
  summaryCount: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
  summaryTotal: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginTop: 2,
  },
  sortButton: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 3,
  },
  sortButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    marginBottom: spacing.sm,
    paddingVertical: spacing.md,
    paddingLeft: spacing.md,
    paddingRight: spacing.sm,
  },
  pressed: {
    opacity: 0.7,
  },
  categoryBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  categoryEmoji: {
    fontSize: 18,
  },
  rowTextCol: {
    flex: 1,
    marginRight: spacing.sm,
  },
  merchant: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  rowSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  amount: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  chevron: {
    fontSize: 20,
    lineHeight: 22,
    color: colors.faint,
    marginLeft: spacing.xs,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
  },
  emptyEmoji: {
    fontSize: 34,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.sm,
  },
  emptyBody: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.xs,
    lineHeight: 19,
  },
  clearFiltersButton: {
    marginTop: spacing.md,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 3,
  },
  clearFiltersButtonText: {
    color: colors.onPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  fab: {
    position: 'absolute',
    right: spacing.xl,
    bottom: spacing.xl,
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  fabText: {
    color: colors.onPrimary,
    fontSize: 30,
    lineHeight: 34,
    fontWeight: '500',
  },
});
