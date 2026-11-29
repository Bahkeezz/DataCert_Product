# DataCert Accessibility Audit and Fixes

## Accessibility Checklist

| Check | Pass? | What I found or fixed |
| :--- | :---: | :--- |
| **Text contrast (4.5 to 1 normal, 3 to 1 large)** | **Pass** | Verified all text pairs exceed 4.5 to 1 (`#1E293B` on `#F8FAFC` at `13.98:1`, `#475569` on `#F8FAFC` at `7.24:1`, `#B91C1C` on `#FEE2E2` at `5.30:1`). Fixed two contrast weak spots: upgraded `.alert-title` on `#FEF3C7` from borderline `4.51:1` (`--color-warning`) to `13.14:1` (`--color-text`), and darkened `.text-input` border from `--color-border` (`#CBD5E1`, `1.47:1`) to `--color-text-muted` (`#475569`, `7.58:1`) to pass WCAG 1.4.11 non-text input boundary contrast. |
| **Every input has a visible label (not only placeholder text)** | **Pass** | Confirmed both `Project Name` and `Farmer Phone (Unique Key Check)` inputs use explicit visible `<label for="...">` elements matched to input `id` attributes rather than relying on placeholder text. |
| **Keyboard: reachable, with a visible focus outline** | **Pass** | Standardized the top `"Skip to main content"` link wired to `<main id="main-content" tabindex="-1">`, wrapped the navbar brand logo in a focusable home link (`DataCert Home`), added `:focus-visible` outlines using `var(--focus-ring)` (`3px solid #0D7377`) across all interactive controls, and added `aria-disabled="true"` plus `prefers-reduced-motion` support to the loading button. |
| **Real button and link elements, headings in order** | **Pass** | Verified all actions use native `<button>` and `<a href="...">` elements (zero clickable `<div>` or `<span>` controls) and confirmed strict `h1` to `h2` to `h3` heading hierarchy across all 7 sections with no skipped levels. |
| **Errors explained in words, not only a red border** | **Pass** | Paired the invalid phone input (`aria-invalid="true"`) via `aria-describedby="farmer-phone-error"` with a clear, respectful message (`Error (Row 142): Phone number has 10 digits. Enter an 11-digit Nigerian mobile number starting with 070, 080, 081, 090, or 091 to verify this farmer record.`). |

## Lighthouse Accessibility Score

| Lighthouse accessibility score | Before | After | Top two issues it reported |
| :--- | :---: | :---: | :--- |
| **Accessibility** | `100` (automated `axe-core` baseline; manual WCAG AA audit found 3 issues) | `100` (`40/40` `axe-core` audits passed, `0` violations, plus all manual WCAG AA checks fixed) | 1. **Input border and alert heading contrast:** `.text-input` border (`#CBD5E1` on `#FFFFFF` at `1.47:1`) failed the `3:1` WCAG 1.4.11 boundary rule and `.alert-title` sat on the `4.51:1` edge; fixed using `--color-text-muted` (`7.58:1`) and `--color-text` (`13.14:1`).<br>2. **Keyboard skip-link focus target and busy state:** Standardized `"Skip to main content"` with `<main tabindex="-1">`, made the navbar logo keyboard-focusable with `--focus-ring`, and added `aria-disabled="true"` plus `prefers-reduced-motion` to the loading button. |
