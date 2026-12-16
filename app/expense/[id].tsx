import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Pencil,
  PencilLine,
  ScanLine,
  Trash2,
} from 'lucide-react-native';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { AppBackground } from '@/components/AppBackground';
import { CategoryIcon } from '@/components/CategoryIcon';
import {
  deleteExpenseById,
  expenseDetailQuery,
  expenseItemsLiveQuery,
} from '@/db/queries';
import { deleteReceiptImage } from '@/services/imageService';
import {
  categoryTint,
  colors,
  getCategoryColor,
  radius,
  spacing,
  tabularNumbers,
} from '@/theme';
import { formatDateHuman } from '@/utils/dates';
import { formatAmount, formatCents } from '@/utils/money';

const MONO_FONT =
  Platform.select({ ios: 'Courier', android: 'monospace', default: 'monospace' }) ??
  'monospace';

function formatQuantity(quantity: number): string {
  if (!Number.isFinite(quantity)) return '1';
  if (Number.isInteger(quantity)) return String(quantity);
  return String(Number(quantity.toFixed(3)));
}

export default function BillScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const parsedId = rawId ? Number(rawId) : NaN;
  const billId = Number.isInteger(parsedId) && parsedId > 0 ? parsedId : -1;

  const { data: detailRows, updatedAt } = useLiveQuery(
    expenseDetailQuery(billId),
    [billId],
  );
  const { data: itemRows } = useLiveQuery(
    expenseItemsLiveQuery(billId),
    [billId],
  );

  const bill = detailRows?.[0] ?? null;
  const items = itemRows ?? [];
  const itemsTotalCents = items.reduce((sum, item) => sum + item.totalCents, 0);
  const differenceCents = bill ? bill.totalCents - itemsTotalCents : 0;

  const openEditor = () => {
    if (!bill) return;
    router.push({ pathname: '/confirm', params: { id: String(bill.id) } });
  };

  const handleDelete = () => {
    if (!bill) return;
    Alert.alert(
      'Delete bill?',
      `Delete ${bill.merchant} · ${formatCents(bill.totalCents, bill.currency)}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteExpenseById(bill.id);
              await deleteReceiptImage(bill.receiptImageUri);
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/(tabs)/expenses');
              }
            } catch (e) {
              Alert.alert(
                'Could not delete bill',
                e instanceof Error ? e.message : String(e),
              );
            }
          },
        },
      ],
    );
  };

  if (!bill && !updatedAt) {
    return (
      <>
        <Stack.Screen options={{ title: 'Bill' }} />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </>
    );
  }

  if (!bill) {
    return (
      <>
        <Stack.Screen options={{ title: 'Bill' }} />
        <View style={styles.centered}>
          <Text style={styles.notFoundTitle}>Bill not found</Text>
          <Text style={styles.notFoundBody}>
            It may have been deleted already.
          </Text>
          <Pressable
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressed,
            ]}
            onPress={() => router.replace('/(tabs)/expenses')}
          >
            <ArrowLeft size={16} color={colors.onPrimary} strokeWidth={2.3} />
            <Text style={styles.backButtonText}>Back to expenses</Text>
          </Pressable>
        </View>
      </>
    );
  }

  const accent = getCategoryColor(bill.categoryName);

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Bill',
          headerLeft: () => (
            <Pressable
              onPress={() => {
                if (router.canGoBack()) router.back();
                else router.replace('/(tabs)/expenses');
              }}
              style={({ pressed }) => [
                styles.headerBackButton,
                pressed && styles.pressed,
              ]}
              hitSlop={8}
              accessibilityLabel="Go back"
            >
              <ArrowLeft size={20} color={colors.text} strokeWidth={2.2} />
            </Pressable>
          ),
          headerRight: () => (
            <Pressable
              onPress={openEditor}
              style={({ pressed }) => [
                styles.editHeaderButton,
                pressed && styles.pressed,
              ]}
              hitSlop={8}
              accessibilityLabel="Edit bill"
            >
              <Pencil size={14} color="#C4B5FD" strokeWidth={2.2} />
              <Text style={styles.editHeaderText}>Edit</Text>
            </Pressable>
          ),
        }}
      />
      <View style={styles.screen}>
        <AppBackground />
        <ScrollView
          style={styles.screen}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.billCard}>
            <View style={styles.billHeader}>
              <View
                style={[
                  styles.categoryBadge,
                  { backgroundColor: categoryTint(bill.categoryName, 0.15) },
                ]}
              >
                <CategoryIcon
                  name={bill.categoryName}
                  size={22}
                  color={accent}
                />
              </View>
              <Text style={styles.merchant}>{bill.merchant}</Text>
              <Text style={styles.date}>{formatDateHuman(bill.date)}</Text>
              <View style={styles.badgeRow}>
                <View
                  style={[
                    styles.tag,
                    {
                      borderColor: accent,
                      backgroundColor: categoryTint(bill.categoryName, 0.12),
                    },
                  ]}
                >
                  <Text style={[styles.tagText, { color: accent }]}>
                    {bill.categoryName}
                  </Text>
                </View>
                <View style={styles.tagNeutral}>
                  {bill.source === 'scan' ? (
                    <ScanLine size={12} color={colors.muted} strokeWidth={2.2} />
                  ) : (
                    <PencilLine
                      size={12}
                      color={colors.muted}
                      strokeWidth={2.2}
                    />
                  )}
                  <Text style={styles.tagNeutralText}>
                    {bill.source === 'scan'
                      ? 'Scanned receipt'
                      : 'Manual entry'}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.dashedDivider} />

            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Date</Text>
              <Text style={styles.metaValue}>{formatDateHuman(bill.date)}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Category</Text>
              <Text style={styles.metaValue}>{bill.categoryName}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Currency</Text>
              <Text style={styles.metaValue}>{bill.currency}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Bill no.</Text>
              <Text style={[styles.metaValue, styles.mono]}>
                #{String(bill.id).padStart(4, '0')}
              </Text>
            </View>

            <View style={styles.dashedDivider} />

            <Text style={styles.sectionLabel}>ITEMS</Text>
            {items.length === 0 ? (
              <Text style={styles.noItemsText}>
                No line items were recorded for this bill.
              </Text>
            ) : (
              <>
                <View style={styles.tableHeaderRow}>
                  <Text style={[styles.tableHeaderCell, styles.colName]}>ITEM</Text>
                  <Text style={[styles.tableHeaderCell, styles.colQty]}>QTY</Text>
                  <Text style={[styles.tableHeaderCell, styles.colAmount]}>
                    AMOUNT
                  </Text>
                </View>
                {items.map((item, index) => (
                  <View
                    key={item.id}
                    style={[
                      styles.itemRow,
                      index < items.length - 1 && styles.itemRowBorder,
                    ]}
                  >
                    <Text style={[styles.itemName, styles.colName]}>
                      {item.name}
                    </Text>
                    <Text
                      style={[
                        styles.itemQty,
                        styles.colQty,
                        styles.mono,
                        tabularNumbers,
                      ]}
                    >
                      {formatQuantity(item.quantity)}
                    </Text>
                    <Text
                      style={[
                        styles.itemAmount,
                        styles.colAmount,
                        styles.mono,
                        tabularNumbers,
                      ]}
                    >
                      {formatAmount(item.totalCents)}
                    </Text>
                  </View>
                ))}
              </>
            )}

            <View style={styles.dashedDivider} />

            {items.length > 0 && (
              <>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Items total</Text>
                  <Text style={[styles.summaryValue, styles.mono, tabularNumbers]}>
                    {formatAmount(itemsTotalCents)}
                  </Text>
                </View>
                {differenceCents !== 0 && (
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>
                      {differenceCents > 0
                        ? 'Tax / tip / other'
                        : 'Discounts / adjustments'}
                    </Text>
                    <Text
                      style={[styles.summaryValue, styles.mono, tabularNumbers]}
                    >
                      {differenceCents > 0 ? '+' : '-'}
                      {formatAmount(Math.abs(differenceCents))}
                    </Text>
                  </View>
                )}
              </>
            )}

            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>TOTAL</Text>
              <Text style={[styles.totalValue, tabularNumbers]}>
                {formatCents(bill.totalCents, bill.currency)}
              </Text>
            </View>
            <Text style={styles.totalCurrencyNote}>
              Amount in {bill.currency}
            </Text>

            {bill.receiptImageUri && (
              <>
                <View style={styles.dashedDivider} />
                <Text style={styles.sectionLabel}>RECEIPT PHOTO</Text>
                <Image
                  source={{ uri: bill.receiptImageUri }}
                  style={styles.receiptImage}
                  resizeMode="cover"
                />
              </>
            )}

            <View style={styles.dashedDivider} />
            <Text style={styles.footerText}>— END OF BILL —</Text>
          </View>

          <Pressable
            style={({ pressed }) => [styles.deleteButton, pressed && styles.pressed]}
            onPress={handleDelete}
            accessibilityLabel="Delete bill"
          >
            <Trash2 size={16} color={colors.danger} strokeWidth={2.2} />
            <Text style={styles.deleteButtonText}>Delete bill</Text>
          </Pressable>

          <Text style={styles.hintText}>
            This bill is read-only. Tap Edit at the top to change its details.
          </Text>
        </ScrollView>
      </View>
    </>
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
    paddingBottom: spacing.xl * 2,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
    padding: spacing.xl,
  },
  notFoundTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  notFoundBody: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 4,
  },
  backButtonText: {
    color: colors.onPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  headerBackButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  billCard: {
    backgroundColor: colors.bgElevated,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderHighlight,
    paddingHorizontal: spacing.lg + 4,
    paddingVertical: spacing.xl,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  billHeader: {
    alignItems: 'center',
  },
  categoryBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm + 2,
  },
  merchant: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  date: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 4,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.xs + 2,
    marginTop: spacing.sm + 2,
  },
  tag: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
  },
  tagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  tagNeutral: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
    backgroundColor: colors.interactive,
  },
  tagNeutralText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.muted,
  },
  dashedDivider: {
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.14)',
    marginVertical: spacing.md + 2,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  metaLabel: {
    fontSize: 13,
    color: colors.muted,
  },
  metaValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  mono: {
    fontFamily: MONO_FONT,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: colors.muted,
    marginBottom: spacing.sm,
  },
  noItemsText: {
    fontSize: 13,
    color: colors.muted,
    lineHeight: 19,
    fontStyle: 'italic',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    marginBottom: spacing.xs,
  },
  tableHeaderCell: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: colors.faint,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: spacing.sm + 1,
  },
  itemRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  colName: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  colQty: {
    width: 54,
    textAlign: 'right',
  },
  colAmount: {
    width: 88,
    textAlign: 'right',
  },
  itemName: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.text,
    lineHeight: 19,
  },
  itemQty: {
    fontSize: 13,
    color: colors.muted,
  },
  itemAmount: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  summaryLabel: {
    fontSize: 13,
    color: colors.muted,
  },
  summaryValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: spacing.sm + 2,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderHighlight,
  },
  totalLabel: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 1,
    color: colors.text,
  },
  totalValue: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
  },
  totalCurrencyNote: {
    fontSize: 11,
    color: colors.faint,
    textAlign: 'right',
    marginTop: 2,
  },
  receiptImage: {
    width: '100%',
    height: 210,
    borderRadius: radius.md,
    backgroundColor: colors.interactive,
  },
  footerText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: colors.faint,
    textAlign: 'center',
  },
  editHeaderButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.borderHighlight,
    marginRight: 4,
  },
  editHeaderText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#C4B5FD',
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.3)',
    paddingVertical: spacing.md + 2,
  },
  deleteButtonText: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '700',
  },
  hintText: {
    marginTop: spacing.md,
    fontSize: 12,
    color: colors.faint,
    textAlign: 'center',
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.78,
  },
});
