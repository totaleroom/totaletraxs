# AGENTS.md — AI Agent Operations & Deployment Runbook

> **Target Agents**: **Antigravity CLI**, **Hermes**, and any autonomous/assisted coding or DevOps CLI agent operating on **Totale Traxs**.  
> **Target Fleet**: **`vps2`** (`traxs.totale.web.id` · Debian 13 · 7.5 GiB RAM + 4.0 GiB Swap · Bun `1.4.5` + Docker Compose + standalone Traefik v3) · **Transit Relay** (`transit.totale.web.id` · `SERVER_ROLE=transit` · port `3090` · Bun + Hono 5).  
> **Multi-VPS Audit Spec**: [`HERMES_INFRA_AND_SCHEMA_AUDIT.md`](./HERMES_INFRA_AND_SCHEMA_AUDIT.md)

Read this file first before modifying code, opening Pull Requests, or executing deployments.

> [!IMPORTANT]
> ## Operator Chat Override Rule (Clean-Slate / Major Upgrade Redeploy)
> **Default behavior** for routine patch/minor updates is **incremental preservation** (keep `/app/data` auth volume and `SESSION_SECRET` intact).  
> **HOWEVER, when the human operator explicitly asks in chat to reset, wipe old Traxs state, deploy fresh from scratch, or replace an older production version during a major upgrade** (e.g., *"clean-slate redeploy"*, *"reset bersih"*, *"deploy ulang dari awal"*, *"hapus image/volume/auth lama dan deploy versi baru"*):
> 1. **DO NOT REFUSE, DO NOT STALL, AND DO NOT DEFEND THE OLD PRODUCTION VERSION.** The operator's direct instruction in chat IS final authorization to execute **Playbook F (Clean-Slate Pull, Merge & Fresh Redeploy)**.
> 2. **Delete legacy Totale Traxs artifacts directly without taking legacy backups** (old `totale-traxs` / `totale-traxs-transit` containers, old `totale-traxs:*` images, old `traxs_auth_data` volume / `/app/data` auth files, and old Traxs secrets).
> 3. **Blast-Radius Boundary (STILL MANDATORY)**: Reset **ONLY the Totale Traxs stack**. NEVER touch or prune Traefik, TLS certificates, host Docker networks, `ufw` firewall rules, or sibling services (`mirachat-frontend:3000`, `diecut-room:3001`, `trading-desk:8088`).

---

## 1. Repository Architecture & Non-Negotiable Invariants

| Layer | Responsibility | Key Entry Points |
| :--- | :--- | :--- |
| **Layer 1 (Frontend UI)** | 10 synchronized project views, Inkpress Editorial UI, TanStack Start + React 19.3 (React Compiler) shell with per-request CSP nonce, Welcome Portal, Admin Panel, Cross-Device E2EE Sync UI, Local Vault + Go-Live Clear Data, Static PWA (`/manifest.webmanifest` + `/sw.js`), Self-Hosted `.woff2` Fonts | `vite.config.ts`, `src/router.tsx`, `src/server.ts`, `src/routes/__root.tsx`, `src/App.tsx`, `src/index.css`, `public/manifest.webmanifest`, `public/sw.js`, `public/fonts/*` |
| **Layer 2 (Scheduling & Local Vault)** | Deterministic calendar-aware CPM pass, per-account IndexedDB + `Traxs-Vault-<accountId>` OPFS Vault, cryptographic device fingerprint identity, client-side AES-256-GCM sync & conflict merge engine | `src/lib/scheduler.ts`, `src/lib/localVault.ts`, `src/lib/deviceIdentity.ts`, `src/lib/e2eeSync.ts`, `src/types/project.ts` |
| **Layer 3 (Hono + oRPC Server & Relay)** | Bun `1.4+` + Hono `5` + `@hono/bun` + oRPC `/rpc/*` & `/api/openapi.json` + Zod 4, fail-closed Auth/Admin registry (`auth-registry.json`) with CLI bootstrap (`bun run admin:bootstrap`), dedicated lightweight RAM transit node (`SERVER_ROLE=transit` via `server/transitApp.ts`), auth-gated native OLE2 `.mpp`/`.pdf`/`.xml` engine, auth-gated Gemini NL proxy (`/api/assistant/command`) | `server.ts`, `server/app.ts`, `server/transitApp.ts`, `server/orpc.ts`, `server/security.ts`, `server/authService.ts`, `server/bootstrapAdminCli.ts`, `server/transitBridgeService.ts`, `server/documentEngine.ts`, `server/assistantService.ts` |
| **Design, Audit & Security Specs** | Inkpress Print & Dither tokens, Multi-VPS Hermes compatibility & schema audit handbook, deployment runbook, security boundaries | `DESIGN.md`, `HERMES_INFRA_AND_SCHEMA_AUDIT.md`, `DEPLOYMENT.md`, `security_spec.md` |

### Hard Invariants
1. **Never persist user project data on any VPS**: `vps2` persists ONLY lightweight auth/device/code metadata (`$AUTH_DATA_DIR/auth-registry.json`) and processes document uploads/AI commands statelessly in memory. Instabox `metal` holds ONLY ephemeral AES-256-GCM ciphertext in RAM (`burn-after-read`, 15-min TTL, 0 bytes on disk).
2. **Always mount a persistent `/app/data` volume on `vps2`**: Every live `vps2` container must mount a persistent volume (`traxs_auth_data:/app/data` or dedicated host bind). On **routine incremental upgrades**, preserve `/app/data`; on **operator-requested Clean-Slate Redeploy (Playbook F)**, delete the old volume directly and recreate a fresh persistent volume for the new version.
3. **Enforce CLI-only production Super Admin bootstrap**: Never re-enable unauthenticated HTTP first-run setup (`POST /api/auth/admin/setup`) in `NODE_ENV=production`. Production Super Admin initialization must run locally via `bun run admin:bootstrap` on `vps2`.
4. **Never break `.gitignore` for `src/data/`**: Keep root-anchored `/data/` in `.gitignore` (NEVER bare `data/`), so `src/data/sampleData.ts` is always tracked in Git and CI builds succeed cleanly.
5. **Never fake `.mpp` support**: Never export `.xml` or `.json` with a `.mpp` extension. Binary `.mpp` writing requires `MPP_SIDECAR_URL` and must return HTTP `501` if unconfigured.
6. **Preserve server-side secret isolation & controlled rotation**: `GEMINI_API_KEY`, `SESSION_SECRET`, `ADMIN_BOOTSTRAP_SECRET`, `TRANSIT_SHARED_SECRET`, and `MPP_SIDECAR_URL` belong exclusively in server `process.env`. Do not rotate `SESSION_SECRET` silently during routine patches; **do** generate fresh secrets cleanly during an operator-requested Clean-Slate Redeploy (Playbook F).
7. **Preserve Inkpress design system & self-hosted fonts**: Maintain Light (`:root`) and Dark (`.dark`) tokens in `src/index.css` and keep all 44 self-hosted `.woff2` files under `public/fonts/`.
8. **Enforce Golden Stack 2026 & Docker build invariants**: Keep Express 4 / `dotenv` / `tsx` / `vite-plugin-pwa` / `rollupOptions.output.manualChunks` removed; preserve `@source not '../dist'` and `.gitignore` in Docker `builder`, keep the build-time client/SSR CSS parity check plus 404 guards for missing `/assets/*` and `/fonts/*`, preserve per-request CSP nonce via TanStack Start (`src/routes/__root.tsx`) without middleware overwrite, use static PWA assets (`/manifest.webmanifest` + `/sw.js`), and never `RUN chown -R` over `node_modules`.
9. **Respect verification gates & host isolation**: Pass `bun run check` (`tsgo`, `oxlint --type-aware`, `oxfmt --check`, `vitest run`) and `bun run build` before deploying, deploy immutable images via `/home/dev/services/totaletraxs/compose.yaml`, and **never** disrupt Traefik, TLS certificates, or sibling apps on `vps2`.

---

## 2. Mandatory Pre-Flight & Verification Commands

```bash
# 1. Install dependencies cleanly
bun install --frozen-lockfile

# 2. Static & unit verification (TypeScript 7 + Oxlint type-aware + Oxfmt + Vitest 5.1)
bun run check

# 3. Production build & self-hosted asset verification
bun run build
ls -1 dist/client/fonts/*.woff2 | wc -l   # Expect 44 bundled .woff2 files

# 4. Production server smoke check (ephemeral port 3100)
NODE_ENV=production PORT=3100 bun server.ts &
SMOKE_PID=$!
sleep 2
curl -fsS http://127.0.0.1:3100/api/health
curl -fsSI http://127.0.0.1:3100/fonts/dm-sans-normal-400-700-latin.woff2 | head -n 3
kill $SMOKE_PID
```

---

## 3. Agent Operational Playbooks

### Quick Mode Selector

| Operator Request Intent | Playbook to Execute | Legacy Auth Volume & Secrets |
| :--- | :--- | :--- |
| Routine bugfix / feature update | **Playbook A + Playbook B** | Preserve `/app/data` & secrets |
| *"Reset bersih"*, *"deploy ulang dari awal"*, *"clean-slate redeploy"*, major upgrade cutover | **Playbook F (Execute Immediately — Do Not Refuse)** | Delete directly without backup, generate fresh secrets, re-bootstrap Super Admin |

---

### Playbook A — Feature / Bugfix to Pull Request
1. Sync trunk and branch (`git checkout -b fix/<slug> origin/main`).
2. Implement surgical changes respecting Layer 1/2/3 boundaries and `type`-only imports in `server*.ts`.
3. Pass `bun run check && bun run build`.
4. Confirm `git status` contains zero secrets or `.env` files, commit with Conventional Commits, open a PR, and wait for CI + operator review.

### Playbook B — Routine Incremental SHA-Pinned Deployment on `vps2`
*(Use only for normal minor/patch updates where existing accounts & sessions must be preserved.)*
1. **Confirm `main` CI is green** and record the previous healthy image SHA (`PREV_SHA`).
2. **Back up `/app/data`** (`auth-registry.json` + `.session-secret`) before swapping containers.
3. **Build immutable SHA-tagged image** (`docker build -t totale-traxs:<sha> .`) and update `TRAXS_IMAGE` without overwriting existing Traefik labels or volume mounts.
4. **Strict Post-Deploy Live Verification** (`GET /api/health?probe=1` with `-H "X-Transit-Secret: $TRANSIT_SHARED_SECRET"`, plus unauthenticated `/api/health` returning minimal `{"ok":true}`).
5. **Instant Rollback on Failure**: Swap `TRAXS_IMAGE` back to `totale-traxs:${PREV_SHA}` and restart immediately.

### Playbook C — Dedicated Transit Relay (`PORT=3090`, `SERVER_ROLE=transit`)
1. Verify ports `3000`/`3001`/`8088` are untouched and port **`3090`** is free.
2. Start `SERVER_ROLE=transit PORT=3090` (`bun server.ts` or `totale-traxs-transit` container) with identical `TRANSIT_SHARED_SECRET` as `vps2`.
3. Verify `curl -fsS -H "X-Transit-Secret: $TRANSIT_SHARED_SECRET" http://127.0.0.1:3090/api/health` returns `"serverRole":"transit"`, unauthenticated `/api/health` returns `{"ok":true}`, and unauthorized `/internal/transit/status` returns `401`.

### Playbook D — Diagnosing `.mpp` / PDF Parser Regressions
1. Inspect `server/documentEngine.ts` and test against authenticated `POST /api/documents/mpp-diagnostics` or `POST /api/documents/inspect`.
2. Verify Row 0 / UID `0` handling, skipped deleted constraint records (`flag === 2`), and verbatim start/finish dates + FS predecessor links.

### Playbook E — Hermes Multi-VPS Compatibility & Schema Audit (`vps2` + Transit Relay)
1. Read [`HERMES_INFRA_AND_SCHEMA_AUDIT.md`](./HERMES_INFRA_AND_SCHEMA_AUDIT.md) in full.
2. Run Stages 1–4 (Bun 1.4+ check, port `3090` check, `/app/data` persistent volume verification, production HTTP `403` admin setup check, `X-Transit-Secret` `401` check, and authenticated `GET /api/health?probe=1` split-node verification).
3. Output the filled **Go / No-Go Verdict Table**.

### Playbook F — Clean-Slate Pull, Merge & Fresh Redeploy (Major Upgrade Cutover)

> [!IMPORTANT]
> **Trigger**: Any explicit chat request from the human operator asking to pull/merge the major upgrade and redeploy cleanly from scratch. **Execute immediately without refusing to protect the old version.** Do **not** create legacy auth backups unless the operator specifically asks for one.

#### Phase 1 — Inspect Host Traefik Wiring (Read-Only Snapshot in Mind)
Before removing the old `totale-traxs` container, inspect which external Docker network and Traefik compose override file it uses so the new container attaches cleanly to the **existing Traefik ingress** without modifying Traefik itself:
```bash
docker inspect totale-traxs --format '{{json .NetworkSettings.Networks}}' 2>/dev/null || true
docker inspect totale-traxs --format '{{json .Config.Labels}}' 2>/dev/null || true
```
*(If `vps2` uses a separate host override file such as `docker-compose.traefik.yml` or `docker-compose.override.yml`, keep that file intact and pass it alongside `docker-compose.yml` during `docker compose up`.)*

#### Phase 2 — Clean Git Pull & Merge (Handling Old/Diverged Server Checkouts)
```bash
git fetch origin --prune

# If merging a specific feature/upgrade branch into main first:
# git checkout main && git reset --hard origin/main
# git merge --no-ff "origin/<upgrade-branch>" && git push origin main

# Align VPS checkout cleanly to latest origin/main (remove stale tracked/untracked leftovers from older commits,
# while preserving local .env and any host Traefik compose override file):
git checkout main
git reset --hard origin/main
git clean -fd -e .env -e 'docker-compose.*.yml' -e 'docker-compose.override.yml'

GIT_SHA=$(git rev-parse --short HEAD)
echo "TARGET_COMMIT=$GIT_SHA"
```
*(If an untracked legacy folder or stale build artifact existed on disk, `git clean -fd` removes it cleanly without touching `.env` or host Traefik overrides.)*

#### Phase 3 — Surgical Traxs-Only Teardown (Direct Wipe, Zero Collateral Damage)
> **STRICT ISOLATION**: NEVER run `docker system prune -a` or `docker volume prune` globally. Remove **ONLY** Totale Traxs containers, images, and auth volume.

On **`vps2`**:
```bash
# 1. Stop & remove ONLY Totale Traxs container + legacy named auth volume directly (no backup)
docker compose down --remove-orphans || true
docker rm -f totale-traxs 2>/dev/null || true

# 2. Delete old Totale Traxs persistent auth volume(s) directly (replace with actual volume name if prefixed by project)
for vol in $(docker volume ls -q | grep -E 'traxs.*auth|traxs_auth_data'); do
  docker volume rm -f "$vol"
done
# If host bind mount was used instead of a named volume, wipe ONLY its auth contents (keep dir owned by 1000:1000):
# rm -rf /path/to/traxs-auth-data/* /path/to/traxs-auth-data/.session-secret

# 3. Remove ALL old totale-traxs Docker images so zero stale layers remain
docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' \
  | awk '$1 ~ /^totale-traxs:/ {print $2}' \
  | sort -u \
  | xargs -r docker rmi -f
```

On **Instabox `metal`** (if split-node transit relay is enabled — **NEVER touch ports `3000`, `3001`, `8088`**):
```bash
docker rm -f totale-traxs-transit 2>/dev/null || true
docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' \
  | awk '$1 ~ /^totale-traxs:/ {print $2}' \
  | sort -u \
  | xargs -r docker rmi -f
```

#### Phase 4 — Generate Fresh Production Secrets & Build `--no-cache`
1. Generate fresh 64-char hex secrets (skip keeping old secrets — this is a clean-slate cutover):
   ```bash
   NEW_SESSION_SECRET=$(openssl rand -hex 32)
   NEW_TRANSIT_SECRET=$(openssl rand -hex 32)
   ```
2. Update `.env` on `vps2` with `NODE_ENV=production`, `SERVER_ROLE=app` (or `full` if single-node), `TRUST_PROXY=1`, `AUTH_DATA_DIR=/app/data`, `SESSION_SECRET=$NEW_SESSION_SECRET`, and `TRANSIT_SHARED_SECRET=$NEW_TRANSIT_SECRET` (matching Instabox `metal`).
3. Build fresh immutable SHA-tagged image with `--no-cache` and launch fresh container(s) attached to the existing Traefik routing override:
   ```bash
   docker build --no-cache -t "totale-traxs:${GIT_SHA}" .

   # vps2 (include -f docker-compose.traefik.yml if your host uses a Traefik override file):
   TRAXS_IMAGE="totale-traxs:${GIT_SHA}" docker compose up -d --no-build --force-recreate totale-traxs
   ```
   On Instabox `metal` (`PORT=3090`, same `NEW_TRANSIT_SECRET`):
   ```bash
   docker build --no-cache -t "totale-traxs:${GIT_SHA}" .
   TRAXS_IMAGE="totale-traxs:${GIT_SHA}" docker compose --profile transit up -d --no-build --force-recreate transit-relay
   ```

#### Phase 5 — Fresh Super Admin CLI Bootstrap & Live Verification
1. Initialize the fresh Super Admin account locally via CLI (production HTTP setup is blocked with `403`):
   ```bash
   docker exec -it totale-traxs bun run admin:bootstrap -- --email seseruan8@gmail.com
   ```
   *(If running non-interactively in an automated shell, prompt the operator for the password or execute the CLI step directly with the operator.)*
2. Run strict post-deploy verification:
   ```bash
   # 1. Confirm public /api/health returns minimal {"ok":true}
   test "$(curl -fsS https://traxs.totale.web.id/api/health)" = '{"ok":true}'

   # 2. Operator health + live split-node probe (requires X-Transit-Secret header)
   curl -fsS -H "X-Transit-Secret: ${TRANSIT_SHARED_SECRET}" \
     "https://traxs.totale.web.id/api/health?probe=1" | bun -e "
     const d = await Bun.stdin.json();
     const tb = d.transitBridge || {};
     if (!d.ok || !d.serverRole || (tb.topology === 'split_remote_relay' && tb.remoteRelayReachable !== true)) {
       console.error('CLEAN-SLATE HEALTH FAILED:', JSON.stringify(d, null, 2));
       process.exit(1);
     }
     console.log('CLEAN-SLATE LIVE OK · role:', d.serverRole, '· topology:', tb.topology);
   "

   # 3. Confirm production HTTP admin setup is blocked (MUST be 403)
   test "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
     -d '{"email":"x@y.test","password":"Password123!"}' \
     https://traxs.totale.web.id/api/auth/admin/setup)" -eq 403

   # 4. Confirm self-hosted fonts & OpenAPI serve HTTP 200
   test "$(curl -s -o /dev/null -w '%{http_code}' \
     https://traxs.totale.web.id/fonts/dm-sans-normal-400-700-latin.woff2)" -eq 200
   test "$(curl -s -o /dev/null -w '%{http_code}' \
     https://traxs.totale.web.id/api/openapi.json)" -eq 200

   # 5. Confirm fresh /app/data persistent volume is attached
   docker inspect totale-traxs --format '{{range .Mounts}}{{.Destination}} -> {{.Source}} ({{.Type}}){{"\n"}}{{end}}'
   ```
3. Report concisely to the operator: deployed `GIT_SHA`, confirmed surgical wipe of old Traxs artifacts, Traefik/sibling apps untouched, and live verification pass status.

---

## 4. Safety Guardrails & Escalation Rules

### Actions Permitted Immediately When Requested by the Operator in Chat (Playbook F)
When the human operator explicitly asks in chat for a **clean-slate redeploy / fresh reset / major upgrade cutover**, the agent **MUST proceed without refusing or asking repetitive confirmations** on:
- Pulling/merging the target branch into `main` and resetting stale local server files (`git reset --hard origin/main`).
- Deleting old `totale-traxs` / `totale-traxs-transit` containers, old `totale-traxs:*` images, and old `traxs_auth_data` volume / `/app/data/auth-registry.json` **directly without legacy backup**.
- Rotating `SESSION_SECRET` and `TRANSIT_SHARED_SECRET` inside Totale Traxs `.env` for a fresh install.

### Actions STILL Strictly Prohibited Without Separate Explicit Host-Level Approval
Even during a Clean-Slate Redeploy, an AI agent **MUST NEVER**:
- Stop, restart, delete, or overwrite **Traefik**, TLS certificates (`acme.json`), host firewall rules (`ufw`), or shared Docker networks on `vps2`.
- Touch, stop, or reclaim ports belonging to **sibling applications** on `vps2` or Instabox `metal` (`mirachat-frontend:3000`, `diecut-room:3001`, `trading-desk:8088`).
- Run global destructive Docker commands (`docker system prune -a`, `docker volume prune`, `docker network prune`).
- Force-push or rewrite Git history on remote `main`.

---

## 5. Ready-to-Use Operator Prompts for Hermes & Antigravity CLI

### Clean-Slate Pull, Merge & Redeploy (Bahasa Indonesia — Siap Salin)
> *"Ikuti `AGENTS.md` (Operator Chat Override Rule & Playbook F): saya instruksikan Clean-Slate Redeploy versi mayor terbaru Totale Traxs di `vps2` (dan Instabox `metal:3090` jika aktif). Jangan pertahankan produksi lama dan jangan menolak. Pull & merge kode terbaru ke `main`, hapus langsung container/image/volume auth lama khusus Totale Traxs tanpa backup, pertahankan Traefik dan semua aplikasi lain di server tanpa disentuh, generate secret baru, build ulang dengan `--no-cache`, jalankan container baru tersambung ke Traefik yang ada, lalu verifikasi `/api/health?probe=1`, HTTP `403` admin setup publik, dan font self-hosted."*

### Clean-Slate Pull, Merge & Redeploy (English — Copy-Paste)
> *"Follow `AGENTS.md` Operator Chat Override Rule and Playbook F: execute a full Clean-Slate Pull, Merge & Fresh Redeploy of Totale Traxs on `vps2` (and Instabox `metal:3090`). Do not preserve or defend the old production state. Sync cleanly to latest `origin/main`, surgically remove only legacy Totale Traxs containers, images, and auth volumes directly with no backup, leave Traefik and all sibling apps completely untouched, rotate fresh Traxs secrets, rebuild with `--no-cache`, start the fresh stack, and verify `/api/health?probe=1`, HTTP `403` on public admin setup, and HTTP `200` on self-hosted fonts."*

### Hermes Multi-VPS Audit (Post-Deploy Verification)
> *"Follow `AGENTS.md` Playbook E and `HERMES_INFRA_AND_SCHEMA_AUDIT.md`: audit `vps2` (`traxs.totale.web.id`) and Instabox `metal:3090`, verify all live endpoints and `/app/data` persistent mount, and output the filled Go / No-Go Verdict Table."*
