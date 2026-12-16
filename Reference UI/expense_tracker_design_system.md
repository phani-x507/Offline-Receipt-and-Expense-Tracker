# Expense Tracker — Design System

## 1. Design Philosophy
This design system transforms the current light-mode expense tracker into a **dark-first, ambient midnight-purple interface**. It combines:
* **Atmospheric Depth:** Deep obsidian-navy backgrounds with subtle violet radial glows (inspired by the sleep-tracker reference).
* **Tactile Pill Navigation:** A floating, rounded-pill bottom navigation bar paired with a detached circular Floating Action Button (FAB) for instant receipt scanning (inspired by the fintech reference).
* **Financial Clarity:** High-contrast white typography, tabular numbers for currency alignment, and vibrant category accents that pop against dark frosted surfaces.

---

## 2. Color Palette & Tokens

### Backgrounds & Ambient Canvas
| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#0B0D17` | Primary app background |
| `--bg-ambient-glow` | `radial-gradient(circle at 80% 35%, #2E1A6B 0%, #15142B 45%, #0B0D17 100%)` | Subtle ambient purple glow behind main dashboard content |
| `--bg-nav-pill` | `#1C1E2B` (or `rgba(28, 30, 43, 0.88)` with `backdrop-filter: blur(16px)`) | Floating bottom navigation pill container |

### Surfaces & Borders
| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--surface-card` | `rgba(255, 255, 255, 0.05)` | Standard cards (Category breakdown, list containers) |
| `--surface-card-elevated` | `#1A1D2E` | Modals, dropdowns, elevated recap cards |
| `--surface-interactive` | `rgba(255, 255, 255, 0.08)` | Secondary buttons, inactive segmented controls, icon badges |
| `--border-subtle` | `rgba(255, 255, 255, 0.08)` | 1px hairline borders on cards and list dividers |
| `--border-highlight` | `rgba(167, 139, 250, 0.25)` | Subtle purple rim light for active or featured cards |

### Brand & Accent Colors
| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--accent-purple` | `#8B5CF6` | Primary brand accent, active highlights |
| `--accent-lavender` | `#A78BFA` | Soft highlights, secondary chart tones |
| `--accent-blue` | `#3B82F6` | Gradient end-stop, secondary data accents |
| `--gradient-primary` | `linear-gradient(135deg, #9368FF 0%, #3B82F6 100%)` | Hero spend card accent, primary CTA buttons, active chart bars |
| `--surface-active-pill` | `#FFFFFF` | Active state for bottom nav item & segmented control pills |

### Typography Colors
| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--text-primary` | `#FFFFFF` | Currency totals, headers, primary labels |
| `--text-secondary` | `#9CA3AF` | Dates, entry counts (`10 expenses · EUR`), subtitles |
| `--text-muted` | `#6B7280` | Disclaimers (currency notice), inactive nav icons |
| `--text-on-white` | `#0B0D17` | Icons/text inside white active pills |

### Semantic & Category Colors (Dark-Mode Optimized)
| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--semantic-positive` | `#34D399` | Under-budget / savings trend |
| `--semantic-warning` | `#FB923C` | Spending increase alert |
| `--semantic-danger` | `#F43F5E` | Over-budget / sharp spending spike (`▲ 125.6%`) |
| `--cat-groceries` | `#34D399` | Mint Green — Groceries |
| `--cat-dining` | `#FB923C` | Warm Amber — Dining |
| `--cat-shopping` | `#A78BFA` | Electric Lavender — Shopping |
| `--cat-other` | `#38BDF8` | Sky Cyan — Other / Misc |

---

## 3. Typography

* **Font Family:** `Plus Jakarta Sans`, `Inter`, or system `SF Pro Display` / `SF Pro Text`.
* **Numeric Formatting:** Always apply `font-variant-numeric: tabular-nums;` to all currency values, percentages, and dates so numbers align cleanly.

| Style | Size / Line Height | Weight | Usage |
| :--- | :--- | :--- | :--- |
| **Hero Currency** | `36px` / `42px` | `700` (Bold) | Main monthly spend (`EUR 277.40`) |
| **Page Title** | `28px` / `34px` | `700` (Bold) | Top screen title (`Dashboard`) |
| **Section Header** | `18px` / `24px` | `600` (SemiBold) | Section titles (`By category`, `December 2026`) |
| **Card / Row Title** | `15px` / `20px` | `600` (SemiBold) | Category names (`Groceries`), amounts (`EUR 205.60`) |
| **Body / Subtitle** | `13px` / `18px` | `400` (Regular) | `74% · 6 entries`, `10 expenses · EUR` |
| **Caption / Micro** | `11px` / `16px` | `500` (Medium) | Trend pills, currency disclaimer |

---

## 4. Spacing, Layout & Radius

* **Base Grid:** `4px` / `8px` spacing scale.
* **Screen Horizontal Padding:** `20px`
* **Section Vertical Gap:** `24px`
* **Card Internal Padding:** `20px`

### Border Radius
* **Full Pill / Circle:** `9999px` (Bottom nav bar, FAB, active tab pills, trend badges, month selector buttons)
* **Large Cards:** `24px` (Hero Spend Card, Category Breakdown Card)
* **Standard Buttons / Inputs:** `16px`
* **Small Icon Badges:** `12px`

---

## 5. Core Components

### A. Floating Pill Navigation + Detached FAB
Replaces the current full-width white bottom tab bar with a modern floating dock.

* **Layout:** Fixed `20px` from the bottom (above the safe area), `20px` horizontal margin. Flex row with `12px` gap between the main pill and the detached FAB.
* **Main Nav Pill:**
  * Background: `--bg-nav-pill` with `1px solid --border-subtle` and subtle drop shadow.
  * Height: `64px`, Padding: `6px`, Border Radius: `9999px`.
  * Contains 3 items: **Dashboard**, **Expenses**, **Settings**.
  * **Active State:** Solid `#FFFFFF` circular pill (`52px × 52px`) with `--text-on-white` (`#0B0D17`) icon.
  * **Inactive State:** Transparent background with `--text-muted` (`#6B7280`) outline icon.
* **Detached Action FAB (Scan Receipt):**
  * Size: `64px × 64px` circle (`9999px` radius).
  * Background: `--gradient-primary` (Purple-to-Blue gradient) with a soft outer glow (`0 8px 24px rgba(139, 92, 246, 0.4)`).
  * Icon: Crisp white receipt/scanner icon (`24px`).
  * *Interaction:* Single tap opens **Scan Receipt**; optional secondary button or long-press triggers **Add Expense Manually**.

### B. Header & Month Selector
* **Top Bar:** Left-aligned `Dashboard` title (`28px` Bold). Right-aligned circular icon button (`40px × 40px`, `--surface-interactive`) for quick "+ Add manually" or profile/currency switcher.
* **Month Selector:** Centered row with `<` and `>` circular ghost buttons (`36px × 36px`, `--surface-interactive`) flanking `December 2026` (`16px` SemiBold).

### C. Hero Spend Card ("Spent in December 2026")
Transforms the current flat blue card into a rich midnight-purple centerpiece.
* **Container:** `24px` radius, `24px` padding.
* **Background:** `linear-gradient(145deg, #2D1F63 0%, #1B1D36 60%, #16182B 100%)` with `1px solid --border-highlight`.
* **Content Hierarchy:**
  1. Label: `Spent in December 2026` (`13px`, `--text-secondary`).
  2. Amount: `EUR 277.40` (`36px` Bold, `#FFFFFF`, tabular-nums).
  3. Meta: `10 expenses · EUR` (`13px`, `--text-secondary`).
  4. Trend Row: Pill badge (`rgba(244, 63, 94, 0.15)` background, `#FDA4AF` text, `9999px` radius) showing `▲ 125.6% vs Nov 2026`, paired with `+EUR 154.45` in `--text-primary`.

### D. Category Breakdown & Donut Chart
* **Container:** `--surface-card`, `24px` radius, `1px solid --border-subtle`, `20px` padding.
* **Donut Chart:**
  * Track background: `rgba(255, 255, 255, 0.06)`.
  * Stroke width: `18px` with rounded line caps (`stroke-linecap: round`) and small `4px` gaps between segments for a refined, modern look.
  * Center text: `TOTAL` (`11px`, uppercase, tracking `0.08em`, `--text-secondary`) above `EUR 277.40` (`18px` Bold, `#FFFFFF`).
* **Category List Rows:**
  * Separated by `1px solid --border-subtle`.
  * **Left:** `40px × 40px` circular icon container with a `15%` opacity tint of the category color (e.g., `rgba(52, 211, 153, 0.15)` for Groceries) holding a clean vector icon.
  * **Middle:** Category title (`15px` SemiBold, `#FFFFFF`) over metadata (`74% · 6 entries`, `13px`, `--text-secondary`).
  * **Right:** Amount (`EUR 205.60`, `15px` SemiBold, `#FFFFFF`, tabular-nums).

### E. Buttons & Segmented Controls
* **Primary Button:** `--gradient-primary`, `#FFFFFF` text, `9999px` radius, `48px` height.
* **Secondary Button (e.g., "+ Add expense manually"):** `--surface-interactive`, `1px solid --border-subtle`, `#FFFFFF` text, `9999px` radius, `48px` height.
* **Segmented Control (for Expenses / Analytics views):** Dark pill track (`--surface-interactive`, `4px` padding) with a solid `#FFFFFF` active pill and `#0B0D17` text.

---

## 6. Migration Map (Current Light UI → New Dark UI)

| Current UI Element | New Design System Treatment |
| :--- | :--- |
| Light gray background (`#F3F4F6`) | Deep obsidian canvas (`#0B0D17`) with subtle purple radial ambient glow |
| Top 2 buttons (`Scan receipt` & `+ Add manually`) | Move **Scan receipt** to the detached glowing **FAB** next to the bottom pill nav; keep `+ Add manually` as a sleek secondary pill button or top-right `+` icon |
| Flat royal blue Hero Card | Deep violet-indigo gradient card with subtle purple rim border and translucent trend pill |
| White Category Card with raw emojis | Frosted dark card (`--surface-card`) with rounded-cap dark-mode donut chart and tinted vector icon badges |
| Full-width white Bottom Tab Bar | Floating dark pill dock (`Dashboard`, `Expenses`, `Settings`) with high-contrast white circular active indicator |