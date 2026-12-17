# Contributing & Git Workflow Guide — Totale Traxs

Totale Traxs uses a **Trunk-Based Development** workflow with **Conventional Commits**, strict **GitHub Actions CI gates**, **Squash & Merge** into `main`, and **SHA-pinned Docker image releases** onto **`vps2`** (`traxs.totale.web.id`) and **Instabox `metal` (port `3090`)**.

This workflow applies equally to **human contributors** and **AI coding agents** (Antigravity CLI, Hermes).

---

## 1. Branching Model

| Branch Pattern | Purpose | Lifetime | Merges Into |
| :--- | :--- | :--- | :--- |
| `main` | Protected production trunk (source for SHA-tagged Docker builds) | Permanent | — |
| `feat/<short-slug>` | New feature or user-visible capability | Short-lived (hours–days) | `main` via PR |
| `fix/<short-slug>` | Bug fix, parser fix, or visual regression | Short-lived | `main` via PR |
| `docs/<short-slug>` | Documentation, runbooks, or templates | Short-lived | `main` via PR |
| `chore/<short-slug>` | Build, Docker, CI, or dependency maintenance | Short-lived | `main` via PR |
| `hotfix/<short-slug>` | Urgent production outage fix | Immediate | `main` via PR |

### Recommended GitHub Branch Protection Rules (`main`)
Configure under **GitHub → Settings → Branches → Branch protection rules → `main`**:
- Require a Pull Request before merging.
- Require status check **`Verify Build & Server Health`** (from `.github/workflows/ci.yml`) to pass.
- Enable **Allow squash merging** for a clean linear trunk.
- Enable **Automatically delete head branches** after merge.

---

## 2. Commit Message Standard (Conventional Commits)

```text
<type>(<optional-scope>): <imperative lowercase summary>
```

Allowed `<type>` values: `feat`, `fix`, `docs`, `refactor`, `perf`, `ci`, `chore`.

> [!NOTE]
> During **Squash & Merge**, the PR title becomes the final commit message on `main`. Always format your **PR title** as a valid Conventional Commit.

---

## 3. Step-by-Step PR & Merge Lifecycle

### Step 1 — Start from Fresh `main`
```bash
git checkout main
git pull --ff-only origin main
git checkout -b fix/short-descriptive-slug
```

### Step 2 — Develop & Run Local Verification Gates
Run the exact checks enforced by CI:
```bash
bun run check:types    # TypeScript 7 (tsgo) — must exit 0
bun run check:lint     # Oxlint --type-aware — must exit 0
bun run format:check   # Oxfmt — must exit 0
bun run test           # Vitest 5.1 — all suites green
bun run build          # Vite 8 client + SSR build (44 .woff2 fonts in dist/client/fonts/)
```

Before committing, also verify:
- Both **Light** and **Dark** themes comply with [`DESIGN.md`](./DESIGN.md) when UI changes.
- Type-only imports in `server.ts` and `server/*.ts` use explicit `import type`, and `@source not '../dist'` stays intact in `src/index.css`.
- Zero secrets, `.env` files, or stray upload assets (`public/assets/aistudio/`) are staged.

### Step 3 — Push & Open Pull Request
```bash
git push -u origin HEAD
```

Open a Pull Request into `main`:
- Use a **Conventional Commit** PR title.
- Complete every checkbox in `.github/pull_request_template.md`, including **`vps2` / Instabox Deployment Impact** and **Rollback Plan**.

### Step 4 — Review & CI Gate
1. Wait for **`CI — Typecheck, Lint, Format, Build & Health Smoke`** to pass.
2. Verify Layer 1/2/3 boundaries, backward compatibility with existing Local Vault `.traxs.json` snapshots and `/app/data/auth-registry.json`, and updated docs when routes or env vars change.

### Step 5 — Squash & Merge, Then Deploy (`vps2` + Transit Relay)
1. Click **Squash and merge** on GitHub and delete the merged branch.
2. Choose the matching deployment track from [`DEPLOYMENT.md`](./DEPLOYMENT.md) and [`AGENTS.md`](./AGENTS.md):
   - **Routine Incremental Rollout (Playbook B)**: Back up `traxs_auth_data` (`/app/data`), build/tag `totale-traxs:<git-sha>`, swap `TRAXS_IMAGE`, and verify `GET /api/health?probe=1` (with `X-Transit-Secret`).
   - **Clean-Slate Major Upgrade Cutover (Playbook F)**: When requested by the operator in chat, sync cleanly to `origin/main`, surgically delete old Totale Traxs containers/images/auth volume directly (without touching Traefik or sibling apps), rotate fresh secrets, build with `--no-cache`, run CLI `bun run admin:bootstrap`, and verify live health.

---

## 4. Handling Merge Conflicts Cleanly

```bash
git fetch origin main
git rebase origin/main
bun run check && bun run build
git push --force-with-lease
```

*(Never force-push to `main` — only to your own unmerged feature branch.)*

---

## 5. Emergency Hotfix & Instant Rollback

### Option A — Instant SHA Image Rollback on `vps2` (Sub-Minute Recovery)
```bash
TRAXS_IMAGE="totale-traxs:${PREV_GOOD_SHA}" docker compose up -d --no-build totale-traxs
```

### Option B — Atomic Git Revert on `main` (Audit Trail)
```bash
git checkout main && git pull --ff-only origin main
git checkout -b hotfix/revert-bad-release
git revert <bad-squash-sha>
bun run check && bun run build
git push -u origin HEAD
```
