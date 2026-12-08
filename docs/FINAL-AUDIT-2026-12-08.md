# STP — Final source audit

Audit date: 2026-12-08  
Audited release: `STP-Security-Polished.zip` plus the fixes listed below.

## Fixes applied during this audit

1. `src/components/providers/app-provider.tsx`
   - Added a per-auth-event generation guard so a delayed profile request from a previous account cannot overwrite the current account's theme/locale/role state.
   - Changed `/api/account/sync` to run once per verified user session instead of on every Firebase ID-token refresh. Failed syncs can retry on a later token event.
2. `src/app/(workspace)/admin/page.tsx`
   - Fixed an auth-restoration race. The previous page checked `auth.currentUser` only once on mount and could incorrectly show “no permission” while Firebase was still restoring a valid admin session. It now waits for the shared `authLoading` state and reacts to user changes.
3. `.github/workflows/ci.yml`
   - Aligned GitHub Actions Node version to Node 22, matching `.nvmrc` and `package.json` (`engines.node: 22.x`).
4. `public/stp-logo.svg` and `public/stp-logo.png`
   - Removed an unnecessary red vertical line/dot from the wordmark SVG and regenerated its PNG export.
5. `scripts/audit-source.mjs`
   - Extended local import validation to check both `@/` aliases and relative imports, including stylesheet imports.
6. `scripts/bootstrap-admin.mjs`
   - Corrected the console message: the first login attempt sends the email verification message; bootstrap itself does not send mail.

## Checks that passed

- 67 files in the audited ZIP before the added audit report.
- 35 TypeScript/TSX files parsed by the TypeScript compiler API through `npm run audit:source` (the audit command was run using the globally installed TypeScript package).
- `@/` alias imports and relative imports resolved.
- Imported npm packages are declared in `package.json`.
- `package.json`, `tsconfig.json`, `firebase.json`, and `firestore.indexes.json` parsed as valid JSON.
- `.github/workflows/ci.yml` parsed as valid YAML.
- `src/app/globals.css` parsed with PostCSS.
- `scripts/bootstrap-admin.mjs` and `scripts/audit-source.mjs` passed `node --check`.
- `public/stp-logo.svg`, `public/stp-mark.svg`, and `src/app/favicon.svg` passed XML parsing.
- `public/stp-logo.png` and `public/stp-mark.png` are valid PNG files.
- The archive contains no `.env.local`, `node_modules`, `.next`, Firebase service-account JSON, PEM private-key block, supplied temporary admin username/password, or the Turnstile Secret Key previously pasted in chat.
- The Turnstile Site Key is present in `.env.example`; this key is public by design. `TURNSTILE_SECRET_KEY` remains blank and server-only.

## Not verified in this environment

- `npm install` was attempted but timed out because this environment could not reach the npm registry. Consequently `npm run typecheck`, `npm run lint`, and `npm run build` were not executed here. Syntax parsing is not a substitute for semantic TypeScript checking or a Next.js production build.
- There is no `package-lock.json` in this release archive. Generate it with `npm install` on the development machine and commit it so Vercel/CI use a reproducible dependency graph.
- The live Vercel URL could not be fetched from this environment, so deployment health was not verified.
- Firebase Authentication, Firestore/Storage Rules, App Check, Cloud Storage uploads, Turnstile Siteverify, email delivery, and admin bootstrap were not exercised against the real Firebase/Cloudflare projects.
- No Firebase Emulator Rules test suite is included yet.

## Remaining functional/security gaps

- `/api/drl/scan` intentionally returns HTTP 501 until TDTU-approved API/SSO/export access is confirmed. The page must not be presented as an operating scanner yet.
- The Admin page is still a permission-gated placeholder, not a working member/content management console.
- Forum currently supports listing and creating posts; comments, reactions, reports, moderation UI, and edit/delete flows are incomplete.
- News and Opportunities are read-only listings. There is no CMS/publishing UI or application workflow yet.
- Notifications are an empty state; no notification producer/delivery/read workflow exists.
- Profile is primarily read-only; profile editing and avatar upload UI are not implemented.
- Cloud Storage Rules exist, but upload UI is not implemented. Avatar and forum-image objects are publicly readable by the current Storage Rules; retain this only if those images are intended to be public.
- English translation is partial; many page-specific labels and descriptions remain Vietnamese.
- Registration is protected by server-verified Turnstile and unique Firestore claims, but it does not yet have an additional per-IP registration rate limit.
- Firestore TTL must be enabled manually for `authLoginAttempts.expiresAt`, as described in the deployment checklist.
- The current source validates name/student-ID formats and uniqueness; it does not prove student identity. A TDTU-approved data source or administrator review process is still required.
- Production setup must include the rotated Cloudflare Secret Key in server-side Vercel/local environment variables. The old key pasted in chat must not be reused.

## Deployment checklist before public launch

1. Rotate the exposed Cloudflare Turnstile Secret Key; set the new value only as `TURNSTILE_SECRET_KEY` in `.env.local` and Vercel. Keep `NEXT_PUBLIC_TURNSTILE_SITE_KEY` public.
2. Ensure the Turnstile widget allows `tdtu-phi.vercel.app` and `localhost` for local development.
3. Run `npm install`, commit the generated `package-lock.json`, then run `npm run audit:source`, `npm run typecheck`, `npm run lint`, and `npm run build` locally.
4. Run Firestore/Storage Rules tests using Firebase Emulator and verify Firebase Auth authorized domains/email templates.
5. Enable Firestore TTL on `authLoginAttempts.expiresAt` and configure Firebase budget alerts/backups.
6. Do not enable public student registration until auth, Turnstile, account-uniqueness, and authorization flows pass against the real Firebase project.
