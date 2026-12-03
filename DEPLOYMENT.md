# Totale Traxs — VPS Deployment & Operations Guide

> **Target Production Fleet**:
> - **`vps2` (App + Auth + Docs)**: `traxs.totale.web.id` · **Debian 13 (Trixie)** · **7.5 GiB RAM + 4.0 GiB Swap** · Docker + Traefik ingress
> - **Instabox `metal` (Dedicated E2EE RAM Transit Relay)**: Node.js `v22.23.3` · **~7.0 GiB RAM** · Stateless `SERVER_ROLE=transit` on **dedicated port `3090`**
> - **Full Schema & Hermes Audit Spec**: See [`HERMES_INFRA_AND_SCHEMA_AUDIT.md`](./HERMES_INFRA_AND_SCHEMA_AUDIT.md)

This guide covers safe SHA-pinned deployments on **`vps2`**, persistent `/app/data` auth volume attachment, CLI-only production Super Admin bootstrap, **Instabox `metal` port `3090`** transit setup, and zero-drama rollbacks.

---

## 1. Resource Budget & Topology (`vps2` + Instabox `metal`)

- **`vps2` (`traxs.totale.web.id`)**: Runs the compiled SPA (`dist/`), invite-only Auth/Admin metadata (`/api/auth/*`, `/api/admin/*`), authenticated Layer 3 document parsers (`/api/documents/*`), optional Gemini NL assistant (`/api/assistant/command`), and the `/api/transit/*` gateway.
- **Instabox `metal` (`PORT=3090`)**: Runs the stateless RAM-only E2EE Transit Relay (`SERVER_ROLE=transit`). Dedicated port **`3090`** avoids host ports already occupied by `mirachat-frontend` (`3000`), `diecut-room` (`3001`), and `trading-desk` (`8088`).

| Host / Container | Recommended Limits | Key Env Settings |
| :--- | :--- | :--- |
| `vps2` — `totale-traxs` | `1.5 vCPU` · `1536M` RAM (`384M` reservation) | `NODE_ENV=production`, `PORT=3000`, `SERVER_ROLE=app`, `TRUST_PROXY=1`, `NODE_OPTIONS=--max-old-space-size=1024`, `AUTH_DATA_DIR=/app/data` |
| Instabox `metal` — `totale-traxs-transit` | `1.0 vCPU` · `768M` RAM (`128M` reservation) | `NODE_ENV=production`, `PORT=3090`, `SERVER_ROLE=transit`, `NODE_OPTIONS=--max-old-space-size=512`, `TRANSIT_MAX_GLOBAL_MB=256` |

---

## 2. Pre-Deployment Checklist

1. **Preserve Existing `vps2` Traefik Stack**: Do **not** blindly overwrite your live `vps2` Traefik compose configuration with the repo's generic `docker-compose.yml`. Merge only the persistent `/app/data` volume mount, hardened environment variables, and pinned SHA image tag.
2. **Backup Persistent Auth Data Before Upgrades**:
   ```bash
   mkdir -p /var/backups/totale-traxs
   docker run --rm -v traxs_auth_data:/data -v /var/backups/totale-traxs:/backup alpine \
     tar czf "/backup/auth-data-$(date +%Y%m%d-%H%M%S).tar.gz" -C /data .
   ```
   *(Also export a `.json` workspace backup from any staging browser profile before testing destructive updates.)*
3. **Reverse Proxy Body Size Limit (`>= 32 MB`)**:
   - `.mpp`/`.pdf` document uploads accept up to 20 MB binary (~28 MB base64 JSON).
   - E2EE transit snapshots default to `TRANSIT_MAX_DROP_MB=16` (~12 MiB plaintext).
   - Configure Traefik (`buffering.maxRequestBodyBytes=33554432`), Caddy (`request_body { max_size 32MB }`), or Nginx (`client_max_body_size 32M`).
4. **Self-Hosted Typography**: All 44 `.woff2` font files live under `public/fonts/` and copy into `dist/fonts/` during `npm run build` (zero external CDN required).

---

## 3. Track A — Safe SHA-Pinned Docker Deployment on `vps2` (Recommended)

> [!IMPORTANT]
> **Avoid Blind `main` Auto-Deploy**: Always build/tag an immutable image by Git commit SHA (`totale-traxs:<git-sha>`), verify CI (`npm run lint && npm run build`) is green, and roll forward by updating `TRAXS_IMAGE`. Rollback is then an instant image-tag swap with zero rebuild risk.

### Step 1 — Build & Tag Immutable Release Image
```bash
GIT_SHA=$(git rev-parse --short HEAD)
docker build -t "totale-traxs:${GIT_SHA}" .
```

### Step 2 — Configure Production Environment on `vps2`
```env
NODE_ENV=production
PORT=3000
SERVER_ROLE=app
TRUST_PROXY=1
APP_URL=https://traxs.totale.web.id
NODE_OPTIONS=--max-old-space-size=1024
SUPER_ADMIN_EMAIL=seseruan8@gmail.com
SESSION_SECRET=<64-char-hex-secret-do-not-rotate-casually>
AUTH_DATA_DIR=/app/data
TRANSIT_BRIDGE_URL=https://transit.totale.web.id
TRANSIT_SHARED_SECRET=<same-64-char-hex-secret-as-instabox>
TRANSIT_MAX_DROP_MB=16
GEMINI_API_KEY=
MPP_SIDECAR_URL=
```

### Step 3 — Attach Persistent `/app/data` Volume & Start
Ensure your `vps2` service mounts `traxs_auth_data:/app/data` (or a host bind directory owned by UID `1000` / `node` with mode `0700`):
```bash
TRAXS_IMAGE="totale-traxs:${GIT_SHA}" docker compose up -d --no-build totale-traxs
```

### Step 4 — Mandatory Production CLI Super Admin Bootstrap (One-Time)
In `NODE_ENV=production`, public HTTP setup (`POST /api/auth/admin/setup`) is permanently blocked (`HTTP 403`). Initialize Super Admin locally on `vps2`:
```bash
docker exec -it totale-traxs npm run admin:bootstrap -- --email admin@totale.web.id
```
*(Prompts securely for a password >= 10 characters; pass `--force` only when intentionally resetting admin credentials and rotating admin device sessions.)*

### Step 5 — Strict Split-Node Health Verification
```bash
# Assert BOTH split_remote_relay AND live remoteRelayReachable === true
curl -fsS "https://traxs.totale.web.id/api/health?probe=1" | node -e "
  const d = JSON.parse(require('fs').readFileSync(0,'utf8'));
  const tb = d.transitBridge || {};
  if (!d.ok || tb.topology !== 'split_remote_relay' || tb.remoteRelayReachable !== true) {
    console.error('HEALTH CHECK FAILED:', JSON.stringify(d, null, 2));
    process.exit(1);
  }
  console.log('LIVE SPLIT-NODE OK · RTT:', tb.remoteRelayLatencyMs, 'ms');
"

# Verify self-hosted fonts
curl -fsSI https://traxs.totale.web.id/fonts/dm-sans-normal-400-latin.woff2 | head -n 5
```

### Step 6 — Instant Rollback (Zero Rebuild)
```bash
TRAXS_IMAGE="totale-traxs:${PREV_GOOD_SHA}" docker compose up -d --no-build totale-traxs
```
*(If `auth-registry.json` was ever corrupted, restore the latest `.tar.gz` from `/var/backups/totale-traxs/` into `traxs_auth_data` and restart; the server automatically preserves damaged files as `auth-registry.json.corrupt.<timestamp>` and fails closed with HTTP `503`.)*

---

## 4. Track B — Dedicated Instabox `metal` Transit Relay (`PORT=3090`)

Deploy the exact same repository on **Instabox `metal`** in stateless RAM-only transit mode on dedicated **port `3090`**:

```env
NODE_ENV=production
PORT=3090
SERVER_ROLE=transit
TRUST_PROXY=1
NODE_OPTIONS=--max-old-space-size=512
TRANSIT_SHARED_SECRET=<exact_same_64_char_secret_as_vps2>
TRANSIT_MAX_DROP_MB=16
TRANSIT_MAX_GLOBAL_MB=256
```

- **Start via Docker Compose profile**:
  ```bash
  TRAXS_IMAGE="totale-traxs:${GIT_SHA}" docker compose --profile transit up -d transit-relay
  ```
- **Or direct Node 22 (`v22.23.3`)**:
  ```bash
  NODE_ENV=production PORT=3090 SERVER_ROLE=transit \
    NODE_OPTIONS="--max-old-space-size=512" \
    TRANSIT_SHARED_SECRET="<64-char-hex>" \
    node server.ts
  ```
- **Verify Instabox Relay**:
  ```bash
  curl -fsS http://127.0.0.1:3090/api/health
  # Expected: {"ok":true,"serverRole":"transit","transitBridge":{"topology":"dedicated_transit_node","secretConfigured":true,...}}
  ```
- **1800s Auto-Suspend Note**: If Instabox `metal` auto-suspends idle processes after 30 minutes and causes unexpected cold-start timeouts or lost 15-minute drops, you can seamlessly fall back to local RAM transit on `vps2` by setting `TRANSIT_BRIDGE_URL=""` and `SERVER_ROLE=full` on `vps2`.

---

## 5. Track C — Manual Bare-Metal (`systemd` + Caddy/Nginx)

For bare-metal Debian 13 installs without Docker:
1. Install Node.js `v22.18+`, build cleanly (`npm ci || npm install --no-audit --no-fund && npm run build`), and store `.env` with `chmod 600`.
2. Run `NODE_ENV=production node server/bootstrapAdminCli.ts --email admin@totale.web.id` once as the service user.
3. Configure Caddy (`request_body { max_size 32MB }`) or Nginx (`client_max_body_size 32M`) forwarding to `127.0.0.1:3000` with `TRUST_PROXY=1`.

---

## 6. Troubleshooting Playbook

| Symptom | Root Cause | Fix |
| :--- | :--- | :--- |
| `403` on `POST /api/auth/admin/setup` | Production CLI-only bootstrap guardrail active | Run `docker exec -it totale-traxs npm run admin:bootstrap` locally on `vps2` |
| `503` on `/api/auth/bootstrap-status` | Corrupt `auth-registry.json` (fail-closed protection) | Inspect `/app/data/auth-registry.json.corrupt.*` and restore latest backup |
| `remoteRelayReachable: false` on `/api/health?probe=1` | Instabox `metal:3090` unreachable, suspended, or secret mismatch | Check Instabox process on port `3090`, firewall/TLS proxy, and `TRANSIT_SHARED_SECRET` |
| `413 Request Entity Too Large` | Reverse proxy body limit below 32 MB | Increase Traefik/Caddy/Nginx body limit to `32MB` |
| `401` on `/api/documents/*` or `/api/assistant/command` | Missing/expired/revoked Bearer session | Sign in again; check device was not revoked in Admin Panel |
| `SESSION_SECRET` rotated accidentally | Derived HMAC keys changed | Restore previous `SESSION_SECRET` (or `/app/data/.session-secret`) from backup |
