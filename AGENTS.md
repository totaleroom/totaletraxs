# AGENTS.md — AI Agent Operations & Deployment Runbook

> **Target Agents**: **Antigravity CLI**, **Hermes**, and any autonomous/assisted coding or DevOps CLI agent operating on **Totale Traxs**.  
> **Target Fleet**: **`vps2`** (`traxs.totale.web.id` · Debian 13 · 7.5 GiB RAM + 4.0 GiB Swap · Docker + Traefik) · **Instabox `metal`** (Node `v22.23.3` · Dedicated E2EE RAM Transit Relay · `SERVER_ROLE=transit` · **port `3090`**).  
> **Multi-VPS Audit Spec**: [`HERMES_INFRA_AND_SCHEMA_AUDIT.md`](./HERMES_INFRA_AND_SCHEMA_AUDIT.md)

Read this file first before modifying code, opening Pull Requests, or executing deployments.

---

## 1. Repository Architecture & Non-Negotiable Invariants

| Layer | Responsibility | Key Entry Points |
| :--- | :--- | :--- |
| **Layer 1 (Frontend UI)** | 10 synchronized project views, Inkpress Editorial UI, Welcome Portal (CLI bootstrap lock in prod), Admin Panel, Cross-Device E2EE Sync UI (10-char passphrase + verified burn retry), Local Vault + Go-Live Clear Data, Self-Hosted `.woff2` Fonts | `src/App.tsx`, `src/context/AuthContext.tsx`, `src/context/WorkspaceContext.tsx`, `src/components/WelcomePortalPage.tsx`, `src/components/AdminPanelPage.tsx`, `src/components/CrossDeviceSyncCard.tsx`, `src/components/SettingsPage.tsx`, `src/index.css`, `public/fonts/*` |
| **Layer 2 (Scheduling & Local Vault)** | Deterministic calendar-aware CPM pass, per-account IndexedDB + `Traxs-Vault-<accountId>` OPFS Vault, cryptographic device fingerprint identity, client-side AES-256-GCM sync & conflict merge engine | `src/lib/scheduler.ts`, `src/lib/localVault.ts`, `src/lib/deviceIdentity.ts`, `src/lib/e2eeSync.ts`, `src/types/project.ts` |
| **Layer 3 (Express Server & Relay)** | Fail-closed Auth/Admin registry (`auth-registry.json`) with domain-separated HMAC subkeys & CLI bootstrap (`server/bootstrapAdminCli.ts`), Instabox split-node RAM transit relay (`SERVER_ROLE=transit`, port `3090`), auth-gated native OLE2 `.mpp`/`.pdf`/`.xml` engine, auth-gated Gemini NL proxy (`/api/assistant/command`) | `server.ts`, `server/authService.ts`, `server/bootstrapAdminCli.ts`, `server/transitBridgeService.ts`, `server/documentEngine.ts`, `server/assistantService.ts` |
| **Design, Audit & Security Specs** | Inkpress Print & Dither tokens, Multi-VPS Hermes compatibility & schema audit handbook, deployment runbook, security boundaries | `DESIGN.md`, `HERMES_INFRA_AND_SCHEMA_AUDIT.md`, `DEPLOYMENT.md`, `security_spec.md`, `firestore.rules` |

### Hard Invariants (NEVER Violate)
1. **Never persist user project data on any VPS**: `vps2` persists ONLY lightweight auth/device/code metadata (`$AUTH_DATA_DIR/auth-registry.json`) and processes document uploads/AI commands statelessly in memory. Instabox `metal` holds ONLY ephemeral AES-256-GCM ciphertext in RAM (`burn-after-read`, 15-min TTL, 0 bytes on disk).
2. **Protect `/app/data` persistence on `vps2`**: Never deploy containers on `vps2` without a persistent volume mounted to `/app/data`, and always take a backup of `auth-registry.json` + `.session-secret` before upgrades.
3. **Enforce CLI-only production Super Admin bootstrap**: Never re-enable unauthenticated HTTP first-run setup (`POST /api/auth/admin/setup`) in `NODE_ENV=production`. Production Super Admin initialization must run locally via `npm run admin:bootstrap` on `vps2`.
4. **Never break `.gitignore` for `src/data/`**: Keep root-anchored `/data/` in `.gitignore` (NEVER bare `data/`), so `src/data/sampleData.ts` is always tracked in Git and CI builds succeed cleanly.
5. **Never fake `.mpp` support**: Never export `.xml` or `.json` with a `.mpp` extension. Binary `.mpp` writing requires `MPP_SIDECAR_URL` and must return HTTP `501` if unconfigured.
6. **Preserve server-side secret isolation & key stability**: `GEMINI_API_KEY`, `SESSION_SECRET`, `ADMIN_BOOTSTRAP_SECRET`, `TRANSIT_SHARED_SECRET`, and `MPP_SIDECAR_URL` belong exclusively in server `process.env`. Never rotate `SESSION_SECRET` casually without operator approval (it derives HMAC subkeys for sessions, device fingerprints, and invite codes).
7. **Preserve Inkpress design system & self-hosted fonts**: Maintain Light (`:root`) and Dark (`.dark`) tokens in `src/index.css` and keep all 44 self-hosted `.woff2` files under `public/fonts/`.
8. **Never push directly to `main` or skip verification gates**: Work on scoped branches, pass `npm run lint` and `npm run build`, and deploy via immutable SHA-tagged Docker images (no blind auto-deploy on `main`).

---

## 2. Mandatory Pre-Flight & Verification Commands

```bash
# 1. Install dependencies cleanly
if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

# 2. Static verification (TypeScript + Oxlint)
npm run check:types
npm run check:lint

# 3. Production SPA build & self-hosted font verification
npm run build
ls -1 dist/fonts/*.woff2 | wc -l   # Expect 44 bundled .woff2 files

# 4. Production server smoke check (ephemeral port 3100)
NODE_ENV=production PORT=3100 node server.ts &
SMOKE_PID=$!
sleep 2
curl -fsS http://127.0.0.1:3100/api/health
curl -fsSI http://127.0.0.1:3100/fonts/dm-sans-normal-400-latin.woff2 | head -n 3
kill $SMOKE_PID
```

---

## 3. Agent Operational Playbooks

### Playbook A — Feature / Bugfix to Pull Request
1. Sync trunk and branch (`git checkout -b fix/<slug> origin/main`).
2. Implement surgical changes respecting Layer 1/2/3 boundaries and `type`-only imports in `server*.ts`.
3. Pass `npm run lint && npm run build`.
4. Confirm `git status` contains zero secrets or `.env` files, commit with Conventional Commits, open a PR, and wait for CI + operator review.

### Playbook B — Safe SHA-Pinned Deployment on `vps2` (Traefik Docker Stack)
1. **Confirm `main` CI is green** and record the previous healthy image SHA (`PREV_SHA`).
2. **Back up `/app/data`** (`auth-registry.json` + `.session-secret`) before swapping containers.
3. **Build immutable SHA-tagged image** (`docker build -t totale-traxs:<sha> .`) and update `TRAXS_IMAGE` without overwriting existing Traefik labels or volume mounts.
4. **Strict Post-Deploy Live Verification** (asserts BOTH `split_remote_relay` AND `remoteRelayReachable === true` when split-node is active):
   ```bash
   curl -fsS "https://traxs.totale.web.id/api/health?probe=1" | node -e "
     const d = JSON.parse(require('fs').readFileSync(0,'utf8'));
     const tb = d.transitBridge || {};
     if (!d.ok || (tb.topology === 'split_remote_relay' && tb.remoteRelayReachable !== true)) {
       console.error('DEPLOY HEALTH CHECK FAILED:', JSON.stringify(d, null, 2));
       process.exit(1);
     }
     console.log('LIVE OK · topology:', tb.topology);
   "
   ```
5. **Instant Rollback on Failure**: Swap `TRAXS_IMAGE` back to `totale-traxs:${PREV_SHA}` and restart immediately — zero rebuild required.

### Playbook C — Instabox `metal` Dedicated Transit Relay (`PORT=3090`)
1. Verify ports `3000`/`3001`/`8088` are untouched and port **`3090`** is free.
2. Start `SERVER_ROLE=transit PORT=3090` with identical `TRANSIT_SHARED_SECRET` as `vps2`.
3. Verify `curl -fsS http://127.0.0.1:3090/api/health` returns `"serverRole":"transit"` and unauthorized `/internal/transit/status` returns `401`.

### Playbook D — Diagnosing `.mpp` / PDF Parser Regressions
1. Inspect `server/documentEngine.ts` and test against authenticated `POST /api/documents/mpp-diagnostics` or `POST /api/documents/inspect`.
2. Verify Row 0 / UID `0` handling, skipped deleted constraint records (`flag === 2`), and verbatim start/finish dates + FS predecessor links.

### Playbook E — Hermes Multi-VPS Compatibility & Schema Audit (`vps2` + Instabox `metal`)
1. Read [`HERMES_INFRA_AND_SCHEMA_AUDIT.md`](./HERMES_INFRA_AND_SCHEMA_AUDIT.md) in full.
2. Run Stages 1–4 (Node 22+ check, port `3090` check, `/app/data` persistent volume verification, production HTTP `403` admin setup check, `X-Transit-Secret` `401` check, and strict `GET /api/health?probe=1` split-node verification).
3. Output the filled **Go / No-Go Verdict Table**.

---

## 4. Safety Guardrails & Escalation Rules

An AI agent **MUST STOP and ask the human operator** before executing any of the following:
- Modifying or rotating production `.env` secrets (`GEMINI_API_KEY`, `SESSION_SECRET`, `TRANSIT_SHARED_SECRET`).
- Deleting or wiping `$AUTH_DATA_DIR/auth-registry.json` on `vps2`.
- Overwriting live `vps2` Traefik compose files, firewall rules (`ufw`), or TLS certificates.
- Force-pushing, rewriting Git history, or deleting remote branches other than a merged feature branch.
