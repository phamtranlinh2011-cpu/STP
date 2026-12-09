# STP deployment checklist

## Build and source

- [ ] Node.js 22.x is used locally and in CI.
- [ ] `bun install --frozen-lockfile` completes successfully.
- [ ] `bun run typecheck`, `bun run lint` and `bun run build` pass.
- [ ] Firebase Emulator Rules tests are run against the exact Rules deployed to production.
- [ ] GitHub Actions is green on the release commit.
- [ ] `.env.local`, service-account files, backups and generated build/cache files are excluded from Git.

## Firebase and Vercel

- [ ] Firebase Authentication Email/Password is enabled.
- [ ] Firestore and Storage are provisioned for the intended project/database.
- [ ] The `database` entry in `firebase.json` matches `firebase-applet-config.json` and `NEXT_PUBLIC_FIREBASE_DATABASE_ID`.
- [ ] Firestore Rules and indexes are deployed to that exact named database; Storage Rules are deployed to the configured bucket.
- [ ] `FIREBASE_SERVICE_ACCOUNT_JSON` is set only in server-side environments.
- [ ] `IDENTIFIER_HASH_SECRET` is a stable random secret of at least 32 characters.
- [ ] `GEMINI_API_KEY` is set server-side if the AI assistant is enabled.
- [ ] Firebase Web config values are set as `NEXT_PUBLIC_*` variables.
- [ ] Firebase Auth authorized domains include the production and required local domains.
- [ ] Terms/privacy contact and data-retention policies are reviewed.
- [ ] `/api/health` returns the expected configuration status after deployment.

## Authentication and administration

- [ ] Admin bootstrap is run once from a trusted environment.
- [ ] The first Super Admin verifies email and changes the temporary password.
- [ ] `ADMIN_PASSWORD` is removed from `.env.local` after bootstrap.
- [ ] Registration limits and username-login limits are checked in the server environment.
- [ ] Firestore TTL policies are enabled for `authLoginAttempts.expiresAt` and `authRegistrationAttempts.expiresAt`.
- [ ] AI endpoint is tested with an unauthenticated request, a suspended account, a 751-word message and a fourth daily request.
- [ ] Admin user suspension/reactivation is tested with non-admin accounts only.

## Data protection and operations

- [ ] A Firestore backup is made before production data migration.
- [ ] Backup archives are encrypted and stored outside source control.
- [ ] Restore is tested against a non-production Firebase project first.
- [ ] Alerting/budget alerts are configured in Google Cloud/Firebase.
- [ ] The limitations of Storage suspension enforcement are accepted or mitigated.
- [ ] DRL integration is not enabled until TDTU approves the source/method.
