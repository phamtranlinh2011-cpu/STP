# STP — Security, Search and UX Operations

This document covers the security, backup, deletion, search-index and quality workflows added to the project. Run destructive actions only after reviewing the target Firebase project.

## Required server environment

Configure these values in `.env.local` for local administration and in the hosting provider's server environment for the application:

- `FIREBASE_SERVICE_ACCOUNT_JSON`: service-account JSON with the least-privilege permissions needed by Admin SDK operations.
- `IDENTIFIER_HASH_SECRET`: a high-entropy secret of at least 32 characters, used for identifier claims and deletion receipts.
- `STP_BACKUP_ENCRYPTION_KEY`: a dedicated 32-byte key encoded as 64 hex characters or 32-byte Base64. Generate with `npm run backup:key`. Keep it separate from backup files and source control.
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`: the exact bucket name.
- `NEXT_PUBLIC_FIREBASE_DATABASE_ID`: the STP named Firestore database ID, or omit it only when STP intentionally uses `(default)`.

Never commit `.env.local`, service-account JSON, encryption keys, backups or checksum sidecars.

## Storage hardening rollout

The client SDK is intentionally denied direct Storage access by `storage.rules`. Uploads and signed reads go through authenticated server endpoints. Storage Rules cannot inspect the STP named Firestore database, so active-account and privacy checks are performed by the API before signing media URLs.

1. Deploy the application source containing `/api/media/upload` and `/api/media/sign` before enforcing the deny-all Storage Rules. This prevents the old client SDK from breaking while the new API is not yet live.
2. Back up Firestore and Storage before migrating existing media.
3. Run `npm run harden:storage:dry` and review every warning. Resolve missing or owner/path mismatches before proceeding.
4. Apply the migration only after review: `npm run harden:storage:apply`. This converts recognized Firebase download URLs to owned object paths and removes `firebaseStorageDownloadTokens`, revoking old public download links.
5. Deploy the updated `storage.rules` and confirm profile and Forum images load through signed URLs.

The signed media URLs expire after a short period. A page reload obtains fresh URLs. Do not copy signed URLs into permanent Firestore fields; store Storage object paths instead.

## Search indexing

After deploying Global Search for the first time, run `npm run reindex:search` with the intended Firebase Admin credentials and Firestore database configured. This indexes existing published records in News, Opportunities, Tools, Materials and Forum. New or updated records are indexed by the associated application flows. Re-run the command after bulk imports or manual content edits performed outside the application.

## Encrypted Firestore and Storage backups

Generate and retain the encryption key separately:

```sh
npm run backup:key
```

Copy the generated value to `STP_BACKUP_ENCRYPTION_KEY` in a secure secret manager. Then create backups:

```sh
npm run backup:firestore
npm run backup:storage
npm run verify:backup -- backups/<firestore-file>.stpbackup
npm run verify:storage-backup -- backups/<storage-file>.stpstorage
```

Both backups are encrypted with AES-256-GCM and have SHA-256 sidecars. The Storage backup has a safety ceiling of 10,000 objects and 100 MB uncompressed. Use a managed bucket-export solution for larger buckets.

Restore commands are dry-run by default:

```sh
npm run restore:firestore -- backups/<firestore-file>.stpbackup
npm run restore:firestore -- backups/<firestore-file>.stpbackup --confirm
npm run restore:storage -- backups/<storage-file>.stpstorage
npm run restore:storage -- backups/<storage-file>.stpstorage --confirm
```

Storage restore skips objects that already exist. Add `--overwrite` together with `--confirm` only when replacement is intended. Firestore restore merges backed-up documents and does not delete records absent from the backup.

**Coverage limitation:** these scripts back up Firestore documents and Cloud Storage objects. They do not back up Firebase Authentication users, password hashes, provider credentials, scheduled jobs, hosting configuration or third-party secrets. Maintain a separate tested recovery plan for Firebase Authentication and project configuration. A backup is not considered production-ready until a restore has been tested in a separate staging project.

## Account deletion

A member submits an authenticated deletion request. Admins may review or reject; only a Super Admin may approve. Approval queues the request. Processing is a separate irreversible worker action:

```sh
npm run process:account-deletions -- --confirm
```

The script refuses to run unless the operator explicitly passes `--confirm` (or sets `CONFIRM_ACCOUNT_DELETIONS=YES`) and a valid `IDENTIFIER_HASH_SECRET` is configured. Do not add `--confirm` to the package script itself. It disables and revokes the account, removes owned content and media, clears identifier claims and writes a hashed receipt. An account that still has an `admins/{uid}` record must be demoted before deletion. Schedule the worker in a protected server environment or run it under a documented operational procedure; the UI approval itself does not execute the worker.

Review the worker's output and failed requests after each run. Do not run the script against production until a full staging exercise has verified the scope of content deletion and retention requirements.

## Automated verification

Local checks:

```sh
npm run test:unit
npm run test:rules
npm run typecheck
npm run lint
npm run build
```

`test:rules` expects Firebase CLI and Java 21 to be available; it starts the Firestore and Storage emulators using the `demo-stp` project. The GitHub Actions workflow installs Java 21 and runs the same rule tests after unit tests, typecheck, lint and production build.

Always test destructive account-deletion and restore operations against a disposable staging project first.
