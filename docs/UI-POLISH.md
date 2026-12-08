# STP UI polish

## Changes
- Removed the helper sentence under Username on the registration form.
- Added a dedicated `register-grid` layout with top-aligned fields and identical input heights.
- Reworked the STP monogram as a compact blue vector mark with a restrained red accent.
- Reduced the TDTU logo badge and made its placement consistent below the STP tagline.
- Added smoother button hover/press/focus motion and an entrance transition for authentication screens.
- Reused the existing Motion-based route transition in the workspace.
- Added a Turnstile key reset after failed registration attempts because tokens are single-use.
- Updated the favicon to match the refreshed STP mark.

## Turnstile widget hostnames
Add the exact Vercel hostname for the project (for example, `stp-your-deployment.vercel.app`) and `localhost` if local development is needed. Do not enter `https://`, ports, or paths. Production environment variables must contain the Site Key (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`) and Secret Key (`TURNSTILE_SECRET_KEY`); the secret is server-only.

## Cloudflare dashboard: Hostname Management
At the **Add Widget** screen, add the actual production hostname assigned to this Vercel project (copy it from Vercel → Project → Settings → Domains). For local testing, also add `localhost` if the dashboard accepts it, or use Cloudflare's documented test keys / the project's development-only CAPTCHA bypass. Enter hostnames only: do not include `https://`, a port, or a path. Do not use `*` wildcards. A root domain automatically covers its subdomains. See the [Cloudflare hostname management documentation](https://developers.cloudflare.com/turnstile/additional-configuration/hostname-management/).
