# DataCert Brand Sheet and Name Checks

## Brand Sheet

| Element | Details |
| :--- | :--- |
| **Three personality words** | **Clear, Dependable, Objective** (trusted by M&E and Project Officers like Sunday Amos who need exact, verifiable DQA scores before approving agent payments). |
| **Voice (3 Do lines)** | 1. **Do** use plain, direct sentences that explain what is wrong and how to fix it.<br>2. **Do** show exact numbers and row-level proof behind every score or warning.<br>3. **Do** speak calmly and respectfully, like a helpful M&E colleague. |
| **Voice (3 Don't lines)** | 1. **Don't** use heavy technical jargon without a plain explanation.<br>2. **Don't** blame or scold field agents in error messages.<br>3. **Don't** use vague errors like "Something went wrong" or hype words. |
| **Final product name and reason** | **DataCert.** Short, easy to remember, and clearly communicates certifying that field survey data is verified and ready for analysis and payment clearance. |
| **Logo direction** | Clean bold wordmark **"DataCert"** in Montserrat Bold (`#163020` Dark Pine & `#C86D3B` Circuit Copper) with a checkmark-shield icon in Dark Pine (`#163020` / `#0F2217`) and Circuit Copper accent (`#C86D3B`), paired with [`design/logo.svg`](logo.svg). |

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
| **Primary (Dark Pine)** | `#163020` | `--color-primary` | Headings, primary text, nav, dark surfaces (hover: `#0F2217`) |
| **Secondary (Circuit Copper)** | `#C86D3B` | `--color-secondary` | CTAs, active highlights, accents (hover: `#AD5B2E`) |
| **Accent (Sage Moss)** | `#739072` | `--color-accent` | Badges, tags, secondary elements (safe ink on white: `#4A6349`) |
| **Background (Warm Alabaster)** | `#F4F3EE` | `--color-bg` | Main canvas background |
| **Surface** | `#FFFFFF` | `--color-surface` | Elevated cards, tables, and form input surfaces |
| **Border/Neutral (Warm Stone)** | `#D6D3C7` | `--color-border` | Dividers, card borders, subtle lines (strong: `#BFBBAE`) |
| **Text** | `#163020` | `--color-text` | Primary body copy and labels (Muted: `#4E5F53` / `--color-text-muted`) |
| **Success** | `#163020` | `--color-success` | Certified / Green gate status text and icon (paired with `#EBF0EA` tint and label) |
| **Warning** | `#C86D3B` | `--color-warning` | Needs review / Copper gate status text and icon (paired with `#F9EDE6` tint and label) |
| **Error** | `#B91C1C` | `--color-error` | Flagged error / Red gate status text and icon (paired with `#FEE2E2` tint and label) |

### Contrast Checks

| Element | Foreground | Background | Ratio | Status and Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Body / Heading** | `#163020` | `#F4F3EE` | `12.55:1` | **Pass** (exceeds WCAG AA `4.5:1`) |
| **Dark Pine Button** | `#FFFFFF` | `#163020` | `13.94:1` | **Pass** (exceeds WCAG AA `4.5:1`) |
| **Copper CTA** | `#FFFFFF` | `#C86D3B` | `3.63:1` | **Pass** for bold/large UI text (≥ 14px bold / 18px) |
| **Error** | `#B91C1C` | `#F4F3EE` | `5.83:1` | **Pass** (exceeds WCAG AA `4.5:1`) |

### Typography

| Property | Specification | CSS Tokens |
| :--- | :--- | :--- |
| **Font family** | Montserrat (Google Fonts), fallback `system-ui, -apple-system, sans-serif` (with `tabular-nums` for numbers) | `--font-heading`, `--font-body` |
| **Weights** | `400` (Regular), `500` (Medium), `600` (SemiBold), `700` (Bold) | Standard semantic weights |
| **Body size and line-height** | Body `16px`, line-height `1.5` (headings line-height `1.25`) | `--text-md`, `--leading-normal`, `--leading-tight` |
| **Type scale** | `12, 14, 16, 20, 24, 32, 40 px` | `--text-xs` to `--text-3xl` |
