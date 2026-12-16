# Settings, Profile and Notification Center 2.0

## Settings 2.0

- Six sections: account, appearance, notifications, privacy/security, experience, help/about.
- Displays email verification and available sign-in provider(s).
- Email changes are not self-service in this release. The UI directs members to support so the verified address and HMAC-backed `emailClaims` uniqueness records cannot drift apart; Google-managed addresses must also be reconciled with the member identity before use.
- Password changes require confirmation and use Firebase Auth. Forced initial-password changes retain the server-side completion check.
- Supports session revocation, reviewed account-deletion requests, profile visibility, theme (light/dark/system), language, in-app notification preferences, reduced motion, compact layout and text scale.
- Preference writes are no longer reported as successful when Firestore persistence fails; optimistic preference updates roll back on failure.
- Email delivery and automatic DRL reminders are explicitly not represented as active features because delivery/scheduling services are not configured.

## Profile 2.0

- Avatar and cover upload with JPG/PNG/WebP validation and per-image size limits.
- Display-name, bio and username editing. Username changes are processed by an authenticated server transaction with HMAC-backed uniqueness claims.
- Profile visibility hides profile details/activity from other members when set to private. Avatar and cover objects still use public-readable Storage URLs in this release; do not treat this as full media privacy.
- Shows follower/following, Forum post, comment, approved material and received-like counts.
- Shows recent published posts, public comments and approved materials, plus community contribution achievements.
- Supports follow/unfollow, share/copy profile link, profile reports and profile-level blocking. Blocking removes both follow relationships and prevents the blocked member from opening the blocker's profile or re-following either direction. It does not hide every occurrence of that member's content across all public community feeds.
- Community achievements are not official TDTU training points.

## Notification Center 2.0

- Realtime listener for the newest notifications, cursor-based loading for older items, and navigation badge for unread notifications.
- Filters by unread, likes, comments, follows, announcements, system and DRL categories.
- Groups by today/yesterday/earlier and displays relative time.
- Supports mark-one-read, mark-loaded-as-read, delete-one, and safe internal deep links.
- Like, comment and follow APIs create notifications server-side when the recipient's matching preference is enabled.
- Admin announcements respect the recipient's announcement preference.
- Email notifications and scheduled DRL reminders are not enabled in this release.

## Deployment notes

Deploy Firestore Rules, Storage Rules and indexes together with the app. In particular, profile image uploads need the `profile-covers/{uid}` Storage path; notification feed/nav queries and profile activity queries need the composite indexes listed in `firestore.indexes.json`. Set `FIREBASE_SERVICE_ACCOUNT_JSON`, `IDENTIFIER_HASH_SECRET` (at least 32 characters), and the other existing server environment variables in the hosting environment.

The account-deletion form creates a review request only. It does not automatically delete the Firebase Auth identity or personal data; actual erasure requires a reviewed administrator procedure.
