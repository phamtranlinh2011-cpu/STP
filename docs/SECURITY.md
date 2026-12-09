# STP Security Guide

## Required server configuration

- `FIREBASE_SERVICE_ACCOUNT_JSON`: Firebase Admin service account JSON, server-side only.
- `IDENTIFIER_HASH_SECRET`: random secret with at least 32 characters, used to HMAC registration identifiers and IP rate-limit keys.
- `GEMINI_API_KEY`: server-side Gemini API key for the STP assistant.
- `NEXT_PUBLIC_FIREBASE_*`: public Firebase Web App configuration only.

Never commit `.env.local`, service-account JSON files, private keys, or production secrets. `.env.example` contains names only. Rotate any secret previously exposed outside the server environment.

## Authentication and authorization

- Registration and account synchronization use Firebase Admin on the server.
- New members must verify email and complete the STP student-registration flow before accessing member features.
- The AI endpoint verifies the Firebase ID token, active account, verified email and completed member profile. It applies a daily limit of 3 messages per user and a 750-word limit per message.
- Admin privileges are resolved from the `admins/{uid}` document. A hard-coded email address is not an authorization mechanism.
- User suspension updates both Firebase Authentication and the Firestore member profile. Firestore Rules also check account status.
- Admin audit records are written through a server endpoint and cannot be created directly by clients.

## Operational limitations

- The public DRL connector is not implemented. DRL values entered manually must not be represented as verified results from TDTU.
- Storage Rules do not currently enforce Firestore suspension status for every already-issued Storage token. Revoke sessions and review Storage access when suspending an account.
- Backup and restore scripts are merge-oriented and require explicit project confirmation. Backup files contain private student records and must be protected.
- Configure real Firebase credentials and validate production Rules in the Firebase emulator before public release.
