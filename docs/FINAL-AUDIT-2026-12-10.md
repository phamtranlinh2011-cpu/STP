# STP — Full Source Audit (10/12/2026)

## Scope and source

- Audited archive: `STP-Full-Audited-2026-12-10.zip` from the conversation Library.
- Extracted and inspected the project source, Firebase configuration, security rules, API routes, admin bootstrap, account-deletion worker, backup/restore scripts, search, package scripts and documentation.
- No production Firebase project was contacted and no GitHub/Vercel deployment was performed.

## Confirmed issues found and corrected in this audit

### 1. Critical Firebase deployment-target mismatch — fixed

The application client and Admin SDK use the named Firestore database `ai-studio-stp-720acbf5-9ae6-4904-9aa1-e53ec2dddd0a` (from `firebase-applet-config.json`), but the original `firebase.json` used the single-object Firestore config, which targets the default database. As a result, deploying the repository's Rules and indexes could target `(default)` rather than the database actually used by STP.

Changes:
- Changed `firebase.json` to the Firebase CLI multi-database array format.
- Bound `firestore.rules` and `firestore.indexes.json` to the exact named database used by the app.
- Updated English/Vietnamese deployment instructions to deploy `firestore,storage` and explicitly keep the runtime database ID, applet config and Firebase CLI target in sync.
- Added an automated unit test and source-audit check to detect this mismatch in future changes.

### 2. Account-deletion cleanup gaps — fixed

- The worker previously removed member-authored comments and materials without consistently cleaning reports that referred to those records.
- It also left bookmarks pointing at materials deleted with the member account.
- The worker now removes reports targeting authored comments/materials and bookmarks targeting authored materials before deleting those records.
- Reaction removal now re-reads each reaction document inside the same Firestore transaction before decrementing counters. This prevents a concurrently running/retried worker from decrementing post and member like counts twice for a reaction that another worker already removed.

The worker remains an irreversible operation and must only be exercised on staging until a complete deletion drill has been verified.

### 3. First Super Admin setup discoverability — fixed

Added the optional `ADMIN_EMAIL`, `ADMIN_USERNAME` and one-time `ADMIN_PASSWORD` entries to `.env.example`, with a warning to remove the temporary password after bootstrap. No actual credentials were added.

### 4. Generated build cache in the archive — fixed

Removed `tsconfig.tsbuildinfo` from the release source archive. It is generated compiler state, not source code.

## Checks performed in this environment

| Check | Result |
|---|---|
| ZIP extraction and archive integrity | PASS |
| Unit tests (`npm test`) | 7/7 PASS |
| TypeScript/TSX syntax parse using the installed TypeScript compiler API | 80 files, 0 parse errors |
| Relative and `@/` import path existence audit | 0 missing imports |
| `node --check` for repository `.mjs` scripts and test scripts | PASS |
| JSON parse (`package.json`, `firebase.json`, applet config, Firestore indexes, tsconfig and other JSON files) | PASS |
| Firebase CLI target vs app Firestore database ID | PASS |
| Release archive scan for `.env.local`, service-account/private-key files, `node_modules`, `.next` and `tsconfig.tsbuildinfo` | PASS — not included |

## Checks that could not be completed

The archive has no `node_modules`, and Firebase CLI is not installed in this environment. Network access to npm was unavailable in the previous installation attempt. Therefore these results are **not** available:

- Full `tsc --noEmit` typecheck with Next.js, React and Firebase types.
- ESLint.
- Next.js production build.
- Firestore and Storage Emulator Rules tests.
- Firebase Admin integration tests (register/login, account state, signed media, reactions, notifications, admin bootstrap, deletion, backup/restore).
- Browser/device testing and deployment verification on Vercel.

The direct `tsc --noEmit` attempt fails because the project dependencies/types are absent; its resulting JSX/module errors are not evidence of source-level type errors. Install the lockfile dependencies in Node.js 22/Bun environment and rerun the CI commands before release.

## Remaining known limitations / watch items

- The current code still defaults to `GEMINI_MODEL=gemini-3.5-flash` to preserve the requested setting. Check Google's current Gemini API model lifecycle before future upgrades; model availability/routing can change independently of this repository.
- Global Search is bounded to recent indexed records and depends on the index-sync API/reindex command.
- DRL scan remains HTTP 501 until an authorized TDTU integration is available.
- Notifications are in-app; outbound email and scheduled DRL reminders are not implemented as live services.
- Backup/restore must be tested on a separate staging project. Firestore restore is merge-based and does not remove documents absent from the backup.
- Account-deletion processing is irreversible; test only with disposable staging users and data.
- No public production deployment or Firebase configuration change was made by this audit.

## Release decision

**Source static audit: PASS with corrections applied. Production acceptance: NOT YET VERIFIED.**

Before production, install dependencies with the lockfile, run typecheck/lint/build, run Firebase Emulator Rules tests, verify the named database target in Firebase Console/CLI, and perform staging drills for media, Admin bootstrap, deletion and backup restore.
