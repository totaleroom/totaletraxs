## Summary
<!-- Briefly describe WHAT changed and WHY. Keep it clear for human reviewers and automated release notes. -->

## Type of Change
- [ ] `feat` — New user-facing feature or capability
- [ ] `fix` — Bug fix or parser/UI regression fix
- [ ] `docs` — Documentation, runbooks, or operational guides
- [ ] `refactor` — Code restructuring without behavior changes
- [ ] `perf` — Performance or memory optimization
- [ ] `ci` / `chore` — Build, Docker, CI pipeline, or dependency maintenance

## Author / Agent Metadata
- **Authored by**: <!-- Human / Antigravity CLI / Hermes / Pair -->
- **Related Issue / Spec**: <!-- Optional link or reference -->

## Verification Checklist (Mandatory Before Squash & Merge)
- [ ] `npm run check:types` passes with 0 TypeScript errors
- [ ] `npm run check:lint` passes with 0 Oxlint errors
- [ ] `npm run build` succeeds cleanly and outputs `dist/`
- [ ] Verified live health endpoint (`GET /api/health` returns `{"ok": true}`)
- [ ] Verified Light & Dark theme fidelity (if UI changed) and `DESIGN.md` compliance
- [ ] No secrets, `.env` files, or API keys included in diff

## VPS / Dokploy Deployment Impact
- [ ] **No infra changes** — Standard zero-downtime Dokploy auto-redeploy on merge to `main`
- [ ] **Environment variable added/changed** — Documented in `.env.example` and `DEPLOYMENT.md`
- [ ] **Firestore rules / schema updated** — Requires `firebase deploy --only firestore:rules`
- [ ] **Dockerfile / Compose updated** — Verify container healthcheck after build

## Rollback Plan
<!-- Confirm that reverting this single squashed commit on `main` (or rolling back to the previous Dokploy deployment) restores service cleanly. -->
- Safe single-commit revert via `git revert <squash-sha>` and Dokploy redeploy.
