import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  CalendarDays,
  CircleCheck,
  Paperclip,
  Plus,
  TriangleAlert,
  X,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';

import { AppBackground } from '@/components/AppBackground';
import { CategoryIcon } from '@/components/CategoryIcon';
import { GradientButton } from '@/components/GradientButton';

import {
  categoriesQuery,
  createExpense,
  currencySettingQuery,
  getExpenseById,
  getExpenseItems,
  getLatestProductPurchase,
  merchantSuggestionsQuery,
  productPriceHistoryQuery,
  productSuggestionsQuery,
  updateExpense,
} from '@/db/queries';
import { deleteReceiptImage } from '@/services/imageService';
import {
  colors,
  getCategoryColor,
  gradients,
  radius,
  spacing,
  tabularNumbers,
} from '@/theme';
import type { ExpenseInput, ExpenseItemInput, ExpenseSource } from '@/types/expense';
import { isValidISODate, todayISO } from '@/utils/dates';
import {
  CURRENCY_CODES,
  centsToInput,
  formatCents,
  isSupportedCurrency,
  parseAmountToCents,
} from '@/utils/money';
import {
  comparePrice,
  findCheapestPerStore,
  normalizeProductName,
} from '@/utils/products';

type RouteParams = {
  id?: string;
  merchant?: string;
  date?: string;
  total?: string;
  currency?: string;
  category?: string;
  categoryId?: string;
  source?: string;
  receiptImageUri?: string;
  /** JSON array of extracted line items: [{ name, quantity?, total }] */
  items?: string;
};

type ItemDraft = {
  key: string;
  name: string;
  quantityText: string;
  amountText: string;
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function ConfirmExpenseScreen() {
  const router = useRouter();
  const rawParams = useLocalSearchParams<RouteParams>();
  const params = {
    id: firstParam(rawParams.id),
    merchant: firstParam(rawParams.merchant),
    date: firstParam(rawParams.date),
    total: firstParam(rawParams.total),
    currency: firstParam(rawParams.currency),
    category: firstParam(rawParams.category),
    categoryId: firstParam(rawParams.categoryId),
    source: firstParam(rawParams.source),
    receiptImageUri: firstParam(rawParams.receiptImageUri),
    items: firstParam(rawParams.items),
  };

  const parsedId = params.id ? Number(params.id) : NaN;
  const expenseId =
    Number.isInteger(parsedId) && parsedId > 0 ? parsedId : null;
  const isEditing = expenseId !== null;
  const isScan = params.source === 'scan';

  const { data: categoryRows } = useLiveQuery(categoriesQuery(), []);
  const categories = categoryRows ?? [];
  const { data: currencyRows } = useLiveQuery(currencySettingQuery(), []);
  const defaultCurrency = currencyRows?.[0]?.value;

  const [merchant, setMerchant] = useState('');
  const [amountText, setAmountText] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [date, setDate] = useState(todayISO());
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [receiptImageUri, setReceiptImageUri] = useState<string | null>(null);
  const [items, setItems] = useState<ItemDraft[]>([]);

  const [initialized, setInitialized] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showMerchantSuggestions, setShowMerchantSuggestions] = useState(false);
  const savedRef = useRef(false);
  const createdReceiptUriRef = useRef<string | null>(null);

  // If a scanned receipt photo was attached to this unsaved form and the user
  // backs out without saving, clean up the copied image file.
  useEffect(() => {
    return () => {
      const uri = createdReceiptUriRef.current;
      if (!savedRef.current && uri) {
        deleteReceiptImage(uri).catch(() => {});
      }
    };
  }, []);

  const { data: merchantSuggestionRows } = useLiveQuery(
    merchantSuggestionsQuery(merchant),
    [merchant],
  );
  const merchantSuggestions = useMemo(
    () =>
      (merchantSuggestionRows ?? []).filter(
        (row) => normalizeProductName(row.name) !== normalizeProductName(merchant),
      ),
    [merchantSuggestionRows, merchant],
  );
  const merchantPrefix = merchant.trim();
  const showMerchantDropdown =
    showMerchantSuggestions && merchantPrefix.length > 0;
  const showNewMerchantHint =
    showMerchantDropdown &&
    merchantPrefix.length >= 2 &&
    merchantSuggestions.length === 0;

  const itemKeyRef = useRef(0);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const itemsListYRef = useRef(0);
  const itemCardOffsetsRef = useRef<Record<string, number>>({});
  const pendingScrollKeyRef = useRef<string | null>(null);

  const scrollToPendingItem = () => {
    const key = pendingScrollKeyRef.current;
    if (!key) return;
    const cardOffset = itemCardOffsetsRef.current[key] ?? 0;
    const targetY = Math.max(itemsListYRef.current + cardOffset - 16, 0);
    scrollRef.current?.scrollTo({ y: targetY, animated: true });
  };

  const scrollToItemCard = (key: string) => {
    pendingScrollKeyRef.current = key;
    // Retry as the keyboard animates/resizes the viewport.
    setTimeout(scrollToPendingItem, 150);
    setTimeout(scrollToPendingItem, 450);
    setTimeout(scrollToPendingItem, 800);
  };

  // Re-scroll once the keyboard has finished resizing the viewport so the
  // focused item card (and its suggestion dropdown) stays visible.
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(scrollToPendingItem, 80);
    });
    return () => subscription.remove();
  }, []);

  const createItemDraft = (
    overrides: Partial<Omit<ItemDraft, 'key'>> = {},
  ): ItemDraft => ({
    key: `item-${Date.now()}-${itemKeyRef.current++}`,
    name: '',
    quantityText: '1',
    amountText: '',
    ...overrides,
  });

  const parseItemsParam = (raw: string | undefined): ItemDraft[] => {
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const drafts: ItemDraft[] = [];
      for (const entry of parsed) {
        if (!entry || typeof entry !== 'object') continue;
        const record = entry as Record<string, unknown>;
        const name = typeof record.name === 'string' ? record.name.trim() : '';
        if (!name) continue;
        const rawTotal = record.total;
        const totalCents =
          typeof rawTotal === 'number'
            ? Math.round(rawTotal * 100)
            : typeof rawTotal === 'string'
              ? parseAmountToCents(rawTotal)
              : null;
        if (totalCents === null || totalCents < 0) continue;
        const rawQty = record.quantity;
        const qty =
          typeof rawQty === 'number'
            ? rawQty
            : Number(String(rawQty ?? '1').replace(',', '.'));
        drafts.push(
          createItemDraft({
            name,
            quantityText: Number.isFinite(qty) && qty > 0 ? String(qty) : '1',
            amountText: centsToInput(totalCents),
          }),
        );
      }
      return drafts;
    } catch {
      return [];
    }
  };

  const updateItem = (key: string, patch: Partial<Omit<ItemDraft, 'key'>>) => {
    setItems((prev) =>
      prev.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  };

  const removeItem = (key: string) => {
    setItems((prev) => prev.filter((item) => item.key !== key));
  };

  // Edit mode: load the existing row and its line items once.
  useEffect(() => {
    if (!isEditing || expenseId === null) return;
    let cancelled = false;
    (async () => {
      try {
        const [existing, existingItems] = await Promise.all([
          getExpenseById(expenseId),
          getExpenseItems(expenseId),
        ]);
        if (cancelled) return;
        if (!existing) {
          setNotFound(true);
          setInitialized(true);
          return;
        }
        setMerchant(existing.merchant);
        setAmountText(centsToInput(existing.totalCents));
        setCurrency(existing.currency);
        setDate(existing.date);
        setCategoryId(existing.categoryId);
        setReceiptImageUri(existing.receiptImageUri);
        setItems(
          existingItems.map((item) =>
            createItemDraft({
              name: item.name,
              quantityText: String(item.quantity),
              amountText: centsToInput(item.totalCents),
            }),
          ),
        );
        setInitialized(true);
      } catch (e) {
        if (cancelled) return;
        setLoadError(e instanceof Error ? e.message : String(e));
        setInitialized(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isEditing, expenseId]);

  // Add mode: seed the form from route params (used by manual entry now and
  // by the OCR/LLM scan pipeline in Phase 3-4) or sensible defaults.
  useEffect(() => {
    if (isEditing || initialized) return;
    if (categories.length === 0 || !defaultCurrency) return;

    let resolvedCategoryId = categories[0].id;
    if (params.categoryId) {
      const wanted = Number(params.categoryId);
      if (categories.some((c) => c.id === wanted)) {
        resolvedCategoryId = wanted;
      }
    } else if (params.category) {
      const wantedName = params.category.trim().toLowerCase();
      const match = categories.find(
        (c) => c.name.toLowerCase() === wantedName,
      );
      if (match) resolvedCategoryId = match.id;
    }

    setMerchant(params.merchant ?? '');
    setAmountText(params.total ?? '');
    const paramCurrency = params.currency?.trim().toUpperCase();
    setCurrency(
      paramCurrency && isSupportedCurrency(paramCurrency)
        ? paramCurrency
        : defaultCurrency,
    );
    setDate(
      params.date && isValidISODate(params.date) ? params.date : todayISO(),
    );
    setCategoryId(resolvedCategoryId);
    setReceiptImageUri(params.receiptImageUri ?? null);
    if (isScan && params.receiptImageUri) {
      createdReceiptUriRef.current = params.receiptImageUri;
    }
    setItems(parseItemsParam(params.items));
    setInitialized(true);
  }, [
    isEditing,
    initialized,
    categories,
    defaultCurrency,
    params.category,
    params.categoryId,
    params.currency,
    params.date,
    params.items,
    params.merchant,
    params.receiptImageUri,
    params.total,
    isScan,
  ]);

  const close = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/expenses');
    }
  };

  const handleSave = async () => {
    if (saving) return;
    const trimmedMerchant = merchant.trim();
    if (!trimmedMerchant) {
      setFormError('Enter a merchant name.');
      return;
    }
    const cents = parseAmountToCents(amountText);
    if (cents === null || cents <= 0) {
      setFormError('Enter a valid amount greater than zero, e.g. 12.50.');
      return;
    }
    if (cents > 999_999_999_99) {
      setFormError('That amount is too large.');
      return;
    }
    const trimmedDate = date.trim();
    if (!isValidISODate(trimmedDate)) {
      setFormError('Enter the date as YYYY-MM-DD, e.g. 2026-12-15.');
      return;
    }
    if (categoryId === null) {
      setFormError('Pick a category.');
      return;
    }
    if (!isSupportedCurrency(currency)) {
      setFormError('Pick a three-letter currency code.');
      return;
    }

    const parsedItems: ExpenseItemInput[] = [];
    for (let index = 0; index < items.length; index++) {
      const draft = items[index];
      const hasContent = draft.name.trim() !== '' || draft.amountText.trim() !== '';
      if (!hasContent) continue;
      const itemName = draft.name.trim();
      if (!itemName) {
        setFormError(`Item ${index + 1}: enter a name.`);
        return;
      }
      const itemCents = parseAmountToCents(draft.amountText);
      if (itemCents === null || itemCents < 0) {
        setFormError(`Item ${index + 1}: enter a valid amount, e.g. 3.50.`);
        return;
      }
      const qtyRaw = draft.quantityText.trim().replace(',', '.');
      const quantity = qtyRaw === '' ? 1 : Number(qtyRaw);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 9999) {
        setFormError(`Item ${index + 1}: enter a valid quantity.`);
        return;
      }
      parsedItems.push({ name: itemName, quantity, totalCents: itemCents });
    }

    setFormError(null);
    setSaving(true);
    try {
      const source: ExpenseSource = isScan ? 'scan' : 'manual';
      const input: ExpenseInput = {
        merchant: trimmedMerchant,
        date: trimmedDate,
        totalCents: cents,
        currency,
        categoryId,
        receiptImageUri,
        items: parsedItems,
        ...(isEditing ? {} : { source }),
      };
      if (isEditing && expenseId !== null) {
        await updateExpense(expenseId, input);
      } else {
        await createExpense(input);
      }
      savedRef.current = true;
      close();
    } catch (e) {
      setFormError(
        `Could not save expense: ${e instanceof Error ? e.message : String(e)}`,
      );
      setSaving(false);
    }
  };

  if (!initialized) {
    return (
      <>
        <Stack.Screen
          options={{
            title: isEditing
              ? 'Edit expense'
              : isScan
                ? 'Confirm receipt'
                : 'Add expense manually',
          }}
        />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </>
    );
  }

  if (notFound || loadError) {
    return (
      <>
        <Stack.Screen options={{ title: 'Expense' }} />
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>
            {notFound ? 'Expense not found' : 'Could not load expense'}
          </Text>
          <Text style={styles.errorBody}>
            {loadError ?? 'It may have been deleted already.'}
          </Text>
          <GradientButton
            label="Go back"
            onPress={close}
            style={styles.fullWidth}
          />
        </View>
      </>
    );
  }

  const parsedCents = parseAmountToCents(amountText);
  const previewAmount =
    parsedCents !== null && parsedCents > 0
      ? formatCents(parsedCents, currency)
      : null;
  const currencyOptions = CURRENCY_CODES.includes(currency)
    ? CURRENCY_CODES
    : [currency, ...CURRENCY_CODES];

  const itemRowsComplete =
    items.length > 0 &&
    items.every(
      (draft) =>
        draft.name.trim() !== '' &&
        parseAmountToCents(draft.amountText) !== null,
    );
  const itemsTotalCents = items.reduce((sum, draft) => {
    const itemCents = parseAmountToCents(draft.amountText);
    return sum + (itemCents !== null && itemCents > 0 ? itemCents : 0);
  }, 0);
  const itemsDifferenceCents =
    itemRowsComplete && parsedCents !== null && parsedCents > 0
      ? parsedCents - itemsTotalCents
      : 0;

  return (
    <>
      <Stack.Screen
        options={{
          title: isEditing
            ? 'Edit expense'
            : isScan
              ? 'Confirm receipt'
              : 'Add expense manually',
        }}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
        keyboardVerticalOffset={90}
      >
        <AppBackground />
        <ScrollView
          ref={scrollRef}
          style={styles.screen}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {previewAmount && (
            <LinearGradient
              colors={[...gradients.hero]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.amountPreview}
            >
              <Text style={styles.amountPreviewLabel}>Amount</Text>
              <Text style={[styles.amountPreviewValue, tabularNumbers]}>
                {previewAmount}
              </Text>
            </LinearGradient>
          )}

          <Text style={styles.label}>Merchant</Text>
          <TextInput
            style={styles.input}
            value={merchant}
            onChangeText={(text) => {
              setMerchant(text);
              setShowMerchantSuggestions(true);
            }}
            onFocus={() => {
              setShowMerchantSuggestions(true);
              setTimeout(() => {
                scrollRef.current?.scrollTo({ y: 0, animated: true });
              }, 180);
            }}
            onBlur={() => setTimeout(() => setShowMerchantSuggestions(false), 160)}
            placeholder="e.g. Corner Market"
            placeholderTextColor={colors.faint}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="next"
            accessibilityLabel="Merchant name"
          />
          {showMerchantDropdown &&
            (merchantSuggestions.length > 0 || showNewMerchantHint) && (
              <View style={styles.merchantSuggestionList}>
                {merchantSuggestions.map((row) => (
                  <Pressable
                    key={row.name}
                    style={({ pressed }) => [
                      styles.suggestionRow,
                      pressed && styles.suggestionRowPressed,
                    ]}
                    onPress={() => {
                      setMerchant(row.name);
                      setShowMerchantSuggestions(false);
                    }}
                    accessibilityLabel={`Use merchant ${row.name}`}
                  >
                    <Text style={styles.suggestionText} numberOfLines={1}>
                      {row.name}
                    </Text>
                    <Text style={styles.suggestionHint}>Use</Text>
                  </Pressable>
                ))}
                {showNewMerchantHint && (
                  <View style={styles.suggestionEmpty}>
                    <Text style={styles.suggestionEmptyText}>
                      New merchant — it will be saved with this bill.
                    </Text>
                  </View>
                )}
              </View>
            )}

          <Text style={styles.label}>Amount</Text>
          <View style={styles.amountRow}>
            <Text style={styles.currencyPrefix}>{currency}</Text>
            <TextInput
              style={[styles.input, styles.amountInput]}
              value={amountText}
              onChangeText={setAmountText}
              placeholder="0.00"
              placeholderTextColor={colors.faint}
              keyboardType="decimal-pad"
              returnKeyType="done"
            />
          </View>

          <Text style={styles.label}>Date</Text>
          <View style={styles.dateRow}>
            <TextInput
              style={[styles.input, styles.dateInput]}
              value={date}
              onChangeText={setDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.faint}
              autoCorrect={false}
              maxLength={10}
              returnKeyType="done"
            />
            <Pressable
              style={({ pressed }) => [styles.todayButton, pressed && styles.pressed]}
              onPress={() => setDate(todayISO())}
            >
              <CalendarDays size={15} color="#C4B5FD" strokeWidth={2.2} />
              <Text style={styles.todayButtonText}>Today</Text>
            </Pressable>
          </View>

          <Text style={styles.label}>Currency</Text>
          <View style={styles.chipWrap}>
            {currencyOptions.map((code) => {
              const selected = code === currency;
              return (
                <Pressable
                  key={code}
                  onPress={() => setCurrency(code)}
                  style={({ pressed }) => [
                    styles.chip,
                    selected && styles.chipSelected,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                    {code}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>Category</Text>
          <View style={styles.chipWrap}>
            {categories.map((category) => {
              const selected = category.id === categoryId;
              const accent = getCategoryColor(category.name);
              return (
                <Pressable
                  key={category.id}
                  onPress={() => setCategoryId(category.id)}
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

          <Text style={styles.label}>Items on this bill</Text>
          <Text style={styles.itemsHint}>
            {items.length > 0
              ? `${items.length} ${items.length === 1 ? 'item' : 'items'} recorded · use the remove button to delete`
              : 'Optional — add each product bought to keep a detailed breakdown behind this bill.'}
          </Text>

          <View
            onLayout={(event) => {
              itemsListYRef.current = event.nativeEvent.layout.y;
            }}
          >
            {items.map((item, index) => (
              <View
                key={item.key}
                onLayout={(event) => {
                  itemCardOffsetsRef.current[item.key] =
                    event.nativeEvent.layout.y;
                }}
              >
                <ItemEditorCard
                  draft={item}
                  index={index}
                  currency={currency}
                  merchant={merchant}
                  onChange={(patch) => updateItem(item.key, patch)}
                  onRemove={() => removeItem(item.key)}
                  onNameFocus={() => scrollToItemCard(item.key)}
                />
              </View>
            ))}
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.addItemButton,
              pressed && styles.pressed,
            ]}
            onPress={() => setItems((prev) => [...prev, createItemDraft()])}
          >
            <Plus size={16} color="#C4B5FD" strokeWidth={2.4} />
            <Text style={styles.addItemButtonText}>Add item</Text>
          </Pressable>

          {items.length > 0 && itemRowsComplete && (
            <View style={styles.itemsSummary}>
              <View style={styles.itemsSummaryRow}>
                <Text style={styles.itemsSummaryLabel}>Items total</Text>
                <Text style={styles.itemsSummaryValue}>
                  {formatCents(itemsTotalCents, currency)}
                </Text>
              </View>
              {itemsDifferenceCents !== 0 && (
                <Text
                  style={[
                    styles.itemsSummaryNote,
                    itemsDifferenceCents < 0 && styles.itemsSummaryNoteOver,
                  ]}
                >
                  {itemsDifferenceCents > 0
                    ? `Bill amount is ${formatCents(itemsDifferenceCents, currency)} higher than items (tax, tip or discount).`
                    : `Items total is ${formatCents(Math.abs(itemsDifferenceCents), currency)} higher than the bill amount.`}
                </Text>
              )}
            </View>
          )}

          {receiptImageUri && (
            <View style={styles.receiptPreviewWrap}>
              <View style={styles.receiptPreviewHeader}>
                <Paperclip size={14} color={colors.muted} strokeWidth={2.2} />
                <Text style={styles.receiptPreviewLabel}>Receipt photo</Text>
              </View>
              <Image
                source={{ uri: receiptImageUri }}
                style={styles.receiptPreview}
                resizeMode="cover"
              />
            </View>
          )}

          {formError && <Text style={styles.formError}>{formError}</Text>}

          <GradientButton
            label={saving ? 'Saving…' : isEditing ? 'Save changes' : 'Save expense'}
            onPress={handleSave}
            disabled={saving}
            style={styles.saveButton}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </>
  );
}

type ItemEditorCardProps = {
  draft: ItemDraft;
  index: number;
  currency: string;
  merchant: string;
  onChange: (patch: Partial<Omit<ItemDraft, 'key'>>) => void;
  onRemove: () => void;
  onNameFocus: () => void;
};

function ItemEditorCard({
  draft,
  index,
  currency,
  merchant,
  onChange,
  onRemove,
  onNameFocus,
}: ItemEditorCardProps) {
  const [showSuggestions, setShowSuggestions] = useState(false);
  const namePrefix = draft.name.trim();
  const normalizedName = normalizeProductName(draft.name);

  const { data: suggestionRows } = useLiveQuery(
    productSuggestionsQuery(namePrefix),
    [namePrefix],
  );
  const suggestions = useMemo(
    () =>
      (suggestionRows ?? []).filter(
        (row) => normalizeProductName(row.name) !== normalizedName,
      ),
    [suggestionRows, normalizedName],
  );

  const { data: historyRows } = useLiveQuery(
    productPriceHistoryQuery(normalizedName, currency),
    [normalizedName, currency],
  );
  const stores = useMemo(
    () => findCheapestPerStore(historyRows ?? []),
    [historyRows],
  );

  const parsedCents = parseAmountToCents(draft.amountText);
  const qtyRaw = draft.quantityText.trim().replace(',', '.');
  const parsedQty = qtyRaw === '' ? 1 : Number(qtyRaw);
  const comparison = useMemo(
    () =>
      comparePrice(
        stores,
        parsedCents !== null && Number.isFinite(parsedQty) && parsedQty > 0
          ? { merchant, quantity: parsedQty, totalCents: parsedCents }
          : null,
      ),
    [stores, parsedCents, parsedQty, merchant],
  );
  const cheapest = comparison.cheapest;

  const showDropdown = showSuggestions && namePrefix.length > 0;
  const showNewHint =
    showDropdown && namePrefix.length >= 2 && suggestions.length === 0;

  const handleSelectSuggestion = async (name: string) => {
    onChange({ name });
    setShowSuggestions(false);
    if (draft.amountText.trim() !== '') return;
    try {
      const latest = await getLatestProductPurchase(
        normalizeProductName(name),
        currency,
      );
      if (latest) {
        onChange({
          amountText: centsToInput(latest.totalCents),
          ...(Number.isFinite(latest.quantity) && latest.quantity > 0
            ? { quantityText: String(latest.quantity) }
            : {}),
        });
      }
    } catch {
      // Prefill is best-effort; the user can always type the price manually.
    }
  };

  const unitPriceLabel = (unitCents: number) =>
    formatCents(Math.round(unitCents), currency);

  return (
    <View style={styles.itemCard}>
      <View style={styles.itemTopRow}>
        <TextInput
          style={[styles.input, styles.itemNameInput]}
          value={draft.name}
          onChangeText={(text) => {
            onChange({ name: text });
            setShowSuggestions(true);
          }}
          onFocus={() => {
            setShowSuggestions(true);
            onNameFocus();
          }}
          onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
          placeholder={`Item ${index + 1} — type to search products`}
          placeholderTextColor={colors.faint}
          autoCapitalize="sentences"
          autoCorrect={false}
          accessibilityLabel={`Item ${index + 1} name`}
        />
        <Pressable
          style={({ pressed }) => [
            styles.itemRemoveButton,
            pressed && styles.pressed,
          ]}
          onPress={onRemove}
          hitSlop={6}
          accessibilityLabel={`Remove item ${index + 1}`}
        >
          <X size={15} color={colors.danger} strokeWidth={2.4} />
        </Pressable>
      </View>

      {showDropdown && (suggestions.length > 0 || showNewHint) && (
        <View style={styles.suggestionList}>
          {suggestions.map((row) => (
            <Pressable
              key={row.name}
              style={({ pressed }) => [
                styles.suggestionRow,
                pressed && styles.suggestionRowPressed,
              ]}
              onPress={() => handleSelectSuggestion(row.name)}
              accessibilityLabel={`Use product ${row.name}`}
            >
              <Text style={styles.suggestionText} numberOfLines={1}>
                {row.name}
              </Text>
              <Text style={styles.suggestionHint}>Use</Text>
            </Pressable>
          ))}
          {showNewHint && (
            <View style={styles.suggestionEmpty}>
              <Text style={styles.suggestionEmptyText}>
                New product — it will be saved with this price for next time.
              </Text>
            </View>
          )}
        </View>
      )}

      <View style={styles.itemBottomRow}>
        <View style={styles.itemQtyWrap}>
          <Text style={styles.itemMiniLabel}>Qty</Text>
          <TextInput
            style={[styles.input, styles.itemQtyInput]}
            value={draft.quantityText}
            onChangeText={(text) => onChange({ quantityText: text })}
            keyboardType="decimal-pad"
            placeholder="1"
            placeholderTextColor={colors.faint}
          />
        </View>
        <View style={styles.itemAmountWrap}>
          <Text style={styles.itemMiniLabel}>Line total ({currency})</Text>
          <TextInput
            style={[styles.input, styles.itemAmountInput]}
            value={draft.amountText}
            onChangeText={(text) => onChange({ amountText: text })}
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor={colors.faint}
          />
        </View>
      </View>

      {cheapest && (
        <View style={styles.priceBox}>
          <Text style={styles.priceBestLine}>
            {stores.length > 1 ? 'Cheapest' : 'Last paid'}: {cheapest.merchant}{' '}
            · {unitPriceLabel(cheapest.unitCents)}/unit
          </Text>
          {stores.length > 1 && (
            <Text style={styles.priceHistoryLine} numberOfLines={2}>
              {stores
                .slice(0, 4)
                .map((store) => `${store.merchant} ${unitPriceLabel(store.unitCents)}`)
                .join(' · ')}
            </Text>
          )}
          {comparison.isMoreExpensive ? (
            <View style={styles.priceLineRow}>
              <TriangleAlert
                size={13}
                color={colors.warning}
                strokeWidth={2.2}
                style={styles.priceLineIcon}
              />
              <Text style={styles.priceWarnLine}>
                {Math.round(comparison.percentMore)}% more expensive than{' '}
                {cheapest.merchant}
                {comparison.sameStoreAsCheapest
                  ? ' (your previous best price)'
                  : ` (${unitPriceLabel(cheapest.unitCents)}/unit)`}
              </Text>
            </View>
          ) : comparison.currentUnitCents !== null &&
            (stores.length > 1 ||
              comparison.currentStoreKey !== cheapest.merchantKey) ? (
            <View style={styles.priceLineRow}>
              <CircleCheck
                size={13}
                color={colors.success}
                strokeWidth={2.2}
                style={styles.priceLineIcon}
              />
              <Text style={styles.priceGoodLine}>Best known price</Text>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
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
  amountPreview: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderHighlight,
    padding: 20,
    marginBottom: spacing.lg,
    alignItems: 'center',
    overflow: 'hidden',
  },
  amountPreviewLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  amountPreviewValue: {
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.xs,
    letterSpacing: -0.8,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.xs,
    marginTop: spacing.md,
  },
  input: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    fontSize: 16,
    color: colors.text,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  currencyPrefix: {
    width: 52,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: colors.muted,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: spacing.sm + 6,
    marginRight: spacing.sm,
    overflow: 'hidden',
  },
  amountInput: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateInput: {
    flex: 1,
    marginRight: spacing.sm,
  },
  todayButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.borderHighlight,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 5,
  },
  todayButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#C4B5FD',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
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
    fontWeight: '700',
    color: colors.text,
  },
  chipTextSelected: {
    color: colors.onPrimary,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.card,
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
  itemsHint: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 17,
    marginBottom: spacing.sm,
  },
  itemCard: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemNameInput: {
    flex: 1,
    paddingVertical: spacing.sm,
    fontSize: 15,
  },
  suggestionList: {
    marginTop: spacing.xs,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
    overflow: 'hidden',
  },
  merchantSuggestionList: {
    marginTop: spacing.xs,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  suggestionRowPressed: {
    backgroundColor: colors.primarySoft,
  },
  suggestionText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    marginRight: spacing.sm,
  },
  suggestionHint: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  suggestionEmpty: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  suggestionEmptyText: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 17,
  },
  priceBox: {
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  priceBestLine: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  priceHistoryLine: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
    lineHeight: 15,
  },
  priceLineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
    marginTop: spacing.xs + 2,
  },
  priceLineIcon: {
    marginTop: 1,
  },
  priceWarnLine: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.warning,
    lineHeight: 17,
  },
  priceGoodLine: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.success,
    lineHeight: 17,
  },
  itemRemoveButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.sm,
  },
  itemBottomRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
  itemQtyWrap: {
    width: 92,
  },
  itemAmountWrap: {
    flex: 1,
  },
  itemMiniLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.muted,
    marginBottom: 4,
  },
  itemQtyInput: {
    paddingVertical: spacing.sm,
    fontSize: 14,
    textAlign: 'center',
  },
  itemAmountInput: {
    paddingVertical: spacing.sm,
    fontSize: 14,
  },
  addItemButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderHighlight,
    backgroundColor: colors.card,
    paddingVertical: spacing.sm + 4,
  },
  addItemButtonText: {
    color: '#C4B5FD',
    fontSize: 14,
    fontWeight: '700',
  },
  itemsSummary: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  itemsSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  itemsSummaryLabel: {
    fontSize: 13,
    color: colors.muted,
    fontWeight: '600',
  },
  itemsSummaryValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  itemsSummaryNote: {
    fontSize: 11,
    color: colors.muted,
    lineHeight: 16,
    marginTop: spacing.xs,
  },
  itemsSummaryNoteOver: {
    color: colors.warning,
  },
  receiptPreviewWrap: {
    marginTop: spacing.md,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.sm,
  },
  receiptPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: spacing.xs + 2,
    paddingHorizontal: spacing.xs,
  },
  receiptPreviewLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.muted,
  },
  receiptPreview: {
    width: '100%',
    height: 160,
    borderRadius: radius.md,
    backgroundColor: colors.interactive,
  },
  formError: {
    marginTop: spacing.md,
    fontSize: 13,
    color: colors.danger,
    fontWeight: '600',
  },
  saveButton: {
    marginTop: spacing.xl,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
  disabled: {
    opacity: 0.6,
  },
  pressed: {
    opacity: 0.75,
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  errorBody: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
  },
});
