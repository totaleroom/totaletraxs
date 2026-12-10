# Totale Traxs Technical Specification (`SPEC.md`)

## 1. Overview
Totale Traxs (`traxs.totale.web.id` and `transit.totale.web.id`) is a precision project management, CPM Gantt scheduling, MS Project interoperability (`.mpp` / `.pdf` / `.xml`), AI scheduling assistant, and zero-storage encrypted cross-device sync workspace built for Solo Studio VPS 2.

## 2. Architecture (v3.0.0 — Solo Studio Golden Stack 2026)
- **Runtime & Package Manager:** Bun `1.4.5` (`mise.toml`, `bun.lock`, `oven/bun:1-slim`)
- **HTTP & RPC Backend:** Hono `5` + `@hono/bun` + oRPC `1.17` (`/rpc/*`, `/api/openapi.json`) + Zod `4`
- **Role Isolation (`server.ts`):**
  - `SERVER_ROLE=transit` (`port 3090`): imports only `server/transitApp.ts` + `server/transitBridgeService.ts` + `server/security.ts` for ultra-low-RAM ephemeral encrypted drop-box relay.
  - `SERVER_ROLE=app|full` (`port 3000`): mounts REST `/api/*`, oRPC `/rpc/*`, static `./dist/client` (`serveStatic`), 404 guards on `/assets/*` and `/fonts/*`, and TanStack Start SSR handler (`dist/server/server.js`).
- **Frontend Meta-Framework & Bundler:** TanStack Start + TanStack Router + React `19.3` (React Compiler via `@rolldown/plugin-babel`) + Vite `8.4` (`environments.client.build.rolldownOptions.output.codeSplitting`) + Tailwind CSS `4.3` (`@tailwindcss/vite`)
- **Security & PWA:** Per-request cryptographic CSP nonce via TanStack Start router (`src/router.tsx` + `src/routes/__root.tsx`), security headers middleware (`server/security.ts`), fail-closed `auth-registry.json` (`AUTH_DATA_DIR=/app/data`), and static PWA (`public/manifest.webmanifest` + `public/sw.js`).
- **Quality Tooling:** TypeScript 7 (`tsgo`), Oxlint (`--type-aware`), Oxfmt, Vitest `5.1`.

## 3. Data & Persistence
- Host volume `traxs_auth_data:/app/data` stores `auth-registry.json` only (accounts, devices, activation codes).
- User schedules reside client-side in IndexedDB and OPFS (`Traxs-Vault-<accountId>`) and traverse `transit.totale.web.id` solely as ephemeral client-encrypted AES-256-GCM blobs in RAM.
