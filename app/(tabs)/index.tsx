import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { BarChart, PieChart } from 'react-native-gifted-charts';

import {
  categoryBreakdownQuery,
  monthlyTrendQuery,
  otherCurrenciesQuery,
  periodSummaryQuery,
  topMerchantsQuery,
} from '@/db/queries';
import { useDefaultCurrency } from '@/hooks/useDefaultCurrency';
import { colors, radius, spacing } from '@/theme';
import { getMonthRange, toISODate } from '@/utils/dates';
import { formatCents } from '@/utils/money';

const TREND_MONTHS = 6;

export default function DashboardScreen() {
  const router = useRouter();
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

  const breakdown = breakdownRows ?? [];
  const trendSource = trendRows ?? [];
  const topMerchants = merchantRows ?? [];
  const totalCents = summaryRows[0]?.totalCents ?? 0;
  const count = summaryRows[0]?.count ?? 0;
  const prevTotalCents = prevSummaryRows[0]?.totalCents ?? 0;

  const deltaCents = totalCents - prevTotalCents;
  const percentChange =
    prevTotalCents > 0 ? (deltaCents / prevTotalCents) * 100 : null;

  const pieData = breakdown.map((row) => ({
    value: row.totalCents,
    color: row.color,
  }));

  const trendData = trendMonths.map((month, index) => {
    const match = trendSource.find((row) => row.month === month.key);
    return {
      value: match?.totalCents ?? 0,
      label: month.label,
      labelTextStyle: styles.chartAxisLabel,
      frontColor:
        index === trendMonths.length - 1 ? colors.primary : '#C7D9FA',
    };
  });
  const hasTrendSpending = trendData.some((item) => item.value > 0);
  const trendMax = Math.max(
    trendData.reduce((max, item) => Math.max(max, item.value), 0),
    100,
  );
  const chartWidth = Math.min(Math.max(windowWidth - 72, 240), 520);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.monthSelector}>
        <Pressable
          style={({ pressed }) => [styles.monthArrow, pressed && styles.pressed]}
          onPress={() => setMonthOffset((offset) => offset - 1)}
          accessibilityLabel="Previous month"
        >
          <Text style={styles.monthArrowText}>‹</Text>
        </Pressable>
        <View style={styles.monthLabelWrap}>
          <Text style={styles.monthLabel}>{range.label}</Text>
          {monthOffset !== 0 && (
            <Pressable onPress={() => setMonthOffset(0)} hitSlop={8}>
              <Text style={styles.backToCurrent}>↺ Back to current month</Text>
            </Pressable>
          )}
        </View>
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
          <Text style={styles.monthArrowText}>›</Text>
        </Pressable>
      </View>

      <View style={styles.actionsRow}>
        <Pressable
          style={({ pressed }) => [styles.scanButton, pressed && styles.pressed]}
          onPress={() => router.push('/scan')}
          accessibilityLabel="Scan receipt"
        >
          <Text
            style={styles.actionButtonText}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            📷 Scan receipt
          </Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.manualButton, pressed && styles.pressed]}
          onPress={() => router.push('/confirm')}
          accessibilityLabel="Add expense manually"
        >
          <Text
            style={[styles.actionButtonText, styles.manualButtonText]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.72}
          >
            ＋ Add expense manually
          </Text>
        </Pressable>
      </View>

      <View style={styles.heroCard}>
        <Text style={styles.heroLabel}>Spent in {range.label}</Text>
        <Text
          style={styles.heroTotal}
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

        <View style={styles.comparisonRow}>
          {prevTotalCents === 0 && totalCents === 0 ? (
            <Text style={styles.comparisonText}>
              Nothing recorded in {prevLabel} either
            </Text>
          ) : percentChange === null ? (
            <>
              <View style={styles.deltaPill}>
                <Text style={styles.deltaPillText}>NEW VS {prevLabel.toUpperCase()}</Text>
              </View>
              <Text style={styles.comparisonText}>
                +{formatCents(deltaCents, currency)}
              </Text>
            </>
          ) : (
            <>
              <View
                style={[
                  styles.deltaPill,
                  deltaCents < 0 && styles.deltaPillDown,
                ]}
              >
                <Text
                  style={[
                    styles.deltaPillText,
                    deltaCents < 0 && styles.deltaPillTextDown,
                  ]}
                >
                  {deltaCents > 0 ? '▲' : deltaCents < 0 ? '▼' : '■'}{' '}
                  {Math.abs(percentChange).toFixed(1)}% vs {prevLabel}
                </Text>
              </View>
              <Text style={styles.comparisonText}>
                {deltaCents > 0 ? '+' : deltaCents < 0 ? '−' : ''}
                {formatCents(Math.abs(deltaCents), currency)}
              </Text>
            </>
          )}
        </View>
      </View>

      {foreignCurrencies.length > 0 && (
        <Text style={styles.currencyNote}>
          Showing {currency} expenses only. Other currencies recorded:{' '}
          {foreignCurrencies.map((row) => row.currency).join(', ')}. Change the
          default currency in Settings.
        </Text>
      )}

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>By category</Text>
      </View>

      {breakdown.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyEmoji}>🧾</Text>
          <Text style={styles.emptyTitle}>No expenses in {range.label}</Text>
          <Text style={styles.emptyBody}>
            Scan a receipt or add an expense manually to see the category
            breakdown here.
          </Text>
        </View>
      ) : (
        <View style={styles.card}>
          <View style={styles.donutWrap}>
            <PieChart
              data={pieData}
              donut
              radius={72}
              innerRadius={48}
              innerCircleColor={colors.card}
              showText={false}
              centerLabelComponent={() => (
                <View style={styles.donutCenter}>
                  <Text style={styles.donutCenterLabel}>TOTAL</Text>
                  <Text
                    style={styles.donutCenterValue}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                  >
                    {formatCents(totalCents, currency)}
                  </Text>
                </View>
              )}
            />
          </View>
          <View style={styles.legendList}>
            {breakdown.map((row, index) => {
              const share = totalCents > 0 ? row.totalCents / totalCents : 0;
              return (
                <View
                  key={row.categoryId}
                  style={[
                    styles.legendRow,
                    index < breakdown.length - 1 && styles.legendRowDivider,
                  ]}
                >
                  <View style={[styles.legendDot, { backgroundColor: row.color }]} />
                  <Text style={styles.legendIcon}>{row.icon}</Text>
                  <View style={styles.legendTextCol}>
                    <Text style={styles.legendName} numberOfLines={1}>
                      {row.name}
                    </Text>
                    <Text style={styles.legendSub}>
                      {Math.round(share * 100)}% · {row.count}{' '}
                      {row.count === 1 ? 'entry' : 'entries'}
                    </Text>
                  </View>
                  <Text style={styles.legendAmount}>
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
      <View style={styles.card}>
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
              barBorderRadius={5}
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
                <View style={[styles.trendDot, { backgroundColor: colors.primary }]} />
                <Text style={styles.trendCaptionText}>{range.label}</Text>
              </View>
              <View style={styles.trendCaptionItem}>
                <View style={[styles.trendDot, { backgroundColor: '#C7D9FA' }]} />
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
                  <Text style={styles.legendAmount}>
                    {formatCents(row.totalCents, currency)}
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View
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
  monthSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  scanButton: {
    flex: 1,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  manualButton: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    color: colors.onPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  manualButtonText: {
    color: colors.primary,
  },
  monthArrow: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthArrowDisabled: {
    opacity: 0.35,
  },
  monthArrowText: {
    fontSize: 24,
    lineHeight: 27,
    color: colors.text,
    fontWeight: '600',
  },
  monthLabelWrap: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
  },
  monthLabel: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  backToCurrent: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '600',
    color: colors.primary,
  },
  heroCard: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: spacing.xl,
  },
  heroLabel: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 14,
    fontWeight: '600',
  },
  heroTotal: {
    color: colors.onPrimary,
    fontSize: 36,
    fontWeight: '800',
    marginTop: spacing.sm,
    letterSpacing: -0.5,
  },
  heroMeta: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 13,
    marginTop: spacing.sm,
  },
  comparisonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  deltaPill: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  deltaPillDown: {
    backgroundColor: '#DCFCE7',
  },
  deltaPillText: {
    color: colors.onPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
  deltaPillTextDown: {
    color: '#166534',
  },
  comparisonText: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 12,
    fontWeight: '600',
  },
  currencyNote: {
    marginTop: spacing.md,
    fontSize: 12,
    color: colors.muted,
    lineHeight: 17,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 16,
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
    paddingHorizontal: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  donutWrap: {
    alignItems: 'center',
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  donutCenter: {
    width: 86,
    alignItems: 'center',
    justifyContent: 'center',
  },
  donutCenterLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.8,
  },
  donutCenterValue: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.text,
    marginTop: 2,
    textAlign: 'center',
  },
  legendList: {
    paddingBottom: spacing.xs,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  legendRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: spacing.sm,
  },
  legendIcon: {
    fontSize: 16,
    marginRight: spacing.sm,
  },
  legendTextCol: {
    flex: 1,
    marginRight: spacing.sm,
  },
  legendName: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  legendSub: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  legendAmount: {
    fontSize: 13,
    fontWeight: '700',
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
    paddingVertical: spacing.md,
  },
  merchantTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rankCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  rankText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
  },
  barTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: '#EEF0F3',
    marginTop: spacing.sm,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  emptyCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
  },
  emptyEmoji: {
    fontSize: 34,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.sm,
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
    opacity: 0.75,
  },
  footerNote: {
    marginTop: spacing.lg,
    fontSize: 12,
    color: colors.faint,
    textAlign: 'center',
  },
});
