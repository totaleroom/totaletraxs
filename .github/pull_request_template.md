## Summary
<!-- Briefly describe WHAT changed and WHY. Keep it clear for human reviewers and release notes. -->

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
- [ ] `npm run check:lint` passes with 0 Oxlint errors and 0 warnings
- [ ] `npm run build` succeeds cleanly with 44 bundled fonts and zero stray upload assets
- [ ] Verified live health endpoint (`GET /api/health?probe=1`) and production `403` admin setup lock
- [ ] Verified Light & Dark theme fidelity (if UI changed) and `DESIGN.md` compliance
- [ ] No secrets, `.env` files, or `public/assets/aistudio/` artifacts included in diff

## `vps2` / Instabox `metal` Deployment Impact
- [ ] **No infra changes** — Standard SHA-tagged Docker image swap on `vps2`
- [ ] **Environment variable added/changed** — Documented in `.env.example`, `DEPLOYMENT.md`, and `HERMES_INFRA_AND_SCHEMA_AUDIT.md`
- [ ] **Auth registry schema or CLI changed** — Verified backward compatibility & `/app/data` backup procedure
- [ ] **Dockerfile / Compose updated** — Preserves existing `vps2` Traefik stack and `/app/data` persistent mount

## Rollback Plan
- Instant rollback by swapping `TRAXS_IMAGE` back to `totale-traxs:<prev-good-sha>` on `vps2`, followed by `git revert <squash-sha>` on `main`.
