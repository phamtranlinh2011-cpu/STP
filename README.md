# STP — Share Training Points

STP is an independent student-community web application built with Next.js 16, React, TypeScript and Firebase. It defaults to Vietnamese and light mode with a blue/red visual identity. STP is not an official TDTU website or a service operated by Ton Duc Thang University.

## Stack and requirements

- Next.js 16 App Router, React 19 and TypeScript
- Motion for React and Lucide icons
- Firebase Authentication, Cloud Firestore, Cloud Storage and Firebase Admin SDK
- Node.js 22.x; Bun is recommended because the repository includes `bun.lock`
- Firebase project with Email/Password Authentication, Firestore and Storage enabled

## Local development

1. Copy `.env.example` to `.env.local`.
2. Configure the Firebase Web App values in `NEXT_PUBLIC_FIREBASE_*`.
3. Put the Firebase Admin service account JSON on one line in `FIREBASE_SERVICE_ACCOUNT_JSON`.
4. Set a stable random `IDENTIFIER_HASH_SECRET` of at least 32 characters.
5. Set `GROQ_API_KEY` (and optional `GROQ_MODEL`) in the server environment—or configure the key via `/admin/monitoring`—to enable the server-side AI assistant. Keep the key server-only; never use a `NEXT_PUBLIC_` prefix.

```bash
bun install --frozen-lockfile
bun run dev
```

Open http://localhost:3000. `bun.lock` is present and synced with `package.json`; GitHub Actions CI uses Node.js 22 with `npm install --no-audit --no-fund` because no `package-lock.json` is committed.

## Implemented areas

- Home, DRL, Forum, News, Opportunities, Tools, Materials, Community Ranking, Profile, Settings, Notifications, Saved Items and Admin pages.
- Server-side Firebase registration with unique Gmail/username/student-ID claims, email verification and per-IP registration throttling.
- Authenticated AI chat with active-member verification, a Free-tier limit of 2 messages per user per Vietnam-local day (unlimited for Premium) and a 750-word message limit.
- Forum posts, comments, likes, owner edit/delete and member reports.
- Global search over up to 40 recent published records in each supported content collection.
- Saved content, member follows and a transparent contribution ranking.
- Admin moderation for materials, news, reports, notifications, tools and opportunities; Super Admin account status management.
- Server-side admin audit events, basic health/configuration endpoint and collection-count monitoring.
- Firestore backup and merge-only restore scripts.

## Firebase setup and deployment

1. Create a Firebase project and enable Email/Password Authentication, Firestore and Storage.
2. Configure the Firebase Web App and Admin service account in `.env.local`.
3. The app uses the named Firestore database configured in `firebase-applet-config.json`. `firebase.json` explicitly targets that same database for Rules and indexes. If you change `NEXT_PUBLIC_FIREBASE_DATABASE_ID`, update the `database` value in `firebase.json` too. Deploy the configured Firestore Rules, indexes and Storage Rules:

```bash
firebase login
firebase use --add
firebase deploy --only firestore,storage
```

4. Add the Vercel production domain to Firebase Authentication's authorized domains.
5. Add the required environment variables to Vercel and deploy.
6. GitHub Actions runs Node.js 22 (`npm install --no-audit --no-fund`), TypeScript typecheck, ESLint (including Firestore rules), source audit, unit tests, production build, and Firestore/Storage Rules emulator tests (`npm run test:rules` with Java 21) on pushes and pull requests to `main`.

## First Super Admin

No administrator credentials are embedded in source. Set `ADMIN_EMAIL`, `ADMIN_USERNAME`, a one-time `ADMIN_PASSWORD`, the stable `IDENTIFIER_HASH_SECRET` and Firebase Admin service account in `.env.local`, then run:

```bash
npm run admin:bootstrap
```

Verify the administrator email, sign in, change the temporary password immediately and remove `ADMIN_PASSWORD` from `.env.local`. Never commit `.env.local`, service-account JSON, passwords or secrets.

## Firestore backup and restore

Create a local snapshot:

```bash
npm run backup:firestore
```

Restore is merge-only and requires the intended project ID to match the backup plus explicit confirmation:

```bash
CONFIRM_RESTORE=YES node --env-file=.env.local scripts/restore-firestore.mjs backups/backup-file.json
```

Backups may contain private student records. Store them encrypted and outside source control.

## Important boundaries

- The DRL scan endpoint remains HTTP 501 until an integration method approved by TDTU is available. STP does not request or store the university portal password.
- The community ranking is based on contributions to STP and is not an official TDTU training-points result.
- Search is bounded to recent published records; recommendations are rule-based from saved categories, not a machine-learning model.
- Monitoring currently provides process health/configuration and collection counts, not full APM, tracing or external uptime monitoring.
- Storage Rules cannot currently enforce Firestore account suspension against every already-issued Storage token. Revoke sessions and review Storage access when suspending a user.
- Student identity cannot be proven by format/duplicate checks alone; real verification requires an approved university source or manual review.
- Firestore/Storage Rules emulator tests run in GitHub Actions CI (`test:rules`); production verification must still be run with real project credentials before public launch.

See `README-VI.md`, `docs/SECURITY.md`, `docs/DRL-INTEGRATION.md` and `docs/DEPLOYMENT-CHECKLIST.md` for detailed instructions.
