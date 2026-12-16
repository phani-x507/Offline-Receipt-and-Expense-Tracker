# Offline Receipt & Expense Tracker — Technical Specification

Status: Phases 1–4 implemented. Phase 5 planned.
Last updated: 2026-12-16

---

## 1. Purpose

A private, offline-first Android & iOS expense tracker that turns paper receipts into
structured expense records **on the device**, stores them in SQLite, and shows spending
analytics. No accounts, no servers, no paid APIs, no cloud storage.

**"Offline" means offline after one-time setup.** The local LLM weights (~1 GB) are
downloaded once on first launch (or sideloaded manually). After that, scanning,
extraction, storage, analytics, export and duplicate detection all work with the radio
off.

### Goals

- Scan a receipt → OCR → row reconstruction → LLM extraction → user confirms → saved.
- **Manual entry is a mandatory, first-class path** that always works without camera
  permission, model, or network.
- All data (SQLite rows + receipt images) stays in app-private storage on the device.
- Zero per-use cost, zero cloud dependency after setup.

### Non-goals

- Cloud sync, multi-device accounts, bank integrations.
- Currency conversion / exchange rates (currency is a label; numbers are added as-is).
- Store-specific receipt templates.
- Desktop/web app.

---

## 2. Hard Requirements

### R1 — Manual entry is mandatory

Manual entry is not a fallback that can be removed. It must be reachable in one tap from
both the Dashboard and the Expenses tab and support full CRUD (create, edit, delete).

Acceptance criteria:
- Fresh install, airplane mode, camera permission denied, no model downloaded: adding,
  editing and deleting an expense works.
- Adding requires only: merchant (non-empty), amount (> 0, parsed into integer
  hundredths), valid calendar date `YYYY-MM-DD`, category, 3-letter currency label.
- The same `app/confirm.tsx` screen handles manual add, manual edit, and (later)
  scanned-receipt confirmation. Scan route params only pre-fill fields; they never
  bypass validation or auto-save.
- Deleting asks for confirmation. Amounts are stored as integers (never floats).
- Unit-tested parsing/date helpers; manual QA checklist run before each release.

### R2 — Scanning never blocks the app

Any OCR/LLM/scanner failure (missing model, no Play Services, bad photo, timeout,
malformed JSON) must surface a clear message and leave the user in control: retry,
edit pre-filled values, or enter manually. Nothing from a scan is saved without
confirmation.

### R3 — Data locality

- SQLite database and receipt images live in app-private storage.
- No analytics/tracking SDKs, no network calls except the explicit one-time model
  download.
- Receipt photos are copied into app storage and referenced by local URI; never keep
  temporary picker/camera URIs.

### R4 — Deterministic data checks

Before writing to SQLite: trim merchant, validate date, parse amount to integer
hundredths, verify category exists, normalize currency to `^[A-Z]{3}$`. All amounts are
integers in minor units (hundredths). For line items: name required, quantity > 0
(default 1, max 9999), line total >= 0; blank item rows are ignored. A mismatch
between items total and bill amount is allowed with a visible hint (tax/tip/discount).

### R5 — Itemized bills, product autocomplete & cross-store price comparison

Every expense may carry an ordered list of line items (`expense_items`) so users can
see the detailed breakdown behind each bill. Manual entry includes an item editor;
Phase 3–4 extraction fills the same `items` route param. Saving an expense persists
the bill and its items atomically; editing replaces items only when `items` is
provided; deleting removes items too.

Product catalog and price comparison (implemented, no separate product table needed):
- **Autocomplete:** while typing an item name (prefix match, case-insensitive,
  trimmed), up to 6 distinct product names already present in saved `expense_items`
  are shown as a dropdown. Selecting one fills the name and, when the amount is still
  empty, prefills the quantity and line total from the most recent purchase. Typing an
  unknown name shows “New product — it will be saved with this price for next time.”
  and saving the bill automatically makes it available for future autocomplete.
- **Merchant autocomplete:** the Merchant field uses the same prefix dropdown, learned
  from distinct `expenses.merchant` values (case-insensitive, trimmed, most recent
  first, up to 6). Selecting a suggestion fills the merchant name; an unknown name
  shows “New merchant — it will be saved with this bill.” `merchantSuggestionsQuery`
  backs this lookup, and focusing the merchant field scrolls the form to the top so
  the suggestions stay visible.
- **Exact-product matching:** comparisons use the exact normalized product name
  (`trim().toLowerCase()`), not fuzzy matching, so different products are never mixed.
- **Cross-store comparison:** for each item with a saved history in the current
  currency, purchases are grouped by normalized store/merchant and reduced to that
  store's lowest unit price (`totalCents / quantity`). The cheapest store and unit
  price are displayed with a compact per-store list (up to 4 stores). For the item
  currently being entered, its unit price is compared with the cheapest known price;
  if higher, an amber warning shows the percentage difference and the cheaper store
  and unit price (e.g. “⚠ 25% more expensive than Lidl (EUR 1.40/unit)”); if equal or
  lower, “✓ Best known price” is shown. When editing, the item's own saved price is
  part of history, so raising a price is also flagged against the previous best price.
- Unit prices use the same integer-hundredths currency label convention (currency
  filter applies to history so different currency labels are never compared).
- The keyboard handling uses `KeyboardAvoidingView` padding on both platforms and
  scrolls the focused item card to the top after the keyboard opens so the suggestion
  dropdown and price comparison remain visible above the keyboard.

---

## 3. Architecture

```text
Manual entry (always available) ─────────────────────────────┐
                                                             ▼
Camera (Document Scanner)                          app/confirm.tsx
   │  auto-crop + perspective + JPEG        (pre-filled, editable form)
   ▼                                                         │
Copy image into app storage                                 │
   │                                                         │
   ▼                                                         │
expo-mlkit-ocr  (on-device OCR)                             │
   │  blocks / lines / elements + pixel bounding boxes       │
   ▼                                                         │
Spatial Row Reconstructor                                    │
   │  groups by Y, orders by X, keeps columns                │
   ▼                                                         │
Qwen2.5-1.5B-Instruct (llama.rn, local GGUF)                 │
   │  constrained JSON → validated → heuristic fallback      │
   ▼                                                         │
SQLite (expo-sqlite + Drizzle ORM) ◄── live queries ─────────┘
   │
   ├── Dashboard (monthly total, category breakdown, charts in Phase 2)
   ├── Expenses (searchable history, edit/delete)
   └── Settings (currency, model status, CSV export in Phase 5)
```

Layers:
- `app/` — Expo Router screens, UI only.
- `src/db/` — Drizzle schema, migrations runner, seed, queries/CRUD.
- `src/services/` — OCR, row reconstruction, LLM, image storage (Phases 3–4).
- `src/utils/` — pure helpers (money, dates, CSV, duplicate checks) with unit tests.
- `src/types/` — shared TypeScript types.

---

## 4. Data Model (Phase 1, implemented)

SQLite via `expo-sqlite` (`openDatabaseSync`, `enableChangeListener: true`, WAL,
`PRAGMA foreign_keys = ON`) + `drizzle-orm/expo-sqlite`. Migrations generated by
`drizzle-kit` (`dialect: sqlite`, `driver: expo`) into `drizzle/`, imported through
`babel-plugin-inline-import`.

### `categories`
| column | type | notes |
|---|---|---|
| id | integer PK autoincrement | |
| name | text not null unique | seeded default list |
| color | text not null | hex color |
| icon | text not null | seed emoji (legacy; UI renders Lucide vector icons by category name instead) |
| created_at | integer not null | epoch ms default |

Seeded categories: Groceries, Dining, Transport, Shopping, Bills & Utilities, Health,
Entertainment, Other.

### `expenses`
| column | type | notes |
|---|---|---|
| id | integer PK autoincrement | |
| merchant | text not null | trimmed |
| date | text not null | local calendar date `YYYY-MM-DD`, timezone-free |
| total_cents | integer not null | amount × 100 |
| currency | text not null | 3-letter label, e.g. `USD` |
| category_id | integer not null FK → categories.id | `ON DELETE RESTRICT` |
| receipt_image_uri | text nullable | local file URI (Phase 3 populates) |
| source | text not null default `manual` | `manual` \| `scan` |
| created_at | integer not null | epoch ms |
| updated_at | integer not null | epoch ms |

### `expense_items` (migration 0001)
| column | type | notes |
|---|---|---|
| id | integer PK autoincrement | |
| expense_id | integer not null FK → expenses.id | `ON DELETE CASCADE` |
| name | text not null | product / line description |
| quantity | real not null default 1 | supports decimals (e.g. 0.5 kg) |
| total_cents | integer not null | line total × 100 |
| position | integer not null default 0 | order on the receipt |
| created_at | integer not null | epoch ms |

Index: `expense_items_expense_id_idx` on `expense_id`.

Line items are optional per bill. `createExpense` inserts the expense and its items in
one transaction; `updateExpense` updates the row and, when `items` is provided,
replaces all items atomically; `deleteExpenseById` deletes items then the expense in a
transaction (the FK also cascades). The form shows an "Items total" summary and warns
(non-blocking) when items total differs from the bill amount (tax/tip/discount).

### `settings`
| column | type | notes |
|---|---|---|
| key | text PK | e.g. `currency` |
| value | text not null | e.g. `USD` |

Startup order (in `app/_layout.tsx`): run migrations → seed defaults idempotently
(`onConflictDoNothing`) → render navigation. Any failure shows an error screen.

### Money & currency decision

- Currency is **just a label**. Amounts are stored as integer hundredths
  (`amount × 100`) and formatted with two decimals for every currency, including
  currencies with 0 or 3 real-world decimals (e.g. `JPY 1,500.00`). No floating point,
  no currency-exponent special cases, no FX conversion.
- Input parsing tolerates `1,234.56`, `1.234,56`, `12,50`, and currency symbols.
- Supported picker list: USD, EUR, GBP, INR, CAD, AUD, SGD, AED, JPY, CNY, CHF, NZD,
  ZAR, BRL, MXN. Any 3-letter uppercase code from scan prefill is also accepted.
- Dashboard totals filter to the default currency and show a notice when expenses in
  other currencies exist. Expenses list always shows each row's own currency label.

---

## 5. Pipeline Details

### 5.1 Capture & image storage (`app/scan.tsx`, `src/services/imageService.ts`, implemented)

Implemented flow in `app/scan.tsx`: the Dashboard's "Scan receipt" button opens the
scan screen, which immediately launches `DocumentScanner.scanDocument({ maxNumDocuments:
1, croppedImageQuality: 90, responseType: ImageFilePath })`. States: opening camera →
reading receipt (OCR) → success (router.replace to `/confirm` with `source=scan` and
prefill params) or cancelled / error / OCR-failed screens with "Scan again", "Try
again", "Enter manually instead", and for OCR failure "Use photo & enter manually"
(navigates to `/confirm` with the stored photo attached). The stored image is deleted
if the scan screen unmounts/retries before ownership passes to the form, if the form is
cancelled without saving (`createdReceiptUriRef` cleanup), or when the expense is
deleted. `src/services/imageService.ts` uses `expo-file-system/legacy` (`copyAsync`,
`makeDirectoryAsync`, `deleteAsync` with `idempotent: true`) because it handles both
Android `content://` scanner results and iOS `file://` URIs; files are stored in
`<documentDirectory>/receipts/receipt-<timestamp>-<suffix>.<ext>`. Confirm screen shows
a receipt photo preview (`Image`).

- Package: `react-native-document-scanner-plugin@2.0.4`.
  - iOS: VisionKit document camera (`NSCameraUsageDescription` added by its Expo
    config plugin; override via plugin prop `cameraPermission` if desired).
  - Android: Google Play Services ML Kit document scanner
    (`play-services-mlkit-document-scanner:16.0.0`). Requires Google Play Services on
    the device; the scanner UI model can be fetched by Play Services on first use. On
    devices without GMS, show a friendly error and fall back to manual entry (a
    gallery-import option may be added later).
- Scanner options: JPEG output, full mode, `maxNumDocuments: 1`, cropped image quality
  ~90.
- Immediately copy the returned temp image into
  `<documentDirectory>/receipts/<uuid>.jpg` via `expo-file-system`; store that URI in
  the form state and later in `expenses.receipt_image_uri`. Delete orphaned copies on
  cancel / failed save; delete the file when the expense is deleted (or when the image
  is replaced).

### 5.2 OCR (`src/services/ocrService.ts`, implemented)

- Package: **`expo-mlkit-ocr@0.2.7`** (Expo Modules API, New Architecture compatible).
  Replaces `@react-native-ml-kit/text-recognition` (see §8).
- API: `recognizeText(uri)` → `{ text, blocks: [{ text, boundingBox: {x,y,width,height},
  lines: [{ text, boundingBox, elements: [{ text, boundingBox }] }] }] }`.
- Android: Google ML Kit Text Recognition v2 (Latin, bundled/on-device).
- iOS: plugin default `iosEngine: "auto"` uses Apple Vision (`VNRecognizeTextRequest`)
  on-device and skips ML Kit pods (ML Kit pods lack arm64 simulator slices). Set plugin
  option `["expo-mlkit-ocr", { "iosEngine": "mlkit" }]` to force ML Kit on iOS devices;
  Apple Vision returns the same normalized bounding-box shape.
- Check `isSupported()` before use; show an error + manual entry option if unavailable.
- **Preprocessing (`prepareImageForOcr` in `imageService.ts`, implemented):** before OCR,
  the stored image is normalized to a temporary JPEG. If its width is under 1000 px
  (e.g. shared screenshots/thumbnails such as a 249×803 Lidl receipt), it is upscaled
  up to 4× with a max width of 1240 px using `expo-image-manipulator` (`manipulateAsync`)
  and used for OCR; the temporary file is deleted in a `finally` block. If
  preprocessing fails for any reason, OCR falls back to the original stored image.
  This dramatically improved on-device OCR accuracy on the small Lidl sample.
- Output of this stage is the raw `RecognitionResult`; no data is persisted.

### 5.3 Spatial Row Reconstructor (`src/services/rowReconstructor.ts`, implemented)

Input: all `lines` from all blocks with their `boundingBox`. Output: plain text rows with
column separators preserved for the LLM.

Algorithm:
1. Flatten lines; compute `yCenter = y + height / 2`, `xStart = x`, `xEnd = x + width`.
2. Compute `medianHeight` of line heights; tolerance `t = max(0.6 * medianHeight, 4)`.
3. Sort lines by `yCenter`; greedily group into rows: start a row with the first line,
   add subsequent lines whose `yCenter` is within `t` of the row's running mean
   `yCenter`. Start a new row otherwise.
4. Sort rows by mean `yCenter`; sort lines inside each row by `xStart`.
5. Join lines in a row: if the horizontal gap between consecutive lines exceeds
   `1.5 * medianHeight` (or overlaps), join with `"   "` to preserve columns; otherwise
   join with a single space.
6. Emit `rows.join("\n")`; optionally keep row bounding boxes for debugging.

Edge cases: multi-column receipts, rotated/curved photos, tax/subtotal lines. The
confirmation screen is the correctness guarantee; reconstruction only improves LLM input.

### 5.3.1 Heuristic extraction (`src/services/receiptParser.ts`, implemented)

Runs on the reconstructed receipt rows today (Phase 4 will add LLM extraction as the
primary extractor with heuristics as fallback):

- **Merchant:** first plausible line in the top 8 (2–48 chars, at least 2 letters,
  fewer digits than letters, not a price line, not generic headers like RECEIPT /
  INVOICE / Kassenbon, not contact/VAT/date lines).
- **Date:** ISO (`YYYY-MM-DD`, `YYYY/MM/DD`, `YYYY.MM.DD`), numeric (`DD/MM/YYYY`,
  `DD.MM.YYYY`, `MM/DD/YYYY`, `DD-MM-YYYY`; unambiguously picks day-first when first
  number > 12 and month-first when second > 12, ambiguous defaults to DD/MM), short
  2-digit years (`07.06.17` → `2017-06-07`), and month-name formats (`15 Dec 2026`,
  `Dec 15, 2026`). Validated with `isValidISODate`.
- **Total:** lines with total keywords (grand total / amount due / balance due /
  total to pay / total due / Gesamt / Summe weighted highest, then generic `total`),
  excluding subtotal/tax/VAT/cash/change/tip/rounding lines; picks the highest-weight
  candidate, preferring later lines; trailing amount parsed to integer hundredths.
- **Currency:** explicit 3-letter codes in text, otherwise symbols `€ £ ₹ ¥ $`;
  omitted currency falls back to the user's default currency in the confirm screen.
- **Category:** keyword scoring against the seeded category names (Groceries, Dining,
  Transport, Shopping, Bills & Utilities, Health, Entertainment), defaulting to
  `Other`.
- **Items:** handles column-joined rows (`Milk 1L   2 x 1.40   2.80`) and multi-line
  layouts (name line followed by a price-only line such as `4.25`, `EUR 4.25`,
  `2 x 1.40 2.80`). Parses quantity (`2 x`, `1.5 x`, trailing `x 2`), line total,
  strips prices, excludes totals/tax/payment/header/footer lines, skips non-product
  descriptions, caps at 25 items. These pre-fill the same item editor with autocomplete
  and cross-store comparison.
- **Receipt conventions (from the REWE & Lidl sample fixes):** trailing single-letter
  (or OCR-confused digit) tax classes and asterisks are allowed (`0,69 B`, `0,72 A`,
  `15,00 C*`, `0,25 8`); qty/weight detail lines (`0,684 kg x 1,79 EUR/kg`,
  `2 Stk X 1,11`, OCR-mangled `0,350 kax 1,05 EUR/Kg`) attach the quantity to the
  item directly above when `qty × unit price` matches its line total; negative discount
  lines (`-0,11 B`, `Pfandrückgabe -1,75`) are skipped as non-products; German/English
  total & payment keywords (`zu zahlen`, `SUMME`, `Betrag`, `Geg. Mastercard`,
  `Kreditkarte`/`\w*karte`, `Bezahlung`, `Kundenbeleg`, `Zwischensumme`, `MwSt`,
  `Rabatt`, `Rückgeld`, …) are excluded from items and `zu zahlen`/`Summe`/`Gesamt`/
  `Betrag` count as total lines; tax-table rows (`A 7% …`, `B 19 % …`, `A7X …`) and
  leftover summary amounts in descriptions (`Sunae 0,71 6,46`) are rejected;
  currency-only names (`EUR`) are rejected; code-style product lines with at least one
  letter (e.g. `02-15 V246`) are kept; trailing amount + currency/unit words in names
  (`PFAND 0,25 EURO`, `Pfand 1,50 EM`) are trimmed (`PFAND`, `Pfand`); spaced `2 x 1.50`
  is required for inline qty × unit-price parsing so pack sizes like `Pils 6x0,51`
  stay in the name; logo OCR confusions like `L¢DL` are normalized to `LIDL`.
- **Route params to `/confirm`:** `source=scan`, `receiptImageUri`, plus non-empty
  `merchant`, `date`, `total` (decimal string), `currency`, `category`, and `items`
  (JSON string of `{ name, quantity, total }`). Nothing is saved without confirmation.

### 5.4 Local LLM extraction (`src/services/llmService.ts`, `llmOutput.ts`, implemented)

- Runtime: `llama.rn@0.13.0` (TurboModule, CPU inference; `n_ctx: 2048`,
  `n_threads: 6`, `n_gpu_layers: 0`, `use_mlock: false`).
- Model: **`qwen2.5-1.5b-instruct-q4_k_m.gguf`** from
  `Qwen/Qwen2.5-1.5B-Instruct-GGUF` (Qwen2.5 has no 1.0B checkpoint; 1.5B is the
  closest ~1B option). Pinned constants in `llmService.ts`:
  - URL: `https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf`
  - Size: `1117320736` bytes (~1.04 GB)
  - SHA-256: `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e`
- Storage & download manager (`llmService.ts`):
  - Final path: `<documentDirectory>/models/qwen2.5-1.5b-instruct-q4_k_m.gguf`.
  - `downloadModel(onProgress)` uses `expo-file-system/legacy`
    `createDownloadResumable` into `<model>.part` with progress callbacks
    (`downloading` ratio), then verifies exact file size and SHA-256 via new
    `File.digest('SHA-256')` (`verifying` phase), then moves into place; failures
    delete the temp file and surface an error for Retry.
  - `importModelFromLocalFile()` uses `File.pickFileAsync({ mimeTypes: ['*/*'] })`
    (no extra dependency), copies the picked file to temp, and runs the same
    size + SHA-256 validation. Returns false if the picker is cancelled.
  - `deleteModel()` releases the loaded llama context and removes model + temp files.
  - `isModelInstalled()` checks the file exists with exact size; cheap check used by
    the scan screen. Settings shows status badge (Checking / Not installed /
    Downloading with progress bar / Verifying / Ready / Error), Download model
    (1.04 GB), Import local .gguf file, Delete model, and error messages.
  - **Use AI model for scanning** switch in the Settings model card is persisted in
    the `settings` table under key `ai_extraction_enabled` (`'1'` default seeded on
    startup, `'0'` = off). `aiExtractionSettingQuery()` drives the live switch state,
    `isAiExtractionEnabled()` (default true when row missing) is checked by the scan
    screen, and `setAiExtractionEnabled(bool)` upserts the value. When off, scans skip
    llama.rn entirely and use the heuristic parser even if the model is installed.
  - The rest of the app never requires the model; manual entry always works and scan
    falls back to heuristic extraction without it.
- Scan integration (`app/scan.tsx`):
  - After OCR, the heuristic draft is built first (`extractReceiptDraft`), then if
    `isModelInstalled() && isAiExtractionEnabled()` the scan screen shows "Asking the
    on-device AI..." and calls `extractReceiptWithLlm(receiptText, { categories, hint:
    heuristicDraft })` with a 150 s timeout. When the AI switch is off (or the model
    is missing), this block is skipped and the heuristic draft is used immediately.
    Any error/timeout is caught and the heuristic draft is used; the user always
    confirms before saving.
- Prompt & constrained decoding:
  - System prompt: extract merchant, date (YYYY-MM-DD), final payable total (decimal
    string with dot), 3-letter currency, category from allowed list, and product line
    items; use only receipt text/hint; never invent brands/sizes/quantities; keep
    preliminary product rows in order, preserve quantities/weights and totals; fix
    only obvious OCR errors in names; exclude discounts/totals/tax/VAT/card/footer rows.
  - User prompt: allowed categories, preliminary heuristic draft JSON (authoritative
    for rows/quantities/totals; refine names only), and OCR text delimited by
    `<<<RECEIPT ... RECEIPT>>>` (trimmed to ~4500 chars if huge).
  - `response_format: { type: 'json_schema', json_schema: { strict: true, schema } }`
    constrains output to `{ merchant, date, total, currency, category(enum), items:
    [{ name, quantity, total }] }`. Sampling: temperature 0.1, top_k 20, top_p 0.9,
    seed 42, n_predict 512, chat stop tokens.
  - `parseLlmDraft` in `llmOutput.ts` strips fences/finds JSON, validates date/total/
    currency/category, converts numeric or string amounts to integer hundredths,
    filters non-product names (`isNonProductName`) and zero/negative items, defaults
    quantity to 1, caps 25 items. Invalid JSON throws -> heuristic fallback.
  - `mergeDrafts` (via `mergeWithHeuristic`): AI is primary for merchant/date/total/
    currency/category (heuristic fills missing); for items the heuristic rows are
    authoritative for structure/quantities/coverage, and each AI item with the same
    line total (unused, first match) refines the product name and, only when the
    heuristic quantity is 1, supplies a non-1 quantity. If heuristic found no items,
    AI items are used. This prevents AI-dropped rows or hallucinated discount rows
    from corrupting the product list.
- Device constraints: 1.5B Q4_K_M needs roughly 1.2-1.8 GB free RAM; supported Android
  ABIs for llama.rn are `arm64-v8a` and `x86_64` only. Recommend 6 GB+ RAM devices for
  scanning; manual entry works everywhere. Cold inference on the x86_64 emulator CPU
  took ~76 s; physical phones are considerably faster.

### 5.5 Confirmation screen (`app/confirm.tsx`, implemented)

- Modes: manual add (`/confirm`), edit (`/confirm?id=…`), scan confirm (`/confirm` with
  prefill params + `source=scan`).
- Prefill from params is only for new expenses; edit mode loads the row and its line
  items from SQLite.
- **Items section (implemented):** list of editable line items per bill — name with
  prefix autocomplete dropdown learned from previously saved products, quantity
  (default 1, decimals allowed), line total; add/remove rows; inline cheapest-store
  price comparison and expensive-price warning; "Items total" summary with a
  non-blocking mismatch hint when it differs from the bill amount. Manual entry and
  scan prefill (`items` JSON param) use the same editor. Selecting a saved product
  prefills the last paid quantity/price when the amount is still empty.
- Live-updates categories and default currency; validates and persists through
  `src/db/queries.ts`; preserves receipt image URI when editing; delete available in
  edit mode.
- Expenses list shows item count in each row (`3 items`) and loads items when editing.

---

### 5.6 Read-only bill view (`app/expense/[id].tsx`, implemented)

- Tapping any expense row on the Expenses tab navigates to `/expense/[id]` (not the
  edit form). Rows have no delete button; they show merchant, category/date/item
  count/source, amount and a chevron.
- The bill screen uses live queries: `expenseDetailQuery(id)` (expense joined with
  category) and `expenseItemsLiveQuery(expenseId)` (items in position order), so it
  refreshes automatically after an edit.
- Receipt-style read-only UI: dark elevated receipt card with a purple rim border,
  header Lucide category icon badge, merchant, date, category/source tags with icons,
  dashed dividers, metadata rows (date, category, currency, bill no.), an
  `ITEM / QTY / AMOUNT` table with monospace numeric columns, "Items total", a
  non-blocking "Tax / tip / other" or "Discounts / adjustments" difference row when
  items differ from the bill total, a prominent TOTAL row, receipt photo preview when
  attached, and "— END OF BILL —" footer. No inputs are rendered in view mode.
- **Edit**: pill button with a Lucide pencil icon and "Edit" text in the navigation
  header (`headerRight`, accessibility label "Edit bill") pushes `/confirm?id=…` (the
  existing edit form with Save changes). Saving returns to the bill view, which updates
  live. Delete was removed from the edit form.
- **Delete**: pill button with a Lucide trash icon and "Delete bill" text below the
  card inside the bill view shows an Alert confirmation; on confirm it calls
  `deleteExpenseById` (transactional delete of items + expense),
  `deleteReceiptImage` for the stored photo, and navigates back to Expenses.
  Missing/deleted bills show a "Bill not found" state with a Back button.
- Verified on emulator 2026-12-16: Expenses list shows 22 expenses with no delete
  buttons; opening ALDI shows the receipt bill with photo and header Edit; tapping
  Edit opens the populated form and Save changes returns to the refreshed bill;
  Delete bill shows the "Delete ALDI · USD 68.00? This cannot be undone." alert with
  Cancel/Delete (Cancel keeps the bill).

### 5.7 Dark UI redesign & icon system (implemented, 2026-12-16)

- Visual language follows `Reference UI/expense_tracker_design_system.md` and
  `Reference UI/Reference UI Image.webp`: midnight canvas (`#0B0D17`), ambient purple/blue
  glows (`AppBackground`), frosted cards (`rgba(255,255,255,0.05)`), gradients for the
  hero spend card and primary CTAs (`expo-linear-gradient`), tabular numerals, and
  `app.json` switched to `userInterfaceStyle: "dark"` + `backgroundColor: "#0B0D17"`.
- All emoji/symbol icons across app screens were replaced with **Lucide** vector icons
  (`lucide-react-native` + `react-native-svg`), including category icons driven by
  `CategoryIcon` from category name. The seed `categories.icon` emoji values remain in
  SQLite for backward compatibility but are no longer rendered.
- Tabs use a floating pill navigation bar with a white active pill and a detached
  gradient scan FAB (`app/(tabs)/_layout.tsx`, using the SDK 58 `BottomTabBarProps`
  API `emitter` + `navigateToTab`). Each tab screen uses `useSafeAreaInsets` for top
  spacing and bottom content padding so scrolling clears the floating nav.
- The Dashboard matches `Reference UI Image.webp`: header row with avatar, centered
  month-selector pill (with a "Back to current month" reset that appears only when
  viewing another month) and a "…" button that opens Settings; hero spend text sits
  directly on the canvas with a gradient progress bar (selected month vs the peak of
  the trailing 6 months) and a trend badge; **Scan receipt** (gradient, camera icon)
  and **Add expense manually** (outlined) buttons sit below the hero. The category
  card is opaque with a thick donut chart (segment gaps drawn via per-slice strokes)
  and dot + icon legend rows. The donut itself is a custom `CategoryDonut`
  (`react-native-svg`): thick rounded gradient segments with clean gaps, a dot fallback
  for very thin slices, single-category full ring support and centered total. Trend and
  Top merchants sections are unchanged below.
  Functionality, queries, validation and routes are otherwise untouched. Expenses
  keeps its manual-add FAB above the floating nav; the filter sheet, confirm/edit
  form, scan status screen and bill detail were restyled only.
- **Swipe navigation (WhatsApp-style slide):** Dashboard and Expenses are wrapped in
  `SwipeTabView` (`src/components/SwipeTabView.tsx`, built on `PanResponder` +
  `Animated`, no extra native dependencies). Dragging horizontally moves the page with
  the finger (rubber-banded after 55% width); releasing past 22% width or with a fast
  fling slides the outgoing page off and slides the incoming page in from the opposite
  edge via a shared animated offset. Vertical scrolling, taps and tab-bar navigation
  keep working unchanged; swiping left from Dashboard focuses `/expenses` and swiping
  right from Expenses focuses `/`.
- Verified on the emulator (2026-12-16): all six screens + filter modal render in the
  dark theme; tab switching, scan FAB, top action buttons, bill back/Edit, Save expense
  validation, and filter sheet all work; `expo-linear-gradient` linked after Android
  debug rebuild; `npx tsc --noEmit` and `npx expo export --platform android` pass.

### 5.10 Production Android scanner fix — R8 + camera permission (implemented, 2026-12-16)

- **Reported symptom:** after building the app for production, scanning showed
  "Scanner unavailable — Exception in HostFunction: java.lang.NullPointerException"
  and Android never asked for camera permission.
- **Root cause 1 — R8 minification:** Production release builds set
  `android.enableMinifyInReleaseBuilds=true`. Reproduced with the EAS production APK on
  an emulator and traced the NPE to ML Kit's `GmsDocumentScannerImpl` constructor
  (`GmsDocumentScanning.getClient()` → internal `zztp.<init>` failed
  `Objects.requireNonNull(SharedPrefManager)`): R8-minified/obfuscated ML Kit component
  wiring left the document scanner's ML Kit component lookup incomplete. Debug builds
  (no R8) worked.
- **Root cause 2 — camera permission:** the scanner library's Expo config plugin only
  edits iOS `NSCameraUsageDescription`; it never declared `android.permission.CAMERA`,
  and the app never requested it at runtime.
- **Fix — config plugin for EAS/CNG:** `plugins/withAndroidScannerFixes.js` (registered
  first in `app.json` `expo.plugins`) uses `withAndroidManifest` to add
  `<uses-permission android:name="android.permission.CAMERA"/>` and `withDangerousMod`
  to append ML Kit / Firebase Components keep rules to `android/app/proguard-rules.pro`
  during prebuild (the `android/` folder is gitignored, so EAS Builds regenerate it from
  `app.json`). Keep rules:
  `-keep class com.google.mlkit.** { *; }`,
  `-keep class com.google.android.gms.internal.mlkit_vision_document_scanner.** { *; }`,
  `-keep class com.google.android.gms.internal.mlkit_vision_common.** { *; }`,
  `-keep class com.google.firebase.components.** { *; }`.
  `app.json` also lists `"android.permission.CAMERA"` under `expo.android.permissions`;
  the local (gitignored) `android/app/proguard-rules.pro` and `AndroidManifest.xml` were
  updated to match for local builds.
- **Fix — runtime permission flow (`app/scan.tsx`):** before calling
  `DocumentScanner.scanDocument`, Android checks/requests `PermissionsAndroid.CAMERA`
  with a rationale dialog. Denied or "never ask again" shows a **Camera permission
  needed** state with **Allow camera** (re-request), **Open system settings**
  (`Linking.openSettings()`), and **Enter manually instead** fallback. New status
  `permission-denied` keeps the same dark UI; all other scan states unchanged.
- **Verified (2026-12-16):** reproduced the NPE with the existing EAS production APK on
  the API 37 emulator. A local x86_64 release build with R8 + keep rules + permission
  flow showed the Android camera permission dialog ("Allow Receipt Tracker to take
  pictures and record video?"); after **While using the app**, the Google ML Kit document
  scanner camera UI opened with no NPE/error. A temp `expo prebuild --platform android`
  run confirmed generated manifest contains CAMERA (plus INTERNET etc.) and generated
  `proguard-rules.pro` contains the keep rules. `npx tsc --noEmit` passes. The EAS
  production APK must be rebuilt to include these changes.

---

### 5.9 Dashboard empty-state diagnosis fix (implemented, 2026-12-16)

- **Reported symptom:** an expense saved on a physical ADB device did not appear on
  the Dashboard. Pulling `files/SQLite/receipt-tracker.db` showed the data was stored
  correctly (2 EUR expenses, 5 Nov 2026) — the dashboard was showing December 2026 in
  the seeded default currency USD, while the expenses were EUR in November.
- **First-currency adoption:** New settings key `currency_user_selected` (`src/db/seed.ts`).
  The Dashboard's `currencyUsageQuery` + `currencyUserSelectedQuery` effect waits until
  both live queries have loaded; if the user never explicitly picked a currency and the
  default currency has zero expenses while exactly one other currency has expenses, it
  calls `setDefaultCurrency(usedCurrency)` (non-user-initiated, does not set the marker).
  Choosing a currency chip in Settings calls
  `setDefaultCurrency(code, { userInitiated: true })`, which writes the marker **before**
  changing the currency so auto-adoption can never race with an explicit choice.
- **Earlier-activity card:** `latestEarlierMonthQuery(currency, range.start)` finds the
  latest month with expenses in the displayed currency before the selected month. When
  the selected month has 0 expenses and such a month exists, the Dashboard renders an
  **Earlier expenses found** card (`History` icon, month label, count, total) that sets
  `monthOffset` to jump directly to that month. This does not change any totals logic —
  the dashboard remains month- and default-currency-scoped.
- **Verified on the physical Android device (SM-X610) via ADB reverse Metro reload:**
  dashboard adopted EUR automatically (hero EUR 0.00, hint "November 2026 · 2 expenses ·
  EUR 4.00"); tapping the card navigated to November 2026 showing EUR 4.00, 2 expenses,
  Shopping/Dining 50% each and the donut chart; explicitly selecting USD in Settings
  stayed USD (no auto-revert) and selecting EUR restored it. `npx tsc --noEmit` passes.

---

### 5.8 Backup & restore, app icon, minor polish (implemented, 2026-12-16)

- **Backup format:** Settings → **Backup & data** offers **Export data** and **Import data**
  (`src/services/backupService.ts`). Export gathers `categories`, `expenses`,
  `expense_items` and `settings` from SQLite into a JSON document
  (`app: "offline-receipt-expense-tracker"`, `formatVersion: 1`, `exportedAt`,
  `includesMedia: false`, `data`). Timestamps and integer minor units are stored
  verbatim. Receipt image URIs are media and therefore stripped: every exported
  expense has `receipt_image_uri: null`; photos and the ~1 GB GGUF model file are not
  part of backups. The file is written to the cache directory and opened via the system
  share sheet (`expo-sharing.shareAsync`, `application/json`).
- **Import:** Uses the system file picker (`File.pickFileAsync`) and copies the picked
  file into cache for reading. The JSON is validated strictly (app id, format version,
  array shapes, per-field types, referenced category/expense ids, integer amounts) with
  clear error alerts for invalid/wrong files or newer format versions. After an Alert
  confirmation showing expense/item/category counts, `applyBackupImport` replaces all
  rows inside one SQLite transaction (`expense_items` → `expenses` → `categories` →
  `settings`, plus `sqlite_sequence` cleanup, then inserts categories → expenses →
  items → settings with original ids), ensuring the backup is portable to any device.
  Imported expenses intentionally have no receipt images; live queries refresh
  automatically after the transaction.
- **App icon:** `Reference UI/icon.png` copied to `assets/icon.png` and set as the Expo
  `icon` in `app.json`. Since the repo contains a prebuilt `android/` project, launcher
  resources were regenerated directly: legacy square/round `mipmap-*` webp icons are
  full-bleed versions of the tile (rounded corners filled, removing the stray outside
  decoration and transparent margin), and adaptive icon resources
  (`mipmap-anydpi-v26/ic_launcher.xml`, `ic_launcher_round.xml` with
  `mipmap-*/ic_launcher_background.webp` at 108dp canvas sizes) make modern Android
  launchers fill their icon shape cleanly. Requires an Android rebuild (`expo
  run:android --no-bundler`) to update the installed launcher icon.
- **Dashboard button alignment:** `actionButtonText` in `app/(tabs)/index.tsx` now sets
  `includeFontPadding: false`, `lineHeight: 18` and `textAlignVertical: 'center'` so the
  Lucide icons and labels in **Scan receipt** / **Add expense manually** share the same
  vertical center.
- Verified on the emulator (2026-12-16): export share sheet opens with the JSON backup;
  exported file contains 8 categories, 22 expenses, 29 items, 2 settings and no image
  URIs; after changing currency and deleting an expense (21 left), importing the backup
  restored 22 expenses including the deleted bill, restored the EUR default currency and
  showed the completion alert; launcher shows the new icon filling the circle; button
  icon/text alignment confirmed via screenshot; `tsc --noEmit` and Android export pass.

---

## 6. Analytics (Phase 2 — implemented)

Implemented in `app/(tabs)/index.tsx` with queries in `src/db/queries.ts`:

- **Month selector:** `‹` / `›` arrows navigate months (future months disabled),
  with a "Back to current month" shortcut when viewing a past month.
- **Summary card:** total + expense count for the selected month, plus comparison to
  the previous month (percentage delta and absolute delta, green pill for decreases,
  neutral pill for increases, "NEW VS ..." when previous month was zero). Correctly
  shows "Nothing recorded in ... either" when both months are zero.
- **Category donut:** `PieChart` (donut) from `react-native-gifted-charts` with total
  in the center and a legend showing category color/icon, share %, entry count and
  amount. Empty state when the month has no expenses.
- **Spending trend:** `BarChart` for the 6 months ending at the selected month; the
  selected month bar is highlighted in primary blue, earlier months in light blue.
  Missing months are zero-filled; the chart is replaced by an empty message when the
  whole 6-month window has no spending.
- **Top merchants:** top 5 merchants for the selected month, grouped by
  `lower(trim(merchant))` with a canonical display spelling, showing count, amount
  and a proportional bar. Sorted deterministically by total spent descending, then
  expense count descending, then merchant name A–Z; the dashboard header is labelled
  "By total spent".
- **Lookup queries:** `productSuggestionsQuery(prefix)`,
  `productPriceHistoryQuery(normalizedName, currency)`,
  `getLatestProductPurchase(normalizedName, currency)` and
  `merchantSuggestionsQuery(prefix)` back the item/merchant autocomplete and
  cross-store price comparison in the confirm screen.
- All analytics filter by the default currency and show the other-currencies notice;
  amounts remain plain numbers (no FX). All widgets use `useLiveQuery`, so adding,
  editing or deleting an expense updates them immediately.
- New queries: `monthlyTrendQuery(start, end, currency)` and
  `topMerchantsQuery(start, end, currency, limit)`.
- Verified on the API 37 x86_64 emulator with sample expenses across Jul–Dec 2026:
  totals, percentage/absolute deltas, donut, 6-month trend bars, month navigation
  and top merchants all matched SQL expectations; empty states checked too.

---

## 7. Export & Duplicate Detection (Phase 5)

### CSV export
- Use `expo-file-system` to write a UTF-8 CSV in cache/documents and `expo-sharing` to
  open the share sheet.
- Columns: `date,merchant,category,amount,currency,source,receipt_image_uri,created_at`.
- Amount exported as plain decimal (`(totalCents / 100).toFixed(2)`), no grouping
  separators; RFC 4180 escaping (quote fields containing `,`, `"`, or newlines;
  double embedded quotes). Filename `expenses-YYYY-MM-DD.csv`. Export all expenses
  (newest first) or current default currency only — decided in Settings UI.

### Duplicate receipt detection
- On save (and before scan prefill confirm), look for likely duplicates:
  - Strong signal: identical image SHA-256 (`expo-crypto` or `expo-file-system`
    digest) for scanned receipts.
  - Heuristic: same normalized merchant (lowercase, trimmed, collapsed spaces),
    same or ±1 day date, identical `total_cents` and currency.
- If candidates exist, show a non-blocking warning with the matching expense and let
  the user "Save anyway" or cancel/edit. Manual entry is never silently blocked.

---

## 8. Native Module & Toolchain Verification (2026-12-15)

Environment: Expo SDK 58.1.3, React Native 0.88.2, React 19.3.0, Hermes, New
Architecture (SDK 58 always uses it; the `newArchEnabled` config field was removed from
`app.json` because it is no longer in the schema), AGP 9.x generated project, Gradle
9.4.1, Android Studio bundled JDK 25, Android SDK platform 36 / build-tools 36.0.0.
Static inspection, Expo prebuild for both platforms, Metro bundling, `expo-doctor`,
and on 2026-12-16 a full Android Gradle build (`app:assembleDebug`, x86_64) plus
install/launch on an API 37 x86_64 emulator (`npx expo run:android --no-bundler`)
were run. iOS native compilation still requires a Mac with Xcode.

| Package | Version | Verdict / notes |
|---|---|---|
| `expo-mlkit-ocr` | 0.2.7 | **Chosen OCR package** (replaces `@react-native-ml-kit/text-recognition`). Expo Module API, New Arch ready, returns blocks/lines/elements + bounding boxes. Config plugin edits iOS Podfile; default `iosEngine: "auto"` uses Apple Vision on iOS and skips ML Kit pods (avoiding arm64 simulator link failures). Android uses ML Kit `text-recognition:16.0.1`. |
| `@react-native-ml-kit/text-recognition` | 2.0.0 | **Removed.** Legacy `NativeModules` + `ReactPackage`, untested on New Arch per React Native Directory; old Android `build.gradle` with AGP 3-era setup and 28.0.3 build-tools fallback. Not worth the New Arch risk. |
| `react-native-document-scanner-plugin` | 2.0.4 | Compatible: codegen TurboModule (`NativeDocumentScannerSpec`), Expo config plugin adds iOS camera permission string, Android uses AGP 8.7+ and `play-services-mlkit-document-scanner:16.0.0`. Requires Google Play Services on Android for the scanner UI. |
| `llama.rn` | 0.13.0 | TurboModule/codegen + Expo plugin; prebuild injected OpenCL native-library entries on Android and C++20 Podfile flags on iOS. Postinstall downloads prebuilt native artifacts (`android/src/main/jniLibs` arm64-v8a + x86_64, iOS `rnllama.xcframework`); npm 12 blocked it until approved — `allowScripts: { "llama.rn@0.13.0": true }` is saved in `package.json`. |
| `expo-file-system` | ~58.0.18 | SDK-matched; used for model + receipt image storage, JSON backup export/import and (future) CSV. |
| `expo-sharing` | ~58.0.24 | SDK-matched; share sheet for JSON backup export and (future) CSV. |
| `react-native-svg` | 15.16.0 | SDK-matched; peer of gifted-charts. |
| `react-native-gifted-charts` | 1.4.83 | Phase 2 charts; needs `expo-linear-gradient` or `react-native-linear-gradient` peer only for gradient features (install one before using gradients). |
| `expo-system-ui` | ~58.0.7 | Applies `userInterfaceStyle: "dark"` + dark background on Android prebuild. |
| `expo-linear-gradient` | ~58.0.4 | Gradient hero card, primary CTAs, floating scan FAB (rebuilt native debug APK on 2026-12-16). |
| `lucide-react-native` | ^1.92.0 | Vector icons across all screens (uses `react-native-svg`). |

Verification performed:
- `npx expo-doctor` → **20/20 checks passed**.
- `npx expo prebuild --no-install --clean` → succeeded for Android and iOS; plugins
  applied (scanner, llama.rn, expo-mlkit-ocr, expo-sharing).
- `npx expo export --platform android` → JS bundle built successfully.
- Drizzle migration SQL executed against `sqlite3` directly; money/date helpers tested
  with Node.
- **Android native compile: verified (2026-12-16).** `./gradlew app:assembleDebug`
  succeeded (5m26s cold, 392 tasks, x86_64) with all native modules included
  (`llama.rn` C++/JNI, `expo-mlkit-ocr`, scanner, SQLite), and
  `npx expo run:android --no-bundler` installed and launched
  `com.example.receipttracker` on the running emulator. Only deprecation warnings were
  emitted (Gradle 10 readiness, `DefaultReactActivityDelegate`). Note: `llama.rn`'s
  inline Android `buildscript` classpath line is harmless in practice.
- **Tooling prerequisite discovered:** `npx expo run:android` fails with
  `JAVA_HOME is not set and no 'java' command could be found` unless a JDK is on PATH.
  This machine uses fish; `~/.config/fish/user.fish` now exports:
  `JAVA_HOME=/home/scskp/Downloads/android-studio-rabbit3-linux/android-studio/jbr`,
  `ANDROID_HOME=~/Android/Sdk`, `ANDROID_SDK_ROOT=~/Android/Sdk`, and adds
  `$JAVA_HOME/bin`, `platform-tools`, and `emulator` to PATH.
  `android/local.properties` also pins `sdk.dir=/home/scskp/Android/Sdk` (regenerated by
  prebuild, safe to recreate). Open a new terminal (or `source
  ~/.config/fish/user.fish`) before running Expo commands.
- **iOS native compile: not yet verified** (needs macOS + Xcode + `pod install`). Watch
  for ML Kit/Apple Vision behavior on iOS 16.4+, the `expo-mlkit-ocr` Podfile patch, and
  `llama.rn` C++20 flags. On an arm64 Mac simulator, ML Kit pods are disabled by
  default (`iosEngine: "auto"` → Apple Vision); physical iOS devices should be the
  primary test target.
- **Phase 3 native flow verified on Android emulator (API 37 x86_64, 2026-12-16):**
  Dashboard → Scan receipt launched Google Play Services
  `mlkit.docscan.ui.DocumentScanningActivity`; capture and "Next" returned to the app;
  `expo-file-system` copied the scanned image into `files/receipts/`; `expo-mlkit-ocr`
  loaded `libmlkit_google_ocr_pipeline.so` on-device; the unreadable fixture showed the
  "Couldn't read the receipt" fallback UI; "Use photo & enter manually" opened
  "Confirm receipt" with the stored photo preview; back/cancel removed the stored
  image. A generated receipt image (separate columns for item/qty/price) produced OCR
  text that the row reconstructor and parser converted into fully pre-filled merchant,
  date, amount, currency, category and three line items. No new native dependency was
  added for Phase 3.

Toolchain pins applied during verification:
- TypeScript pinned to `~6.0.3` (Expo SDK 58 expected range; TS 7 was flagged by
  expo-doctor).
- `react-dom@19.3.0` added as a devDependency to match `react@19.3.0` and stop npm
  peer-resolution conflicts from expo-router's optional web peers.
- Generated native folders (`android/`, `ios/`) are ignored by git; regenerate with
  `npx expo prebuild`.

---

## 9. Roadmap & Acceptance Criteria

### Phase 1 — Foundation & manual entry (done)
- Expo SDK 58 project, Expo Router tabs, TypeScript strict.
- SQLite + Drizzle schema/migrations/seed; settings default currency.
- Manual expense CRUD (create/edit/delete/search), validation, dashboard monthly total
  and category breakdown bars, settings currency picker.
- `npx tsc --noEmit` passes; Android export bundle passes; migration SQL verified.

### Phase 2 — Analytics dashboard (done)
- Month navigation/period comparison, category donut, spending trend bars, top
  merchants. Currency-filtered; handles zero/empty data.
- Acceptance: numbers match SQL aggregates; live updates after CRUD; no chart crashes
  on empty data.
- Verified on emulator 2026-12-16 (see §6).

### 6.1 Expenses list filtering, sorting & searching (implemented)

- Types/defaults in `src/types/filters.ts` (`ExpenseFilters`, `DEFAULT_EXPENSE_FILTERS`,
  `SORT_OPTIONS`, `countActiveFilters`). All filters combine with AND; multi-select
  values within a group combine with OR.
- Query `expensesFilteredListQuery(search, filters)` in `src/db/queries.ts`:
  - **Search** (case-insensitive substring) across merchant, category name, and line
    item names via `EXISTS (SELECT 1 FROM expense_items ...)`.
  - **Stores** multi-select by normalized `lower(trim(merchant))`; **categories/types**
    multi-select by category id; **currencies** multi-select (choices from
    `filterCurrenciesQuery`), and store choices/counts from `filterStoresQuery`.
  - **Date range** `dateFrom`/`dateTo` (inclusive ISO dates) with presets defined in
    `src/utils/dates.ts` (`getDatePresetRange`): All time, This month, Last month,
    Last 30 days, Last 3 months (current + previous two calendar months), This year;
    custom From/To inputs supported and shown as "Custom date range" when not a preset.
  - **Amount range** min/max (parsed with `parseAmountToCents`, compares `total_cents`
    numerically; numeric regardless of currency label, with an explanatory hint).
  - **Entry source** All / Manual / Scanned; **line items** Any / With items / Without
    items; **contains product** text (bill has an item whose name matches);
    **has receipt photo** switch.
  - **Sort**: Newest first (default), Oldest first, Highest amount, Lowest amount,
    Store A–Z, Store Z–A, each with deterministic tie-breakers (date/id).
- UI: `src/components/ExpenseFilterModal.tsx` bottom-sheet modal (opens from the
  Filters button or sort label on Expenses) with sectioned chips/inputs, keyboard
  avoiding view, live preview count ("Show N results") backed by the same query, Reset
  all, validation for date format/order and amount parse/min≤max, and Apply.
- Expenses screen (`app/(tabs)/expenses.tsx`): search box + Filters button with active
  count badge, removable active-filter chips + Clear all, result summary (count + totals
  per currency), current sort label chip, empty state with Clear all when filters yield
  no matches, and destructive delete unchanged. All live via `useLiveQuery`.
- Verified on emulator 2026-12-16: 22 expenses → combined This month + store Lidl +
  category Groceries + Highest amount = 1 result (EUR 2.80) with chips; searching
  `Milk` matched bills by item name (Test Mart, REWE, Lidl); sidebar preview counts
  update while choosing filters (e.g., Contains product = Milk → Show 3 results).

### Phase 3 — Scanner, OCR & row reconstruction (done)
- Implemented files: `app/scan.tsx`, `src/services/imageService.ts`,
  `src/services/ocrService.ts`, `src/services/rowReconstructor.ts`,
  `src/services/receiptParser.ts`; Dashboard "📷 Scan receipt" button; confirm screen
  receipt photo preview; `source=scan` prefill contract.
- Scanner launch, cancel/error/OCR-failure fallback states, photo storage and cleanup,
  row reconstruction, heuristic merchant/date/total/currency/category/items parsing.
- Acceptance: cancel/failure paths fall back to manual entry; image persisted/deleted
  correctly; row reconstructor unit tests on sample OCR fixtures; heuristic extraction
  also populates line items when product rows are reliably parsed.
- Verified on emulator 2026-12-16: Play Services document scanner opened, capture →
  save → OCR → unreadable fallback UI → "Use photo & enter manually" with preview;
  orphan cleanup on cancel confirmed. Standardized receipt image run through OCR +
  reconstruction + parser pre-filled `LIDL / 2026-12-15 / 9.85 / EUR / Groceries` and
  items `Milk 1L 2 × 2.80`, `Sourdough Bread 4.25`, `Bananas 1.5 × 2.10`. Unit tests
  for reconstruction/parser passed (Node + esbuild bundle).
- Verified on the user's sample REWE receipt (German, comma decimals, tax classes,
  weight/qty lines, discounts): raw OCR text fed through the parser produced merchant
  `REWE`, date `2024-11-15`, total `EUR 28.30`, category `Groceries`, and all 10 real
  lines (`JA! 2ER BAGUETTE 0.69`, `BANANE BIO 0.684 × 1.22`, `EIER FH RES 10ER 2.59`,
  `H-MILCH 1,5% 2 × 2.22`, `OFENFRISCH.PIZZA 1.99`, `SUPPENGEMUESE 1.59`,
  `COCA COLA ZERO 0.72`, `PFAND 0.25`, `SEKT SCHOENAICH 2 × 2.38`, `02-15 V246 15.00`)
  with totals/payment/discount/header lines excluded. Verify on emulator in the confirm
  screen (same OCR output reproduced there). Note: discounts are not added as negative
  line items, so the items-total hint may show a small difference when discounts exist;
  OCR misreads like `10ER` → `1OER` remain editable in the form.
- Verified on the user's low-resolution Lidl sample (249×803 px): raw OCR was badly
  garbled; with `prepareImageForOcr` upscaling 4× on-device, OCR and parser produced
  merchant `LiDL`, date `2017-06-07`, total `EUR 7.17` (from `zu zahlen`), category
  `Groceries`, and 7 product lines (`Prentun Pils 6x0,51 2.29`, `Pfand 2 × 1.50/0.25`,
  `Mineralwasser stil1 0.19`, `Kirschen kg 0.226 × 1.33`, `Espresso 2.99`,
  `Bananen 0.35 × 0.37`) with card/tax-table/summary/footer rows excluded. Remaining
  artifacts are OCR character misreads only (`Prentun Pils` for `Premium Pils`,
  `stil1` for `still`), editable in the form.
- `expo-image-manipulator` (`~58.0.16`) was added for preprocessing and the Android
  debug APK rebuilt/reinstalled successfully (`BUILD SUCCESSFUL`, incremental 12s).

- **AI usage toggle verified on emulator (2026-12-16):** default switch On
  ("On — scanned receipts use the local model..."); toggling Off immediately updated
  the hint and Storage row ("Model installed · turned off") and persisted
  `ai_extraction_enabled = 0` in SQLite. With AI off, the REWE sample scan finished
  in seconds with only the heuristic draft (no LLM start/load). Toggling back On
  restored "On-device model · ready".
- **Dark UI redesign verified on Android emulator (2026-12-16):** rebuilt the debug APK
  with `npx expo run:android --no-bundler` to link `expo-linear-gradient`; verified
  Dashboard (gradient hero, category donut with Lucide badges, top scan/manual buttons),
  floating pill nav + detached scan FAB tab switching, Expenses list/search/chips/FAB,
  Filter & sort sheet with category icons and segmented controls, Settings dark cards
  and storage rows, dark receipt Bill view with header Edit/back, Confirm/Edit form with
  gradient amount preview/category chips/remove X icons, Add manually form + Save
  validation, and Scan cancelled status card. `tsc --noEmit` passes and Android export
  bundles successfully.
- **Backup, icon & alignment verification on Android emulator (2026-12-16):** verified
  JSON export share sheet + file contents (all rows except media), import file picker,
  confirmation summary, transactional restore of deleted expense/settings, and the
  "Import complete" alert; verified the new launcher icon from `Reference UI/icon.png`
  after rebuilding the debug APK (full-bleed adaptive + round resources), and verified
  Dashboard action button icon/text vertical alignment in a screenshot. `tsc --noEmit`
  and Android export pass.
- **Phase 4 native/AI verification on Android emulator (2026-12-16):** downloaded the
  1,117,320,736-byte model on host (SHA-256 matched pinned hash), pushed it into
  emulator app storage (`files/models/qwen2.5-1.5b-instruct-q4_k_m.gguf`), confirmed
  Settings card shows Ready, and ran the full scan pipeline with temporary debug
  bypass on both sample images. llama.rn loaded the model and returned valid
  json_schema-constrained JSON; no APK rebuild was needed for Phase 4 JS changes
  (`llama.rn` was already linked). Model remains sideloaded in the emulator app data
  for testing; use Delete model in Settings to remove it.

### Phase 4 — Local LLM extraction (done)
- Implemented `src/services/llmService.ts` + `src/services/llmOutput.ts`: model
  download/import/verify/delete, llama.rn context lifecycle, JSON-schema constrained
  JSON, timeout + heuristic fallback, AI/heuristic merge; scan integration and
  Settings model card with progress bar and status.
- Acceptance: works in airplane mode once model installed; malformed JSON impossible
  under grammar; bad model output never saves without confirmation; app works with
  model missing; extracted line items appear pre-filled in the confirm screen's items
  editor and are validated/saved with the bill.
- Verified on emulator 2026-12-16: model (SHA-256 matched) sideloaded into app storage;
  Settings shows Ready/Delete; cold inference completed in ~76 s over REWE sample:
  merchant REWE, date 2024-11-15, EUR 28.30, Groceries, all 10 items with correct
  quantities/weights and name cleanup; low-res Lidl sample: 7 items, quantities
  0.226/0.35 kg, EUR 7.17, 2017-06-07, Groceries. Timeout test confirmed heuristic
  fallback (90 s earlier timeout returned heuristic draft).

### Phase 5 — Export & duplicate detection
- CSV export via expo-file-system + expo-sharing; duplicate detection on save/image
  hash with non-blocking user prompt.
- Acceptance: CSV opens in spreadsheet apps with correct escaping and centered amounts;
  duplicate warning triggers for same receipt image / matching merchant+date+total.

---

## 10. Testing Strategy

- Unit (Node/ts): money parsing/formatting, date helpers, spatial row reconstruction,
  LLM JSON validation, heuristic extraction, CSV escaping, duplicate matching.
- Fixture-based extraction tests: a set of receipt photos/OCR outputs with expected
  fields; measure exact-field accuracy for the 1.5B model before/after prompt/grammar
  changes.
- Manual QA on physical Android and iOS devices: manual CRUD offline, scanner
  permissions/cancel, OCR on low-light receipts, model download + airplane-mode scan,
  memory pressure, CSV export, duplicate warning.
- Native build smoke check: `npx expo run:android` and `npx expo run:ios` must succeed
  before Phase 3 starts.

---

## 11. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| 1.5B LLM misreads totals/dates or picks wrong category | Grammar-constrained JSON + deterministic validation + heuristic cross-check + mandatory confirmation screen; larger model drop-in if needed. |
| Model URL changes / download interrupted / offline first launch | Pin URL + SHA-256; retry/resume; local `.gguf` sideload import; manual entry works without model. |
| Low RAM / slow inference on budget phones | Q4_K_M quantization, short prompts (~2k ctx), single loaded context, 64-bit ABIs only; document 6 GB+ RAM recommendation; manual entry remains available. |
| Android scanner depends on Google Play Services | Catch failure and route to manual entry (gallery import optional later). |
| OCR quality on crumpled/curved receipts | Scanner auto-crop/enhance; row reconstruction; heuristics; confirmation UI; fixtures drive improvements. |
| Native module breakage on Expo SDK/AGP upgrades | Use Expo Modules/TurboModule libraries only; `expo-doctor`, prebuild and native build smoke test in CI; see §8. |
| Multi-currency mixing | Currency is a label; dashboard filters by default currency and warns; no FX conversion. |
| Duplicate receipts | Image SHA-256 + merchant/date/total heuristic with non-blocking prompt. |
| Receipt images piling up | Copy into app storage, delete with expense, clean orphans on scan cancel. |

---

## 12. Commands

```bash
npm install                 # approves llama.rn artifact download via allowScripts
npx expo prebuild           # generate android/ and ios/
npx expo run:android        # dev build on device/emulator (needs Android Studio)
npx expo run:ios            # dev build on device/simulator (needs Xcode, macOS)
npm run typecheck           # tsc --noEmit
npm run db:generate         # drizzle-kit generate after schema changes
```
