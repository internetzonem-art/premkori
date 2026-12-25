# PREMKORI Firestore Security Specification

## 1. Data Invariants
1. **Default-Deny Fortress**: Every unmatched Firestore path is explicitly denied (`allow read, write: if false`).
2. **Strict Admin Gate & Verified Email**: Because PREMKORI stores private mobile numbers, full chat histories, deleted message originals, call logs, and activity audits in Firestore cloud backup collections, **only** the verified administrator (`request.auth.token.email == '<configured-admin>' && request.auth.token.email_verified == true`) or a trusted document in `/admins/{request.auth.uid}` can read or write cloud records.
3. **Zero PII Leakage**: Non-admin authenticated users and anonymous visitors cannot `get` or `list` `/cloud_users`, `/cloud_messages`, `/cloud_calls`, `/cloud_activities`, or `/app_settings`.
4. **No Password Storage in Firestore**: User login passwords are never written to Firestore; they are hashed server-side with `crypto.scrypt` and random salts inside the Express backend.
5. **Temporal & Structural Integrity**: Every document write validates exact allowed keys (`hasAll` + `hasOnly`), string length bounds, ID regex (`^[a-zA-Z0-9_\-]+$`), enum values, and server timestamps (`request.time`).
6. **Immutable Metadata**: `createdAt` and `sentAt` fields cannot be altered after creation; terminal call records cannot be downgraded silently.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated read** of `/cloud_users/rahul01`
2. **Non-admin authenticated read** of `/cloud_messages/msg-001`
3. **Spoofed admin email with `email_verified: false`** writing `/admins/attackerUid`
4. **Shadow field injection** adding `isSuperAdmin: true` to `/cloud_users/rahul01`
5. **Oversized ID poisoning** using a 200-char document ID on `/cloud_messages/{id}`
6. **Oversized message body** (`text` length > 2000) on `/cloud_messages/msg-002`
7. **Invalid enum value** (`callType: "hologram"`) on `/cloud_calls/call-001`
8. **Client-forged timestamp** (`createdAt` != `request.time`) on `/cloud_activities/act-001`
9. **Wrong type injection** (`isDeleted: "yes"`) on `/cloud_messages/msg-003`
10. **Blanket list query** by non-admin on `/cloud_activities`
11. **Self-promotion write** creating `/admins/selfUid` with `role: "admin"` as non-admin user
12. **Missing required field** omitting `senderId` on `/cloud_messages/msg-004`
