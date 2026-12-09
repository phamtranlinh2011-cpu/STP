# STP Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Identity & PII Isolation**: `users/{uid}` and `privateUsers/{uid}` are readable only by the verified owner (`request.auth.uid == uid`) or a verified administrator (`admins/{uid}` or bootstrapped verified email `deffqsqw@gmail.com`). No blanket `list` is allowed on `users` or `privateUsers`.
2. **No Self-Assigned Privilege Escalation**: A user creating `users/{uid}` MUST have `role == 'member'` and `status == 'active'`, and CANNOT modify `role`, `status`, `username`, `fullName`, or `createdAt` on update.
3. **Author Integrity on Forum Content**: Creating a `forumPosts/{postId}` or `forumComments/{commentId}` requires `email_verified == true`, `authorId == request.auth.uid`, an existing `users/{uid}` profile, and `authorName == users/{uid}.fullName`.
4. **Published Parent Gate on Comments**: Comments can only be read by non-admins or created when the referenced `forumPosts/{postId}` exists and has `status == 'published'`.
5. **Immutable Ownership & Temporal Integrity**: `createdAt` must equal `request.time` on creation and remain unchanged on updates; `updatedAt` must equal `request.time` on updates.
6. **Terminal State Locking**: Archived forum posts (`status == 'archived'`), resolved reports (`status == 'resolved'`), and already-read notifications (`isRead == true`) cannot be modified by non-admin users.
7. **Strict Key & Path Hardening**: Every single-document operation validates `isValidId(id)` (`^[a-zA-Z0-9_-]{1,128}$`), and every `create`/`update` passes a standalone `isValid*` helper checking exact allowed/required keys and string sizes.
8. **Server-Only Collections Locked**: `privateUsers`, `admins`, `emailClaims`, `usernameClaims`, `studentIdClaims`, `drlConnections`, `drlRecords`, `drlScans`, `auditLogs`, and `authLoginAttempts` deny all client writes.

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

