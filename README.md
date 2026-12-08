# STP — Share Training Points

STP is a student-community web app starter for training-point tracking, knowledge sharing, news, and opportunities. The interface is branded with a TDTU-inspired blue/red palette and defaults to Vietnamese + light mode.

> **Affiliation notice:** STP is an independent community project, not an official TDTU website or a service operated by Ton Duc Thang University. The small TDTU logo is loaded from the university's public website as a contextual identifier. Use it only in accordance with the University's brand/trademark rules and obtain permission where required.

## Stack

- Next.js 16 App Router + React + TypeScript
- Motion for React animations; Lucide icons
- Firebase Authentication, Cloud Firestore, Firebase Storage
- Firebase Admin SDK for server-side registration and claims
- Cloudflare Turnstile anti-bot verification
- Vercel deployment

## Requirements

- Node.js 22.x (matching `.nvmrc` and `package.json` engines)
- npm
- Firebase project with Authentication (Email/Password), Firestore and Storage enabled
- Cloudflare Turnstile site key + secret key

## Run locally

1. Copy `.env.example` to `.env.local`.
2. Fill the Firebase Web App values from Firebase Console → Project settings → Your apps.
3. Create a Firebase service account and put its JSON on **one line** in `FIREBASE_SERVICE_ACCOUNT_JSON`. Never commit this value.
4. Add a Cloudflare Turnstile site key and secret.
5. Install and run:

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Firebase setup

1. Create a Firebase project.
2. Enable Authentication → Email/Password.
3. Create a Cloud Firestore database.
4. Enable Cloud Storage and select the appropriate billing plan for your project/region.
5. Deploy rules:

```bash
firebase login
firebase use --add
firebase deploy --only firestore:rules,firestore:indexes,storage
```

6. In Firebase Authentication → Settings → Authorized domains, add your Vercel domain and custom domain.
7. Configure Firebase Web App settings and Admin service account in Vercel environment variables.

### Admin role

The Admin screen checks the Firebase custom claim `role`; Firestore Rules and server routes enforce sensitive operations. Assign claims only from a trusted Node.js Admin SDK environment; never let a browser write its own role.

```ts
await getAuth().setCustomUserClaims(uid, { role: "admin" });
```

Then force-refresh the user's ID token by signing out/in.

## Vercel deployment

1. Push this project to a GitHub repository named `STP`.
2. In Vercel, choose **Add New → Project**, import `STP`.
3. Add every variable from `.env.example` to Vercel Project Settings → Environment Variables.
4. Deploy. Add the Vercel domain to Firebase Auth's authorized domains.
5. Redeploy after changing environment variables.

## Upload to GitHub manually

1. Create a repository named `STP` on GitHub.
2. Extract `STP.zip` and upload the **contents of the STP folder** to the repository root.
3. Never upload `.env.local`, Firebase service-account JSON, passwords or secret keys.
4. Import the repository into Vercel and configure environment variables from `.env.example`.

## Important implementation boundaries

- The registration endpoint only accepts `@gmail.com` addresses and uses Firebase Admin to reserve unique email, username and student-ID claims transactionally. Members and admins can sign in with either Gmail or username. It verifies Turnstile server-side. The password is handled by Firebase Authentication and is never stored in Firestore.
- A syntactically plausible full name or student ID is **not proof of identity**. Real student verification requires an approved TDTU source/API or a manual administrator workflow.
- The DRL screen and authenticated scan API are scaffolded, but the TDTU portal connector is intentionally disabled. No university password is accepted or stored. Before implementing automated scans, confirm a permitted integration method (official API/SSO/export) with TDTU and test its MFA/CAPTCHA/session rules.
- Forum create/read UI is connected to Firestore. News and opportunities read from Firestore and need admin-managed documents to be seeded. Full moderation/editor dashboards, reactions, comments, application workflows and scheduled DRL sync are future implementation items.
- Firestore Rules and Storage Rules are a secure starting point, not a substitute for a production security review. Test with the Firebase Emulator Suite before real student data is uploaded.
- User preferences are persisted in Firestore for signed-in users; no browser `localStorage` is used as the application database.

## Collections

`users`, `privateUsers`, `emailClaims`, `usernameClaims`, `studentIdClaims`, `forumPosts`, `forumComments`, `news`, `opportunities`, `drlConnections`, `drlRecords`, `drlScans`, `notifications`, `reports`, `auditLogs`.

## Branding

Primary blue: `#15489D`; accent red: `#E42B36`; background: soft neutral. The STP wordmark and symbol are original SVG assets in `public/stp-logo.svg` and `public/stp-mark.svg`; the favicon uses the same symbol. The compact TDTU logo is shown below the STP wordmark and is loaded from the university website. STP is an independent student-community project, not an official TDTU website.


The initial administrator is created with `npm run admin:bootstrap` after configuring a real `ADMIN_EMAIL`, `IDENTIFIER_HASH_SECRET` (a stable random secret of at least 32 characters), and the Firebase Admin service account in `.env.local`. Set a private `ADMIN_USERNAME` and supply the one-time password only through `.env.local`; it is forced to be changed on first sign-in and must never be committed. Never commit `.env.local`. See `README-VI.md` for the exact steps.
