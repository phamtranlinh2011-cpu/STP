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
