# STP security and configuration audit — 2026-12-08

## Changes applied

- Removed the administrator username hint from the login placeholder. The form now uses a generic `Gmail hoặc tên người dùng` placeholder.
- Removed the hard-coded administrator username from bootstrap defaults and public documentation. `ADMIN_USERNAME` must be supplied in local `.env.local`.
- No literal bootstrap password was found in the project source. The password is read only from `ADMIN_PASSWORD` during one-time bootstrap.
- Added `NEXT_PUBLIC_APP_URL=https://tdtu-phi.vercel.app` to the example environment.
- Added a development-only hostname allowance for `localhost` and `127.0.0.1`; production still checks the hostname against `NEXT_PUBLIC_APP_URL` or `VERCEL_URL`.
- Added a custom STP SVG wordmark and symbol, high-resolution PNG exports, and refreshed favicon. The TDTU mark remains small below the STP wordmark.
- Preserved `.gitignore` rules for `.env*` while allowing only `.env.example`.
- Updated Node documentation to match Node 22.x in `.nvmrc` and `package.json`.

## Secret-key handling

## Scans performed

- 35 TypeScript/TSX files parsed with the repository source-audit script.
- Local `@/` imports resolved; imported packages were declared in `package.json`.
- CSS parsed successfully with PostCSS.
- `package.json`, `tsconfig.json`, `firebase.json`, and `firestore.indexes.json` parsed as valid JSON.
- SVG logo and favicon files passed XML parsing.
- `.env.local` is not included in the release ZIP.

## Remaining deployment checks

- Add `tdtu-phi.vercel.app` and `localhost` (for local development) to the Cloudflare widget hostname list.
- Test a real registration against Cloudflare Siteverify and the production Firebase project.
- Run `npm run typecheck`, `npm run lint`, and `npm run build` after installing the user's lockfile/dependencies. These commands were not run in this isolated source-audit environment.
- Run Firestore/Storage Rules tests against Firebase Emulator before storing real student data.

This is a source-level review, not a penetration test or proof that the deployed Vercel/Firebase environment is configured correctly.
