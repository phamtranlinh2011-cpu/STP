# STP Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Identity & PII Isolation**: `users/{uid}` and `privateUsers/{uid}` are readable only by the verified owner (`request.auth.uid == uid`) or a verified administrator (`admins/{uid}` or bootstrapped verified email `deffqsqw@gmail.com`). No blanket `list` is allowed on `users` or `privateUsers`.
2. **No Self-Assigned Privilege Escalation or Identity Bypass**: A user creating `users/{uid}` MUST have `role == 'member'` and `status == 'active'`, and CANNOT modify `role`, `status`, `username`, `fullName`, `bio`, or `createdAt` directly on client updates (`fullName`, `username`, and `bio` are updated server-side via `/api/profile/update`).
3. **Author Integrity on Forum Content**: Creating a `forumPosts/{postId}` requires `email_verified == true`, `authorId == request.auth.uid`, an existing `users/{uid}` profile, and `authorName == users/{uid}.fullName`. `forumComments/{commentId}` creation is server-mediated via `/api/forum/comment`.
4. **Published Parent Gate on Comments**: Comments can only be read by non-admins or created when the referenced `forumPosts/{postId}` exists and has `status == 'published'`.
5. **Immutable Ownership & Temporal Integrity**: `createdAt` must equal `request.time` on creation and remain unchanged on updates; `updatedAt` must equal `request.time` on updates.
6. **Terminal State Locking**: Archived forum posts (`status == 'archived'`), resolved reports (`status == 'resolved'`), and already-read notifications (`isRead == true`) cannot be modified by non-admin users.
7. **Strict Key & Path Hardening**: Every single-document operation validates `isValidId(id)` (`^[a-zA-Z0-9_-]{1,128}$`), and every `create`/`update` passes a standalone `isValid*` helper checking exact allowed/required keys and string sizes.
8. **Server-Only Collections Locked**: `counters`, `admins`, `emailClaims`, `usernameClaims`, `studentIdClaims`, `clientUsernameClaims`, `clientStudentIdClaims`, `drlConnections`, `drlScans`, `auditLogs`, `authLoginAttempts`, `authRegistrationAttempts`, `rateLimits`, `mediaUploadUsage`, `mediaSignUsage`, `searchUsage`, and `aiChatUsage` deny all client writes (and rate-limit/usage/claims collections deny all client reads).
9. **Separated Student & Email Verification**: Non-admin clients may only record `email_verified` or `pending_review` (when a non-`EXT-` ID is provided); only Super Admins or Admin SDK flows can set `student_verified` and `studentVerified: true`.
10. **ID-Bound Anti-Oracle & Server-Mediated Social Writes**: Single-document `get` on `forumReactions`, `userBlocks`, and `follows` binds the document ID prefix/suffix to `request.auth.uid` even when the document does not exist, and all writes to `forumReactions`, `forumPosts.reactionCount`, `forumComments` creation, `userBlocks`, and `follows` are locked from clients so API rate limits cannot be bypassed.
11. **Server-Mediated Media & Notifications**: Cloud Storage denies all direct client reads and writes (`allow read, write: if false;`), and `notifications` `create` is restricted to administrators and Firebase Admin SDK routes.
12. **Admin-Only Donation Transparency & Immutable Ledger**: `donationTransparency/summary` and `donationLedger/{entryId}` are publicly readable only when `status == 'published'` with zero PII, writable strictly by active administrators (`isAdmin()`), and `donationLedger` entries are append-only (`allow update, delete: if false;`).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)

1. **Self-Role Escalation on Create**: `users/{uid}` create with `{ role: "super_admin", ... }`.
2. **Shadow Field Injection on Profile Update**: `users/{uid}` update adding `{ isVerified: true }` alongside `preferences`.
3. **PII Blanket List Scrape**: Unprivileged user executes `list` on `/users` or `/privateUsers`.
4. **Unverified Email Post Creation**: User with `email_verified: false` attempts to create `forumPosts/{postId}`.
5. **Author Spoofing on Forum Post**: User A creates `forumPosts/{postId}` with `authorId: "userB"` or forged `authorName`.
6. **Pre-inflated Reactions**: User creates `forumPosts/{postId}` with `reactionCount: 999`.
7. **Timestamp Forgery**: User creates `forumPosts/{postId}` with backdated `createdAt` instead of `request.time`.
8. **Orphaned / Unpublished Comment**: User creates `forumComments/{commentId}` referencing a non-existent or `hidden` `postId`.
9. **Path ID Poisoning**: Client writes to `forumPosts/` with a 1500-character document ID or invalid characters.
10. **Non-Admin News/Opportunity/Tool Write**: Regular verified member attempts to create or publish a document in `/news`, `/opportunities`, or `/tools`.
11. **Material Bypass Pending Moderation**: Regular verified member attempts to create a document in `/materials` with `status: "published"` or approve their own `pending` material.
12. **Notification Re-open / Tamper**: User updates `notifications/{id}` changing `body` or resetting `isRead: false` after it was `true`.
13. **Report Status Shortcutting**: Reporter attempts to create `reports/{id}` with `status: "resolved"` or update their own report after creation.
14. **Member Counter Exhaustion (DoS)**: Verified member attempts to create or update `counters/memberId` (e.g., setting `current: 999999`) directly from the client.
15. **Self-Declared Official Student Verification**: Non-admin member attempts to write `privateUsers/{uid}` with `verificationStatus: "student_verified"` or `users/{uid}` with `studentVerified: true`.
16. **Client Claim Enumeration / Squatting**: Signed-in user attempts to `get` or `create` a document in `clientUsernameClaims` or `clientStudentIdClaims`.
17. **Cross-User Social Existence Oracle**: Verified member probes `get` on `follows/victimA_victimB`, `userBlocks/victimA_victimB`, or `forumReactions/post1_victimB`.
18. **Spoofed Peer Notification**: Regular verified member directly creates `notifications/{id}` targeting another user (`type: "like"` / `"follow"`).
19. **Rate-Limit Bypass via Direct Social/Reaction Writes**: Verified member directly creates `forumReactions/{postId}_{uid}`, updates `forumPosts.reactionCount`, creates `forumComments/{id}`, creates `follows/{uid}_{target}`, or creates `userBlocks/{uid}_{target}` instead of calling the rate-limited server API.
20. **Direct Profile Name/Bio Write Bypass**: Verified member updates `users/{uid}.fullName` or `bio` directly via Firestore client SDK bypassing `/api/profile/update`.
21. **Rate-Limit/Quota State Tampering**: Client reads or resets `rateLimits/{id}` or `aiChatUsage/{id}` directly.
22. **Non-Admin Donation Transparency Tampering**: Verified regular member attempts to create or update `donationTransparency/summary` or `donationLedger/{id}`, or an admin attempts to alter/delete an existing `donationLedger` entry.
