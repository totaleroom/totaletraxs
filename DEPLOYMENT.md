# Totale Traxs — VPS Deployment & Operations Guide

> **Target Host Profile**: **Debian 13 (Trixie)** · **2 vCPU** · **8 GB RAM** · SSD/NVMe  
> **Supported Tracks**: **Track A — Dokploy (Recommended)** · **Track B — Manual Bare-Metal (`systemd` + Caddy / Nginx)**

This guide covers end-to-end production deployment, resource calibration, upload/proxy tuning, Firebase domain authorization, monitoring, and zero-stress rollbacks for **Totale Traxs**.

---

## 1. Resource Budget & Capacity Calibration (2 vCPU / 8 GB RAM)

Totale Traxs runs as a single Node.js 22 Express server serving the compiled React SPA (`dist/`) plus stateless Layer 3 API routes (`/api/health`, `/api/documents/*`, `/api/assistant/*`). Because `.mpp` and `.pdf` uploads allow up to **20 MB** payloads (28 MB JSON base64 limit), bounding Node heap memory protects your VPS against OOM spikes while leaving generous RAM for Dokploy and companion workloads.

| Host Component | Reserved RAM | Hard Limit | Notes |
| :--- | :---: | :---: | :--- |
| Debian 13 OS + Kernel + SSH | ~350 MB | — | Minimal server install |
| Dokploy + Traefik + Docker Daemon | ~700 MB | — | Track A only |
| **Totale Traxs Container / Service** | **512 MB** | **2.0 GB** (`1.5 vCPU`) | `NODE_OPTIONS="--max-old-space-size=1536"` |
| Free Headroom / Companion Services | ~4.9 GB | — | Safe buffer for bursts, builds, or future sidecars |

> [!TIP]
> On a 2 vCPU VPS, Vite production builds briefly use ~1.2 GB RAM. If you run multiple apps on the same Dokploy host, ensure at least **2 GB swap** is enabled on Debian 13 so concurrent Docker builds never stall.

---

## 2. Pre-Deployment Checklist (Both Tracks)

Before deploying to your custom domain (e.g., `https://traxs.yourdomain.com`):

1. **DNS Record**: Point an `A` record (`traxs.yourdomain.com`) to your VPS public IPv4 address (and `AAAA` if IPv6 is enabled).
2. **Firewall (UFW)**:
   ```bash
   sudo apt update && sudo apt install -y ufw
   sudo ufw allow OpenSSH
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw --force enable
   ```
3. **Self-Hosted Typography & Offline Assets (Built-In)**:
   - All 7 font families (`public/fonts/*.woff2`) are committed directly inside the repository, copied into `dist/fonts/` during `npm run build`, and precached by the PWA Service Worker. No external Google Fonts CDN access is required on production networks.
4. **Reverse Proxy Body Size Limit**:
   - Totale Traxs accepts `.mpp` and `.pdf` files up to **20 MB** (encoded as base64 JSON up to **28 MB**).
   - Ensure your reverse proxy allows at least **`30m` / `32MB`** request bodies (configured explicitly below).
5. **Firebase Authentication Authorized Domain** *(Optional — only if you enable Firebase Cloud Sync)*:
   - Default persistence uses **Local Device Folder Vault (File System Access API / OPFS) + IndexedDB** with zero external database lock-in.
   - If you additionally enable Firebase Authentication, add `traxs.yourdomain.com` under **Firebase Console** → **Authentication** → **Settings** → **Authorized domains**.

---

## 3. Track A — Deploying with Dokploy (Recommended)

Dokploy integrates cleanly with the repository's root `Dockerfile` and `docker-compose.yml`.

### Option A1 — Dokploy Application (Dockerfile Build · Fastest)

1. In Dokploy, click **Create Project** → **Add Service** → **Application**.
2. **Source Provider**: Connect your GitHub repository and select branch **`main`**.
3. **Build Type**: Select **`Dockerfile`** (Path: `./Dockerfile`, Context: `.`).
4. **Environment Variables** (Dokploy → *Environment* tab):
   ```env
   NODE_ENV=production
   PORT=3000
   APP_URL=https://traxs.yourdomain.com
   NODE_OPTIONS=--max-old-space-size=1536
   GEMINI_API_KEY=your_gemini_key_optional
   MPP_SIDECAR_URL=
   ```
5. **Domains**:
   - Add `traxs.yourdomain.com`
   - Container Port: **`3000`**
   - Enable **HTTPS** (Let's Encrypt via Traefik)
6. **Resource Limits** (Dokploy → *Advanced* → *Resources*):
   - CPU Limit: `1.5` | CPU Reservation: `0.25`
   - Memory Limit: `2048 MB` | Memory Reservation: `512 MB`
7. **Healthcheck**:
   - Built directly into the `Dockerfile` (`GET http://127.0.0.1:3000/api/health` every 30s).
8. **Auto-Deploy on Squash Merge to `main`**:
   - Copy the **Dokploy Deploy Webhook URL** (or enable GitHub App auto-deploy) so every Squash & Merge into `main` automatically rebuilds and rolls out with zero manual SSH steps.
9. Click **Deploy** and verify both API health and self-hosted font delivery:
   ```bash
   curl -fsS https://traxs.yourdomain.com/api/health
   # Expected: {"ok":true,"engine":{...},"assistantAvailable":true|false}

   curl -fsSI https://traxs.yourdomain.com/fonts/dm-sans-normal-400-latin.woff2 | head -n 5
   # Expected: HTTP/2 200 (content-type: font/woff2)
   ```

### Option A2 — Dokploy Compose Stack

If you prefer managing limits and environment wiring declaratively via `docker-compose.yml`:

1. Create a **Compose** service in Dokploy pointing to `docker-compose.yml` on branch `main`.
2. Remove or adjust the host port binding if Traefik routes directly via Dokploy's internal network (`dokploy-network`), and attach your domain to service `totale-traxs` on internal port `3000`.
3. Configure `APP_URL`, `GEMINI_API_KEY`, and optional `MPP_SIDECAR_URL` in Dokploy's **Environment** panel.

### Dokploy Rollback Procedure

- **Fastest (UI)**: Open Dokploy → *Deployments* tab → click **Rollback / Redeploy** on the last healthy commit.
- **Git-Driven (Recommended for audit trail)**: Run `git revert <bad-squash-commit-sha>` via PR or directly on `main` (see [`CONTRIBUTING.md`](./CONTRIBUTING.md)); Dokploy automatically rebuilds the reverted state.

---

## 4. Track B — Manual Bare-Metal Deployment on Debian 13 (Trixie)

Ideal when you want zero container overhead or direct `systemd` management.

### Step 1 — Install System Dependencies & Node.js 22 LTS

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git ca-certificates gnupg

# Install Node.js 22 LTS (NodeSource)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

node -v   # Must be v22.18+ (supports native `node server.ts` execution)
npm -v
```

### Step 2 — Create Dedicated Service User & Clone Repo

```bash
sudo useradd --system --create-home --shell /bin/bash totaletraxs
sudo mkdir -p /opt/totale-traxs
sudo chown totaletraxs:totaletraxs /opt/totale-traxs

sudo -u totaletraxs git clone <your-repo-url> /opt/totale-traxs
cd /opt/totale-traxs
```

### Step 3 — Configure Production `.env` & Build

```bash
sudo -u totaletraxs cp .env.example .env
sudo -u totaletraxs nano .env
```

Set at minimum:
```env
NODE_ENV=production
PORT=3000
APP_URL=https://traxs.yourdomain.com
GEMINI_API_KEY=
MPP_SIDECAR_URL=
```

Lock down `.env` permissions and build:
```bash
sudo chmod 600 /opt/totale-traxs/.env
sudo -u totaletraxs bash -c 'cd /opt/totale-traxs && npm install --no-audit --no-fund && npm run build'
```

### Step 4 — Create Hardened `systemd` Service

Create `/etc/systemd/system/totale-traxs.service`:

```ini
[Unit]
Description=Totale Traxs Project Management & CPM Engine
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=totaletraxs
Group=totaletraxs
WorkingDirectory=/opt/totale-traxs
EnvironmentFile=/opt/totale-traxs/.env
Environment=NODE_ENV=production
Environment=NODE_OPTIONS=--max-old-space-size=1536
ExecStart=/usr/bin/node /opt/totale-traxs/server.ts
Restart=always
RestartSec=3
MemoryMax=2G
CPUQuota=150%
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/opt/totale-traxs

[Install]
WantedBy=multi-user.target
```

Enable and start the service:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now totale-traxs
sudo systemctl status totale-traxs --no-pager
curl -fsS http://127.0.0.1:3000/api/health
```

### Step 5 — Reverse Proxy with Automatic HTTPS

#### Option 5A — Caddy (Zero-Config Auto-HTTPS · Recommended)

```bash
sudo apt install -y caddy
```

Edit `/etc/caddy/Caddyfile`:
```caddyfile
traxs.yourdomain.com {
    encode zstd gzip
    request_body {
        max_size 32MB
    }
    reverse_proxy 127.0.0.1:3000
}
```

```bash
sudo systemctl reload caddy
```

#### Option 5B — Nginx + Certbot

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
```

Create `/etc/nginx/sites-available/totale-traxs`:
```nginx
server {
    listen 80;
    server_name traxs.yourdomain.com;

    client_max_body_size 32M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
```

```bash
sudo ln -sf /etc/nginx/sites-available/totale-traxs /etc/nginx/sites-enabled/totale-traxs
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d traxs.yourdomain.com
```

### Step 6 — Manual Update & Rollback Procedure

```bash
# Update to latest main
cd /opt/totale-traxs
PREV_SHA=$(git rev-parse HEAD)
sudo -u totaletraxs git fetch origin main
sudo -u totaletraxs git checkout main
sudo -u totaletraxs git pull --ff-only origin main
sudo -u totaletraxs bash -c 'npm install --no-audit --no-fund && npm run build'
sudo systemctl restart totale-traxs

# Smoke test
curl -fsS http://127.0.0.1:3000/api/health || {
  echo "Healthcheck failed — rolling back to $PREV_SHA"
  sudo -u totaletraxs git checkout "$PREV_SHA"
  sudo -u totaletraxs npm run build
  sudo systemctl restart totale-traxs
  exit 1
}
```

---

## 5. Optional Extensions & Production Maintenance

### Optional Swap File (Recommended on 8 GB VPS with Multiple Dokploy Services)
```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

### Go-Live Fresh Start (Removing Demo Placeholder Data)
Before handing a live workspace to your team or starting production schedules:
1. Open **Settings** → **Local Vault & Sync**.
2. Scroll to **Clear Data for Go-Live** and click **Clear All Projects & Data** (confirmed in-app).
3. All demo placeholder projects, tasks, time entries, checkpoints, activity logs, and calendar events are wiped from IndexedDB and your linked Local Vault folder, while your operator profile, theme, language, and Local Vault connection stay intact. Reloading the app will stay clean and will **not** re-seed sample projects.

### Optional Aspose.Tasks `.mpp` Write Sidecar
If your organization holds a commercial Aspose.Tasks license and needs **binary `.mpp` export**, deploy the sidecar internally on the same Docker network and point `MPP_SIDECAR_URL` to its HTTPS/internal endpoint (`POST /parse-mpp`, `POST /export-mpp`).

### Firestore Security Rules Updates *(Optional)*
If you use optional Firestore sync and `firestore.rules` changes in a PR, deploy updated rules after merging:
```bash
firebase deploy --only firestore:rules
```

---

## 6. Troubleshooting Playbook

| Symptom | Root Cause | Fix |
| :--- | :--- | :--- |
| `413 Request Entity Too Large` on `.mpp`/`.pdf` upload | Nginx/Caddy/Traefik default 1–10 MB body limit | Increase proxy body limit to `32MB` (`client_max_body_size 32M` in Nginx or `request_body { max_size 32MB }` in Caddy) |
| Fonts fall back to system sans after deploy | `dist/fonts/` missing or stale Service Worker cache | Verify `public/fonts/*.woff2` exists in Git and `dist/fonts/` after `npm run build`, then hard-reload to activate the new PWA worker |
| `502 Bad Gateway` immediately after deploy | Container still booting or failed `dist/` build | Check logs (`docker logs totale-traxs --tail 100` or `journalctl -u totale-traxs -n 100`) and verify `npm run build` succeeded |
| AI Assistant tab says unavailable | `GEMINI_API_KEY` empty or placeholder | Set a valid server-side `GEMINI_API_KEY` in Dokploy / `.env` and restart; verify `assistantAvailable: true` on `/api/health` |
| High RAM during Docker build on 2 vCPU host | Concurrent builds without swap | Enable 2 GB swap and avoid running parallel Dokploy builds simultaneously |
| Google Sign-In fails with `auth/unauthorized-domain` *(optional Firebase)* | Custom VPS domain not registered in Firebase | Add your production hostname under Firebase Console → Authentication → Settings → Authorized domains |
