import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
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

import {
  deleteExpenseById,
  expenseDetailQuery,
  expenseItemsLiveQuery,
} from '@/db/queries';
import { deleteReceiptImage } from '@/services/imageService';
import { colors, radius, spacing } from '@/theme';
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
            <Text style={styles.backButtonText}>Back to expenses</Text>
          </Pressable>
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Bill',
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
              <Text style={styles.editHeaderIcon}>✎</Text>
              <Text style={styles.editHeaderText}>Edit</Text>
            </Pressable>
          ),
        }}
      />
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
                { backgroundColor: `${bill.categoryColor}22` },
              ]}
            >
              <Text style={styles.categoryEmoji}>{bill.categoryIcon}</Text>
            </View>
            <Text style={styles.merchant}>{bill.merchant}</Text>
            <Text style={styles.date}>{formatDateHuman(bill.date)}</Text>
            <View style={styles.badgeRow}>
              <View
                style={[styles.tag, { borderColor: bill.categoryColor }]}
              >
                <Text style={[styles.tagText, { color: bill.categoryColor }]}>
                  {bill.categoryName}
                </Text>
              </View>
              <View style={styles.tagNeutral}>
                <Text style={styles.tagNeutralText}>
                  {bill.source === 'scan'
                    ? '📷 Scanned receipt'
                    : '✍ Manual entry'}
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
                  <Text style={[styles.itemQty, styles.colQty, styles.mono]}>
                    {formatQuantity(item.quantity)}
                  </Text>
                  <Text
                    style={[styles.itemAmount, styles.colAmount, styles.mono]}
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
                <Text style={[styles.summaryValue, styles.mono]}>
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
                  <Text style={[styles.summaryValue, styles.mono]}>
                    {differenceCents > 0 ? '+' : '-'}
                    {formatAmount(Math.abs(differenceCents))}
                  </Text>
                </View>
              )}
            </>
          )}

          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>TOTAL</Text>
            <Text style={styles.totalValue}>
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
          <Text style={styles.deleteButtonText}>🗑️ Delete bill</Text>
        </Pressable>

        <Text style={styles.hintText}>
          This bill is read-only. Tap ✎ Edit at the top to change its details.
        </Text>
      </ScrollView>
    </>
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
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
    padding: spacing.xl,
  },
  notFoundTitle: {
    fontSize: 18,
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
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 4,
  },
  backButtonText: {
    color: colors.onPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  billCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg + 2,
    paddingVertical: spacing.xl,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  billHeader: {
    alignItems: 'center',
  },
  categoryBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  categoryEmoji: {
    fontSize: 22,
  },
  merchant: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
    textAlign: 'center',
    letterSpacing: 0.2,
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
    marginTop: spacing.sm,
  },
  tag: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 3,
    backgroundColor: '#FFFFFF',
  },
  tagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  tagNeutral: {
    borderRadius: 999,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 3,
    backgroundColor: '#F1F5F9',
  },
  tagNeutralText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.muted,
  },
  dashedDivider: {
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    marginVertical: spacing.md + 2,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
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
    fontWeight: '800',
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
    fontWeight: '800',
    letterSpacing: 0.8,
    color: colors.faint,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: spacing.sm,
  },
  itemRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#EEF0F3',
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
    paddingVertical: 3,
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
    marginTop: spacing.sm,
  },
  totalLabel: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1,
    color: colors.text,
  },
  totalValue: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
    fontFamily: MONO_FONT,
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
    borderRadius: radius.sm,
    backgroundColor: '#EEF0F3',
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
    gap: 4,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.primarySoft,
  },
  editHeaderIcon: {
    fontSize: 14,
    color: colors.primary,
    fontWeight: '700',
  },
  editHeaderText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  deleteButton: {
    marginTop: spacing.lg,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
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
    opacity: 0.75,
  },
});
