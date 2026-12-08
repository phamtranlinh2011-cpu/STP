# STP security and configuration audit — 2026-12-08

## Changes applied

- Removed the administrator username hint from the login placeholder. The form now uses a generic `Gmail hoặc tên người dùng` placeholder.
- Removed the hard-coded administrator username from bootstrap defaults and public documentation. `ADMIN_USERNAME` must be supplied in local `.env.local`.
- No literal bootstrap password was found in the project source. The password is read only from `ADMIN_PASSWORD` during one-time bootstrap.
- The provided Turnstile Site Key is placed in `.env.example`; Site Keys are public client identifiers.
- The Turnstile Secret Key remains blank in `.env.example` and must exist only in server-side `.env.local` and Vercel Environment Variables.
- Added `NEXT_PUBLIC_APP_URL=https://tdtu-phi.vercel.app` to the example environment.
- Added a development-only hostname allowance for `localhost` and `127.0.0.1`; production still checks the hostname against `NEXT_PUBLIC_APP_URL` or `VERCEL_URL`.
- Added a custom STP SVG wordmark and symbol, high-resolution PNG exports, and refreshed favicon. The TDTU mark remains small below the STP wordmark.
- Preserved `.gitignore` rules for `.env*` while allowing only `.env.example`.
- Updated Node documentation to match Node 22.x in `.nvmrc` and `package.json`.

## Secret-key handling

The Turnstile Secret Key previously pasted into the conversation is treated as exposed and is deliberately not copied into the project, `.env.example`, archive, or environment snippet. Rotate it from Cloudflare Turnstile → widget → Settings → Rotate Secret Key, then store the newly generated value in `TURNSTILE_SECRET_KEY` on the server. Cloudflare documents a two-hour overlap when rotating without immediate invalidation. Update the Vercel Production variable and redeploy during that window.

## Scans performed

- 35 TypeScript/TSX files parsed with the repository source-audit script.
- Local `@/` imports resolved; imported packages were declared in `package.json`.
- CSS parsed successfully with PostCSS.
- `package.json`, `tsconfig.json`, `firebase.json`, and `firestore.indexes.json` parsed as valid JSON.
- SVG logo and favicon files passed XML parsing.
- No occurrence of the previously supplied admin initial password, old Turnstile Secret Key, hard-coded admin username, or a PEM private-key block was found in the source tree.
- `.env.local` is not included in the release ZIP.

## Remaining deployment checks

- Add `tdtu-phi.vercel.app` and `localhost` (for local development) to the Cloudflare widget hostname list.
- Set the newly rotated `TURNSTILE_SECRET_KEY` in local `.env.local` and Vercel server environment variables. Never use a `NEXT_PUBLIC_` prefix for the secret.
- Test a real registration against Cloudflare Siteverify and the production Firebase project.
- Run `npm run typecheck`, `npm run lint`, and `npm run build` after installing the user's lockfile/dependencies. These commands were not run in this isolated source-audit environment.
- Run Firestore/Storage Rules tests against Firebase Emulator before storing real student data.

This is a source-level review, not a penetration test or proof that the deployed Vercel/Firebase environment is configured correctly.
