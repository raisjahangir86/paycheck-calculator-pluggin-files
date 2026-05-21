# 📘 Paycheck Calculator Plugin — Operating Manual

> **Version:** 1.0.1 | **Tax Year:** 2026 | **Platform:** WordPress 6.x+
> **Last Updated:** May 2026

---

## Table of Contents

1. [Plugin Overview](#1-plugin-overview)
2. [File Structure at a Glance](#2-file-structure-at-a-glance)
3. [The Master Shortcode Directory](#3-the-master-shortcode-directory)
   - [Shortcode 1 — Main Calculator Engine](#shortcode-1--main-calculator-engine)
   - [Shortcode 2 — State Calculators List](#shortcode-2--state-calculators-list)
   - [Shortcode 3 — All Calculators Grid](#shortcode-3--all-calculators-grid)
   - [Shortcode 4 — Tax Rates Factsheet](#shortcode-4--tax-rates-factsheet)
4. [How to Update Tax Rates for a New Year](#4-how-to-update-tax-rates-for-a-new-year)
5. [Adding a New State](#5-adding-a-new-state)
6. [Troubleshooting & Best Practices](#6-troubleshooting--best-practices)
7. [Developer Reference](#7-developer-reference)

---

## 1. Plugin Overview

The **Paycheck Calculator Plugin** is a self-contained, 50-state-capable WordPress plugin that calculates a user's net take-home pay after all federal, state, and local taxes. It requires **zero third-party libraries** — no jQuery, no external API calls, and no data is ever sent to a server.

The plugin is built on three layers that work together:

| Layer | File | Responsibility |
|---|---|---|
| **Data** | `states/*.json` | Stores all tax brackets, rates, and limits for each state and federal rules |
| **Logic** | `runtime.js` | Pure JavaScript calculation engine — reads JSON, applies tax rules, returns results |
| **UI** | `ui-handler.js` + `style.css` | Renders the form, handles user interactions, and styles the entire output |
| **WordPress Glue** | `paycheck-calculator.php` | Registers shortcodes, enqueues assets, and injects the correct state JSON |

**The result:** A site owner or developer only ever needs to paste a shortcode. The plugin loads the correct state's JSON, passes it securely to the JavaScript engine, and renders a fully styled, interactive calculator — all without touching the WordPress database or any external service.

---

## 2. File Structure at a Glance

```
paycheck-calculator/
│
├── paycheck-calculator.php   ← Plugin entry point. Shortcode registration & asset enqueueing.
├── runtime.js                ← The "God Engine" — all tax calculation logic lives here.
├── ui-handler.js             ← All DOM interaction, rendering, charts, and UI state.
├── style.css                 ← All plugin CSS. Fully self-contained, theme-independent.
├── DESIGN.md                 ← UI/UX design decisions for developers.
│
├── states/                   ← ⭐ The data folder you will edit for annual updates.
│   ├── _federal.json         ← Federal tax rules (brackets, FICA, standard deductions, etc.)
│   ├── illinois.json         ← Illinois state-specific tax rules.
│   └── [state-name].json     ← Add more states here, one file per state.
│
└── tools/
    └── template.html         ← The raw HTML template for the calculator UI.
```

> [!IMPORTANT]
> **The `states/` folder is the only thing a non-developer should ever need to edit.** Everything else is code — do not modify other files unless you are a developer.

---

## 3. The Master Shortcode Directory

> [!NOTE]
> **Note for the Elementor Developer:** Every shortcode listed below already has its complete CSS and design hardcoded inside the plugin's `style.css` file. Your **only job** is to paste the shortcode into an Elementor **Shortcode widget** or **Text widget** (with shortcode support enabled). **Do not add any custom Elementor styling, custom CSS, or padding overrides** to the widget column containing a calculator shortcode — this will conflict with the plugin's self-contained layout system.

---

### Shortcode 1 — Main Calculator Engine

**`[paycheck-calculator]`**

This is the primary shortcode. It renders the full, interactive paycheck calculator for a specific US state.

#### Full Syntax

```
[paycheck-calculator state="illinois"]
```

### ⭐ Elementor Ready-to-Paste Cheat Sheet (Bana-Banaya Shortcodes)
Aapka Elementor developer neeche diye gaye codes ko **directly copy** karke Elementor ke **Shortcode Widget** ya **Text Editor** me paste kar sakta hai. 

> 💡 **Tip:** Agar aapko kisi dusre state ka calculator banana hai, to shortcode me `state="illinois"` ki jagah us state ka naam likh den (jaise `state="california"` ya `state="texas"`).

#### 1. Main Paycheck Calculators (All Modes)

| Calculator Variant | Ready-to-Copy Shortcode | Description / Kab Use Karein |
|---|---|---|
| 💵 **Annual Salary Mode (Default)** | `[paycheck-calculator state="illinois" mode="annual"]` | User apni saalana tankhwah (Annual Salary) daal kar calculate karega. |
| ⏱️ **Hourly Wage Mode** | `[paycheck-calculator state="illinois" mode="hourly"]` | User apna per-hour rate aur haftawar hours daal kar calculate karega. |
| 🔄 **Reverse Calculator (Desired Net)** | `[paycheck-calculator state="illinois" mode="reverse"]` | User apni marzi ki take-home pay daalega, aur calculator bataega ke gross salary kitni honi chahiye. |

#### 2. Pre-Configured Advanced Calculators (Pre-Selected Options)

| Pre-Selected Combination | Ready-to-Copy Shortcode | Use Case |
|---|---|---|
| 🤵 **Single Filer + Bi-Weekly Pay** | `[paycheck-calculator state="illinois" mode="annual" filing="single" frequency="bi-weekly"]` | Renders the Annual calculator with "Single" and "Bi-Weekly" already selected. |
| 🧑‍⚖️ **Married Joint + Monthly Pay** | `[paycheck-calculator state="illinois" mode="annual" filing="married" frequency="monthly"]` | Renders the Annual calculator with "Married Filing Jointly" and "Monthly" already selected. |
| ⏱️ **Hourly + Weekly Pay** | `[paycheck-calculator state="illinois" mode="hourly" frequency="weekly"]` | Renders the Hourly calculator with "Weekly" pay frequency already selected. |

#### 3. Grid & Directory Link Shortcodes

| Shortcode Type | Ready-to-Copy Shortcode | Description / Kab Use Karein |
|---|---|---|
| 🗺️ **State Specific Variants Grid** | `[state_calculators state="illinois"]` | Illinois ke saare variant calculators (Hourly, Annual, Reverse) ka links grid banata hai. |
| 📊 **Tax Factsheet (With State Data)** | `[tax_rates_factsheet year="2026" state="illinois"]` | Federal aur Illinois dono ke current tax brackets aur standard deductions ki tables display karega. |
| 🌐 **Universal US Directory Grid** | `[all_calculators]` | Poore website ke saare states aur unke sub-calculators ki master grid directory banata hai. |

---

#### All Attributes

| Attribute | Required? | Default | Accepted Values | Description |
|---|---|---|---|---|
| `state` | ✅ **Yes** | *(none)* | Any state slug (e.g., `illinois`, `texas`, `new-york`) | Tells the plugin which state's JSON file to load. The slug must exactly match the filename inside the `states/` folder (without `.json`). |
| `mode` | No | `annual` | `annual`, `hourly`, `reverse` | Sets which income input mode is active when the page loads. |
| `filing` | No | *(blank — user chooses)* | `single`, `married`, `married_separate`, `head` | Pre-selects a filing status for the user. |
| `frequency` | No | *(blank — user chooses)* | `weekly`, `bi-weekly`, `semi-monthly`, `monthly`, `quad-weekly`, `quarterly`, `annually` | Pre-selects a pay frequency for the user. |

#### Usage Examples

```
[paycheck-calculator state="illinois"]

[paycheck-calculator state="illinois" mode="hourly"]

[paycheck-calculator state="illinois" mode="annual" filing="single" frequency="bi-weekly"]
```

#### What It Outputs

A fully interactive calculator card containing:
- Income input (Annual Salary, Hourly Wage, or Reverse/Desired Net mode)
- Pay frequency selector, bonus, commission, and tips fields
- Tax information section (Filing Status, dependents, W-4 adjustments)
- Advanced Options accordion (Pre-tax deductions, Post-tax deductions, YTD figures)
- Tax Savings Simulator slider
- Calculate / Reset / Share buttons
- Results section with a net pay hero card, detailed tax breakdown table, pie chart, bar chart, and line chart

#### Elementor Developer Notes

- Place this shortcode inside a **full-width column** or a column that is at least **600px wide** on desktop.
- ⚠️ **Do NOT** place this shortcode inside an Elementor column that has `overflow: hidden`, `position: absolute`, or a fixed pixel height set on the column. This will clip the results section.
- The plugin handles its own responsive stacking at `768px` and `480px` breakpoints automatically.
- The calculator's background, card shadows, input styles, button colors (primary green `#16A34A`), and tooltip circles are **all pre-styled**. Do not override them with Elementor's custom CSS fields.

---

### Shortcode 2 — State Calculators List

**`[state_calculators]`**

Outputs a responsive grid of styled micro-card links pointing to individual calculator posts for a specific state. Useful for a state's "hub" page to link to all available calculator variants (hourly, annual, reverse).

#### Full Syntax

```
[state_calculators state="illinois"]
```

#### All Attributes

| Attribute | Required? | Default | Accepted Values | Description |
|---|---|---|---|---|
| `state` | ✅ **Yes** | *(none)* | Any state name matching the `state_name` post meta | Filters calculators to display only those belonging to this state. |
| `mode` | No | *(all modes)* | `main`, `hourly`, `annual`, `reverse` | If provided, shows only calculators of that specific mode. |

#### Usage Examples

```
[state_calculators state="illinois"]

[state_calculators state="illinois" mode="hourly"]
```

#### What It Outputs

A `<div class="pc-state-link-grid">` containing one `<a class="pc-state-card">` anchor per published Calculator post that matches the state filter. Each card displays the post title and links to the post permalink.

**Visual design:** White card, `8px` border radius, gray border. On hover: border and text turn green (`#16A34A`), with a soft green glow — no layout shift.

#### Elementor Developer Notes

- Drop this shortcode into any Elementor **Shortcode widget**. The grid is fully self-contained and responsive (2-column on tablet, 1-column on mobile).
- This shortcode reads from **WordPress custom post type data** (the `calculator` post type). Ensure Calculator posts exist and are published before using this shortcode.

---

### Shortcode 3 — All Calculators Grid

**`[all_calculators]`**

Outputs a large, grouped grid showing **all calculators for all states**. Best used on a main directory or sitemap page. Each state gets its own card showing the state name (linked to its main calculator) plus sub-links for Hourly, Annual, and Reverse variants if they exist.

#### Full Syntax

```
[all_calculators]
```

> This shortcode takes **no attributes**. It automatically discovers all published Calculator posts grouped by their assigned State taxonomy.

#### What It Outputs

A `<div class="pc-card-grid">` containing one `<div class="pc-state-card">` per state, each including:
- A bold state name linked to the main calculator (`<h3 class="pc-card-header">`)
- Sub-links for Hourly / Annual / Reverse calculators where available (`<div class="pc-card-sublinks">`)

#### Elementor Developer Notes

- Place in any full-width or wide Elementor section. The grid uses `auto-fill` columns and wraps gracefully on all screen sizes.
- Requires at least one published Calculator post assigned to at least one State taxonomy term. If no posts exist, it outputs a friendly "No calculators found" message.

---

### Shortcode 4 — Tax Rates Factsheet

**`[tax_rates_factsheet]`**

Outputs a styled, enterprise-grade reference document showing all current federal (and optionally, state) tax rates, brackets, FICA rates, and statutory limits. Ideal for informational pages, blog posts, or resource hubs.

#### Full Syntax

```
[tax_rates_factsheet]

[tax_rates_factsheet year="2026"]

[tax_rates_factsheet year="2026" state="illinois"]
```

#### All Attributes

| Attribute | Required? | Default | Accepted Values | Description |
|---|---|---|---|---|
| `year` | No | `2026` | Any 4-digit year string | Used as a display label in the heading only (e.g., "Federal Tax Rates Factsheet (2026)"). It does not filter data. |
| `state` | No | *(blank — federal only)* | Any state slug matching a file in `states/` (e.g., `illinois`) | If provided, appends a second section showing the state's tax type, rate, and personal allowances after the federal section. |

#### Usage Examples

```
[tax_rates_factsheet]

[tax_rates_factsheet year="2027"]

[tax_rates_factsheet year="2026" state="illinois"]
```

#### What It Outputs

A series of styled `<table class="pc-data-table">` elements covering:
1. **Standard Deduction** by filing status
2. **FICA** — Social Security rate & wage base, Medicare rate & Additional Medicare threshold
3. **Other Federal Limits** — 401(k) limit, Dependent Credit, Supplemental withholding rates
4. **Federal Tax Brackets** — All four filing status bracket tables
5. *(Optional)* **State Tax Summary** if the `state` attribute is provided

All numeric and percentage columns use a monospace font (`Roboto Mono`) and are right-aligned for professional readability.

#### Elementor Developer Notes

- Wrap this shortcode in a container with a reasonable max-width (800–1100px) for best readability.
- On mobile, the tables automatically switch to horizontally scrollable mode — no overflow clipping.
- All table styles are pre-built. Do not add Elementor Table widget styling on top.

---

## 4. How to Update Tax Rates for a New Year

> [!IMPORTANT]
> This is the **most common maintenance task**. Every January, the IRS releases new federal tax brackets, FICA wage bases, and standard deductions. This section tells you exactly which numbers to change and where.

### Step 1 — Locate the Tax Data Files

Using your FTP client (FileZilla), cPanel File Manager, or your host's file editor, navigate to:

```
/wp-content/plugins/paycheck-calculator/states/
```

You will see files like:
- `_federal.json` — Contains **all federal tax rules**. Update this every year.
- `illinois.json` — Contains **Illinois-specific tax rules**. Only update if Illinois changes its rates.
- *(one file per state you have added)*

### Step 2 — Download and Open `_federal.json`

Download `_federal.json` to your computer. Open it with **Notepad++**, **VS Code**, or any plain text editor.

> ⚠️ **Never open JSON files in Microsoft Word or Google Docs.** Those programs add hidden formatting that will corrupt the file.

### Step 3 — Understand the JSON Structure

Here is an annotated example of the key sections you will update:

```json
{
  "year": 2026,                     ← Change this to the new year (e.g., 2027)

  "STANDARD_DEDUCTION": {
    "single":           16100,      ← Update to new IRS standard deduction for Single filers
    "married":          32200,      ← Update for Married Filing Jointly
    "married_separate": 16100,      ← Update for Married Filing Separately
    "head":             24150       ← Update for Head of Household
  },

  "SS_RATE": 0.062,                 ← Social Security tax rate (usually stays at 6.2%)
  "SS_WAGE_BASE": 184500,           ← ⭐ This changes almost every year. Update to new IRS limit.
  "MEDICARE_RATE": 0.0145,          ← Medicare rate (usually stays at 1.45%)

  "FEDERAL_BRACKETS": {
    "single": [
      { "min": 0,      "max": 11925,  "rate": 0.10 },   ← 10% bracket: income from $0 to $11,925
      { "min": 11925,  "max": 48475,  "rate": 0.12 },   ← 12% bracket: income from $11,925 to $48,475
      { "min": 48475,  "max": 103350, "rate": 0.22 },   ← etc.
      { "min": 103350, "max": 197300, "rate": 0.24 },
      { "min": 197300, "max": 250525, "rate": 0.32 },
      { "min": 250525, "max": 626350, "rate": 0.35 },
      { "min": 626350, "max": null,   "rate": 0.37 }    ← The top bracket always has "max": null
    ]
    ← Repeat the same structure for "married", "married_separate", and "head"
  },

  "STATUTORY_LIMITS": {
    "MAX_401K_ANNUAL": 24500        ← ⭐ 401(k) contribution limit — changes most years
  }
}
```

### Step 4 — Make Only Number Changes

**Safe to change:** Numbers after the `:` symbol (e.g., `16100`, `184500`, `0.062`).

**Never change:**
- The key names in quotes (e.g., `"SS_WAGE_BASE"`, `"single"`, `"min"`) — these are used by the calculation engine.
- The structure: braces `{}`, brackets `[]`, commas `,`, or colons `:`.
- Any value to `null` unless instructed — `null` specifically means "no upper limit" and is used only for the top tax bracket's `"max"` value.

### Step 5 — Validate Before Uploading

Before uploading, paste the entire contents of your edited file into **[jsonlint.com](https://jsonlint.com)**. Click "Validate JSON". If it says **"Valid JSON"**, the file is safe to upload. If it shows an error, find the highlighted line and look for a missing comma or bracket.

### Step 6 — Upload and Clear Cache

1. Upload the updated `_federal.json` back to the `states/` folder (overwrite the old file).
2. In your WordPress dashboard, go to your caching plugin (e.g., LiteSpeed Cache, WP Rocket) and click **Purge All** or **Clear Everything**.
3. Open a calculator page in a private/incognito browser window and verify the new numbers appear in the results.

---

## 5. Adding a New State

To add a new state (e.g., Texas), create a new file called `texas.json` in the `states/` folder. Use `illinois.json` as your template:

```json
{
  "stateName": "Texas",
  "stateSlug": "texas",
  "year": 2026,
  "state": {
    "type": "none"
  }
}
```

**`type` values explained:**

| `type` | Meaning | Additional Fields Needed |
|---|---|---|
| `"none"` | State has no income tax (e.g., Texas, Florida) | None |
| `"flat"` | Single flat tax rate on all income (e.g., Illinois at 4.95%) | Add `"rate": 0.0495` |
| `"brackets"` | Progressive brackets like federal (e.g., California) | Add a `"brackets"` object with `head`, `single`, `married` arrays |

After creating the JSON file, create a Calculator post in WordPress, set the `state_name` meta field to `texas`, and the plugin will automatically use the new file.

---

## 6. Troubleshooting & Best Practices

### ✅ Quick Checklist for Site Owners

#### Problem: The calculator looks ugly — plain HTML inputs, no colors, no styling

**Root cause:** WordPress or your hosting provider's caching system is serving the old, cached version of `style.css`.

**Fix (in order):**
1. Go to your caching plugin dashboard and click **Purge All** / **Clear All Cache**.
2. Go to **Elementor → Tools → General** and click **Regenerate Files & Data**.
3. Open the page in an **Incognito / Private browser window** (`Ctrl+Shift+N` in Chrome).
4. On the page, hold `Ctrl` and press `F5` (**hard refresh**) to bypass your local browser cache.
5. If using Cloudflare, log into your Cloudflare dashboard and click **Purge Everything** under Caching.

---

#### Problem: The calculator is there but the blue ⓘ tooltip icons look wrong / stretched

**Root cause:** The WordPress theme's global `button` or `span` CSS is overriding the plugin's tooltip circle styles.

**Fix:** This is handled automatically by the plugin's high-specificity CSS. If you still see it, it is a **caching issue** — follow the cache-clearing steps above. Do not attempt to override tooltip styles in Elementor.

---

#### Problem: The results section overlaps the input fields (floating gray text visible)

**Root cause:** The Elementor column containing the calculator shortcode has a fixed height or `overflow: hidden` set, which clips the hidden results section and causes its absolute-positioned placeholder text to escape.

**Fix:** In the Elementor column settings that contains the `[paycheck-calculator]` shortcode:
- Set **Min Height** to **none** (blank/empty).
- Set **Overflow** to **default** or **visible** (not hidden).
- Do not set a fixed pixel height on the column.

---

#### Problem: On mobile, inputs overflow the screen / horizontal scroll bar appears

**Root cause:** The Elementor section or column has a fixed pixel width or `padding` that prevents the plugin's fluid grid from collapsing correctly.

**Fix:**
- In the Elementor section settings, set **Width** to **Full Width** or **Boxed with 0 padding**.
- In the column, set **padding to 0** on mobile. The plugin applies its own internal mobile padding (`12px`).

---

#### Problem: `[state_calculators]` shows "No calculators available"

**Root cause:** No `calculator` post type posts exist with a `state_name` meta value matching the `state` attribute you used.

**Fix:**
1. Go to **WordPress Dashboard → Calculators** (the custom post type).
2. Check that posts exist, are **Published**, and have the correct `state_name` meta value set (e.g., `illinois` — all lowercase, matching the JSON filename).

---

#### Problem: Tax factsheet shows "⚠ Error: Federal tax data file not found"

**Root cause:** The `states/_federal.json` file is missing from the server.

**Fix:** Re-upload `_federal.json` to `/wp-content/plugins/paycheck-calculator/states/` via FTP. This file must always be present.

---

### ⚠️ Important Warnings

> [!WARNING]
> **Do not place `[paycheck-calculator]` inside an Elementor widget with a fixed pixel height.** The results section expands dynamically after a calculation is run. A fixed height will clip the charts and data tables.

> [!WARNING]
> **Do not add the same state shortcode twice on the same page.** Each `[paycheck-calculator]` instance is designed to be the only calculator on a page. Multiple instances will share the same DOM IDs and cause JavaScript conflicts.

> [!CAUTION]
> **Never edit `runtime.js` or `ui-handler.js` unless you are a senior JavaScript developer.** These files contain 150,000+ characters of tax calculation logic. An incorrect edit will silently produce wrong tax calculations with no visible error.

---

## 7. Developer Reference

### Asset Handles

WordPress registers the plugin's assets under these handles. Use these if you need to dequeue or conditionally load them:

| Handle | Type | Description |
|---|---|---|
| `pc-calculator-style` | CSS | The main `style.css` file |
| `pc-runtime` | JS (footer) | The calculation engine (`runtime.js`) |
| `pc-ui-handler` | JS (footer) | The UI handler (`ui-handler.js`) — depends on `pc-runtime` |

### CSS Class Reference (for Elementor Developer)

These classes are output by the plugin's shortcodes. **Do not remove or rename them.**

| Class | Element | Used By |
|---|---|---|
| `.pc-calculator-wrapper` | Main wrapper `<div>` | `[paycheck-calculator]` |
| `.pc-state-link-grid` | Grid wrapper | `[state_calculators]` |
| `.pc-state-card` | Individual card `<a>` or `<div>` | `[state_calculators]`, `[all_calculators]` |
| `.pc-card-grid` | Full directory grid | `[all_calculators]` |
| `.pc-card-header` | State name heading | `[all_calculators]` |
| `.pc-card-sublinks` | Hourly/Annual/Reverse sub-links | `[all_calculators]` |
| `.pc-data-table` | Styled data table | `[tax_rates_factsheet]` |
| `.pc-num-col` | Right-aligned monospace column | `[tax_rates_factsheet]` |

### Version Bump (for Cache Busting After Updates)

When you update any CSS or JS file, increment the version string in `paycheck-calculator.php` at **line 27**:

```php
$version = '1.0.1'; // ← Change to '1.0.2', '1.1.0', etc. after each update
```

This forces WordPress to append a new `?ver=` query string to all asset URLs, which instructs browsers and CDNs to download fresh copies instead of using the old cached versions.

---

*This documentation was generated on May 2026 and reflects plugin version 1.0.1. Keep this file updated whenever shortcodes, attributes, or JSON structures change.*
