# Totale Traxs Cross-Builder Handoff (`HANDOFF.md`)

## Current State
- Version `3.0.0` migrated to Solo Studio Golden Stack 2026 on VPS 2 (local working tree, unpushed).
- Dual containers deployed via `/home/dev/services/totaletraxs/compose.yaml`:
  - `totale-traxs` (`https://traxs.totale.web.id`, `SERVER_ROLE=app`, persistent volume `traxs_auth_data:/app/data`)
  - `totale-traxs-transit` (`https://transit.totale.web.id`, `SERVER_ROLE=transit`, RAM-only relay)
- Pre-migration rollback tag `totale-traxs:pre-tahap3` and auth archive `/home/dev/services/totaletraxs/backups/auth-data-pre-tahap3.tar.gz` retained on VPS 2.

## Verification Commands
```bash
cd /home/dev/projects/totaletraxs
bun run format
bun run build
bun run check
```

## Notes for Next Builder
- Never commit `.env` secrets or live `/app/data/auth-registry.json`.
- Keep `.gitignore` in Docker `builder` `COPY` and `@source not '../dist'` in `src/index.css` so Tailwind v4 CSS asset hashes match between client and SSR builds.
- Keep `createSecurityHeadersMiddleware` respectful of an existing `Content-Security-Policy` header emitted by `src/routes/__root.tsx` so per-request CSP nonces remain intact.
