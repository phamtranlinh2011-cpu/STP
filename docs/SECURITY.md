# STP Security Guide

## Required server configuration

- `FIREBASE_SERVICE_ACCOUNT_JSON`: Firebase Admin service account JSON, server-side only.
- `IDENTIFIER_HASH_SECRET`: random secret with at least 32 characters, used to HMAC registration identifiers and rate-limit document keys.
- `TURNSTILE_SECRET_KEY` and `NEXT_PUBLIC_TURNSTILE_SITE_KEY`: Cloudflare Turnstile keys protecting `/register` and `/api/register` (optional `TURNSTILE_ALLOWED_HOSTNAMES` for extra deployment hostnames).
- `TRUST_CLOUDFLARE_PROXY`: optional `"true"` flag only when Cloudflare sits strictly in front of Vercel and overwrites `cf-connecting-ip`; defaults to trusting Vercel headers (`x-vercel-forwarded-for`, `x-real-ip`, `x-forwarded-for`).
- `GEMINI_API_KEY`: server-side Gemini API key for the STP assistant.
- `NEXT_PUBLIC_FIREBASE_*`: public Firebase Web App configuration only.

Never commit `.env.local`, service-account JSON files, private keys, or production secrets. `.env.example` contains names only. Rotate any secret previously exposed outside the server environment.

## Authentication and authorization

- Registration and account synchronization use Firebase Admin on the server. `/api/register` enforces IP rate limits and Cloudflare Turnstile (`siteverify` + allowed `hostname` + `action: "register"`).
- New members must verify email and complete the STP student-registration flow before accessing member features.
- The AI endpoint (`/api/chat`) fails closed (HTTP `503`) if Firebase Admin credentials are missing, verifies the Firebase ID token (`checkRevoked: true`), active account, verified email and completed member profile, and enforces a Firestore-transactional daily limit of 3 messages per user and 750 words per message.
- Mutating social, reaction, comment-create, and profile-identity (`fullName`/`username`/`bio`) operations are server-mediated through API routes backed by Firestore-transactional shared rate limits (`rateLimits`) and locked against direct client writes in `firestore.rules`.
- Admin privileges are resolved from the `admins/{uid}` document. A hard-coded email address is not an authorization mechanism.
- User suspension updates both Firebase Authentication and the Firestore member profile. Firestore Rules also check account status.
- Admin audit records are written through a server endpoint and cannot be created directly by clients.

## Operational limitations

- The public DRL connector is not implemented (`/api/drl/scan` fails closed on missing Firebase Admin and returns `501`). DRL values entered manually must not be represented as verified results from TDTU.
- Storage Rules deny all direct client reads and writes (`allow read, write: if false;`), routing uploads/signing through authenticated server endpoints. Short-lived signed URLs issued before suspension remain valid until expiry (~10 minutes).
- Backup and restore scripts are merge-oriented and require explicit project confirmation. Backup files contain private student records and must be protected.
- Configure real Firebase credentials and validate production Rules in the Firebase emulator before public release.
