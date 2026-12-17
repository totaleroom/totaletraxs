# Totale Traxs — VPS Deployment & Operations Guide

> **Target Production Fleet**:
> - **`vps2` (App + Auth + Docs)**: `traxs.totale.web.id` · **Debian 13 (Trixie)** · **7.5 GiB RAM + 4.0 GiB Swap** · Bun `1.4.5` (`oven/bun:1-slim`) + Docker Compose + Traefik ingress
> - **Transit Relay (`transit.totale.web.id`)**: Bun `1.4.5` (`oven/bun:1-slim`) · Stateless `SERVER_ROLE=transit` (`server/transitApp.ts`) on **port `3090`**
> - **Full Schema & Hermes Audit Spec**: See [`HERMES_INFRA_AND_SCHEMA_AUDIT.md`](./HERMES_INFRA_AND_SCHEMA_AUDIT.md)
> - **AI Agent Operations & Clean-Slate Override**: See [`AGENTS.md`](./AGENTS.md)

This guide covers both **routine incremental SHA-pinned upgrades** (Track A) and **Clean-Slate Fresh Redeploys for major architecture cutovers** (Section 4), plus **Instabox `metal` port `3090`** transit setup and rollbacks.

---

## 1. Resource Budget & Topology (`vps2` + Instabox `metal`)

- **`vps2` (`traxs.totale.web.id`)**: Runs the compiled SPA (`dist/`), invite-only Auth/Admin metadata (`/api/auth/*`, `/api/admin/*`), authenticated Layer 3 document parsers (`/api/documents/*`), optional Gemini NL assistant (`/api/assistant/command`), and the `/api/transit/*` gateway.
- **Instabox `metal` (`PORT=3090`)**: Runs the stateless RAM-only E2EE Transit Relay (`SERVER_ROLE=transit`). Dedicated port **`3090`** avoids host ports already occupied by `mirachat-frontend` (`3000`), `diecut-room` (`3001`), and `trading-desk` (`8088`).

| Host / Container | Recommended Limits | Key Env Settings |
| :--- | :--- | :--- |
| `vps2` — `totale-traxs` | `1.5 vCPU` · `1536M` RAM (`384M` reservation) | `NODE_ENV=production`, `PORT=3000`, `SERVER_ROLE=app`, `TRUST_PROXY=1`, `AUTH_DATA_DIR=/app/data` |
| `vps2` — `totale-traxs-transit` | `1.0 vCPU` · `768M` RAM (`128M` reservation) | `NODE_ENV=production`, `PORT=3090`, `SERVER_ROLE=transit`, `TRANSIT_MAX_GLOBAL_MB=256` |

---

## 2. Pre-Deployment Checklist

1. **Protect Host Traefik & Sibling Services (Always Applies)**:
   - Never stop, delete, or overwrite your live `vps2` Traefik proxy, TLS certificates, firewall rules, or sibling applications (`mirachat-frontend`, `diecut-room`, `trading-desk`).
   - Keep Traefik routing labels in your host compose override file (e.g., `docker-compose.traefik.yml`) rather than overwriting them with the repo's base `docker-compose.yml`.
2. **Choose the Right Upgrade Mode**:
   - **Routine Incremental Upgrade (Track A)**: Keep existing `traxs_auth_data` volume & `SESSION_SECRET`, and back up `/app/data` before swapping images:
     ```bash
     mkdir -p /var/backups/totale-traxs
     docker run --rm -v traxs_auth_data:/data -v /var/backups/totale-traxs:/backup alpine \
       tar czf "/backup/auth-data-$(date +%Y%m%d-%H%M%S).tar.gz" -C /data .
     ```
   - **Clean-Slate Fresh Redeploy (Section 4)**: When upgrading across major architectural changes and intending to start cleanly from scratch, skip legacy backups and follow **Section 4** directly to wipe old Totale Traxs containers, images, auth volume, and secrets cleanly.
3. **Reverse Proxy Body Size Limit (`>= 32 MB`)**:
   - `.mpp`/`.pdf` document uploads accept up to 20 MB binary (~28 MB base64 JSON).
   - E2EE transit snapshots default to `TRANSIT_MAX_DROP_MB=16` (~12 MiB plaintext).
   - Configure Traefik (`buffering.maxRequestBodyBytes=33554432`), Caddy (`request_body { max_size 32MB }`), or Nginx (`client_max_body_size 32M`).
4. **Self-Hosted Typography**: All 44 `.woff2` font files live under `public/fonts/` and copy into `dist/client/fonts/` during `bun run build` (zero external CDN required).

---

## 3. Track A — Routine Incremental SHA-Pinned Deployment on `vps2`

> [!IMPORTANT]
> Use **Track A** for standard minor/patch updates where existing user accounts, devices, and invite codes must be kept intact. For a full fresh install replacing an older production commit, jump straight to **Section 4 (Clean-Slate Fresh Redeploy)**.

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
SUPER_ADMIN_EMAIL=seseruan8@gmail.com
SESSION_SECRET=<64-char-hex-secret-keep-stable-for-routine-upgrades>
AUTH_DATA_DIR=/app/data
TRANSIT_BRIDGE_URL=https://transit.totale.web.id
TRANSIT_SHARED_SECRET=<same-64-char-hex-secret-as-instabox>
TRANSIT_MAX_DROP_MB=16
GEMINI_API_KEY=
MPP_SIDECAR_URL=
```

### Step 3 — Attach Persistent `/app/data` Volume & Start
Ensure your `vps2` service mounts `traxs_auth_data:/app/data` (or a host bind directory owned by UID `1000` / `bun` with mode `0700`):
```bash
TRAXS_IMAGE="totale-traxs:${GIT_SHA}" docker compose up -d --no-build totale-traxs
```

### Step 4 — Mandatory Production CLI Super Admin Bootstrap (First-Time Only)
In `NODE_ENV=production`, public HTTP setup (`POST /api/auth/admin/setup`) is permanently blocked (`HTTP 403`). Initialize Super Admin locally on `vps2`:
```bash
docker exec -it totale-traxs bun run admin:bootstrap -- --email seseruan8@gmail.com
```
*(Prompts securely for a password >= 10 characters; pass `--force` only when intentionally resetting admin credentials and rotating admin device sessions.)*

### Step 5 — Strict Split-Node Health Verification
```bash
# 1. Confirm public /api/health stays minimal
test "$(curl -fsS https://traxs.totale.web.id/api/health)" = '{"ok":true}'

# 2. Assert BOTH split_remote_relay AND live remoteRelayReachable === true (requires X-Transit-Secret)
curl -fsS -H "X-Transit-Secret: ${TRANSIT_SHARED_SECRET}" \
  "https://traxs.totale.web.id/api/health?probe=1" | bun -e "
  const d = await Bun.stdin.json();
  const tb = d.transitBridge || {};
  if (!d.ok || !d.serverRole || (tb.topology === 'split_remote_relay' && tb.remoteRelayReachable !== true)) {
    console.error('HEALTH CHECK FAILED:', JSON.stringify(d, null, 2));
    process.exit(1);
  }
  console.log('LIVE OK · topology:', tb.topology, '· RTT:', tb.remoteRelayLatencyMs ?? 'local', 'ms');
"

# 3. Verify self-hosted fonts & OpenAPI
curl -fsSI https://traxs.totale.web.id/fonts/dm-sans-normal-400-700-latin.woff2 | head -n 5
curl -fsSI https://traxs.totale.web.id/api/openapi.json | head -n 3
```

### Step 6 — Instant Rollback (Zero Rebuild)
```bash
TRAXS_IMAGE="totale-traxs:${PREV_GOOD_SHA}" docker compose up -d --no-build totale-traxs
```
*(If `auth-registry.json` was ever corrupted during routine operation, restore the latest `.tar.gz` from `/var/backups/totale-traxs/` into `traxs_auth_data` and restart; the server automatically preserves damaged files as `auth-registry.json.corrupt.<timestamp>` and fails closed with HTTP `503`.)*

---

## 4. Clean-Slate Fresh Redeploy (Major Upgrade Cutover)

Use this procedure whenever you want to **discard legacy images, containers, auth volumes, and old secrets from an earlier commit and deploy the new major version cleanly from zero**, while keeping **Traefik and all sibling applications on `vps2` / Instabox `metal` 100% untouched**.

> [!NOTE]
> **For Autonomous Agents (Hermes / Antigravity CLI)**: When the human operator requests a clean-slate redeploy in chat, execute Steps 1–6 directly without taking legacy backups and without refusing to replace the old version. See [`AGENTS.md`](./AGENTS.md) Playbook F.

### Step 1 — Verify Existing Traefik Network & Override File (`vps2`)
Confirm which external Docker network / override file attaches `totale-traxs` to Traefik (read-only):
```bash
docker inspect totale-traxs --format '{{json .NetworkSettings.Networks}}' 2>/dev/null || true
ls -la docker-compose*.yml
```

### Step 2 — Clean Git Pull & Sync to Latest `main`
Ensure your server checkout matches `origin/main` cleanly with zero leftover files from older commits (preserving `.env` and any host Traefik override file):
```bash
git fetch origin --prune
git checkout main
git reset --hard origin/main
git clean -fd -e .env -e 'docker-compose.*.yml' -e 'docker-compose.override.yml'
GIT_SHA=$(git rev-parse --short HEAD)
```

### Step 3 — Surgical Wipe of Totale Traxs Stack Only (No Backup, Zero Collateral)
> Never run global `docker system prune -a` or `docker volume prune` on multi-app hosts.

On **`vps2`**:
```bash
# Stop & remove only Totale Traxs container
docker compose down --remove-orphans || true
docker rm -f totale-traxs 2>/dev/null || true

# Delete legacy Totale Traxs auth volume(s) directly
for vol in $(docker volume ls -q | grep -E 'traxs.*auth|traxs_auth_data'); do
  docker volume rm -f "$vol"
done

# Delete all old totale-traxs images
docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' \
  | awk '$1 ~ /^totale-traxs:/ {print $2}' \
  | sort -u \
  | xargs -r docker rmi -f
```

On **Instabox `metal`** *(if split-node transit is used — leaves ports `3000`, `3001`, `8088` untouched)*:
```bash
docker rm -f totale-traxs-transit 2>/dev/null || true
docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' \
  | awk '$1 ~ /^totale-traxs:/ {print $2}' \
  | sort -u \
  | xargs -r docker rmi -f
```

### Step 4 — Rotate Fresh Secrets & Build `--no-cache`
```bash
# Generate fresh 64-char hex secrets and place them in .env (use identical TRANSIT_SHARED_SECRET on Instabox)
echo "SESSION_SECRET=$(openssl rand -hex 32)"
echo "TRANSIT_SHARED_SECRET=$(openssl rand -hex 32)"

# Build clean image without stale cache layers
docker build --no-cache -t "totale-traxs:${GIT_SHA}" .

# Start fresh container (add -f docker-compose.traefik.yml if your host uses a Traefik override file)
TRAXS_IMAGE="totale-traxs:${GIT_SHA}" docker compose up -d --no-build --force-recreate totale-traxs
```

### Step 5 — Bootstrap Fresh Super Admin via Local CLI
```bash
docker exec -it totale-traxs bun run admin:bootstrap -- --email seseruan8@gmail.com
```

### Step 6 — Strict Post-Cutover Verification
```bash
# 1. Verify minimal public /api/health & authenticated split-node probe
curl -fsS "https://traxs.totale.web.id/api/health"
curl -fsS -H "X-Transit-Secret: ${TRANSIT_SHARED_SECRET}" \
  "https://traxs.totale.web.id/api/health?probe=1"

# 2. Verify public web admin setup is blocked (MUST be 403)
curl -s -o /dev/null -w "ADMIN_SETUP_HTTP=%{http_code}\n" \
  -X POST -H "Content-Type: application/json" \
  -d '{"email":"x@y.test","password":"Password123!"}' \
  https://traxs.totale.web.id/api/auth/admin/setup

# 3. Verify self-hosted fonts & OpenAPI serve HTTP 200
curl -s -o /dev/null -w "FONT_HTTP=%{http_code}\n" \
  https://traxs.totale.web.id/fonts/dm-sans-normal-400-700-latin.woff2
curl -s -o /dev/null -w "OPENAPI_HTTP=%{http_code}\n" \
  https://traxs.totale.web.id/api/openapi.json
```

> [!NOTE]
> **Post-Cutover Client Notice**: Because `auth-registry.json` and `SESSION_SECRET` were freshly initialized, any previously open browser tab will receive `401` on old tokens and redirect cleanly to the Welcome Portal. Because Totale Traxs is Local-First, project data stored in the browser's Local Vault stays on the user's device; users simply hard-refresh (to update the PWA service worker) and activate/sign in against the new production server.

---

## 5. Track B — Dedicated Instabox `metal` Transit Relay (`PORT=3090`)

Deploy the exact same repository on **Instabox `metal`** in stateless RAM-only transit mode on dedicated **port `3090`**:

```env
NODE_ENV=production
PORT=3090
SERVER_ROLE=transit
TRUST_PROXY=1
TRANSIT_SHARED_SECRET=<exact_same_64_char_secret_as_vps2>
TRANSIT_MAX_DROP_MB=16
TRANSIT_MAX_GLOBAL_MB=256
```

- **Start via Docker Compose**:
  ```bash
  docker compose -f /home/dev/services/totaletraxs/compose.yaml up -d --no-build --force-recreate transit
  ```
- **Or direct Bun (`1.4.5`)**:
  ```bash
  NODE_ENV=production PORT=3090 SERVER_ROLE=transit \
    TRANSIT_SHARED_SECRET="<64-char-hex>" \
    bun server.ts
  ```
- **Verify Transit Relay**:
  ```bash
  # Public health returns minimal {"ok":true}; operator health requires X-Transit-Secret
  curl -fsS http://127.0.0.1:3090/api/health
  curl -fsS -H "X-Transit-Secret: ${TRANSIT_SHARED_SECRET}" http://127.0.0.1:3090/api/health
  # Expected (with secret): {"ok":true,"serverRole":"transit","transitBridge":{"topology":"dedicated_transit_node","secretConfigured":true,...}}
  ```
- **1800s Auto-Suspend Note**: If Instabox `metal` auto-suspends idle processes after 30 minutes and causes unexpected cold-start timeouts or lost 15-minute drops, you can seamlessly fall back to local RAM transit on `vps2` by setting `TRANSIT_BRIDGE_URL=""` and `SERVER_ROLE=full` on `vps2`.

---

## 6. Track C — Manual Bare-Metal (`systemd` + Caddy/Nginx)

For bare-metal Debian 13 installs without Docker:
1. Install Bun `1.4+` via Mise, build cleanly (`bun install --frozen-lockfile && bun run build`), and store `.env` with `chmod 600`.
2. Run `NODE_ENV=production bun server/bootstrapAdminCli.ts --email seseruan8@gmail.com` once as the service user.
3. Configure Caddy (`request_body { max_size 32MB }`) or Nginx (`client_max_body_size 32M`) forwarding to `127.0.0.1:3000` with `TRUST_PROXY=1`.

---

## 7. Troubleshooting Playbook

| Symptom | Root Cause | Fix |
| :--- | :--- | :--- |
| `403` on `POST /api/auth/admin/setup` | Production CLI-only bootstrap guardrail active | Run `docker exec -it totale-traxs bun run admin:bootstrap` locally on `vps2` |
| `503` on `/api/auth/bootstrap-status` | Corrupt `auth-registry.json` (fail-closed protection) | Restore backup on routine upgrades, or run Section 4 clean-slate wipe if resetting intentionally |
| `remoteRelayReachable: false` on `/api/health?probe=1` | Instabox `metal:3090` unreachable, suspended, or secret mismatch | Check Instabox process on port `3090`, firewall/TLS proxy, and synchronized `TRANSIT_SHARED_SECRET` |
| `413 Request Entity Too Large` | Reverse proxy body limit below 32 MB | Increase Traefik/Caddy/Nginx body limit to `32MB` |
| `401` on `/api/documents/*` or `/api/assistant/command` | Missing/expired/revoked Bearer session (or post-clean-slate secret rotation) | Sign in again; check device was not revoked in Admin Panel |
| Old UI or cached service worker after clean-slate deploy | Browser holding prior PWA cache | Hard-reload (`Ctrl+Shift+R` / clear site cache for `traxs.totale.web.id`) and sign in |
