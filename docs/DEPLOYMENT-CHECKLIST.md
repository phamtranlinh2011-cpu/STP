# STP deployment checklist

- [ ] Firebase Authentication Email/Password enabled.
- [ ] Firestore and Storage provisioned.
- [ ] Firestore and Storage rules deployed and emulator-tested.
- [ ] Service account secret set only in Vercel server environment.
- [ ] Firebase web config set as `NEXT_PUBLIC_*` environment variables.
- [ ] Turnstile site + secret keys set and domain-allowlisted.
- [ ] Firebase Auth authorized domains include production domain.
- [ ] Terms/privacy contact and data-retention information reviewed.
- [ ] Admin custom claims assigned through trusted server tooling.
- [ ] Admin routes/API rules checked server-side.
- [ ] DRL integration approved by TDTU before credentials or scheduled scraping are introduced.
- [ ] Error monitoring, backup and budget alerts configured.


## First administrator

- [ ] Set a real administrator inbox as `ADMIN_EMAIL` and a stable random `IDENTIFIER_HASH_SECRET` (32+ characters) in local `.env.local`.
- [ ] Set a private `ADMIN_USERNAME` and the owner-provided temporary `ADMIN_PASSWORD` locally for one bootstrap run only.
- [ ] Run `npm run admin:bootstrap`; confirm the Firebase Auth user and `super_admin` custom claim exist.
- [ ] Verify the administrator email.
- [ ] Sign in with the configured admin username and temporary password, then replace it with a unique password of at least 10 characters.
- [ ] Remove `ADMIN_PASSWORD` from `.env.local`; never place Firebase service-account JSON or passwords in GitHub or Vercel client variables.


## Authentication rate-limit cleanup

- [ ] Enable a Firestore Time-to-Live (TTL) policy for `authLoginAttempts.expiresAt` so administrator sign-in rate-limit records are automatically removed after expiry. Server-side admin login limits are 8 attempts per IP/username pair and 30 attempts per username per 15-minute window.
