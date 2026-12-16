# Security and Cloudflare Turnstile

## Turnstile configuration

- `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is public and may appear in client bundles. The registration page (`/register`) renders an explicit Cloudflare Turnstile widget (`render=explicit`, `action="register"`) whenever `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set.
- `TURNSTILE_SECRET_KEY` is server-only. Never use the `NEXT_PUBLIC_` prefix for it and never commit it.
- Production app URL: `https://tdtu-phi.vercel.app`. The Cloudflare widget must allow this hostname. Add `localhost` / `127.0.0.1` to the widget only for local development if needed.
- `TURNSTILE_ALLOWED_HOSTNAMES` accepts an optional comma-separated allowlist of extra production hostnames (Vercel `NEXT_PUBLIC_APP_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, and `VERCEL_URL` are also read automatically).
- In development (`NODE_ENV !== "production"`), the registration endpoint accepts Turnstile tokens whose verified hostname is `localhost` or `127.0.0.1`. Production does not accept localhost tokens even if configured in an env var.
- `/api/register` fails closed in production (HTTP `503` if `TURNSTILE_SECRET_KEY` is missing), calls Cloudflare `https://challenges.cloudflare.com/turnstile/v0/siteverify`, and verifies `success === true`, an allowed `hostname`, and `action === "register"` before creating a Firebase Auth user.
- In production or when Turnstile is active, `/register` does not fall back to client-side `createUserWithEmailAndPassword` on `503`.

The Turnstile Secret Key previously pasted into a chat must be considered exposed. Rotate it in Cloudflare (Turnstile widget → Settings → Rotate Secret Key), then put the newly generated value in local `.env.local` and Vercel server environment variables. Update the Vercel Production environment and redeploy.

## IP trust and shared rate limiting

- By default, `extractClientIpFromHeaders` prioritizes Vercel-managed headers (`x-vercel-forwarded-for`, `x-real-ip`, `x-forwarded-for`) and does **not** trust `cf-connecting-ip` unless `TRUST_CLOUDFLARE_PROXY=true` is explicitly configured (preventing unauthenticated `CF-Connecting-IP` spoofing directly against `*.vercel.app`).
- Edge proxy (`src/proxy.ts`) applies fast per-instance L1 burst protection, while mutating authenticated APIs (`/api/forum/reaction`, `/api/forum/comment`, `/api/profile/update`, `/api/social/follow`, `/api/social/block`, `/api/media/upload`, `/api/account/*`, `/api/bookmarks`, `/api/search/index`) and `/api/register` + `/api/auth/username-login` + `/api/chat` enforce atomic Firestore-transactional quotas (`rateLimits`, `authRegistrationAttempts`, `authLoginAttempts`, `aiChatUsage`, etc.) shared across all serverless instances.
- `firestore.rules` blocks direct client writes to `forumReactions`, `forumPosts.reactionCount`, `forumComments` creation, `follows`, `userBlocks`, `users`/`publicProfiles` `fullName`+`bio`, and all server quota/rate-limit collections.

## Administrator credential hygiene

- The login page must not display or hint the administrator username. It uses a generic `name@gmail.com hoặc tên người dùng` placeholder.
- The bootstrap username is read only from local `ADMIN_USERNAME`; no admin username or password is embedded in the login UI.
- The initial password is read only from local `ADMIN_PASSWORD`, is not logged, and must be removed from `.env.local` after the one-time bootstrap.
- `.env.local`, Firebase service-account JSON, and all private keys are ignored by Git. Never upload these files.
- The administrator account is forced to change its initial password after first login. Use a unique password and enable account recovery on the administrator mailbox.
