# TenantOS Security Specification

## 1. Data Invariants
1. No plain-text or hashed passwords are ever stored in Cloud Firestore; authentication is delegated exclusively to Firebase Authentication.
2. Every workspace document (`/workspaces/{tenantId}`) must have an `ownerUid` matching the creating authenticated user and an atomic Owner membership record at `/workspaces/{tenantId}/members/{ownerUid}`.
3. A user profile (`/users/{userId}`) is strictly readable and writable only by `request.auth.uid == userId`, and its `tenantId` + `role` must match a verified membership document at `/workspaces/{tenantId}/members/{userId}`.
4. Cross-tenant access is impossible: reading or writing `/workspaces/{tenantId}/members`, `/records`, or `/activity` requires an active membership document at `/workspaces/{tenantId}/members/{request.auth.uid}` with `status == 'Active'`.
5. Only workspace `Owner` or `Admin` roles may edit workspace settings, invite/update/remove members, or delete arbitrary records. Only `Owner` may assign or revoke the `Owner` role.
6. Immutable fields (`id`, `uid`, `tenantId`, `ownerUid`, `code`, `createdAt`) cannot be modified after creation.
7. Timestamps (`createdAt`, `updatedAt`) must match `request.time`.
8. All document IDs are hardened against poisoning via `^[a-zA-Z0-9_\-]+$` and bounded to 128 characters.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Password Storage Injection**: Writing `{ ..., password: "secret" }` to `/users/{uid}` (rejected by `keys().hasOnly(...)`).
2. **Self-Role Escalation**: Updating `/users/{uid}` with `{ role: "Owner" }` when `/workspaces/{tenantId}/members/{uid}.role == "Member"`.
3. **Cross-Tenant Profile Read**: User A calling `getDoc('/users/{userB}')`.
4. **Orphaned Workspace Creation**: Creating `/workspaces/{tenantId}` without atomically creating `/workspaces/{tenantId}/members/{uid}` in the same batch.
5. **Cross-Tenant Member Hijack**: User A creating `/workspaces/{tenantB}/members/{userA}` with `role: "Owner"` where `tenantB` already exists and is owned by User B.
6. **Spoofed Record Owner**: Creating `/workspaces/{tenantId}/records/{id}` with `ownerUid: "otherUserUid"`.
7. **Shadow Field Injection**: Updating `/workspaces/{tenantId}/records/{id}` with `{ title: "New", isVerified: true }`.
8. **Negative/Absurd Amount Poisoning**: Creating a record with `amount: -500` or `amount: "not-a-number"`.
9. **Immutable Code Tampering**: Updating a record's `code` or `tenantId`.
10. **Client Timestamp Spoofing**: Creating a record with `createdAt: Timestamp(2020-01-01)`.
11. **Member Role Self-Promotion**: A `Member` updating `/workspaces/{tenantId}/members/{theirId}` with `{ role: "Admin" }`.
12. **Activity Log Tampering**: Updating or deleting any document in `/workspaces/{tenantId}/activity/{eventId}`.
