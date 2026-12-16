# STP Release Notes — 09/12/2026

## Scope

This update includes the selected security hardening work (Storage security, automated tests, account deletion workflow, encrypted Firestore/Storage backup and restore), Global Search, Vietnamese/English localization and the complete UX/accessibility/performance improvement set.

## Main changes

- Server-mediated image upload and short-lived signed media reads; direct client Firebase Storage access is denied by Storage Rules.
- Image file signature validation, MIME matching, upload quotas and browser image re-encoding.
- Firestore and Storage Rules emulator tests plus CI workflow; 6 unit tests pass locally.
- Reviewed account deletion request workflow and explicitly confirmed one-off deletion worker.
- AES-256-GCM encrypted backups, SHA-256 verification and dry-run-first restore commands.
- Authenticated Global Search with Vietnamese accent normalization, index backfill and live index updates.
- Expanded VI/EN coverage with guest preference persistence.
- Standardized responsive layouts, loading/error feedback, accessibility, reduced-motion and image loading behavior.

## Required rollout order

1. Configure server-only Firebase Admin credentials, `IDENTIFIER_HASH_SECRET`, storage bucket/database IDs and a dedicated `STP_BACKUP_ENCRYPTION_KEY`.
2. Rotate any API key previously exposed in chat; store the replacement only in a server-side secret manager.
3. Take and verify Firestore and Storage backups.
4. Deploy the new server media APIs.
5. Run Storage migration dry-run, manually inspect every warning, and apply only after an operator approves the migration.
6. Deploy deny-all client `storage.rules`.
7. Run `npm run reindex:search` after the first deployment.
8. Run the CI workflow and perform a complete restore drill in a separate Firebase staging project.
9. Exercise account deletion only in staging. Production account deletion requires an explicit `--confirm` and must never be triggered by the default npm script.

## Validation limitations

Local unit tests, source audit, JavaScript script syntax, JSON parsing, CSS parse and SVG parsing passed. TypeScript typecheck, ESLint, Next.js production build and Firebase emulator tests could not run in the supplied environment because project dependencies and Firebase test tooling were unavailable and npm registry access was blocked. No GitHub push or Vercel deployment was performed.


## Follow-up audit fixes (10/12/2026)

- Restrict direct Firestore reads of `forumReactions` to the signed-in member's own reaction documents and add a regression Rules test.
- Hide profiles for suspended/inactive member accounts before returning activity data or signed media URLs.
- Enforce an early multipart request-size guard and align cover/forum image limits to 4 MB for serverless request-size compatibility.
- Confirmed Global Search indexing calls exist in the publish/create/update flows; the earlier audit note claiming there were no callers was incorrect.
