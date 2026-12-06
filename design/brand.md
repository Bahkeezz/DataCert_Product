# DataCert Brand Sheet and Name Checks

## Brand Sheet

| Element | Details |
| :--- | :--- |
| **Three personality words** | **Clear, Dependable, Objective** (trusted by M&E and Project Officers like Sunday Amos who need exact, verifiable DQA scores before approving agent payments). |
| **Voice (3 Do lines)** | 1. **Do** use plain, direct sentences that explain what is wrong and how to fix it.<br>2. **Do** show exact numbers and row-level proof behind every score or warning.<br>3. **Do** speak calmly and respectfully, like a helpful M&E colleague. |
| **Voice (3 Don't lines)** | 1. **Don't** use heavy technical jargon without a plain explanation.<br>2. **Don't** blame or scold field agents in error messages.<br>3. **Don't** use vague errors like "Something went wrong" or hype words. |
| **Final product name and reason** | **DataCert.** Short, easy to remember, and clearly communicates certifying that field survey data is verified and ready for analysis and payment clearance. |
| **Logo direction** | Clean bold wordmark **"DataCert"** in Poppins Bold (`#0F172A` & `#206542` Forest Green) with a checkmark-shield icon in Forest Green (`#206542` / `#184D32`) and Olive accent (`#B3C03E`), paired with [`design/logo.svg`](logo.svg). |

## Name Checks

| Check | Result |
| :--- | :--- |
| **Easy to say and spell** | Yes, two short familiar words. |
| **Web search** | Datacert (Wolters Kluwer) is enterprise legal software and Datacert.ai is crypto intelligence. Neither is in M&E or agricultural field DQA, and DataCert is for internal organizational use. |
| **Domain check** | `datacert.com` and `datacert.ai` are taken. `getdatacert.com` is unregistered and available (verified via Verisign RDAP), and `datacert.ng` has no active website or DNS record. |
| **Social handle check** | `@datacert` is taken on GitHub, while `@getdatacert` is available on GitHub and shows no active public profiles on X, Instagram, or LinkedIn. |

## Colour Palette, Contrast Checks, and Typography

### Colour Palette

| Role | Hex | CSS Token | Notes |
| :--- | :--- | :--- | :--- |
| **Primary** | `#206542` | `--color-primary` | Extension Africa Forest Green for headings, brand mark, and primary buttons (hover: `#184D32`) |
| **Accent** | `#B3C03E` | `--color-accent` | Olive Green for subtle indicators, shield outline, and accent highlights (never small text on white) |
| **Background** | `#F8FAFC` | `--color-bg` | Clean light slate page background |
| **Surface** | `#FFFFFF` | `--color-surface` | Card, table, and form input surface |
| **Border** | `#E2E8F0` | `--color-border` | Crisp hairline structural border for cards, tables, and inputs (strong: `#CBD5E1`) |
| **Text** | `#0F172A` | `--color-text` | Primary body copy and labels (Muted: `#475569` / `--color-text-muted`) |
| **Success** | `#15803D` | `--color-success` | Certified / Green gate status text and icon (paired with `#DCFCE7` tint and label) |
| **Warning** | `#B45309` | `--color-warning` | Needs review / Amber gate status text and icon (paired with `#FEF3C7` tint and label) |
| **Error** | `#B91C1C` | `--color-error` | Flagged error / Red gate status text and icon (paired with `#FEE2E2` tint and label) |

### Contrast Checks

| Element | Foreground | Background | Ratio | Status and Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Body** | `#0F172A` | `#F8FAFC` | `17.16:1` | **Pass** (exceeds WCAG AA `4.5:1`) |
| **Heading** | `#206542` | `#F8FAFC` | `6.66:1` | **Pass** (exceeds WCAG AA `4.5:1`) |
| **Button** | `#FFFFFF` | `#206542` | `6.96:1` | **Pass** (exceeds WCAG AA `4.5:1`) |
| **Error** | `#B91C1C` | `#F8FAFC` | `6.18:1` | **Pass** (exceeds WCAG AA `4.5:1`) |

### Typography

| Property | Specification | CSS Tokens |
| :--- | :--- | :--- |
| **Font family** | Poppins (Google Fonts), fallback `system-ui, -apple-system, sans-serif` (with `tabular-nums` for numbers) | `--font-heading`, `--font-body` |
| **Weights** | `400` (Regular), `500` (Medium), `600` (SemiBold), `700` (Bold) | Standard semantic weights |
| **Body size and line-height** | Body `16px`, line-height `1.5` (headings line-height `1.25`) | `--text-md`, `--leading-normal`, `--leading-tight` |
| **Type scale** | `12, 14, 16, 20, 24, 32, 40 px` | `--text-xs` to `--text-3xl` |
