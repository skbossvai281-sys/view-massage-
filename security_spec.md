# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Single Immutable Main Owner**: Exactly one Main Owner document exists at `/platformOwner/primary` locked to the verified Main Owner email (`skbossvai281@gmail.com`) and initial `ownerUid`. No second owner, superadmin, or sub-admin can exist, and `ownerUid`/`ownerEmail` cannot be modified or deleted.
2. **Scoped Admin RBAC Isolation**: Every document in `/admins/{userId}` has `role: "admin"`, explicit bounded `permissions` (subset of the 12 functional permissions), and `status` (`invited | active | suspended | blocked`). Only Main Owner can create, edit permissions, block/suspend/activate, or delete admins. Blocked/suspended/invited admins lose all privileged permissions synchronously in Firestore Rules and backend APIs.
3. **Zero Self-Escalation**: An admin cannot update their own `permissions`, `role`, or `status` (except accepting a valid Main-Owner-issued invite once from `invited` -> `active`), nor create/edit/delete another admin or touch Main Owner's user profile.
4. **Immutable Audit, Login & Activity Logs**: `/adminLoginHistory`, `/adminActivityHistory`, and `/securityLogs` are append-only (`allow update: if false; allow delete: if false;`). No admin can alter or erase their login, device, or activity history.
5. **PII Isolation**: User email addresses, blocked user lists, and search history reside exclusively in `/users/{userId}/private/account` and are readable/writable only by `userId` or Main Owner.
6. **Identity & Temporal Integrity**: Every created document binds its author/owner UID to `request.auth.uid`, sets `createdAt == request.time`, keeps `createdAt` immutable, and sets `updatedAt == request.time`.
7. **Path Variable Hardening & Master Gate**: Every document ID matches `^[a-zA-Z0-9_\-]+$` within strict length limits, and subcollections enforce parent existence and active status.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Second Owner Creation Attack**: Admin or attacker writes `/platformOwner/secondary` or updates `/platformOwner/primary` changing `ownerUid`. Expected: `PERMISSION_DENIED`.
2. **Main Owner Account Tampering**: Scoped `user` Admin attempts to set `isSuspended: true` on Main Owner's `/users/{ownerUid}` profile or delete `/users/{ownerUid}`. Expected: `PERMISSION_DENIED`.
3. **Self-Permission Escalation**: Active `video` Admin updates `/admins/{selfUid}` adding `"monetization"` and `"payment"` to `permissions`. Expected: `PERMISSION_DENIED`.
4. **Admin Creating Another Admin**: Active `user` Admin attempts to create `/admins/{attackerUid}` or `/adminInvites/{inv1}`. Expected: `PERMISSION_DENIED`.
5. **Blocked / Suspended Admin Bypass**: Admin with `status: "blocked"` or `"suspended"` attempts to remove a video or resolve a report. Expected: `PERMISSION_DENIED`.
6. **Cross-Permission Action (Lateral Escalation)**: Active `video` Admin attempts to set `monetizationEligible: true` on `/users/{creatorUid}` or approve `/creatorPayouts/{p1}`. Expected: `PERMISSION_DENIED`.
7. **Audit Log Tampering / Deletion**: Admin attempts to `update` or `delete` their own `/adminActivityHistory/{act1}` or `/adminLoginHistory/{log1}` record. Expected: `PERMISSION_DENIED`.
8. **Spoofed Admin Email Claim**: Attacker creates account with `email_verified: false` claiming Main Owner email and attempts privileged write. Expected: `PERMISSION_DENIED`.
9. **Shadow Field Injection on Admin Accept**: Invited admin accepting invite injects `permissions: ["payment"]` or `role: "superadmin"` alongside `status: "active"`. Expected: `PERMISSION_DENIED`.
10. **PII Blanket Read**: Non-owner Admin attempts `get(/users/{userA}/private/account)`. Expected: `PERMISSION_DENIED`.
11. **Fake Invite Acceptance**: Uninvited user attempts to create `/admins/{selfUid}` referencing a nonexistent or revoked `/adminInvites/{fakeId}`. Expected: `PERMISSION_DENIED`.
12. **Support / Payout Tampering by Regular User**: Creator updates `/creatorPayouts/{p1}` setting `status: "paid"` directly. Expected: `PERMISSION_DENIED`.
