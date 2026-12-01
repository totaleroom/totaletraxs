# Contributing & Git Workflow Guide — Totale Traxs

Totale Traxs uses a **Trunk-Based Development** workflow with **Conventional Commits**, automated **GitHub Actions CI gates**, and **Squash & Merge** into `main`. Every merged commit on `main` is designed to be production-deployable to your Debian 13 VPS / Dokploy instance and atomically revertible in one command.

This workflow applies equally to **human contributors** and **AI coding agents** (Antigravity CLI, Hermes).

---

## 1. Branching Model

| Branch Pattern | Purpose | Lifetime | Merges Into |
| :--- | :--- | :--- | :--- |
| `main` | Protected production trunk (triggers Dokploy auto-deploy) | Permanent | — |
| `feat/<short-slug>` | New feature or user-visible capability | Short-lived (hours–days) | `main` via PR |
| `fix/<short-slug>` | Bug fix, parser fix, or visual regression | Short-lived | `main` via PR |
| `docs/<short-slug>` | Documentation, runbooks, or templates | Short-lived | `main` via PR |
| `chore/<short-slug>` | Build, Docker, CI, or dependency maintenance | Short-lived | `main` via PR |
| `hotfix/<short-slug>` | Urgent production outage fix | Immediate | `main` via PR |

### Recommended GitHub Branch Protection Rules (`main`)
Configure under **GitHub → Settings → Branches → Branch protection rules → `main`**:
- Require a Pull Request before merging.
- Require status check **`Verify Build & Server Health`** (from `.github/workflows/ci.yml`) to pass.
- Enable **Allow squash merging** (and disable rebase/merge commits if you want a strictly linear trunk).
- Enable **Automatically delete head branches** after merge.

---

## 2. Commit Message Standard (Conventional Commits)

Format:
```text
<type>(<optional-scope>): <imperative lowercase summary>
```

Allowed `<type>` values:
- `feat` — New capability (e.g., `feat(gantt): add sticky column date crosshair across zoom scales`)
- `fix` — Bug fix (e.g., `fix(mpp): preserve row 0 UID during MPP14 VarMeta decoding`)
- `docs` — Documentation only (e.g., `docs(deploy): add Debian 13 Dokploy resource limits`)
- `refactor` — Code restructure without behavior change
- `perf` — Performance or memory improvement
- `ci` — GitHub Actions, Dockerfile, or Compose pipeline change
- `chore` — Tooling, lockfile, or config maintenance

> [!NOTE]
> During **Squash & Merge**, the PR title becomes the final commit message on `main`. Always format your **PR title** as a valid Conventional Commit!

---

## 3. Step-by-Step PR & Merge Lifecycle

### Step 1 — Start from Fresh `main`
```bash
git checkout main
git pull --ff-only origin main
git checkout -b feat/gantt-export-presets
```

### Step 2 — Develop & Run Local Verification Gates
Before pushing, run the exact same checks that GitHub Actions enforces:
```bash
npm run check:types   # Must exit 0
npm run check:lint    # Must exit 0 (0 errors)
npm run build         # Must produce dist/ cleanly
```

If you modified UI components or styles (`src/index.css`, `src/components/*`), also verify:
- Both **Light** and **Dark** themes follow [`DESIGN.md`](./DESIGN.md).
- No hardcoded secrets, `.env` files, or raw `console.log` debug dumps are staged (`git diff`).

### Step 3 — Push & Open Pull Request
```bash
git push -u origin HEAD
```

Open a Pull Request into `main` (via GitHub UI or `gh pr create`):
- Use a **Conventional Commit** PR title.
- Complete every checkbox in `.github/pull_request_template.md`, including **VPS / Dokploy Deployment Impact** and **Rollback Plan**.
- If authored by an AI agent (Antigravity CLI / Hermes), explicitly mark the author field so reviewers know what automated checks ran.

### Step 4 — Review & CI Gate
1. Wait for GitHub Actions **`CI — Typecheck, Lint, Build & Health Smoke`** to turn green.
2. Review the diff for:
   - Layer integrity (no scheduling math leaked into UI components, no secrets in client code).
   - Backwards compatibility with existing Firestore documents and `.traxs.json` exports.
   - Any required VPS action (new env var in Dokploy or `firestore.rules` deploy).

### Step 5 — Squash & Merge to `main`
1. Click **Squash and merge** on GitHub.
2. Confirm the squashed commit title follows Conventional Commits.
3. Delete the merged feature branch (`git branch -d <branch>` locally).
4. Monitor Dokploy auto-deploy (or trigger manual VPS update per [`DEPLOYMENT.md`](./DEPLOYMENT.md)) and verify `GET /api/health` returns `{"ok": true}`.

---

## 4. Handling Merge Conflicts Cleanly

If `main` advanced while your PR was open, rebase your feature branch onto the latest `main` rather than creating messy merge commits:

```bash
git fetch origin main
git rebase origin/main
# Resolve any conflicts, then:
npm run lint && npm run build
git push --force-with-lease
```

*(Never use `--force-with-lease` on `main` — only on your own unmerged feature branch.)*

---

## 5. Emergency Hotfix & Atomic 1-Commit Rollback

Because every PR lands on `main` as a single squashed commit, rolling back a faulty production release is fast and auditable:

### Option A — Atomic Git Revert (Recommended)
```bash
git checkout main
git pull --ff-only origin main
git log -n 5 --oneline          # Find the bad squash commit SHA
git checkout -b hotfix/revert-bad-release
git revert <bad-squash-sha>
npm run lint && npm run build
git push -u origin HEAD
# Open PR -> CI passes -> Squash & Merge -> Dokploy auto-redeploys clean state
```

### Option B — Immediate Dokploy Rollback (Sub-Minute Recovery)
If production is actively impacted, roll back to the previous healthy build directly inside **Dokploy → Deployments** first, then follow up with Option A so Git `main` matches live production.

---

## 6. Release Tagging (Optional Milestone Releases)

When cutting a commercial release milestone on `main`:

```bash
git checkout main && git pull --ff-only origin main
git tag -a v2.1.0 -m "Release v2.1.0 — Interactive Gantt Crosshair & Native MPP14 Engine"
git push origin v2.1.0
```
