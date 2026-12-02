# AGENTS.md — AI Agent Operations & Deployment Runbook

> **Target Agents**: **Antigravity CLI**, **Hermes**, and any autonomous/assisted coding or DevOps CLI agent operating on **Totale Traxs**.  
> **Host Profile**: Debian 13 (Trixie) · 2 vCPU · 8 GB RAM · Dokploy or Manual `systemd`.

Read this file first before modifying code, opening Pull Requests, or executing deployments.

---

## 1. Repository Architecture & Non-Negotiable Invariants

| Layer | Responsibility | Key Entry Points |
| :--- | :--- | :--- |
| **Layer 1 (Frontend UI)** | 10 synchronized project views, Inkpress Editorial UI, Work Items drag/notes/columns/tooltips, Real-Date Aurora Red alerts & ticker, Stipple-Bleed Liquid Ink Cover Studio, Contextual Right-Click Menus, Local Vault + Go-Live Clear Data, Self-Hosted `.woff2` Fonts | `src/App.tsx`, `src/context/WorkspaceContext.tsx`, `src/components/views/*`, `src/components/SettingsPage.tsx`, `src/components/ui/CoverIdentityStudio.tsx`, `src/components/ui/ProductivityContextMenu.tsx`, `src/index.css`, `public/fonts/*` |
| **Layer 2 (Scheduling Engine)** | Deterministic calendar-aware CPM pass, 8 constraints, WBS tree ordering & drag-nesting, row `#` predecessor parser, dependency cycle detection | `src/lib/scheduler.ts`, `src/types/project.ts` |
| **Layer 3 (Express Server & Docs)** | Native OLE2 CFBF `.mpp` parser, MPP Diagnostics fact-checker, MS Project `.pdf` extractor, MSPDI `.xml` round-trip, Gemini NL proxy | `server.ts`, `server/documentEngine.ts`, `server/assistantService.ts` |
| **Design & Security Specs** | Inkpress Print & Dither tokens, zero-pill rules, security boundaries, optional Firestore rules | `DESIGN.md`, `security_spec.md`, `firestore.rules` |

### Hard Invariants (NEVER Violate)
1. **Never fake `.mpp` support**: Never export `.xml` or `.json` with a `.mpp` extension. Binary `.mpp` writing requires `MPP_SIDECAR_URL` and must return HTTP `501` if unconfigured.
2. **Preserve server-side secret isolation**: `GEMINI_API_KEY` and `MPP_SIDECAR_URL` belong exclusively in server `process.env` (`.env` / Dokploy env). Never expose secrets in `VITE_*` variables, client bundles, or Git commits.
3. **Preserve Inkpress design system & self-hosted fonts**: Maintain both Light (`:root`) and Dark (`.dark`) CSS custom properties in `src/index.css` and `DESIGN.md`. Keep all 7 core font families self-hosted under `public/fonts/*.woff2` with local `@font-face` rules in `src/index.css` — never re-introduce external Google Fonts `<link>` tags in `index.html`.
4. **Preserve Go-Live Clear Data semantics**: Respect `totale_traxs_cleared_empty_v1` in `WorkspaceContext.tsx` so workspaces cleared for production never auto-reseed demo placeholder data on reload.
5. **Never force-push or push directly to `main`**: Always work on a short-lived branch (`feat/*`, `fix/*`, `docs/*`, `chore/*`) and merge via Pull Request (**Squash & Merge**) unless the operator explicitly authorizes an emergency hotfix.
6. **Never skip verification gates**: Every code change must pass `npm run lint` (TypeScript + Oxlint) and `npm run build` (including verifying `dist/fonts/*.woff2`) before opening a PR or deploying.

---

## 2. Mandatory Pre-Flight & Verification Commands

Run these deterministic non-interactive commands before pushing or releasing:

```bash
# 1. Install dependencies cleanly (works with or without package-lock.json)
if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

# 2. Mandatory static verification (TypeScript + Oxlint)
npm run check:types
npm run check:lint

# 3. Production SPA build & self-hosted font asset verification
npm run build
ls -1 dist/fonts/*.woff2 | wc -l   # Expect 44 bundled .woff2 files

# 4. Production server smoke check (ephemeral port 3100 to avoid colliding with live port 3000)
NODE_ENV=production PORT=3100 node server.ts &
SMOKE_PID=$!
sleep 2
curl -fsS http://127.0.0.1:3100/api/health
curl -fsSI http://127.0.0.1:3100/fonts/dm-sans-normal-400-latin.woff2 | head -n 3
kill $SMOKE_PID
```

Expected `/api/health` payload:
```json
{
  "ok": true,
  "engine": { ... },
  "assistantAvailable": false
}
```

---

## 3. Agent Operational Playbooks

### Playbook A — Feature / Bugfix to Pull Request (Antigravity CLI / Hermes)

1. Sync trunk and create a scoped branch:
   ```bash
   git fetch origin main
   git checkout -b fix/short-descriptive-slug origin/main
   ```
2. Implement the minimal, surgical change respecting Layer 1/2/3 boundaries.
3. Run verification gates (`npm run lint && npm run build`).
4. Verify `git status` and `git diff --stat` contain **zero secrets**, `.env` files, or stray artifacts.
5. Commit using **Conventional Commits** (see [`CONTRIBUTING.md`](./CONTRIBUTING.md)):
   ```bash
   git add -A
   git commit -m "fix(gantt): keep sticky today label visible during vertical scroll"
   git push -u origin HEAD
   ```
6. Open a Pull Request targeting `main` filling out `.github/pull_request_template.md`, wait for GitHub Actions CI (`verify`) to pass, and request operator approval for **Squash & Merge**.

---

### Playbook B — Deploying a Release via Dokploy (Recommended)

When the operator asks an agent to deploy the latest verified code to the Debian 13 Dokploy VPS:

1. **Confirm `main` is clean and CI is green**:
   ```bash
   git fetch origin main
   git log -n 3 --oneline origin/main
   ```
2. **Trigger Dokploy deployment**:
   - If Dokploy Git auto-deploy is active: merging the PR to `main` triggers deployment automatically.
   - If triggering via Dokploy Webhook (never log the secret token in stdout):
     ```bash
     curl -fsS -X POST "$DOKPLOY_WEBHOOK_URL"
     ```
3. **Post-Deploy Live Verification**:
   ```bash
   # Poll live health endpoint (up to 60s)
   for i in $(seq 1 12); do
     if curl -fsS "https://${APP_DOMAIN}/api/health" | grep -q '"ok":true'; then
       echo "LIVE OK"
       exit 0
     fi
     sleep 5
   done
   echo "DEPLOY HEALTH CHECK FAILED"
   exit 1
   ```
4. **Report concisely to operator**: Deployed commit SHA, healthcheck status, and whether any env vars or Firestore rules changed.

---

### Playbook C — Direct SSH Deployment on Debian 13 (Manual Track / Docker Compose)

When deploying directly over SSH to the 2 vCPU / 8 GB RAM Debian 13 VPS:

1. **Snapshot current healthy commit SHA** before pulling (`PREV_SHA=$(git rev-parse HEAD)`).
2. **Check host resources** before starting a build (`free -h && df -h /`). Abort and alert the operator if free disk space is `< 2 GB`.
3. **Pull fast-forward only**:
   ```bash
   cd /opt/totale-traxs
   git fetch origin main
   git checkout main
   git pull --ff-only origin main
   ```
4. **Rebuild & Restart**:
   - *Docker Compose*: `docker compose up -d --build --wait`
   - *Bare-metal systemd*: `npm install --no-audit --no-fund && npm run build && sudo systemctl restart totale-traxs`
5. **Verify Health & Automatic Rollback on Failure**:
   - Hit `http://127.0.0.1:3000/api/health`.
   - If non-200 or missing `"ok":true`, immediately check out `$PREV_SHA`, rebuild/restart, verify health is restored, capture last 50 log lines, and report the root cause to the operator.

---

### Playbook D — Diagnosing `.mpp` / PDF Parser Regressions

When an operator reports a `.mpp` or `.pdf` import issue:

1. Never guess binary offsets blindly; inspect `server/documentEngine.ts` and test directly against `POST /api/documents/mpp-diagnostics` or `POST /api/documents/inspect` on a local ephemeral server.
2. Verify all 3 core invariants after any parser change:
   - Row 0 / UID `0` handling does not coerce UIDs incorrectly.
   - Deleted constraint/link records (`flag === 2` in `TBkndCons`) remain skipped.
   - Verbatim start/finish dates and FS predecessor links survive intact into the canonical `Task[]` payload.

---

## 4. Safety Guardrails & Escalation Rules

An AI agent **MUST STOP and ask the human operator** before executing any of the following:
- Modifying or rotating production `.env` secrets (`GEMINI_API_KEY`, Firebase configs).
- Deploying changes to `firestore.rules` or deleting/migrating production Firestore collections.
- Changing VPS firewall rules (`ufw`), reverse proxy TLS certificates, or resizing swap/partitions.
- Force-pushing, rewriting Git history, or deleting remote branches other than a merged feature branch.

---

## 5. Ready-to-Use Prompts for Antigravity CLI & Hermes

**Release & Verify via Dokploy**:
> *"Follow `AGENTS.md` Playbook A & B: create a branch from `main`, apply the fix, run `npm run lint` and `npm run build`, open a PR with the template, and after I approve Squash & Merge, verify `https://traxs.yourdomain.com/api/health`."*

**Manual Debian 13 VPS Update with Auto-Rollback**:
> *"Follow `AGENTS.md` Playbook C on my Debian 13 VPS at `/opt/totale-traxs`: verify free RAM/disk first, record `PREV_SHA`, pull `main` fast-forward, rebuild and restart `totale-traxs`, verify `/api/health`, and automatically roll back to `PREV_SHA` if health fails."*

**Pre-Merge PR Audit**:
> *"Review the current PR diff against `AGENTS.md`, `CONTRIBUTING.md`, `DESIGN.md`, and `security_spec.md`. Verify typecheck, oxlint, Vite build, Light/Dark token parity, and zero leaked secrets."*
