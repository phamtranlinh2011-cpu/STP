# Security and Cloudflare Turnstile

## Turnstile configuration

- `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is public and may appear in client bundles.
- `TURNSTILE_SECRET_KEY` is server-only. Never use the `NEXT_PUBLIC_` prefix for it and never commit it.
- Production app URL: `https://tdtu-phi.vercel.app`. The Cloudflare widget must allow this hostname. Add `localhost` to the widget only if local development is required.
- In development, the registration endpoint accepts Turnstile tokens whose verified hostname is `localhost` or `127.0.0.1`. Production does not.
- The backend verifies each token with Cloudflare Siteverify and checks the returned hostname.

The Turnstile Secret Key previously pasted into a chat should be considered exposed. Rotate it in Cloudflare (Turnstile widget → Settings → Rotate Secret Key), then put the newly generated value in local `.env.local` and Vercel server environment variables. Cloudflare documents a two-hour overlap when rotating without immediate invalidation. Update the Vercel Production environment and redeploy.

## Administrator credential hygiene

- The login page must not display or hint the administrator username. It now uses a generic `name@gmail.com hoặc tên người dùng` placeholder.
- The bootstrap username is read only from local `ADMIN_USERNAME`; no admin username or password is embedded in the login UI.
- The initial password is read only from local `ADMIN_PASSWORD`, is not logged, and must be removed from `.env.local` after the one-time bootstrap.
- `.env.local`, Firebase service-account JSON, and all private keys are ignored by Git. Never upload these files.
- The administrator account is forced to change its initial password after first login. Use a unique password and enable account recovery on the administrator mailbox.
