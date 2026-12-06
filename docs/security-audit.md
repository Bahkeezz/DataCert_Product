# DataCert Security & Production-Readiness Audit

Last Verified: 2026-12-06

## 1. Secrets & Repository Hygiene

- `.gitignore` excludes `.env`, `.env.local`, `.env.*` (keeping `!.env.example`), `docs/screenshots/`, `.venv/`, `node_modules/`, `.next/`, and `*.docx`.
- `.env.example` contains placeholder variable names only (`DATABASE_URL`, `AUTH_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`).
- Full codebase scan confirmed zero hardcoded database URLs, Resend keys, or `AUTH_SECRET` values, and zero server secrets exposed via `NEXT_PUBLIC_`.

## 2. Audit Findings & Mitigations

| # | Finding & Location | Severity | Status | Mitigation Applied |
|---|---|---|---|---|
| 1 | Missing HTTP security headers (`next.config.mjs`) | Medium | Fixed | Configured `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()` for `/:path*`. |
| 2 | Uncapped file upload size on multipart endpoints (`app/api/dqa-runs`, `app/api/form-checks`, `app/api/clearance`, `app/api/workbook-preview`) | High | Fixed | Added `validateUploadedFile()` in `lib/api-guards.js` enforcing a 10 MB cap (HTTP `413`) and rejecting missing or empty files (`400`). |
| 3 | Unvalidated UUID parameters and raw JSON parse errors (`app/api/*`) | Medium | Fixed | Added `isValidUuid()` and `parseJsonBody()` in `lib/api-guards.js` across API routes so invalid UUIDs or malformed JSON return plain-language HTTP `400` responses without leaking SQL errors or stack traces. |
| 4 | Approval token format & duplicate sign-off protection (`app/api/approvals/[token]/route.js`) | Medium | Fixed | Generated 16-byte random hex tokens (`32` hex chars), validated token hex format (`16` to `128` hex chars), bounded approver names, and made Operations approval idempotent once `ops_status = 'approved'`. |
| 5 | Legacy `xlsx` dependency vulnerabilities (`lib/spreadsheet.js`, `lib/form-checker.js`) | High | Fixed | Removed the legacy `xlsx` package and migrated all workbook parsing and Excel export logic to `exceljs`. |

## 3. Authentication & Data Isolation Verification

- Middleware (`middleware.js`) verifies the HTTP-only `datacert_session` JWT cookie on `/`, `/dqa-score`, `/form-checker`, `/clearance`, and `/history`, redirecting unauthenticated requests to `/login`.
- Every private API endpoint (`/api/dqa-runs`, `/api/dqa-runs/[id]/excel`, `/api/form-checks`, `/api/clearance`, `/api/kobo-preview`, `/api/workbook-preview`) enforces `getCurrentUser()` (`401` when unauthenticated) and scopes queries by `user_id`.
- Public approval links (`/approval/[token]` and `/api/approvals/[token]`) require an unguessable random `share_token` and expose no account credentials or server secrets.

## 4. Dependency Audit & Build Status

- `npm audit --omit=dev` reports 9 advisories (0 critical, 1 high in `postcss` via `next` requiring a breaking major upgrade to `next@16.5.0`, and 8 moderate in `glob`/`uuid` via `exceljs` requiring a breaking downgrade to `exceljs@3.4.0`). `npm audit fix --dry-run` shows no non-breaking automated fix.
- `npm run build` succeeds cleanly with exit code `0`.
