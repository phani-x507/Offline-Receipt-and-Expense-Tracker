import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  History,
  Minus,
  MoreHorizontal,
  Plus,
  ReceiptText,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  User,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { BarChart } from 'react-native-gifted-charts';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBackground } from '@/components/AppBackground';
import { CategoryDonut } from '@/components/CategoryDonut';
import { CategoryIcon } from '@/components/CategoryIcon';
import { SwipeTabView } from '@/components/SwipeTabView';
import {
  categoryBreakdownQuery,
  currencyUsageQuery,
  currencyUserSelectedQuery,
  latestEarlierMonthQuery,
  monthlyTrendQuery,
  otherCurrenciesQuery,
  periodSummaryQuery,
  setDefaultCurrency,
  topMerchantsQuery,
} from '@/db/queries';
import { useDefaultCurrency } from '@/hooks/useDefaultCurrency';
import {
  colors,
  getCategoryColor,
  gradients,
  radius,
  spacing,
  tabularNumbers,
} from '@/theme';
import { getMonthRange, toISODate } from '@/utils/dates';
import { formatCents } from '@/utils/money';

const TREND_MONTHS = 6;

export default function DashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const currency = useDefaultCurrency();
  const { width: windowWidth } = useWindowDimensions();
  const [monthOffset, setMonthOffset] = useState(0);

  const reference = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  }, [monthOffset]);
  const range = useMemo(() => getMonthRange(reference), [reference]);

  const prevReference = useMemo(
    () => new Date(reference.getFullYear(), reference.getMonth() - 1, 1),
    [reference],
  );
  const prevRange = useMemo(() => getMonthRange(prevReference), [prevReference]);
  const prevLabel = useMemo(
    () =>
      prevReference.toLocaleDateString(undefined, {
        month: 'short',
        year: 'numeric',
      }),
    [prevReference],
  );

  const trendStartRef = useMemo(
    () =>
      new Date(reference.getFullYear(), reference.getMonth() - (TREND_MONTHS - 1), 1),
    [reference],
  );
  const trendStart = useMemo(() => toISODate(trendStartRef), [trendStartRef]);
  const trendMonths = useMemo(
    () =>
      Array.from({ length: TREND_MONTHS }, (_, index) => {
        const date = new Date(
          trendStartRef.getFullYear(),
          trendStartRef.getMonth() + index,
          1,
        );
        return {
          key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
          label: date.toLocaleDateString(undefined, { month: 'short' }),
        };
      }),
    [trendStartRef],
  );

  const { data: summaryRows } = useLiveQuery(
    periodSummaryQuery(range.start, range.end, currency),
    [range.start, range.end, currency],
  );
  const { data: prevSummaryRows } = useLiveQuery(
    periodSummaryQuery(prevRange.start, prevRange.end, currency),
    [prevRange.start, prevRange.end, currency],
  );
  const { data: breakdownRows } = useLiveQuery(
    categoryBreakdownQuery(range.start, range.end, currency),
    [range.start, range.end, currency],
  );
  const { data: trendRows } = useLiveQuery(
    monthlyTrendQuery(trendStart, range.end, currency),
    [trendStart, range.end, currency],
  );
  const { data: merchantRows } = useLiveQuery(
    topMerchantsQuery(range.start, range.end, currency, 5),
    [range.start, range.end, currency],
  );
  const { data: foreignCurrencies } = useLiveQuery(
    otherCurrenciesQuery(currency),
    [currency],
  );
  const { data: currencyUsageRows } = useLiveQuery(currencyUsageQuery(), []);
  const {
    data: currencyChosenRows,
    updatedAt: currencyChosenUpdatedAt,
  } = useLiveQuery(currencyUserSelectedQuery(), []);
  const { data: earlierMonthRows } = useLiveQuery(
    latestEarlierMonthQuery(currency, range.start),
    [currency, range.start],
  );

  // If the user has not explicitly picked a default currency yet and the seeded
  // default has no expenses, adopt the single currency their expenses use.
  // Otherwise scanned receipts in e.g. EUR would stay hidden behind USD totals.
  useEffect(() => {
    // Wait until BOTH live queries have loaded; an empty initial result for the
    // "user chose a currency" lookup must not be mistaken for "not chosen".
    if (!currencyUsageRows || !currencyChosenUpdatedAt) return;
    if (currencyChosenRows?.[0]?.value === '1') return;
    const defaultHasExpenses = currencyUsageRows.some(
      (row) => row.currency === currency && row.count > 0,
    );
    if (defaultHasExpenses) return;
    const used = currencyUsageRows.filter((row) => row.count > 0);
    if (used.length === 1 && used[0].currency !== currency) {
      setDefaultCurrency(used[0].currency).catch(() => {
        // Non-critical: dashboard keeps filtering by the current default.
      });
    }
  }, [currencyUsageRows, currencyChosenRows, currencyChosenUpdatedAt, currency]);

  const breakdown = breakdownRows ?? [];
  const trendSource = trendRows ?? [];
  const topMerchants = merchantRows ?? [];
  const totalCents = summaryRows[0]?.totalCents ?? 0;
  const count = summaryRows[0]?.count ?? 0;
  const prevTotalCents = prevSummaryRows[0]?.totalCents ?? 0;

  const deltaCents = totalCents - prevTotalCents;
  const percentChange =
    prevTotalCents > 0 ? (deltaCents / prevTotalCents) * 100 : null;

  const trendData = trendMonths.map((month, index) => {
    const match = trendSource.find((row) => row.month === month.key);
    return {
      value: match?.totalCents ?? 0,
      label: month.label,
      labelTextStyle: styles.chartAxisLabel,
      frontColor:
        index === trendMonths.length - 1
          ? colors.primary
          : 'rgba(167, 139, 250, 0.38)',
    };
  });
  const hasTrendSpending = trendData.some((item) => item.value > 0);
  const trendMax = Math.max(
    trendData.reduce((max, item) => Math.max(max, item.value), 0),
    100,
  );
  const chartWidth = Math.min(Math.max(windowWidth - 104, 220), 480);
  const progressPct =
    trendMax > 0 ? Math.min(Math.round((totalCents / trendMax) * 100), 100) : 0;

  const latestEarlier = count === 0 ? earlierMonthRows?.[0] : undefined;
  const earlierMonthDate = useMemo(() => {
    if (!latestEarlier) return null;
    const [year, month] = latestEarlier.month.split('-').map(Number);
    if (!Number.isInteger(year) || !Number.isInteger(month)) return null;
    return new Date(year, month - 1, 1);
  }, [latestEarlier]);
  const earlierMonthLabel = earlierMonthDate
    ? earlierMonthDate.toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      })
    : '';
  const earlierMonthOffset = earlierMonthDate
    ? Math.min(
        0,
        (earlierMonthDate.getFullYear() - new Date().getFullYear()) * 12 +
          (earlierMonthDate.getMonth() - new Date().getMonth()),
      )
    : 0;

  return (
    <View style={styles.screen}>
      <AppBackground />
      <SwipeTabView swipeLeftTo="/expenses">
        <ScrollView
          style={styles.screen}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.md },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.pageHeader}>
          <View style={styles.avatar}>
            <User size={24} color="#C4B5FD" strokeWidth={2} />
          </View>
          <View style={styles.monthPill}>
            <Pressable
              style={({ pressed }) => [styles.monthArrow, pressed && styles.pressed]}
              onPress={() => setMonthOffset((offset) => offset - 1)}
              accessibilityLabel="Previous month"
            >
              <ChevronLeft size={18} color={colors.text} strokeWidth={2.2} />
            </Pressable>
            <Text
              style={styles.monthLabel}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {range.label}
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.monthArrow,
                monthOffset >= 0 && styles.monthArrowDisabled,
                pressed && styles.pressed,
              ]}
              onPress={() => setMonthOffset((offset) => Math.min(0, offset + 1))}
              disabled={monthOffset >= 0}
              accessibilityLabel="Next month"
            >
              <ChevronRight size={18} color={colors.text} strokeWidth={2.2} />
            </Pressable>
          </View>
          <Pressable
            style={({ pressed }) => [styles.moreButton, pressed && styles.pressed]}
            onPress={() => router.push('/settings')}
            accessibilityLabel="Open settings"
          >
            <MoreHorizontal size={22} color={colors.text} strokeWidth={2.2} />
          </Pressable>
        </View>

        {monthOffset !== 0 && (
          <Pressable
            onPress={() => setMonthOffset(0)}
            hitSlop={8}
            style={({ pressed }) => [
              styles.backToCurrentRow,
              pressed && styles.pressed,
            ]}
          >
            <RotateCcw size={11} color="#C4B5FD" strokeWidth={2.4} />
            <Text style={styles.backToCurrent}>Back to current month</Text>
          </Pressable>
        )}

        <View style={styles.heroSection}>
          <Text style={styles.heroLabel}>Spent in {range.label}</Text>
          <Text
            style={[styles.heroTotal, tabularNumbers]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {formatCents(totalCents, currency)}
          </Text>
          <Text style={styles.heroMeta}>
            {count === 0
              ? 'No expenses recorded'
              : `${count} ${count === 1 ? 'expense' : 'expenses'} · ${currency}`}
          </Text>

          <View style={styles.progressTrack}>
            <LinearGradient
              colors={['#8B5CF6', '#C4B5FD']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[
                styles.progressFill,
                { width: `${progressPct}%` },
              ]}
            />
          </View>

          <View style={styles.comparisonRow}>
            {prevTotalCents === 0 && totalCents === 0 ? (
              <Text style={styles.comparisonText}>
                Nothing recorded in {prevLabel} either
              </Text>
            ) : percentChange === null ? (
              <>
                <View style={[styles.deltaPill, styles.deltaPillNew]}>
                  <TrendingUp size={13} color="#C4B5FD" strokeWidth={2.4} />
                  <Text style={[styles.deltaPillText, styles.deltaPillTextNew]}>
                    New vs {prevLabel}
                  </Text>
                </View>
                <Text style={[styles.comparisonText, tabularNumbers]}>
                  +{formatCents(deltaCents, currency)}
                </Text>
              </>
            ) : (
              <>
                <View
                  style={[
                    styles.deltaPill,
                    deltaCents < 0 ? styles.deltaPillDown : styles.deltaPillUp,
                  ]}
                >
                  {deltaCents > 0 ? (
                    <TrendingUp size={13} color="#FDA4AF" strokeWidth={2.4} />
                  ) : deltaCents < 0 ? (
                    <TrendingDown size={13} color="#6EE7B7" strokeWidth={2.4} />
                  ) : (
                    <Minus size={13} color="#C4B5FD" strokeWidth={2.4} />
                  )}
                  <Text
                    style={[
                      styles.deltaPillText,
                      deltaCents < 0
                        ? styles.deltaPillTextDown
                        : deltaCents > 0
                          ? styles.deltaPillTextUp
                          : styles.deltaPillTextNew,
                    ]}
                  >
                    {Math.abs(percentChange).toFixed(1)}% vs {prevLabel}
                  </Text>
                </View>
                <Text style={[styles.comparisonText, tabularNumbers]}>
                  {deltaCents > 0 ? '+' : deltaCents < 0 ? '−' : ''}
                  {formatCents(Math.abs(deltaCents), currency)}
                </Text>
              </>
            )}
          </View>
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            style={({ pressed }) => [styles.scanButton, pressed && styles.pressed]}
            onPress={() => router.push('/scan')}
            accessibilityLabel="Scan receipt"
          >
            <LinearGradient
              colors={[...gradients.primary]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.actionGradient}
            >
              <Camera size={17} color={colors.text} strokeWidth={2.3} />
              <Text
                style={styles.actionButtonText}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                Scan receipt
              </Text>
            </LinearGradient>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.manualButton, pressed && styles.pressed]}
            onPress={() => router.push('/confirm')}
            accessibilityLabel="Add expense manually"
          >
            <Plus size={17} color={colors.text} strokeWidth={2.3} />
            <Text
              style={styles.actionButtonText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              Add expense manually
            </Text>
          </Pressable>
        </View>

        {foreignCurrencies.length > 0 && (
          <View style={styles.currencyNoteRow}>
            <Text style={styles.currencyNote}>
              Showing {currency} expenses only. Other currencies recorded:{' '}
              {foreignCurrencies.map((row) => row.currency).join(', ')}. Change
              the default currency in Settings.
            </Text>
          </View>
        )}

        {count === 0 && latestEarlier && earlierMonthDate && (
          <Pressable
            style={({ pressed }) => [
              styles.earlierCard,
              pressed && styles.pressed,
            ]}
            onPress={() => setMonthOffset(earlierMonthOffset)}
            accessibilityRole="button"
            accessibilityLabel={`Show ${earlierMonthLabel}`}
          >
            <View style={styles.earlierIconBadge}>
              <History size={16} color="#C4B5FD" strokeWidth={2.2} />
            </View>
            <View style={styles.earlierTextCol}>
              <Text style={styles.earlierTitle}>Earlier expenses found</Text>
              <Text style={styles.earlierSub} numberOfLines={2}>
                {earlierMonthLabel} · {latestEarlier.count}{' '}
                {latestEarlier.count === 1 ? 'expense' : 'expenses'} ·{' '}
                {formatCents(latestEarlier.totalCents, currency)}
              </Text>
            </View>
            <View style={styles.earlierAction}>
              <Text style={styles.earlierActionText}>View</Text>
              <ChevronRight size={14} color="#C4B5FD" strokeWidth={2.4} />
            </View>
          </Pressable>
        )}

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>By category</Text>
        </View>

        {breakdown.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <ReceiptText size={28} color={colors.muted} strokeWidth={1.8} />
            </View>
            <Text style={styles.emptyTitle}>No expenses in {range.label}</Text>
            <Text style={styles.emptyBody}>
              Scan a receipt or add an expense manually to see the category
              breakdown here.
            </Text>
          </View>
        ) : (
          <View style={[styles.card, styles.categoryCard]}>
            <View style={styles.donutWrap}>
              <CategoryDonut
                segments={breakdown.map((row) => ({
                  key: String(row.categoryId),
                  label: row.name,
                  value: row.totalCents,
                  color: getCategoryColor(row.name),
                }))}
                centerValue={formatCents(totalCents, currency)}
              />
            </View>
            <View style={styles.legendList}>
              {breakdown.map((row, index) => {
                const share = totalCents > 0 ? row.totalCents / totalCents : 0;
                const accent = getCategoryColor(row.name);
                return (
                  <View
                    key={row.categoryId}
                    style={[
                      styles.legendRow,
                      index < breakdown.length - 1 && styles.legendRowDivider,
                    ]}
                  >
                    <View
                      style={[styles.legendDot, { backgroundColor: accent }]}
                    />
                    <CategoryIcon
                      name={row.name}
                      size={22}
                      color="#D1D5DB"
                      strokeWidth={1.9}
                    />
                    <View style={styles.legendTextCol}>
                      <Text style={styles.legendName} numberOfLines={1}>
                        {row.name}
                      </Text>
                      <Text style={styles.legendSub}>
                        {Math.round(share * 100)}% · {row.count}{' '}
                        {row.count === 1 ? 'entry' : 'entries'}
                      </Text>
                    </View>
                    <Text style={[styles.legendAmount, tabularNumbers]}>
                      {formatCents(row.totalCents, currency)}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Spending trend</Text>
          <Text style={styles.sectionSubtitle}>Last {TREND_MONTHS} months</Text>
        </View>
        <View style={[styles.card, styles.chartCard]}>
          {hasTrendSpending ? (
            <View style={styles.chartWrap}>
              <BarChart
                data={trendData}
                width={chartWidth}
                parentWidth={chartWidth}
                height={140}
                adjustToWidth
                initialSpacing={6}
                endSpacing={6}
                barWidth={22}
                barBorderRadius={6}
                maxValue={trendMax}
                noOfSections={3}
                hideYAxisText
                hideRules
                yAxisThickness={0}
                xAxisThickness={0}
                disablePress
              />
              <View style={styles.trendCaptionRow}>
                <View style={styles.trendCaptionItem}>
                  <View
                    style={[styles.trendDot, { backgroundColor: colors.primary }]}
                  />
                  <Text style={styles.trendCaptionText}>{range.label}</Text>
                </View>
                <View style={styles.trendCaptionItem}>
                  <View
                    style={[
                      styles.trendDot,
                      { backgroundColor: 'rgba(167, 139, 250, 0.38)' },
                    ]}
                  />
                  <Text style={styles.trendCaptionText}>Earlier months</Text>
                </View>
              </View>
            </View>
          ) : (
            <Text style={styles.cardEmptyText}>
              No spending in the last {TREND_MONTHS} months.
            </Text>
          )}
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Top merchants</Text>
          <Text style={styles.sectionSubtitle}>By total spent</Text>
        </View>
        {topMerchants.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardEmptyText}>
              No merchants recorded in {range.label}.
            </Text>
          </View>
        ) : (
          <View style={styles.card}>
            {topMerchants.map((row, index) => {
              const topTotal = topMerchants[0]?.totalCents ?? 0;
              const barShare = topTotal > 0 ? row.totalCents / topTotal : 0;
              return (
                <View
                  key={`${row.merchant}-${index}`}
                  style={[
                    styles.merchantRow,
                    index < topMerchants.length - 1 && styles.legendRowDivider,
                  ]}
                >
                  <View style={styles.merchantTop}>
                    <View style={styles.rankCircle}>
                      <Text style={styles.rankText}>{index + 1}</Text>
                    </View>
                    <View style={styles.legendTextCol}>
                      <Text style={styles.legendName} numberOfLines={1}>
                        {row.merchant}
                      </Text>
                      <Text style={styles.legendSub}>
                        {row.count} {row.count === 1 ? 'expense' : 'expenses'}
                      </Text>
                    </View>
                    <Text style={[styles.legendAmount, tabularNumbers]}>
                      {formatCents(row.totalCents, currency)}
                    </Text>
                  </View>
                  <View style={styles.barTrack}>
                    <LinearGradient
                      colors={[...gradients.primary]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[
                        styles.barFill,
                        { width: `${Math.max(barShare, 0.04) * 100}%` },
                      ]}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        )}

          <Text style={styles.footerNote}>
            All totals and photos stay on this device · {currency} only
          </Text>
        </ScrollView>
      </SwipeTabView>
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.borderHighlight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.interactive,
    paddingHorizontal: spacing.xs,
  },
  monthArrow: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthArrowDisabled: {
    opacity: 0.35,
  },
  monthLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  moreButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.interactive,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backToCurrentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 4,
    marginTop: -spacing.xs,
    marginBottom: spacing.sm,
  },
  backToCurrent: {
    fontSize: 11,
    fontWeight: '600',
    color: '#C4B5FD',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.xl,
    marginBottom: spacing.md,
  },
  scanButton: {
    flex: 1.15,
    minHeight: 54,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  actionGradient: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 54,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  manualButton: {
    flex: 1.3,
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.interactive,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionButtonText: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  heroSection: {
    marginTop: spacing.md,
  },
  heroLabel: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '500',
  },
  heroTotal: {
    color: colors.text,
    fontSize: 44,
    lineHeight: 52,
    fontWeight: '800',
    marginTop: spacing.sm,
    letterSpacing: -1,
  },
  heroMeta: {
    color: colors.muted,
    fontSize: 14,
    marginTop: spacing.xs,
  },
  progressTrack: {
    height: 10,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(139,92,246,0.16)',
    marginTop: spacing.lg,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  comparisonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.md + 2,
  },
  deltaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
  },
  deltaPillUp: {
    backgroundColor: colors.primarySoft,
  },
  deltaPillDown: {
    backgroundColor: colors.successSoft,
  },
  deltaPillNew: {
    backgroundColor: colors.primarySoft,
  },
  deltaPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  deltaPillTextUp: {
    color: '#C4B5FD',
  },
  deltaPillTextDown: {
    color: '#6EE7B7',
  },
  deltaPillTextNew: {
    color: '#C4B5FD',
  },
  comparisonText: {
    color: '#A78BFA',
    fontSize: 14,
    fontWeight: '700',
  },
  currencyNoteRow: {
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  currencyNote: {
    flex: 1,
    fontSize: 12,
    color: colors.muted,
    lineHeight: 17,
  },
  earlierCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    marginTop: spacing.md,
    backgroundColor: colors.cardSolid,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderHighlight,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  earlierIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  earlierTextCol: {
    flex: 1,
  },
  earlierTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  earlierSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
    lineHeight: 17,
  },
  earlierAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  earlierActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#C4B5FD',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: spacing.xl,
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    color: colors.text,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: colors.muted,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryCard: {
    backgroundColor: colors.cardSolid,
    borderColor: colors.borderSolid,
  },
  chartCard: {
    paddingVertical: spacing.xs,
  },
  donutWrap: {
    alignItems: 'center',
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  legendList: {
    paddingBottom: spacing.xs,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md + 2,
  },
  legendDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    marginRight: spacing.xs + 2,
  },
  legendRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  legendTextCol: {
    flex: 1,
    marginRight: spacing.sm,
  },
  legendName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  legendSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  legendAmount: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  chartWrap: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    alignItems: 'center',
  },
  chartAxisLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  trendCaptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  trendCaptionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  trendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  trendCaptionText: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: '600',
  },
  cardEmptyText: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    paddingVertical: spacing.xl,
  },
  merchantRow: {
    paddingVertical: spacing.md + 2,
  },
  merchantTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rankCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  rankText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#C4B5FD',
  },
  barTrack: {
    height: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.interactive,
    marginTop: spacing.sm,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  emptyCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 24,
    alignItems: 'center',
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.interactive,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  emptyBody: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.xs,
    lineHeight: 19,
  },
  pressed: {
    opacity: 0.78,
  },
  footerNote: {
    marginTop: spacing.lg,
    fontSize: 11,
    color: colors.faint,
    textAlign: 'center',
  },
});
