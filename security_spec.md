# Totale Traxs — Production Security Specification

> **Architecture Scope**: Local-First Client Vault (IndexedDB + Account-Isolated OPFS + Optional OS Folder) · **`vps2`** Invite-Only Auth & Document Gateway (`traxs.totale.web.id`) · **Instabox `metal`** Stateless E2EE RAM Transit Relay (`SERVER_ROLE=transit`, port `3090`).

---

## 1. Core Security & Privacy Invariants

1. **Zero Server Project Storage**: User schedules, tasks, notes, baselines, and time entries live exclusively in each user's local browser vault and are never written to a VPS database or disk.
   - **Browser OPFS Isolation**: Origin Private File System folders are keyed strictly by immutable `account.id` (`Traxs-Vault-<accountId>`), preventing cross-account file collisions on shared browsers.
   - **Stateless Server Processing**: Authenticated document imports/exports (`/api/documents/*`) and optional Gemini natural-language commands (`/api/assistant/command`) execute in memory only on `vps2` with zero disk writes.
2. **CLI-Only Production Super Admin Bootstrap**:
   - In `NODE_ENV=production`, public HTTP first-run setup (`POST /api/auth/admin/setup`) is permanently rejected with HTTP `403` (without leaking internal hostnames or CLI commands in the response body).
   - Initial Super Admin creation on `vps2` requires local container shell access via `bun run admin:bootstrap` (`server/bootstrapAdminCli.ts`) with a password of at least 10 characters.
   - `GET /api/auth/bootstrap-status` exposes only a masked email hint (`superAdminEmailHint`) and `cliBootstrapRequired` — never raw configured admin emails.
3. **Domain-Separated Cryptographic Key Derivation**:
   - `SESSION_SECRET` (or auto-generated `/app/data/.session-secret`, mode `0600`) acts as a master root secret deriving 4 independent subkeys via HMAC-SHA256: `session_sign`, `code_hmac`, `fp_hmac`, and `code_enc`.
   - Admin passwords use `crypto.scryptSync` with random per-credential salts and constant-time comparison (`crypto.timingSafeEqual`).
   - Invite codes and device fingerprints are stored as HMAC-SHA256 digests (with legacy v1 fallback under the same secret). Rotating `SESSION_SECRET` without migration invalidates existing sessions, device bindings, and invite codes.
4. **Immediate Session & Device Revocation**:
   - **Logout Revocation**: `POST /api/auth/logout` records the active Bearer token's `sid` inside `revokedSessionIds` immediately; replaying a logged-out token returns HTTP `401`.
   - **Non-Resurrectable Revoked Devices**: Revoking a bound device via Admin Panel increments `device.sessionVersion` (invalidating all tokens immediately) and retains `usedDeviceIds` on invite codes so revoked member devices cannot be resurrected using older invite codes.
5. **Fail-Closed Auth Registry Persistence**:
   - `$AUTH_DATA_DIR/auth-registry.json` is written atomically (`*.tmp` → `fs.renameSync`) with mode `0600` (`0700` directory).
   - If `auth-registry.json` is corrupted or truncated, the server copies the damaged file to `auth-registry.json.corrupt.<timestamp>`, refuses to reset to an empty install, and fails closed with HTTP `503`.
6. **Authenticated API Surface, Security Headers & Reverse Proxy IP Integrity**:
   - Every `/api/documents/*`, `/api/assistant/command`, `/api/transit/*`, and `/api/admin/*` route requires a valid live Bearer session verified against `auth-registry.json`.
   - Unauthenticated `GET /api/health` returns minimal `{"ok":true}` only; full role/topology/relay telemetry requires `X-Transit-Secret` or a live Super Admin Bearer session.
   - Hono trusted-proxy hop resolution (`TRUST_PROXY=1` via `server/security.ts` `getClientIp`) governs rate-limiter keys behind Traefik/Caddy/Nginx.
   - Production responses enforce `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, `Referrer-Policy: no-referrer`, and per-request cryptographic CSP nonces emitted by TanStack Start (`src/routes/__root.tsx`) without being overwritten by middleware.
7. **End-to-End Encrypted RAM Transit Sync (`Instabox metal:3090`)**:
   - Workspace snapshots are encrypted inside the browser with `PBKDF2-SHA256` (250,000 iterations, random 16-byte salt) → `AES-256-GCM` (random 12-byte IV) using a personal Sync Passphrase (**min. 10 characters**).
   - Minimal non-content envelope metadata (`projectCount`, `taskCount`, `payloadBytes`, `snapshotIso`, `senderDeviceLabel`, TTL) remains readable to the relay for status display and memory ceilings.
   - Internal relay routes (`/internal/transit/*`) enforce `X-Transit-Secret` via constant-time comparison (`401` on mismatch, `503` if misconfigured).
   - Drops auto-expire in 15 minutes (or after 6 failed pull attempts) and are burned immediately after successful client decryption, with explicit UI confirmation and a one-click retry action if burn confirmation fails.

---

## 2. Production Hardening Verification Matrix

All controls below are enforced by server code and verified via automated smoke/PoC checks before release:

| Control | Attack / Failure Scenario | Expected Production Behavior |
| :--- | :--- | :--- |
| **First-Run Takeover Lock** | Unauthenticated `POST /api/auth/admin/setup` in `NODE_ENV=production` | Rejected with HTTP `403` (generic message); requires `bun run admin:bootstrap` locally on `vps2` |
| **Admin Email Privacy** | Public `GET /api/auth/bootstrap-status` | Returns masked `superAdminEmailHint` only; omits raw configured email |
| **Minimal Public Health Surface** | Unauthenticated `GET /api/health` | Returns `{"ok":true}` only; detailed topology/probe requires `X-Transit-Secret` or Super Admin Bearer token |
| **Per-Request CSP Nonce** | Production `GET /` HTML response | Emits unique `script-src 'self' 'nonce-<hex>'` matching SSR `<script nonce=...>` tags plus `X-Frame-Options: DENY` & HSTS |
| **Token Replay After Logout** | Reusing Bearer token after `POST /api/auth/logout` | Rejected immediately with HTTP `401` via `revokedSessionIds` |
| **Revoked Device Resurrection** | Re-activating revoked `deviceId` with original invite code | Old token returns `401`; re-activation returns `400` |
| **Unauthenticated Compute / AI Abuse** | Calling `/api/documents/*` or `/api/assistant/command` without valid Bearer token | Rejected immediately with HTTP `401` |
| **Corrupt Registry Reset Prevention** | Truncated/malformed `auth-registry.json` on disk | Preserves `.corrupt.<timestamp>` backup and fails closed with HTTP `503` |
| **Unauthorized Relay Access** | Calling transit `/internal/transit/*` without `X-Transit-Secret` | Rejected with HTTP `401` |
| **Public Artifact Leak Prevention** | Stray uploads in `public/assets/aistudio/` | Blocked by `.gitignore`, `.dockerignore`, and CI build check |
