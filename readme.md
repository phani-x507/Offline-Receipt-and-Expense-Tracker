# Offline Receipt & Expense Tracker

An offline-first mobile app (Android & iOS) that scans paper receipts, extracts structured expense data completely on-device using **ML Kit OCR** and **Qwen2.5-1.5B-Instruct**, stores transactions in **SQLite**, and displays spending statistics. Manual expense entry is a mandatory, always-available path that never needs the camera, model, or network.

**Zero API costs. Private by design. Offline after a one-time model download.**

> Full technical details, decisions, and verification notes live in [`PROJECT_SPEC.md`](./PROJECT_SPEC.md).

---

## Core Features

* **Backup & Restore (Any Device):** Settings → **Backup & data** has working **Export data** and **Import data** buttons. Export writes a portable JSON file containing all expenses, line items, categories and preferences (default currency, AI toggle) and opens the system share sheet; receipt photos and the AI model file are not included. Import picks a backup via the system file picker, validates it, asks for confirmation, then restores everything in one transaction (replacing current data) so the same backup works on any device.
* **Modern Custom Donut Chart:** The Dashboard category breakdown uses a hand-built `react-native-svg` donut with thick rounded segments, per-category gradients, clean gaps, thin-slice handling and a centered total — no chart library for the ring.

* **Manual Entry (Mandatory):** Full add/edit/delete of expenses from Dashboard and Expenses in one tap — works offline, with camera permission denied, and without the LLM installed. Receipt scanning never bypasses this. Swipe left on the Dashboard (or swipe right on Expenses) for a WhatsApp-style horizontal slide between the two tabs. The Dashboard follows the reference design exactly: a header row with profile avatar, month-selector pill and a settings shortcut, the hero spend readout with a gradient progress bar and trend badge, and dedicated **Scan receipt** / **Add expense manually** buttons right below it — all with crisp vector icons instead of emoji.
* **Smart Document Scanning:** Auto-crops, flattens perspective, and enhances receipt contrast before OCR. The scanned photo is copied into app-private storage and attached to the expense.
* **Layout-Agnostic Parsing:** On-device OCR (ML Kit on Android, Apple Vision fallback on iOS) feeds a spatial row-reconstructor that groups text by vertical position and preserves columns. Heuristic parsing pre-fills merchant, date, total, currency, category and line items as a base draft; when the optional local **Qwen2.5-1.5B-Instruct** model is installed, it refines product names and structured fields with schema-constrained JSON, falling back to the heuristic draft on any failure/timeout.
* **Professional Dark UI & Vector Icons:** A dark midnight-purple design system (`Reference UI/expense_tracker_design_system.md`) with ambient glows, gradient hero card and CTAs, frosted cards, tabular numerals, a floating pill bottom navigation bar with a detached scan FAB, and consistent **Lucide** vector icons across every screen (no emoji glyphs). Every existing feature, screen flow and validation rule is unchanged.
* **Quick Verification:** Every scanned receipt opens a pre-filled confirmation screen so you can verify or tweak any field in one tap; nothing is auto-saved.
* **Read-Only Bill View:** Tapping an expense opens a receipt-style bill (merchant, date, category, item table with qty/amount, items total, adjustments, total, receipt photo) that is not directly editable. A pencil **Edit** button at the top unlocks editing; deleting a bill lives inside the bill with confirmation (list rows have no delete button).
* **Itemized Bills:** Every expense can store the individual products bought on that bill (item name, quantity, line total), with an automatic items-total summary and a mismatch hint against the bill amount. Items can be added/edited manually now and will be extracted from receipts in Phases 3–4.
* **Product & Merchant Autocomplete and Cross-Store Price Comparison:** Both the merchant field and item names are searchable dropdowns learned from all saved bills — type a few characters to pick an existing store/product (selecting a product prefills its last quantity/price), or save a new one so it appears next time. For every saved exact product name, the app compares unit prices across stores in the same currency, shows the cheapest store and price, and warns when the current price is more expensive (e.g. “25% more expensive than Lidl”).
* **Local Relational Database:** Uses SQLite with Drizzle ORM, storing amounts as integer hundredths and receipt photos on the local filesystem. Currency is kept as a plain label (numbers are added as-is; no FX conversion).
* **Spending Analytics:** Monthly totals, period comparisons, category breakdown donut charts, spending trend bar charts, and top merchants sorted by total spent. Dashboard totals filter to the default currency and flag expenses in other currencies.
* **Powerful Expense Filters & Sorting:** The Expenses tab has a live filter sheet: search across merchant/category/item names, filter by multiple stores, multiple categories/types, date presets or custom From/To dates, min/max amount, multiple currencies, entry source (manual/scanned), with/without line items, bills containing a product, and bills with a receipt photo. Sort by newest/oldest, highest/lowest amount, or store A–Z/Z–A. Active filters appear as removable chips with a result count and per-currency totals; the apply button previews the live result count.

---

## Architecture Pipeline

```text
Manual Entry (always available) ──────────────────────────────┐
                                                              ▼
Camera (Document Scanner)                           Confirmation Screen
   │  Crops receipt & saves image locally           (pre-filled, editable)
   ▼                                                          │
On-Device OCR (expo-mlkit-ocr)                                │
   │  Extracts text blocks + (x, y, width, height) boxes      │
   ▼                                                          │
Spatial Row Reconstructor                                     │
   │  Groups text by vertical Y-coordinate to preserve columns│
   ▼                                                          │
Qwen2.5-1.5B-Instruct (llama.rn, grammar-constrained JSON)    │
   │  { merchant, date, total, currency, category, items[] }   │
   │  + validation / heuristic fallback                        │
   └──────────────────────────────────────────────────────────┤
                                                              ▼
                            SQLite (Drizzle ORM) ──► Live Analytics Dashboard
```

On Android, OCR uses Google ML Kit on-device text recognition. On iOS, the OCR module
uses Apple Vision by default (on-device) to avoid arm64 simulator linking issues with
ML Kit pods; ML Kit can be forced via the `expo-mlkit-ocr` plugin option
`iosEngine: "mlkit"`.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | React Native (Expo SDK 58 Dev Builds / Prebuild) + TypeScript |
| **Navigation** | Expo Router |
| **Document Scanner** | `react-native-document-scanner-plugin` (VisionKit on iOS, ML Kit scanner via Play Services on Android) |
| **On-Device OCR** | `expo-mlkit-ocr` (Expo Module; ML Kit on Android, Apple Vision fallback on iOS) |
| **Image Preprocessing** | `expo-image-manipulator` (normalizes to JPEG and upscales small receipts up to 4× before OCR) |
| **On-Device LLM** | `llama.rn` (`Qwen2.5-1.5B-Instruct-Q4_K_M.gguf`, ~1.0 GB; Qwen2.5 has no 1.0B checkpoint, so 1.5B is the closest ~1B option) |
| **Database** | `expo-sqlite` + `drizzle-orm` |
| **Charts** | `react-native-gifted-charts` + `react-native-svg` |
| **Export / Sharing** | `expo-file-system` + `expo-sharing` (JSON data backup export/import via system share sheet & file picker) |
| **UI & Icons** | `expo-linear-gradient` + `lucide-react-native` (with `react-native-svg`) |
| **System UI** | `expo-system-ui` |

---

## Prerequisites

> **Important:** Because this project uses native modules (ML Kit, Document Scanner, and `llama.rn`), it **cannot run in Expo Go**. You must use an Expo Development Build.

* Node.js 18+
* Android Studio (JDK, SDK & NDK) for Android builds — note: 64-bit ABIs only for `llama.rn` (`arm64-v8a`, `x86_64`)
* Xcode (macOS) for iOS builds
* A physical device for camera scanning and local LLM inference (1.5B Q4_K_M needs roughly 1.2–1.8 GB free RAM; 6 GB+ RAM phone recommended for scanning)
* Android devices need Google Play Services for the document scanner UI; without it, scanning shows an error and manual entry remains available
* iOS deployment target is 16.4 (Expo SDK 58 default), which satisfies ML Kit's iOS 16.0 requirement

---

## Getting Started

1. **Clone the repository**
   ```bash
   git clone <your-repo-url>
   cd <your-repo-name>
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```
   `llama.rn` is approved in `package.json` (`allowScripts`) so its postinstall downloads the prebuilt native artifacts (Android JNI libs for `arm64-v8a`/`x86_64` and the iOS xcframework). If scripts are blocked by your package manager config, run:
   ```bash
   node node_modules/llama.rn/install/download-native-artifacts.js
   ```
   `react-dom@19.3.0` is pinned as a devDependency to match React 19.3.0 and avoid npm peer-resolution conflicts with Expo Router's optional web peers.

3. **Generate native Android/iOS projects**
   ```bash
   npx expo prebuild
   ```

4. **Run on a physical device**
   ```bash
   # Android
   npx expo run:android

   # iOS
   npx expo run:ios
   ```
   Android needs `JAVA_HOME` pointing to a JDK (Android Studio's bundled `jbr` works) and `ANDROID_HOME` pointing to your Android SDK, with `$JAVA_HOME/bin` and `$ANDROID_HOME/platform-tools` on `PATH`. On this machine those are already set in `~/.config/fish/user.fish` — open a new terminal (or run `source ~/.config/fish/user.fish`) before running Expo commands. `android/local.properties` can also pin `sdk.dir`.

5. **First-Launch Model Setup (one-time, online or sideloaded)**
   * The `Qwen2.5-1.5B-Instruct-Q4_K_M.gguf` model (~1.0 GB) is not bundled inside the app binary.
   * In **Settings → On-device AI extraction**, tap **Download model (1.04 GB)**; the app downloads it once into app-private storage, shows progress, verifies the exact byte size and SHA-256 checksum (`6a1a2eb6…e9407e`), and only then marks it **Ready**. You can also **Import local .gguf file** (same size/checksum validation) or delete it later.
   * After that, all scanning, parsing, storage, analytics and export run fully offline.
   * Until the model is installed, the app remains fully usable: manual entry always works, and scanning uses the built-in heuristic prefill + manual confirmation.
   * After installing the model, manual entry still works exactly the same; on-device inference takes roughly 10–30 s on a physical phone (longer on emulators) and times out after 150 s with automatic heuristic fallback, so scanning is never blocked.
   * The **Use AI model for scanning** switch in Settings turns AI extraction on/off independently of whether the model is installed. When off, scans go straight to the built-in heuristic parser (fast, no model load); the preference is saved locally (`settings.ai_extraction_enabled`, default on).

---

## Project Structure

```text
├── app/                      # Expo Router screens
│   ├── _layout.tsx           # Migrations, seeding, root stack
│   ├── (tabs)/
│   │   ├── index.tsx         # Analytics: month nav, comparison, donut, trend bars, top merchants
│   │   ├── expenses.tsx      # Transaction history, search, filter/sort sheet
│   │   └── settings.tsx      # Default currency, AI model status, roadmap
│   ├── expense/[id].tsx      # Read-only receipt-style bill view (header Edit, Delete inside)
│   ├── scan.tsx              # Document scanner → OCR → heuristic prefill → confirm
│   └── confirm.tsx           # Add/edit/confirm expense form (photo preview, items, price compare)
├── src/
│   ├── db/
│   │   ├── client.ts         # expo-sqlite + Drizzle setup
│   │   ├── schema.ts         # SQLite tables (categories, expenses, expense_items, settings)
│   │   ├── seed.ts           # Default categories & currency
│   │   └── queries.ts        # CRUD (with line items), lookups & aggregation queries
│   ├── components/
│   │   └── ExpenseFilterModal.tsx  # Full filter/sort sheet with live result preview
│   ├── components/
│   │   ├── AppBackground.tsx    # Midnight canvas + ambient purple/blue glows
│   │   ├── CategoryIcon.tsx     # Lucide icon per category
│   │   ├── ExpenseFilterModal.tsx # Filter & sort bottom sheet
│   │   └── GradientButton.tsx   # Purple→blue pill primary CTA
│   ├── hooks/
│   │   └── useDefaultCurrency.ts
│   ├── services/
│   │   ├── imageService.ts      # Receipt photo storage, cleanup & OCR upscaling
│   │   ├── ocrService.ts        # expo-mlkit-ocr wrapper
│   │   ├── rowReconstructor.ts  # Spatial OCR row reconstruction
│   │   ├── receiptParser.ts     # Heuristic merchant/date/total/currency/category/items
│   │   ├── llmService.ts        # Model download/import/verify, llama.rn inference
│   │   └── llmOutput.ts         # Strict JSON validation & AI/heuristic merge
│   ├── types/
│   │   ├── expense.ts        # Shared TypeScript types
│   │   └── filters.ts        # ExpenseFilters types, defaults, sort options
│   ├── utils/
│   │   ├── dates.ts          # YYYY-MM-DD date helpers
│   │   ├── money.ts          # Integer-cent parsing/formatting
│   │   └── products.ts       # Product normalization & cross-store price comparison
│   └── theme.ts              # Dark design tokens, gradients, category accents
├── drizzle/                  # Generated SQL migrations + migrations.js
├── drizzle.config.ts
├── babel.config.js           # inline-import for .sql migrations
└── PROJECT_SPEC.md           # Full technical spec, decisions & verification notes
```

### Planned for later phases (not yet created)

Phase 5 adds CSV export & duplicate detection (no new source files created yet).

---

## Implementation Roadmap

* [x] Architecture & technical specification (`PROJECT_SPEC.md`)
* [x] **Phase 1:** Expo setup, SQLite + Drizzle schema, manual expense CRUD (now with itemized bill line items)
* [x] **Phase 2:** Analytics dashboard & charts
* [x] **Phase 3:** Document scanner, on-device OCR, spatial row reconstruction & heuristic prefill
* [x] **Phase 4:** Runtime GGUF downloader & `llama.rn` JSON extraction
* [ ] **Phase 5:** CSV export & duplicate receipt detection

---

## Implementation Notes

* **Manual entry is mandatory:** available from Dashboard (`Add expense manually`) and the Expenses FAB; the shared `confirm.tsx` screen also receives scan prefill params and never auto-saves.
* **Currency is a label:** all amounts are stored as integer hundredths and displayed with two decimals (e.g. `JPY 1,500.00`); no FX conversion. Dashboard totals filter by the default currency and flag any expenses in other currencies.
* **Native compatibility verified** (see `PROJECT_SPEC.md` §8): `expo-doctor` 20/20, `expo prebuild` succeeds for Android and iOS, Android JS export bundles, and the full Android debug build (`app:assembleDebug`, x86_64) compiled and installed/launched on an API 37 emulator with all native modules (`llama.rn`, `expo-mlkit-ocr`, scanner, SQLite). iOS native compilation still needs a Mac with Xcode.
* **Phase 2 analytics verified on the emulator:** month selector, period comparison, category donut, 6-month spending trend bars, top merchants and empty states all render with live data.
* **Phase 3 scanning verified on the emulator:** Dashboard → Scan receipt opens the Android document scanner (Google Play Services); captured photo is copied to app storage, processed by on-device OCR + row reconstruction, and pre-fills the confirmation form (merchant, date, total, currency, category, items with quantities) with the photo preview attached. Unreadable/cancelled scans show clear retry / manual fallback actions, and unsaved receipt photos are cleaned up on exit and delete.
* **Heuristic parser tuned on real German REWE & Lidl receipts:** supports comma decimals, trailing tax-class letters/digits (`0,69 B`, `15,00 C*`, `0,25 8`), qty/weight detail lines (`0,684 kg x 1,79 EUR/kg`, `2 Stk X 1,11`, OCR-mangled `kax` units) attached to the item above, German total/payment keywords (`SUMME`, `Betrag`, `zu zahlen`, `Geg. Mastercard`, `Kreditkarte`), 2-digit years (`07.06.17`), tax-table row rejection (`A 7% ...`, `B 19 % ...`), skips negative discount lines, trims trailing amount+currency from names, keeps code-style product lines, and cleans common logo OCR confusions (`L¢DL → LIDL`). Tested end-to-end with both sample receipts from the emulator's Downloads folder: 10 products on REWE, 7 products + correct EUR 7.17 total/date on Lidl, no bogus summary/payment rows.
* **OCR preprocessing for small images:** large receipts are read as-is (normalized to JPEG); images under 1000 px wide (e.g. shared screenshots like the 249 px Lidl one) are upscaled up to 4× (max 1240 px wide) before OCR, which turned garbled OCR into accurate prices/quantities. Temporary processed images are deleted after OCR; if preprocessing fails, OCR falls back to the original stored image.
* **AI toggle verified on the emulator:** Settings shows a persisted **Use AI model for scanning** switch (default on). Turning it off updates the hint and Storage info to “Model installed · turned off” and stores `ai_extraction_enabled=0`; scanning then completes with the heuristic draft only (no model load). Turning it back on restores “On-device model · ready”.
* **Dark UI redesign verified on the emulator:** Dashboard, Expenses, Settings, Bill detail, Confirm/Edit form, Add manually, Scan status, and Filter & sort sheet all render in the dark midnight-purple reference style with Lucide vector icons. Floating pill tab bar switches tabs correctly (`emitter.emit` + `navigateToTab`), the detached gradient scan FAB and Expenses add FAB open scanning/manual entry, the top Scan receipt / Add expense manually buttons remain side by side, bill header Edit/Delete and back arrow work, the Save expense button validates input, and every screen respects safe-area/status-bar spacing. Native Android debug build was rebuilt to link `expo-linear-gradient`; `tsc --noEmit` passes and `expo export --platform android` bundles cleanly.
* **Data backup verified on the emulator (2026-12-16):** Settings → Backup & data shows Export data / Import data. Export opened the Android share sheet with `receipt-tracker-backup-YYYY-MM-DD_HH-MM.json` containing 8 categories, 22 expenses, 29 line items and 2 settings (all `receipt_image_uri` values stripped / no media). After changing default currency and deleting an expense (21 left), importing the backup through the system file picker showed the confirmation summary, restored 22 expenses including the deleted one, restored the EUR default currency, and showed the "Import complete" alert live without a restart. `tsc --noEmit` passes and the Android export bundles cleanly.
* **Dashboard visibility of recorded expenses:** The Dashboard stays scoped to the selected month and default currency, but now adapts to real data: if the seeded default currency (USD) has no expenses at all and the user hasn't picked a currency explicitly, it adopts the single currency used by their saved expenses (so EUR scans don't vanish behind USD totals). Explicit picks in Settings are remembered (`currency_user_selected=1`) so auto-adoption never overrides them. When the selected month has no expenses but earlier months do in the display currency, the Dashboard shows an **Earlier expenses found** card with the month, count and total and a **View** button that jumps to that month.
* **App icon & button alignment:** `Reference UI/icon.png` is now the app icon (`assets/icon.png`, wired via `app.json`), with full-bleed legacy + round Android mipmaps and adaptive-icon resources (`mipmap-anydpi-v26` + `ic_launcher_background` bitmaps); verified on the emulator launcher it fills the icon circle cleanly. Dashboard Scan receipt / Add expense manually button labels use `includeFontPadding: false` with a fixed line height so icon and text are vertically aligned.
* **Production Android scanner fixed (2026-12-16):** Production release builds enable R8 minification, which broke Google Play Services ML Kit Document Scanner's internal reflection and made `DocumentScanner.scanDocument()` fail with `Exception in HostFunction: java.lang.NullPointerException` ("Scanner unavailable"). A local Expo config plugin (`plugins/withAndroidScannerFixes.js`) now adds ML Kit / Firebase Components keep rules to `android/app/proguard-rules.pro` during EAS prebuild so the scanner works in minified release builds. The app also declares `android.permission.CAMERA` and requests it at runtime before scanning, with a dedicated "Camera permission needed" screen (Allow camera / Open system settings / Enter manually fallback). Verified on an emulator with the production APK: reproduced the original NPE, then confirmed a fresh release install shows the camera permission dialog and opens the ML Kit scanner after allowing. Rebuild the production APK to pick up these changes.
* **Read-only bill view verified on the emulator:** Expenses rows have no delete button and open `/expense/[id]` in a receipt-style read-only layout (header brand/category/source, dashed dividers, metadata, item/qty/amount table, items total, tax/discount adjustment line, total, receipt photo, "END OF BILL"). Header pencil **Edit** opens the existing edit form; saving returns to the refreshed bill (live queries). **Delete bill** is inside the bill and shows a confirmation alert before deleting the expense, items and receipt photo.
* **Expense filters & top merchants verified on the emulator:** filter sheet opens from the Expenses tab with live preview counts; combined filters (This month + Lidl + Groceries + Highest amount) reduced 22 expenses to 1 result with removable active chips, result count, EUR total and sort label; searching `Milk` matched bills by line-item name (Test Mart, REWE, Lidl); the sheet scrolls with the keyboard kept above inputs. Top merchants now sort by total spent descending with count/name tie-breakers and a "By total spent" dashboard label.
* **Phase 4 local AI extraction verified on the emulator:** the 1.04 GB `qwen2.5-1.5b-instruct-q4_k_m.gguf` model (checksum verified against the pinned SHA-256) was sideloaded into emulator app storage; Settings shows **Ready** with Delete model. On scan, OCR + heuristic draft are passed as a hint to llama.rn with schema-constrained JSON output. Verified results: REWE receipt → all 10 items preserved with quantities (0.684 kg, 2 Stk), total 28.30, date 2024-11-15, Groceries, name cleanup (`OFENFRISCH.PIZZA` → `OFENFRISCH. PIZZA`); low-res Lidl receipt → 7 items, quantities 0.226/0.35 kg, total 7.17, date 2017-06-07, Groceries. Inference took ~76 s cold on the emulator CPU (faster on physical phones); timeout/error falls back to heuristic draft. The heuristic line structure stays authoritative for items; AI refines names matched by line total so dropped/extra rows can't corrupt the list.
* **OCR package changed:** `expo-mlkit-ocr` replaces `@react-native-ml-kit/text-recognition` because the latter is a legacy non-New-Architecture module flagged by React Native Directory and Expo Doctor.

---

## License

MIT