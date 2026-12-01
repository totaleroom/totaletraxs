# Totale Traxs — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Zero-Trust Default Deny**: Every unmapped path is denied (`match /{document=**} { allow read, write: if false; }`).
2. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: `/users/{userId}` contains `email` and is readable/writable strictly by `request.auth.uid == userId`. No blanket `isSignedIn()` reads exist.
4. **Master Gate Relational Integrity**: Every task under `/projects/{projectId}/tasks/{taskId}` can only be created, read (`get`), updated, or deleted if its parent `/projects/{projectId}` exists and has `ownerId == request.auth.uid`.
5. **Query Enforcer (Cost-Optimized List)**: Every `allow list` verifies `resource.data.ownerId == request.auth.uid` directly without calling `get()` or `exists()`.
6. **Immutability & Temporal Integrity**: `ownerId`, `projectId`, `id`, and `createdAt` are immutable on update. `createdAt == request.time` on create; `updatedAt == request.time` on update.
7. **Strict Schema & Bounded Collections**: Every entity validates exact allowed keys (`hasAll` + `hasOnly`), string `.size()` limits matching `firebase-blueprint.json`, bounded arrays (`.size() <= MAX`), and regex-validated IDs (`^[a-zA-Z0-9_\-]+$`).
8. **Terminal Archive Locking**: Once a project or task reaches `status == 'archived'`, only an explicit unarchive action (`status` transition back to active/not_started) or deletion is allowed; arbitrary field edits on archived items are blocked.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)

1. **Identity Spoofing on Create**: Creating `/projects/p1` with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"`.
2. **Unverified Email Write**: Creating `/projects/p1` with `request.auth.token.email_verified == false`.
3. **Shadow / Ghost Field Injection**: Creating or updating `/projects/p1` with an extra key `isAdmin: true`.
4. **Cross-User PII Leak**: Reading `/users/victim_uid` as `"attacker_uid"`.
5. **Orphaned Subcollection Task**: Creating `/projects/nonexistent/tasks/t1` when parent project does not exist.
6. **Cross-Tenant Task Injection**: Creating `/projects/victim_project/tasks/t1` with `ownerId: "attacker_uid"`.
7. **ID Poisoning / Resource Exhaustion**: Writing to `/projects/` with a 1.5KB junk document ID containing spaces/symbols.
8. **Timestamp Forgery**: Creating a project with client-supplied `createdAt` in 2020 instead of `request.time`.
9. **Immutable Field Hijack**: Updating a project's `ownerId` or `createdAt` field.
10. **Unbounded Array / Payload DoS**: Creating a task with 60 checklist items or a 10KB task name.
11. **Value Poisoning on Allowed Update Key**: Updating task `progress` to `"100%"` (string instead of number 0..100) or `status` to `"hacked"`.
12. **Blanket List Query Scraping**: Listing `/projects` or `/timeEntries` without scoping to `ownerId == request.auth.uid`.
