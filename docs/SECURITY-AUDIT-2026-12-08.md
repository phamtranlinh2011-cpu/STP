# STP security and configuration audit — current state

This document is retained as a security/configuration summary. The authoritative implementation status and release limitations are maintained in [`PROJECT-AUDIT.md`](PROJECT-AUDIT.md).

## Current anti-abuse design

- No third-party CAPTCHA widget or CAPTCHA verification service is configured in the current application.
- Registration uses server-side validation, Firebase Admin account creation, HMAC-backed uniqueness claims, and an IP-based rate limit. This rate limit is not proof of student identity.
- Do not add previously exposed anti-bot credentials to Vercel or local environment files. Rotate or disable any secret that was exposed outside a secure secret manager.

## Current security baseline

- Server routes verify Firebase ID tokens and check account status before privileged operations.
- Firestore Rules restrict member data, notification ownership, profile visibility, and client-side creation of sensitive collections.
- Firebase Admin credentials, the identifier HMAC secret, and Gemini credentials remain server-side.

## Required deployment verification

- Run `bun install --frozen-lockfile`, `bun run typecheck`, `bun run lint`, and `bun run build` in a network-enabled environment.
- Run Firestore and Storage Rules tests using Firebase Emulator.
- Verify Auth authorized domains, email templates, Firestore indexes, Storage Rules, and all server environment variables before production launch.

This is a source-level review, not a penetration test or proof that the deployed environment is configured correctly.
