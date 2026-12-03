# Totale Traxs — Multi-VPS Architecture, Schema & Hermes Compatibility Audit Guide

> **Intended Audience**: **Hermes Autonomous Ops Agent** & Human Infrastructure Operator  
> **Target Fleet**:
> - **VPS #1 (Primary App & Auth Node)**: Debian 13 (Trixie) · **2 vCPU** · **4 GB RAM** · SSD/NVMe
> - **VPS #2 (Dedicated Sync Relay Node)**: **Instabox** · Dedicated Stateless **E2EE RAM Transit Bridge** (`SERVER_ROLE=transit`)
> - **VPS #3 (Optional Companion Node)**: Staging / QA mirror, encrypted off-site backup target for `auth-registry.json`, or optional commercial `.mpp` write sidecar (`MPP_SIDECAR_URL`)

This document is the single authoritative technical specification for **Hermes** to audit hardware compatibility, verify every storage/network schema, validate zero-storage privacy invariants, and certify **VPS #1 + Instabox** readiness before production launch.

---

## 1. Multi-VPS Topology & Traffic Flow

Totale Traxs uses a **Local-First, Zero-Server-Project-Storage** architecture. User project schedules never touch any database or VPS disk. Only lightweight access-control metadata lives on VPS #1, while cross-device sync passes exclusively as **client-encrypted AES-256-GCM blobs** through **Instabox RAM** and is destroyed immediately after decryption (burn-after-read).

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  CLIENT BROWSER / STANDALONE PWA (Desktop & Mobile)                        │
│  • Per-Account Local Vault: IndexedDB (acct:<accountId>:*) + OPFS          │
│  • Persistent Storage API (navigator.storage.persist()) + Optional OS Dir  │
│  • Cryptographic Device Identity: deviceId + 256-bit Secret -> SHA-256 FP  │
│  • Client-Side E2EE Sync: AES-256-GCM + PBKDF2-SHA256 (250,000 iterations) │
│  • Offline Gate: Auto-locks workspace on network disconnect (0 data loss)  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ HTTPS (TLS 1.3 · Max Body: 32 MB)
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  VPS #1 — DEBIAN 13 (2 vCPU · 4 GB RAM · Dokploy or systemd + Caddy/Nginx) │
│  SERVER_ROLE=app (or full) · NODE_OPTIONS="--max-old-space-size=1024"      │
│                                                                            │
│  ┌─────────────────────┐  ┌─────────────────────────┐  ┌────────────────┐  │
│  │ Static SPA + Fonts  │  │ Auth & Admin Registry   │  │ Layer 3 Docs   │  │
│  │ dist/ + PWA SW      │  │ Persistent Volume:      │  │ .mpp/.pdf/.xml │  │
│  │ (7 bundled .woff2)  │  │ /app/data/              │  │ (stateless)    │  │
│  │                     │  │  ├─ auth-registry.json  │  │                │  │
│  │                     │  │  └─ .session-secret     │  │                │  │
│  └─────────────────────┘  └────────────┬────────────┘  └────────────────┘  │
│                                        │ Verifies HMAC Token + Device FP   │
│                                        │ + Active Status + Not Revoked     │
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
│  VPS #2 — INSTABOX (Dedicated RAM-Only E2EE Transit Sync Node)             │
│  SERVER_ROLE=transit · Zero Disk Writes · Zero DB · Zero SPA               │
│                                                                            │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ /internal/transit/{status,push,pull,burn,drop} + /api/health         │  │
│  │ • In-Memory Map<accountId, RamTransitDropEntry>                      │  │
│  │ • Holds ONLY AES-256-GCM ciphertext (blind to passphrase/plaintext)  │  │
│  │ • Auto-evicts after 15 min TTL OR immediately upon burn-after-read   │  │
│  │ • Hard caps: TRANSIT_MAX_DROP_MB (16 MB) & TRANSIT_MAX_GLOBAL_MB     │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────┘
```

### Why Proxy Through VPS #1 Instead of Direct Browser → Instabox?
1. **Single Authority for Revocation**: If Super Admin suspends an account or revokes a stolen laptop on VPS #1, that device is blocked from touching Instabox within 0 ms—without replicating `auth-registry.json` or `SESSION_SECRET` onto Instabox.
2. **Zero CORS Surface**: Browsers only ever talk to one origin (`https://traxs.yourdomain.com`).
3. **True Stateless Instabox**: Instabox needs **no persistent volume, no backups, and no database**. If Instabox reboots, users simply click *Push* again from their source device; 0 bytes of project work are ever lost.

---

## 2. Hardware Compatibility & Memory Calibration Matrix

### 2.1 VPS #1 — Debian 13 (2 vCPU · 4 GB RAM)

> [!WARNING]
> **Critical 4 GB RAM Rule**: Earlier 8 GB templates allocated `2 GB` container memory and `1536 MB` V8 heap. On a **4 GB RAM** host (especially if running Dokploy + Traefik + Docker Daemon), you **MUST** use the calibrated 4 GB budget below AND enable **2 GB Swap** so Vite production builds never trigger the Linux OOM killer.

| Component on VPS #1 | Bare-Metal (`systemd` + Caddy) | Docker / Dokploy Track | Notes |
| :--- | :---: | :---: | :--- |
| Debian 13 OS + Kernel + SSH | ~280 MB | ~320 MB | Minimal Debian 13 server |
| Reverse Proxy / Orchestrator | ~45 MB (Caddy) | ~650–800 MB (Dokploy + Traefik + Dockerd) | Dokploy uses notably more baseline RAM |
| **Totale Traxs Runtime** | **~140–260 MB steady** (burst ~700 MB on 20 MB `.mpp` parse) | **~180–300 MB steady** (limit `1536 MB`) | `NODE_OPTIONS="--max-old-space-size=1024"` |
| Local RAM Transit Buffer | **0 MB** *(offloaded to Instabox)* | **0 MB** *(offloaded to Instabox)* | Saves 128 MB+ burst RAM on VPS #1 |
| **Remaining Free RAM Headroom** | **~2.9–3.4 GB** | **~1.4–2.0 GB** | Safe margin; add **2 GB Swap** for `npm run build` bursts (~1.1 GB peak) |

**Hermes Verdict Criteria for VPS #1**:
- **CPU**: 2 vCPU is plenty (CPM scheduling runs 100% client-side in user browsers; VPS only handles auth checks, small JSON routes, and occasional `.mpp`/`.pdf` parsing).
- **RAM**: **Compatible** with `NODE_OPTIONS="--max-old-space-size=1024"` + **2 GB Swap** enabled. If Dokploy is running additional apps on VPS #1 alongside Totale Traxs, Hermes should verify `free -m` shows `>= 1.5 GB` available RAM+cache before launching a Vite build, or build via GitHub Actions/registry image.
- **Disk**: `< 1 GB` for app + Node modules + persistent `/app/data/auth-registry.json` (`< 5 MB` even for thousands of members).

### 2.2 VPS #2 — Instabox Compatibility Assessment (`SERVER_ROLE=transit`)

Instabox is an **ideal fit** for Totale Traxs's ephemeral E2EE RAM Transit Bridge **if and only if** Hermes verifies the following 5 compatibility checks on your specific Instabox instance:

| Check | Minimum Requirement | Recommended Target | Why It Matters |
| :--- | :--- | :--- | :--- |
| **1. Runtime** | Node.js `v22.18+` (native TS) or Docker container running `node:22-slim` | Node.js 22 LTS | Runs `SERVER_ROLE=transit node server.ts` directly from the same repo |
| **2. Available RAM** | `>= 256 MB` free RAM (`TRANSIT_MAX_GLOBAL_MB=64`) | `>= 512 MB` – `1 GB` RAM (`TRANSIT_MAX_GLOBAL_MB=256`) | Idle Node transit process uses ~55–85 MB RSS; remainder buffers concurrent ciphertext drops |
| **3. Request Body Limit** | `>= 28 MB` HTTP POST body allowed | `32 MB` | Encrypted workspace JSON + base64 overhead can reach up to `TRANSIT_MAX_DROP_MB` (16 MB default) |
| **4. Network Reachability** | Reachable from VPS #1 over HTTPS or WireGuard private IP with `< 150 ms` RTT | `< 50 ms` RTT & `>= 50 Mbps` VPS-to-VPS link | Sync Push/Pull passes through VPS #1 → Instabox within the 15s upstream timeout |
| **5. Process Uptime** | Persistent background daemon (not aggressive 30s scale-to-zero) | Always-on container / `systemd` | Ephemeral drops must stay alive in RAM for up to **15 minutes** while the user opens their second device |

> [!IMPORTANT]
> **Instabox Memory Sizing Formula for Hermes**:
> Set `TRANSIT_MAX_GLOBAL_MB` to **`min(floor((Instabox_Free_RAM_MB - 160) * 0.65), 1024)`** and set `NODE_OPTIONS="--max-old-space-size=<Instabox_Max_Heap_MB>"`.
> - Example 512 MB Instabox → `NODE_OPTIONS="--max-old-space-size=320"`, `TRANSIT_MAX_GLOBAL_MB=128`, `TRANSIT_MAX_DROP_MB=16`
> - Example 1 GB Instabox → `NODE_OPTIONS="--max-old-space-size=700"`, `TRANSIT_MAX_GLOBAL_MB=384`, `TRANSIT_MAX_DROP_MB=16`
> - Example 2 GB+ Instabox → `NODE_OPTIONS="--max-old-space-size=1280"`, `TRANSIT_MAX_GLOBAL_MB=512`, `TRANSIT_MAX_DROP_MB=24`
>
> **Note**: If your Instabox plan is **ephemeral/containerized with no persistent disk**, that is **100% COMPATIBLE** because `SERVER_ROLE=transit` writes **0 bytes to disk**! Conversely, if your Instabox platform **sleeps/restarts idle processes in < 5 minutes**, Hermes should flag a warning and recommend reducing sync dwell time or keeping local RAM transit enabled on VPS #1.

---

## 3. Complete Data Schemas (For Hermes Verification)

### 3.1 Client Local Vault Schema (Browser-Only · Zero Server Storage)

Stored exclusively on the user's device inside IndexedDB (`totale-traxs-vault-v1`), mirrored optionally to OPFS and/or a user-linked OS folder (`projects/`, `workspace/`, `backups/`).

- **Namespace Isolation**: Every record key is prefixed with `acct:<accountId>:` so switching accounts on the same computer never mixes project data.
- **Persistence**: Automatically requests `navigator.storage.persist()` on boot; data is **intentionally retained on manual Logout** for instant re-login.

```json
{
  "schemaVersion": 2,
  "savedAtIso": "2026-12-03T03:30:00.000Z",
  "syncRevision": 14,
  "lastDeviceId": "dev_m8x9a2c4f1e0b7d3",
  "profile": {
    "uid": "acc_01k2...",
    "email": "member@company.com",
    "displayName": "Raka Pratama",
    "workspaceLabel": "Studio Konstruksi",
    "role": "member"
  },
  "projects": ["...Project[] (see §3.5)"],
  "tasks": ["...Task[] (see §3.5)"],
  "timeEntries": ["...TimeEntry[]"],
  "activityLogs": ["...ActivityLog[]"],
  "preferences": {
    "themeMode": "light | dark | system",
    "language": "id | en",
    "workingDays": [1, 2, 3, 4, 5],
    "hoursPerDay": 8,
    "sidebarCollapsed": false
  },
  "checkpoints": ["...VersionCheckpoint[]"],
  "recentProjectIds": ["proj_1"]
}
```

### 3.2 VPS #1 Auth & Device Registry Schema (`$AUTH_DATA_DIR/auth-registry.json`)

- **Location**: `/app/data/auth-registry.json` (Docker persistent volume `traxs_auth_data`) or `/opt/totale-traxs/data/auth-registry.json` (`systemd`).
- **Write Safety**: Atomic write (`auth-registry.json.<pid>.tmp` → `fs.renameSync`) with strict `0600` file permissions and `0700` directory permissions.
- **Zero Project Data Invariant**: Contains **ONLY** accounts, device fingerprint hashes, unique invitation codes, and scrypt admin password hash.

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
          "fingerprintHash": "<sha256-hex-of-deviceFingerprint>",
          "label": "Chrome on macOS",
          "platform": "macOS",
          "boundAtIso": "2026-12-03T03:10:00.000Z",
          "lastSeenIso": "2026-12-03T03:25:00.000Z",
          "revokedAtIso": null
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
      "codeHash": "<sha256-hex-of-normalized-TRXS-code>",
      "codeEncrypted": "<aes-256-gcm-encrypted-for-admin-reveal>",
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
  ]
}
```

### 3.3 Persistent Session Token Schema (HMAC-SHA256)

Signed using `SESSION_SECRET` (or auto-generated 256-bit hex secret in `$AUTH_DATA_DIR/.session-secret`, mode `0600`). Format: `<base64url(payloadJSON)>.<base64url(HMAC-SHA256)>`.

```json
{
  "sid": "sess_<random>",
  "accountId": "acc_<random>",
  "role": "super_admin | member",
  "deviceId": "dev_<random>",
  "fpHash": "<sha256-hex-of-deviceFingerprint>",
  "iat": 1796268000
}
```

**Verification Policy**: Tokens stay valid until the user manually clicks **Logout** OR the Super Admin **suspends the account** or **revokes that specific deviceId** on VPS #1 (checked live on every protected API call and on 60s background heartbeat).

### 3.4 Instabox E2EE RAM Transit Envelope Schema (Zero Disk)

Plaintext workspace JSON is encrypted **in the browser** using Web Crypto `PBKDF2-SHA256` (250,000 iterations, random 16-byte salt) → `AES-256-GCM` (random 12-byte IV) derived from the user's personal Sync Passphrase. Neither VPS #1 nor Instabox ever receives the passphrase or plaintext.

```json
{
  "ttlMinutes": 15,
  "envelope": {
    "ciphertextBase64": "<base64-aes-256-gcm-ciphertext-and-auth-tag>",
    "ivBase64": "<base64-12-byte-iv>",
    "saltBase64": "<base64-16-byte-pbkdf2-salt>",
    "iterations": 250000,
    "sha256Ciphertext": "<hex-sha256-integrity-digest>",
    "summary": {
      "projectCount": 4,
      "taskCount": 182,
      "payloadBytes": 94208,
      "snapshotIso": "2026-12-03T03:30:00.000Z"
    }
  }
}
```

**Burn-After-Read Lifecycle**:
1. Device A encrypts snapshot → `POST /api/transit/push` (VPS #1) → `POST /internal/transit/push` (Instabox RAM Map, 15-min TTL, replaces any older drop for same `accountId`).
2. Device B checks `GET /api/transit/status` → sees non-sensitive metadata (sender device label, project/task counts, countdown timer).
3. Device B enters Sync Passphrase → `POST /api/transit/pull` → decrypts locally via Web Crypto.
4. Immediately upon successful decryption, Device B calls `POST /api/transit/burn` with `{ dropId, burnToken }` → Instabox overwrites string buffers and deletes the Map entry immediately (also auto-burns after 4 failed pull attempts or 15-min TTL).

### 3.5 Canonical Project & Task CPM Schema (Summary)

- **`Project`**: `id`, `ownerId`, `workspaceName`, `category`, `name`, `description`, `coverUrl` (Liquid Ink data URL or uploaded image), `status`, `priority`, `startDate`, `targetEndDate`, `baselineEndDate`, `statusDate`, `progressRollupMode`, `calendar` (`workingDays`, `hoursPerDay`, `holidays[]`), `resources[]`, `assignments[]`, `baselines[]`, `activeBaselineId`.
- **`Task`**: `id`, `uid` (stable MS Project integer UID), `projectId`, `parentId`, `wbsCode`, `outlineLevel`, `orderIndex`, `level`, `name`, `description`, `note`, `schedulingMode` (`auto` | `manual`), `startDate`, `endDate`, `baselineStartDate`, `baselineEndDate`, `durationDays`, `progress`, `status`, `priority`, `constraintType` (`ASAP`, `ALAP`, `MSO`, `MFO`, `SNET`, `SNLT`, `FNET`, `FNLT`), `dependencies[]` (`predecessorId`, `type: FS|SS|FF|SF`, `lagDays`), `checklist[]`, `comments[]`, `highlightColor`, `isMilestone`.

---

## 4. Complete HTTP API & Internal Relay Contract

### 4.1 Public & Member Auth Routes (VPS #1)

| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Live health, `serverRole`, document engine status, and `transitBridge` topology/stats |
| `GET /api/auth/bootstrap-status` | Public | Reports whether Super Admin is initialized (`adminInitialized`) and invite-only state |
| `POST /api/auth/request-access` | Public (Rate-limited) | New user submits access request (`displayName`, `email`, `workspaceLabel`, `note`) → `pending` queue |
| `POST /api/auth/activate-device` | Public (Rate-limited) | First-time 1x activation with Unique Code (`TRXS-...`) + cryptographic `deviceId`/`deviceFingerprint` |
| `POST /api/auth/fingerprint-login` | Public (Rate-limited) | Instant 1-click re-login using bound `deviceId` + `deviceFingerprint` |
| `POST /api/auth/verify-session` | `Bearer <token>` | Validates persistent session + device fingerprint; returns live account & pending badge count |
| `POST /api/auth/logout` | Public | Client logout acknowledgment (local vault preserved) |
| `POST /api/auth/admin/setup` | Public (1-time only) | Initializes Super Admin password if `ADMIN_BOOTSTRAP_SECRET` was not pre-seeded |
| `POST /api/auth/admin/login` | Public (Rate-limited) | Super Admin email + scrypt password login and device binding |

### 4.2 Protected Super Administrator Routes (VPS #1 · `requireSuperAdmin`)

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/admin/overview` | Full accounts list, active/revoked devices, unique codes, and live counters |
| `POST /api/admin/accounts/:accountId/activate` | Approves pending member, sets `maxDevices`, optionally issues & returns `plainCode` |
| `PATCH /api/admin/accounts/:accountId` | Suspends/restores account or adjusts `maxDevices` quota |
| `DELETE /api/admin/accounts/:accountId/devices/:deviceId` | Remotely revokes a specific bound device immediately |
| `POST /api/admin/codes` | Generates a new Unique Code (`TRXS-XXXX-XXXX-XXXX`) with device limit & optional expiry |
| `POST /api/admin/codes/:codeId/revoke` | Permanently revokes an issued Unique Code |
| `GET /api/admin/codes/:codeId/reveal` | Decrypts and returns plaintext code for admin copy-to-clipboard |

### 4.3 E2EE Transit Gateway Routes (VPS #1 · `requireAuthenticatedMember`)

| Public Gateway Path (VPS #1) | Forwarded Internal Path (Instabox) | Action |
| :--- | :--- | :--- |
| `GET /api/transit/status` | `GET /internal/transit/status` | Check if an active encrypted RAM drop exists for the authenticated `accountId` |
| `POST /api/transit/push` | `POST /internal/transit/push` | Upload AES-256-GCM envelope to RAM Drop-Box (replaces previous drop) |
| `POST /api/transit/pull` | `POST /internal/transit/pull` | Download encrypted envelope (`burnImmediately` optional) |
| `POST /api/transit/burn` | `POST /internal/transit/burn` | Immediately purge drop from RAM using `dropId` + `burnToken` |
| `DELETE /api/transit/drop` | `DELETE /internal/transit/drop` | Manually cancel/burn any pending drop for current account |

**Required Internal Headers (VPS #1 → Instabox)**:
- `X-Transit-Secret`: Must match `TRANSIT_SHARED_SECRET` (`>= 16` chars, verified with `crypto.timingSafeEqual`).
- `X-Traxs-Account-Id`: Authenticated `accountId` resolved by VPS #1.
- `X-Traxs-Device-Id` & `X-Traxs-Device-Label`: Authenticated sender device metadata (on `push`).

### 4.4 Layer 3 Document & Optional AI Routes (VPS #1)

| Method & Path | Purpose |
| :--- | :--- |
| `POST /api/documents/inspect` | Native OLE2 CFBF `.mpp` reader, MS Project `.pdf` extractor, MSPDI `.xml` parser (up to 20 MB binary / 28 MB JSON) |
| `POST /api/documents/mpp-diagnostics` | Binary `.mpp` fact-checker & diagnostic report |
| `POST /api/documents/export-xml` / `validate-export` / `compare-roundtrip` / `export-mpp` | MSPDI XML export, validation, round-trip diff, optional sidecar `.mpp` writer (`501` if unconfigured) |
| `POST /api/assistant/interpret` | Optional Gemini NL command proxy (only active when `GEMINI_API_KEY` is configured server-side) |

---

## 5. Split-Node Environment Matrix (VPS #1 vs. Instabox)

Generate one strong shared secret for the VPS #1 ↔ Instabox link:
```bash
openssl rand -hex 32
```

| Environment Variable | VPS #1 (Debian 13 · App + Auth) | VPS #2 (Instabox · RAM Sync Relay) |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | `production` |
| `PORT` | `3000` | `3000` *(or Instabox assigned port)* |
| `SERVER_ROLE` | `app` *(or `full`)* | **`transit`** |
| `APP_URL` | `https://traxs.yourdomain.com` | *(unused)* |
| `NODE_OPTIONS` | `--max-old-space-size=1024` | `--max-old-space-size=320` *(scale per §2.2)* |
| `SUPER_ADMIN_EMAIL` | `seseruan8@gmail.com` | *(unused)* |
| `SESSION_SECRET` | `<32+ char hex secret>` | *(unused)* |
| `AUTH_DATA_DIR` | `/app/data` *(MUST be persistent volume)* | *(unused — 0 disk writes)* |
| `TRANSIT_BRIDGE_URL` | `https://transit.yourdomain.com` *(or `http://<instabox-wg-ip>:3000`)* | *(leave empty)* |
| `TRANSIT_SHARED_SECRET` | `<same 64-char hex secret>` | `<same 64-char hex secret>` |
| `TRANSIT_MAX_DROP_MB` | `16` | `16` |
| `TRANSIT_MAX_GLOBAL_MB` | *(unused when relayed)* | `128` – `512` *(per Instabox RAM)* |
| `GEMINI_API_KEY` | *(optional)* | *(unused)* |

---

## 6. Network Security & Firewall Rules

1. **VPS #1 (Debian 13)**:
   - Public ports open: `80/tcp`, `443/tcp`, `22/tcp` (SSH key-only).
   - Reverse proxy body size limit: **`32MB`** (Caddy `request_body { max_size 32MB }` or Nginx `client_max_body_size 32M`).
   - Persistent volume: mount `traxs_auth_data:/app/data` (or bind `/var/lib/totale-traxs/data:/app/data` owned by UID `1000` / `node`).
2. **VPS #2 (Instabox)**:
   - **Restrict Ingress**: Allow traffic to Instabox transit port **ONLY from VPS #1's IP address** (via UFW/firewall or WireGuard private subnet), OR expose via HTTPS reverse proxy (`transit.yourdomain.com`) with `32MB` body limit + strong 64-char `TRANSIT_SHARED_SECRET`.
   - Never expose `/internal/transit/*` without `TRANSIT_SHARED_SECRET` (the server automatically refuses requests with HTTP `503` if the secret is missing or `< 16` chars).

---

## 7. Hermes Automated Compatibility Audit Protocol

Hermes should run the following 5 diagnostic stages and produce a **PASS / WARN / FAIL** report before go-live.

### Stage 1 — Host & Runtime Compatibility Probe (Run on Both VPS #1 and Instabox)
```bash
echo "=== HOST PROFILE ==="
uname -a
cat /etc/os-release | grep PRETTY_NAME
nproc
free -h
swapon --show
df -h /
node -v   # MUST be >= v22.18.0 for native `node server.ts`
```
- **Pass Criteria**:
  - VPS #1: Debian 13, 2 vCPU, 4 GB RAM, **>= 2 GB active swap**, `>= 4 GB` free disk, Node `v22.18+` (or Docker `node:22-slim`).
  - Instabox: Node `v22.18+` (or Docker), `>= 256 MB` free RAM, persistent process runtime.

### Stage 2 — VPS #1 ↔ Instabox Network Latency & Payload Limit Probe (Run on VPS #1)
```bash
# 1. Measure RTT & verify Instabox health
curl -w "\nRTT_TOTAL: %{time_total}s\nHTTP_CODE: %{http_code}\n" \
  -fsS "${TRANSIT_BRIDGE_URL}/api/health"

# 2. Verify unauthorized call is rejected (MUST return HTTP 401)
curl -s -o /dev/null -w "UNAUTH_STATUS: %{http_code}\n" \
  -H "X-Traxs-Account-Id: probe" \
  "${TRANSIT_BRIDGE_URL}/internal/transit/status"
```
- **Pass Criteria**: `HTTP_CODE: 200`, `"serverRole":"transit"`, `"secretConfigured":true`, `RTT_TOTAL < 0.20s`, and `UNAUTH_STATUS: 401`.

### Stage 3 — VPS #1 Persistent Auth Volume Verification
```bash
# Confirm auth-registry.json survives container restart and is mode 0600
ls -la /app/data/auth-registry.json 2>/dev/null || ls -la /opt/totale-traxs/data/auth-registry.json
```
- **Pass Criteria**: Backed by a named Docker volume (`traxs_auth_data`) or host directory outside the ephemeral container layer; permissions `0600`.

### Stage 4 — End-to-End Split-Node Verification (Local or Live Smoke Test)
```bash
# Verify VPS #1 reports split_remote_relay topology
curl -fsS https://traxs.yourdomain.com/api/health | grep -E '"topology":"split_remote_relay"|"ok":true'

# Verify self-hosted fonts are served cleanly without external CDN
curl -fsSI https://traxs.yourdomain.com/fonts/dm-sans-normal-400-latin.woff2 | head -n 5
```

### Stage 5 — Hermes Go / No-Go Verdict Table

| Audit Gate | Required Result | Action if Failed |
| :--- | :--- | :--- |
| VPS #1 4 GB RAM + Swap | `>= 2 GB` swap active, `NODE_OPTIONS=--max-old-space-size=1024` | Create `/swapfile` (2 GB) before running `npm run build` |
| VPS #1 Auth Persistence | `/app/data` mounted on persistent volume | Attach Docker volume `traxs_auth_data:/app/data` before inviting users |
| Reverse Proxy Upload Cap | `>= 32 MB` on both VPS #1 and Instabox proxy | Update Caddy/Nginx/Traefik body limit to `32MB` |
| Instabox Transit Auth | `401` without `X-Transit-Secret`, `200` with valid secret | Verify identical 64-char `TRANSIT_SHARED_SECRET` on both nodes |
| Zero-Storage Compliance | 0 project files written to VPS #1 or Instabox disk; burn-after-read returns `hasPendingDrop: false` | Audit env vars & confirm `SERVER_ROLE=transit` on Instabox |

---

## 8. Ready-to-Use Prompt for Hermes

> *"Read `HERMES_INFRA_AND_SCHEMA_AUDIT.md`, `DEPLOYMENT.md`, and `AGENTS.md`. Audit compatibility across my two hosts: VPS #1 (Debian 13, 2 vCPU, 4 GB RAM) for App + Auth, and VPS #2 (Instabox) for dedicated `SERVER_ROLE=transit` E2EE RAM Sync. Run Stages 1–4 of the Hermes Compatibility Audit Protocol, inspect memory/swap headroom, verify whether Instabox supports persistent Node 22 / Docker processes and 32 MB request bodies, and return the filled Go / No-Go Verdict Table with exact `TRANSIT_MAX_GLOBAL_MB` and `NODE_OPTIONS` recommendations."*
