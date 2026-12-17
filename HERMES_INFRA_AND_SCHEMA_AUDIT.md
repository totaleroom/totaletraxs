# Totale Traxs — Multi-VPS Architecture, Schema & Hermes Compatibility Audit Guide

> **Intended Audience**: **Hermes Autonomous Ops Agent** & Human Infrastructure Operator  
> **Target Fleet**:
> - **`vps2` (Primary Production App & Auth Node)**: `traxs.totale.web.id` · Debian 13 (Trixie) · **7.5 GiB RAM** + **4.0 GiB Swap** · Bun `1.4.5` (`oven/bun:1-slim`) + Docker Compose + Traefik v3 ingress
> - **Transit Relay (`transit.totale.web.id`)**: Bun `1.4.5` (`oven/bun:1-slim`) · Dedicated Stateless **E2EE RAM Transit Bridge** (`SERVER_ROLE=transit`, `server/transitApp.ts`, **dedicated port `3090`**)
> - **Optional Companion Node**: Encrypted off-site backup target for `auth-registry.json` & `.session-secret`, or optional commercial `.mpp` write sidecar (`MPP_SIDECAR_URL`)

This document is the authoritative technical specification for **Hermes** to audit hardware compatibility, verify storage/network schemas, validate zero-server-project-storage boundaries, and certify **`vps2` + Instabox `metal`** readiness before production rollout.

---

## 1. Multi-VPS Topology & Traffic Flow

Totale Traxs uses a **Local-First, Zero-Server-Project-Storage** architecture. User project schedules are stored locally in each user's browser vault (IndexedDB + per-account OPFS + optional OS folder) and are never persisted to any VPS database or disk. Only lightweight access-control metadata lives on **`vps2`**, while cross-device sync passes as **client-encrypted AES-256-GCM blobs** through **Instabox `metal` RAM** and is burned after verified decryption.

> [!NOTE]
> **Honest Privacy & Processing Boundary**:
> - **Workspace Sync (`/api/transit/*`)**: Workspace snapshot contents are encrypted end-to-end (AES-256-GCM + PBKDF2-SHA256 250,000 iterations, minimum **10-character** personal passphrase) inside the browser. Minimal non-content envelope metadata (`projectCount`, `taskCount`, `payloadBytes`, `snapshotIso`, `senderDeviceLabel`, TTL) remains readable to the relay for UI status and memory limits.
> - **Document Import/Export & Optional AI (`/api/documents/*`, `/api/assistant/command`)**: Authenticated requests that upload `.mpp`/`.pdf`/`.xml` files or invoke the optional Gemini NL assistant are processed **in-memory on `vps2`** (stateless, zero disk writes, never logged or saved).

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  CLIENT BROWSER / STANDALONE PWA (Desktop & Mobile)                        │
│  • Per-Account Local Vault: IndexedDB (acct:<accountId>:*)                 │
│    + Account-Isolated OPFS (Traxs-Vault-<accountId>) + Optional OS Folder  │
│  • Cryptographic Device Identity: deviceId + 256-bit Secret -> SHA-256 FP  │
│  • Client-Side E2EE Sync: AES-256-GCM + PBKDF2-SHA256 (min 10-char pass)   │
│  • Offline Gate: Auto-locks workspace on network disconnect (0 data loss)  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ HTTPS (TLS 1.3 via Traefik · Max Body: 32 MB)
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  vps2 — traxs.totale.web.id (Debian 13 · 7.5 GiB RAM + 4.0 GiB Swap)       │
│  SERVER_ROLE=app (or full) · PORT=3000 · TRUST_PROXY=1                     │
│  NODE_OPTIONS="--max-old-space-size=1024"                                  │
│                                                                            │
│  ┌─────────────────────┐  ┌─────────────────────────┐  ┌────────────────┐  │
│  │ Static SPA + Fonts  │  │ Auth & Admin Registry   │  │ Layer 3 Docs   │  │
│  │ dist/ + PWA SW      │  │ Persistent Volume:      │  │ & AI Proxy     │  │
│  │ (7 bundled .woff2)  │  │ /app/data/              │  │ (Auth-gated +  │  │
│  │                     │  │  ├─ auth-registry.json  │  │  Rate-limited, │  │
│  │                     │  │  └─ .session-secret     │  │  stateless)    │  │
│  └─────────────────────┘  └────────────┬────────────┘  └────────────────┘  │
│                                        │ Verifies HMAC Token + Device FP   │
│                                        │ + sessionVersion + Not Revoked    │
│                                        ▼                                   │
│                           ┌─────────────────────────┐                      │
│                           │  /api/transit/* Gateway │                      │
│                           └────────────┬────────────┘                      │
└────────────────────────────────────────┼───────────────────────────────────┘
                                         │ HTTPS or WireGuard Private Tunnel
                                         │ Headers: X-Transit-Secret,
                                         │ X-Traxs-Account-Id, Device-Id/Label
                                         ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  INSTABOX `metal` (Dedicated RAM-Only E2EE Transit Sync Relay)             │
│  SERVER_ROLE=transit · PORT=3090 · Zero Disk Writes · Zero DB · Zero SPA   │
│  (Avoids occupied host ports: 3000 mirachat, 3001 diecut-room, 8088 desk)  │
│                                                                            │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ /internal/transit/{status,push,pull,burn,drop} + /api/health         │  │
│  │ • In-Memory Map<accountId, RamTransitDropEntry>                      │  │
│  │ • Holds ONLY AES-256-GCM ciphertext (blind to passphrase/plaintext)  │  │
│  │ • Auto-evicts after 15 min TTL, 6 failed pulls, or verified burn     │  │
│  │ • Hard caps: TRANSIT_MAX_DROP_MB (16 MB b64 ≈ 12 MiB plaintext)      │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────┘
```

### Why Proxy Through `vps2` Instead of Direct Browser → Instabox `metal`?
1. **Single Authority for Revocation**: If Super Admin suspends an account, revokes a stolen device, or a user logs out on `vps2`, that token/device is rejected immediately—without replicating `auth-registry.json` or `SESSION_SECRET` onto Instabox.
2. **Zero CORS Surface**: Browsers only communicate with `https://traxs.totale.web.id`.
3. **True Stateless Instabox**: Instabox needs **no persistent volume, no backups, and no database**. If Instabox suspends or restarts, users simply click *Push* again from their source device; 0 bytes of project work are ever lost.

---

## 2. Hardware Compatibility, Port Map & Memory Calibration

### 2.1 `vps2` (`traxs.totale.web.id` — 7.5 GiB RAM + 4.0 GiB Swap)

| Component on `vps2` | Estimated Footprint | Hard Limit / Config | Notes |
| :--- | :---: | :---: | :--- |
| Debian 13 OS + Docker + Traefik | ~750 MB – 1.1 GB | — | Existing Traefik ingress handles TLS |
| **Totale Traxs App Container** | **~180–300 MB steady** (burst ~700 MB on 20 MB `.mpp` parse) | `memory: 1536M`, `cpus: 1.50` | `NODE_OPTIONS="--max-old-space-size=1024"`, `TRUST_PROXY=1` |
| Persistent Auth Volume (`/app/data`) | `< 5 MB` | Named volume `traxs_auth_data` | **CRITICAL**: Must be mounted before rollout so upgrades never wipe `auth-registry.json` |
| Remaining RAM + 4.0 GiB Swap | **~5+ GiB free** | — | Plenty of headroom for builds & peak document imports |

### 2.2 Instabox `metal` (`SERVER_ROLE=transit` — Bun `1.4.5`, ~7.0 GiB RAM)

> [!WARNING]
> **Instabox `metal` Port Allocation & Auto-Suspend Caveats**:
> 1. **Dedicated Port `3090`**: Ports **`3000`** (`mirachat-frontend`), **`3001`** (`diecut-room`), and **`8088`** (`trading-desk`) are already occupied on Instabox `metal`. Always run Totale Traxs transit relay with **`PORT=3090`**.
> 2. **1800s Auto-Suspend Behavior**: Instabox `metal` may auto-suspend idle runtimes after **1800 seconds (30 minutes)**. Because RAM transit drops already expire after **15 minutes (900 seconds)**, an active 15-minute sync window is compatible, **provided** either:
>    - `vps2` keeps wake/probe latency within the 15s upstream timeout (cold-wake if suspended), OR
>    - If Instabox auto-suspend drops in-flight RAM state prematurely, set `TRANSIT_BRIDGE_URL=""` on `vps2` to fall back cleanly to local RAM transit inside `vps2` (which has 7.5 GiB RAM).

| Check | Minimum Requirement | Instabox `metal` Target | Why It Matters |
| :--- | :--- | :--- | :--- |
| **1. Runtime** | Bun `1.4+` | Bun `1.4.5` (`SERVER_ROLE=transit bun server.ts` / `oven/bun:1-slim`) | Native TypeScript execution & ultra-low RAM idle footprint |
| **2. Dedicated Port** | Free TCP port | **`3090`** | Avoids conflicts with `3000`, `3001`, `8088` |
| **3. Available RAM** | `>= 256 MB` free | `TRANSIT_MAX_GLOBAL_MB=256` | Cleanly holds 16+ concurrent encrypted drops in RAM |
| **4. Request Body Limit** | `>= 28 MB` | `32 MB` | Supports up to `TRANSIT_MAX_DROP_MB=16` (default ~12 MiB plaintext) or up to 28 MB max |
| **5. Network Reachability** | `< 150 ms` RTT from `vps2` | Private tunnel / TLS reverse proxy → `127.0.0.1:3090` | Verified live by authenticated `GET /api/health?probe=1` (`X-Transit-Secret`) |

---

## 3. Complete Data Schemas & Cryptographic Invariants

### 3.1 Client Local Vault Schema (Browser-Only · Zero Server Storage)

- **IndexedDB Isolation**: Every record key is prefixed with `acct:<accountId>:`.
- **OPFS Isolation**: Directory names are strictly scoped to immutable **`Traxs-Vault-<accountId>`** (never email local-parts), preventing cross-account overwrites or deletions on shared browsers.
- **Persistence**: Requests `navigator.storage.persist()` on boot; data is intentionally retained locally on manual Logout for instant re-login.

### 3.2 `vps2` Auth & Device Registry Schema (`$AUTH_DATA_DIR/auth-registry.json`)

- **Location**: `/app/data/auth-registry.json` (persistent Docker volume `traxs_auth_data`).
- **Write Safety**: Atomic write (`auth-registry.json.<pid>.tmp` → `fs.renameSync`) with mode `0600` (`0700` dir).
- **Fail-Closed Corruption Recovery**: If `auth-registry.json` is truncated or contains invalid JSON/schema, the server **refuses** to reset to an empty fresh-install registry. Instead, it copies the damaged file to `auth-registry.json.corrupt.<timestamp>`, throws `AuthRegistryCorruptionError`, and fails closed with HTTP **`503`** until the operator restores from backup.
- **Domain-Separated Key Derivation (HMAC-SHA256)**:
  - `SESSION_SECRET` (or auto-generated `/app/data/.session-secret`) is used as a root master key to derive 4 independent subkeys via HMAC-SHA256 (`session_sign`, `code_hmac`, `fp_hmac`, `code_enc`).
  - `fingerprintHash` and `codeHash` are **HMAC-SHA256** digests (not plain SHA-256).
  - **Key Rotation & Clean-Slate Cutover**: During routine incremental updates, do **not** rotate `SESSION_SECRET` (it invalidates active sessions, device bindings, and invite codes). During an **operator-requested Clean-Slate Redeploy** (`AGENTS.md` Playbook F), deleting the legacy auth volume and generating fresh `SESSION_SECRET` / `TRANSIT_SHARED_SECRET` is explicitly authorized and expected — follow immediately with local CLI `bun run admin:bootstrap`.

```json
{
  "schemaVersion": 1,
  "adminCredential": {
    "email": "seseruan8@gmail.com",
    "passwordHash": "scrypt:<32-char-hex-salt>:<128-char-hex-derived-key>",
    "updatedAtIso": "2026-12-03T03:00:00.000Z"
  },
  "accounts": [
    {
      "id": "acc_<random>",
      "email": "member@company.com",
      "displayName": "Raka Pratama",
      "workspaceLabel": "Studio Konstruksi",
      "note": "Migrasi dari MS Project",
      "role": "super_admin | member",
      "status": "pending | active | suspended",
      "maxDevices": 2,
      "devices": [
        {
          "deviceId": "dev_<random>",
          "fingerprintHash": "<hmac-sha256-hex-of-deviceFingerprint>",
          "label": "Chrome on macOS",
          "platform": "macOS",
          "boundAtIso": "2026-12-03T03:10:00.000Z",
          "lastSeenIso": "2026-12-03T03:25:00.000Z",
          "revokedAtIso": null,
          "sessionVersion": 1
        }
      ],
      "createdAtIso": "2026-12-03T03:05:00.000Z",
      "activatedAtIso": "2026-12-03T03:08:00.000Z",
      "lastLoginAtIso": "2026-12-03T03:25:00.000Z"
    }
  ],
  "codes": [
    {
      "id": "code_<random>",
      "codeHash": "<hmac-sha256-hex-of-normalized-TRXS-code>",
      "codeEncrypted": "v2:<aes-256-gcm-encrypted-for-admin-reveal>",
      "codePreview": "TRXS-****-****-284J",
      "label": "Raka Pratama",
      "assignedAccountId": "acc_<random>",
      "assignedEmail": "member@company.com",
      "maxDevices": 2,
      "usedDeviceIds": ["dev_<random>"],
      "boundAccountIds": ["acc_<random>"],
      "status": "active | revoked | expired",
      "expiresAtIso": null,
      "createdAtIso": "2026-12-03T03:08:00.000Z",
      "createdBy": "seseruan8@gmail.com"
    }
  ],
  "revokedSessionIds": {
    "sess_<logged-out-id>": "2026-12-03T04:00:00.000Z"
  }
}
```

### 3.3 Session Token & Revocation Semantics

Format: `<base64url(payloadJSON)>.<base64url(HMAC-SHA256(payload, session_sign_key))>`.

```json
{
  "sid": "sess_<random>",
  "accountId": "acc_<random>",
  "role": "super_admin | member",
  "deviceId": "dev_<random>",
  "fpHash": "<hmac-sha256-hex-of-deviceFingerprint>",
  "sv": 1,
  "iat": 1796268000
}
```

- **Immediate Logout Revocation**: `POST /api/auth/logout` with `Authorization: Bearer <token>` records `sid` in `revokedSessionIds` on `vps2` immediately; replaying that exact token returns HTTP `401`.
- **Non-Resurrectable Revoked Devices**: When Super Admin revokes a device, `revokedAtIso` is set, `sessionVersion` is incremented (invalidating all prior tokens immediately), and `usedDeviceIds` on invite codes is **preserved** — a revoked member device cannot be re-activated using an older invite code.

### 3.4 Instabox E2EE RAM Transit Envelope & Capacity

- **Passphrase Policy**: Minimum **10 characters** (`PBKDF2-SHA256` 250,000 iterations → `AES-256-GCM`).
- **Capacity Budget**: Default `TRANSIT_MAX_DROP_MB=16` bounds `ciphertextBase64` (~**12 MiB plaintext** workspace snapshot). Document uploads (`/api/documents/*`) accept up to **20 MB binary** (~28 MB base64 JSON).
- **Verified Burn-After-Read**:
  1. Up to **6 pull attempts** are tolerated before auto-burn (preventing premature loss on passphrase typo).
  2. After successful AES-GCM decryption, the browser calls `POST /api/transit/burn` and verifies `res.ok && data.burned === true`. If burn confirmation fails, the UI shows an explicit warning with a one-click **Retry RAM Burn Now** button instead of falsely claiming the drop was purged.

---

## 4. Complete HTTP API & Internal Relay Contract

### 4.1 Public & Member Auth Routes (`vps2`)

| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public / Operator (`X-Transit-Secret` or Super Admin) | Unauthenticated calls return minimal `{"ok":true}`; authenticated operator/Super Admin calls return `serverRole`, document engine status, and `transitBridge` live probe (`?probe=1`) |
| `GET /api/openapi.json` | Public | OpenAPI 3.x schema generated by oRPC (`server/orpc.ts`) |
| `POST /rpc/*` | Mixed (typed oRPC) | Typed oRPC procedures (`health`, auth, admin, transit, documents) |
| `GET /api/auth/bootstrap-status` | Public | Returns `{ adminInitialized, superAdminEmailHint, inviteOnly: true, cliBootstrapRequired }` (never exposes raw configured admin email; returns `503` if registry is corrupt) |
| `POST /api/auth/request-access` | Public (Rate-limited) | New user submits access request → `pending` queue |
| `POST /api/auth/activate-device` | Public (Rate-limited) | First-time activation with Unique Code + device fingerprint (blocks revoked devices) |
| `POST /api/auth/fingerprint-login` | Public (Rate-limited) | Instant re-login using bound `deviceId` + `deviceFingerprint` |
| `POST /api/auth/verify-session` | `Bearer <token>` | Validates HMAC token, `sid` revocation list, `sv` version, account status & device fingerprint |
| `POST /api/auth/logout` | `Bearer <token>` (optional) | Immediately revokes `sid` server-side in `revokedSessionIds` (local browser vault preserved) |
| `POST /api/auth/admin/setup` | **Blocked (`403`) in Production** | Disabled in `NODE_ENV=production` — use local CLI `bun run admin:bootstrap` on `vps2` |
| `POST /api/auth/admin/login` | Public (Rate-limited) | Super Admin email + scrypt password login and device binding |

### 4.2 Protected Super Administrator Routes (`vps2` · `requireSuperAdmin`)

`GET /api/admin/overview`, `POST /api/admin/accounts/:accountId/activate`, `PATCH /api/admin/accounts/:accountId`, `DELETE /api/admin/accounts/:accountId/devices/:deviceId`, `POST /api/admin/codes`, `POST /api/admin/codes/:codeId/revoke`, `GET /api/admin/codes/:codeId/reveal`.

### 4.3 E2EE Transit Gateway Routes (`vps2` · `requireAuthenticatedMember` → Instabox `metal:3090`)

`GET /api/transit/status`, `POST /api/transit/push`, `POST /api/transit/pull`, `POST /api/transit/burn`, `DELETE /api/transit/drop` → forwarded to `/internal/transit/*` with `X-Transit-Secret` (verified via `crypto.timingSafeEqual`).

### 4.4 Protected Document & Optional AI Routes (`vps2` · `requireAuthenticatedMember` + Rate-Limited)

| Method & Path | Auth & Rate Limit | Purpose |
| :--- | :--- | :--- |
| `POST /api/documents/inspect` | `Bearer <token>` (30 / 10m) | Native OLE2 `.mpp`, MS Project `.pdf`, MSPDI `.xml` parser (in-memory only) |
| `POST /api/documents/mpp-diagnostics` | `Bearer <token>` (15 / 10m) | Binary `.mpp` diagnostic inspector |
| `POST /api/documents/validate-export` | `Bearer <token>` (30 / 10m) | Pre-export MSPDI XML schema validation |
| `POST /api/documents/export-xml` | `Bearer <token>` (30 / 10m) | MSPDI XML export |
| `POST /api/documents/export-mpp` | `Bearer <token>` (15 / 10m) | Optional Aspose/MPXJ sidecar `.mpp` writer (`501` if unconfigured) |
| `POST /api/documents/roundtrip-compare` | `Bearer <token>` (20 / 10m) | Export/re-import round-trip diff check |
| `POST /api/assistant/command` | `Bearer <token>` (25 / 10m) | Optional Gemini NL scheduling assistant proxy (active when `GEMINI_API_KEY` is set) |

---

## 5. Split-Node Environment Matrix (`vps2` vs. Instabox `metal`)

| Environment Variable | `vps2` (`traxs.totale.web.id` · App + Auth) | Instabox `metal` (RAM Sync Relay) |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | `production` |
| `PORT` | `3000` | **`3090`** |
| `SERVER_ROLE` | `app` *(or `full` if local fallback)* | **`transit`** |
| `TRUST_PROXY` | `1` *(behind Traefik)* | `1` *(if behind proxy)* or `false` |
| `APP_URL` | `https://traxs.totale.web.id` | *(unused)* |
| `NODE_OPTIONS` | `--max-old-space-size=1024` | `--max-old-space-size=512` |
| `SUPER_ADMIN_EMAIL` | `seseruan8@gmail.com` | *(unused)* |
| `SESSION_SECRET` | `<64-char hex secret>` *(DO NOT rotate casually)* | *(unused)* |
| `AUTH_DATA_DIR` | `/app/data` *(MUST be persistent volume)* | *(unused — 0 disk writes)* |
| `TRANSIT_BRIDGE_URL` | `https://transit.totale.web.id` *(or `http://<instabox-ip>:3090`)* | *(leave empty)* |
| `TRANSIT_SHARED_SECRET` | `<same 64-char hex secret>` | `<same 64-char hex secret>` |
| `TRANSIT_MAX_DROP_MB` | `16` *(~12 MiB plaintext)* | `16` *(~12 MiB plaintext)* |
| `TRANSIT_MAX_GLOBAL_MB` | *(unused when relayed)* | `256` |
| `GEMINI_API_KEY` | *(optional)* | *(unused)* |

---

## 6. Hermes Automated Compatibility Audit Protocol

### Stage 1 — Host & Runtime Probe (`vps2` and Transit Node)
```bash
uname -a && nproc && free -h && swapon --show && df -h / && bun --version
# Confirm port 3090 is free on the transit host (avoiding 3000, 3001, 8088):
ss -tlnp | grep -E ':(3000|3001|3090|8088)\b' || true
```

### Stage 2 — `vps2` ↔ Transit Relay (`:3090`) Reachability & Auth Probe (Run on `vps2`)
```bash
# 1. Measure RTT & verify Transit health (pass X-Transit-Secret for detailed role/topology)
curl -w "\nRTT_TOTAL: %{time_total}s\nHTTP_CODE: %{http_code}\n" \
  -fsS -H "X-Transit-Secret: ${TRANSIT_SHARED_SECRET}" \
  "${TRANSIT_BRIDGE_URL}/api/health"

# 2. Verify unauthorized call is rejected (MUST return HTTP 401)
curl -s -o /dev/null -w "UNAUTH_STATUS: %{http_code}\n" \
  -H "X-Traxs-Account-Id: probe" \
  "${TRANSIT_BRIDGE_URL}/internal/transit/status"
```

### Stage 3 — `vps2` Persistent Auth Volume & CLI Bootstrap Verification
```bash
# 1. Confirm /app/data is a persistent mount (not container overlay)
docker inspect totale-traxs --format '{{range .Mounts}}{{.Destination}} -> {{.Source}} ({{.Type}}){{"\n"}}{{end}}'

# 2. Initialize Super Admin locally via CLI (production HTTP setup returns 403)
docker exec -it totale-traxs bun run admin:bootstrap -- --email admin@totale.web.id

# 3. Verify production HTTP admin setup is blocked (MUST return HTTP 403)
curl -s -o /dev/null -w "PROD_WEB_SETUP_STATUS: %{http_code}\n" \
  -X POST -H "Content-Type: application/json" \
  -d '{"email":"attacker@evil.test","password":"Password123!"}' \
  https://traxs.totale.web.id/api/auth/admin/setup
```

### Stage 4 — Strict Split-Node Health Verification (Zero False Positives)
```bash
# 1. Confirm public /api/health returns minimal {"ok":true}
test "$(curl -fsS https://traxs.totale.web.id/api/health)" = '{"ok":true}'

# 2. MUST assert BOTH topology === "split_remote_relay" AND remoteRelayReachable === true
curl -fsS -H "X-Transit-Secret: ${TRANSIT_SHARED_SECRET}" \
  "https://traxs.totale.web.id/api/health?probe=1" | bun -e "
  const d = await Bun.stdin.json();
  const tb = d.transitBridge || {};
  if (!d.ok || tb.topology !== 'split_remote_relay' || tb.remoteRelayReachable !== true) {
    console.error('SPLIT-NODE HEALTH FAILED:', JSON.stringify(d, null, 2));
    process.exit(1);
  }
  console.log('SPLIT-NODE HEALTH OK · RTT:', tb.remoteRelayLatencyMs, 'ms');
"

# 3. Verify self-hosted fonts & OpenAPI are served cleanly without external CDN
curl -fsSI https://traxs.totale.web.id/fonts/dm-sans-normal-400-700-latin.woff2 | head -n 5
curl -fsSI https://traxs.totale.web.id/api/openapi.json | head -n 3
```

### Stage 5 — Hermes Go / No-Go Verdict Table

| Audit Gate | Required Result | Action if Failed |
| :--- | :--- | :--- |
| `vps2` Persistent `/app/data` | Named Docker volume / host bind mounted at `/app/data`, mode `0600` | Attach persistent volume BEFORE first user invite; back up `auth-registry.json` + `.session-secret` |
| Production CLI Bootstrap | `POST /api/auth/admin/setup` returns `403`; `bun run admin:bootstrap` succeeds locally | Ensure `NODE_ENV=production` is active on `vps2` |
| Protected Document & AI Routes | Unauthenticated `/api/documents/inspect` & `/api/assistant/command` return `401` | Deploy hardened commit and verify middleware |
| Transit Relay Port `3090` | Listening on `3090` (no conflict with `3000`/`3001`/`8088`), `401` without `X-Transit-Secret` | Set `PORT=3090` and identical 64-char `TRANSIT_SHARED_SECRET` |
| Live Split-Node Probe | Authenticated `GET /api/health?probe=1` (`X-Transit-Secret`) reports `topology: "split_remote_relay"` **AND** `remoteRelayReachable: true` | Check firewall/tunnel/relay container; fallback `TRANSIT_BRIDGE_URL=""` if needed |
| Reverse Proxy Upload Cap | `>= 32 MB` on both `vps2` Traefik and transit ingress | Increase proxy body size limit to `32MB` |
| Safe Release & Clean-Slate Cutover | SHA-tagged Docker image active; Traefik & sibling apps (`3000`/`3001`/`8088`) untouched | Routine updates: keep `/app/data` + SHA swap (`Playbook B`). Operator-requested clean-slate: surgical Traxs wipe + `--no-cache` build + fresh CLI bootstrap (`Playbook F`) |
