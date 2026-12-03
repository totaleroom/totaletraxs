# Totale Traxs — Security Hardening, Transit Reliability & VPS2/Instabox Alignment Plan

This plan resolves every critical, high-priority, and operational finding from the Hermes pre-deployment audit (`735266b`) — sealing Super Admin bootstrap takeover, enforcing real server-side session revocation, protecting paid AI/document APIs, isolating multi-account browser vaults, fixing the CI build root cause, and aligning production architecture for `vps2` and Instabox `metal` (port `3090`).

---

## User Review & Critical Decisions

> [!IMPORTANT]
> All four architectural choices confirmed in Phase 1 are locked into this plan and supersede earlier defaults.

- **Scope**: Full remediation across backend security, client sync/vault logic, split-node health & Compose setup, and Hermes/Deployment runbooks.
- **Production Super Admin Bootstrap**: **Local CLI on `vps2` only** (`NODE_ENV=production` blocks public web setup completely; initial Super Admin is provisioned locally via a dedicated CLI command before/during deployment, while local dev/preview keeps interactive first-run claim usable).
- **Instabox `metal` Transit Relay Port**: Dedicated **port `3090`** (avoiding existing services on `3000`, `3001`, and `8088`).
- **Session Revocation & E2EE Passphrase Policy**: **Immediate server-side token invalidation on Logout** + **10-character minimum personal Sync Passphrase**.

---

## 1. Overview & Core Concept

- **What It Delivers**: Turns Totale Traxs from a working feature build into a hardened, audit-ready release candidate capable of passing Hermes re-audit (`GO`) with zero unauthenticated cost surfaces, zero fresh-install takeover paths, genuine burn-after-read feedback, strict multi-account browser storage isolation, and truthful infrastructure documentation.
- **Target Operators & Users**: Super Administrator managing deployment on `vps2` (Traefik + Docker) and Instabox `metal`, plus invited workspace members using desktop/mobile browsers across shared or personal devices.
- **Key Value**: Eliminates silent data-loss risks (OPFS folder collisions and silent auth registry resets), prevents unauthorized AI quota burn or admin hijacking, and guarantees CI green builds with immutable SHA-tagged rollback readiness.

---

## 2. User Experience & Visual Design

### Key User Flows
1. **Fresh Production Admin Setup (`vps2` CLI-Only)**:
   - On a fresh production container (`NODE_ENV=production`) before CLI initialization, visiting the Welcome Portal shows a calm editorial notice inside the Admin tab instructing the operator to initialize the Super Admin locally via `vps2` CLI (`npm run admin:bootstrap`), without exposing the full admin email address or rendering an exploitable public setup form.
   - Once initialized via CLI, the Admin tab displays only the standard masked email hint and password sign-in form.
   - In local development / preview mode (`NODE_ENV !== 'production'`), the one-time setup form remains available so preview testing never locks out.
2. **Logout & Device Revocation Experience**:
   - Clicking Logout immediately calls the server to invalidate the active session ID and clears local memory/storage session state; any copied Bearer token from that session is permanently rejected (`401`).
   - When an Administrator revokes a member's device, that device's old tokens cannot be resurrected even if someone replays a previously issued invite code; re-onboarding a replacement device requires a newly issued code or explicit admin authorization.
3. **Honest E2EE Cross-Device Sync & Burn Confirmation**:
   - Passphrase input enforces a minimum of **10 characters** with clear bilingual guidance (`ID`/`EN`).
   - After pulling and decrypting a package, the client checks the HTTP response of the server Burn acknowledgment:
     - If Burn succeeds: confirms the RAM drop-box was cleared from relay memory.
     - If Burn fails due to transient network error: shows an honest warning notice with a one-click **"Hapus Paket dari RAM Sekarang / Retry Burn"** action instead of claiming deletion succeeded.
4. **Multi-Account Browser Vault Isolation**:
   - Two different users sharing the same browser (even with matching email prefixes like `alex@companyA.com` and `alex@companyB.com`) automatically receive distinct OPFS storage namespaces keyed by unique server account ID, ensuring zero cross-account overwrites.

### Visual Identity & Theme
- Preserves the established **Inkpress Print & Editorial** design system across both Light (`:root`) and Dark (`.dark`) themes, tactile cards (`--bg-surface`, `--border-subtle`), tabular monospaced indicators, zero-pill discipline, and crisp bilingual (`ID`/`EN`) status banners for CLI-required setup and Burn retry notices.

---

## 3. Key Product Decisions & Trade-Offs

1. **CLI-Only Super Admin Initialization in Production**
   - *Chosen Approach*: Hard-block HTTP bootstrap (`403`) whenever `NODE_ENV=production`; provide an idempotent local CLI script invoked via `docker exec` on `vps2`.
   - *Why*: Completely eliminates the window where an external visitor could race to claim Super Admin on a newly deployed domain, and requires zero secret transmission over HTTP.
   - *Alternative Rejected*: Relying only on an optional `ADMIN_BOOTSTRAP_SECRET` env var (too easy to forget in Compose, re-opening the takeover risk).

2. **Fail-Closed Auth Registry Recovery**
   - *Chosen Approach*: If the persisted auth registry file exists on disk but fails JSON parsing or schema validation, automatically copy it to a timestamped `.corrupt-<timestamp>` backup and halt/reject auth operations with a clear operator error rather than silently replacing it with an empty registry.
   - *Why*: Prevents a disk glitch or volume permission issue from quietly turning a live server back into a blank state.

3. **Domain-Separated Cryptographic Subkeys & Server-Tracked Session Revocation**
   - *Chosen Approach*: Derive independent purpose-bound keys (session signing, invite code hashing, device fingerprint hashing, admin code encryption) from the master secret via domain separation, track active/revoked session IDs plus per-device session versions in the registry, and enforce explicit session invalidation on logout and revocation.
   - *Why*: Logout truly terminates copied tokens immediately, revoking a device permanently invalidates old tokens without resurrection, and key rotation impact is clearly isolated and documented.

4. **Active Split-Node Health Probing & Honest Metadata Claims**
   - *Chosen Approach*: When split-node transit is configured, `/api/health` actively probes the Instabox relay (`port 3090`) with a short timeout and cache, reporting `remoteRelayReachable` and round-trip latency; documentation explicitly clarifies E2EE snapshot confidentiality vs readable relay envelope metadata and notes Instabox 1800s auto-suspend behavior.
   - *Why*: Eliminates false-green health checks and ensures Hermes re-audit verifies real two-node connectivity.

5. **Root-Scoped Git Ignore Fix for CI Green Build**
   - *Chosen Approach*: Change the broad directory ignore rule to root-only (`/data/`) so the runtime auth data directory stays untracked while the application's sample template data directory is always tracked and built in GitHub Actions and Docker.
   - *Why*: Directly resolves the `UNRESOLVED_IMPORT` CI failure (`47038413876`) without moving imports or breaking existing modules.

---

## 4. Technical Architecture & Data Strategy

### Hardened Split-Node Architecture (`vps2` + Instabox `metal`)

```
┌────────────────────────────────────────────────────────────────────────────┐
│                           CLIENT BROWSER (PWA)                             │
│  ┌──────────────────────┐  ┌─────────────────────────┐  ┌───────────────┐ │
│  │ Auth & Device State  │  │ Account-ID OPFS Vault   │  │ E2EE Sync     │ │
│  │ (Bearer + Logout ACK)│  │ Traxs-Vault-<accountId> │  │ AES-256-GCM   │ │
│  └──────────┬───────────┘  └─────────────────────────┘  │ ≥10-char key  │ │
│             │ Bearer Token on ALL API & Doc/AI routes   │ + Burn ACK UI │ │
└─────────────┼───────────────────────────────────────────┴───────┬───────┘ │
              ▼                                                   │
┌─────────────────────────────────────────────────────────────────┼─────────┐
│  VPS2 (Production App + Auth Server · traxs.totale.web.id)      │         │
│  ┌──────────────────────────┐   ┌────────────────────────────┐  │         │
│  │ Traefik Ingress          │──▶│ Express (`trust proxy: 1`) │  │         │
│  │ (overwrites XFF safely)  │   │ req.ip Rate Limiter        │  │         │
│  └──────────────────────────┘   └─────────────┬──────────────┘  │         │
│                                               │                 │         │
│  ┌────────────────────────────────────────────▼──────────────┐  │         │
│  │ Auth & Security Boundary                                  │  │         │
│  │ • CLI-only Admin Bootstrap in production (`403` on HTTP)  │  │         │
│  │ • Masked bootstrap-status (no raw email leak)             │  │         │
│  │ • Fail-closed registry loader (.corrupt backup on error)  │  │         │
│  │ • Server-tracked active/revoked sessions + device epoch   │  │         │
│  │ • Protected `/api/documents/*` & `/api/assistant/command` │  │         │
│  └──────────────────────┬────────────────────────────────────┘  │         │
│                         │ Persistent Private Volume             │         │
│                         ▼ (/app/data: registry + secrets)       │         │
│  ┌───────────────────────────────────────────────────────────┐  │         │
│  │ Active Split-Node Health Probe + Transit Proxy            │◀─┘         │
│  │ GET /api/health -> live ping to Instabox (2.5s timeout)   │            │
│  └──────────────────────┬────────────────────────────────────┘            │
└─────────────────────────┼─────────────────────────────────────────────────┘
                          │ Shared Secret + TLS (X-Traxs-Transit-Secret)
                          ▼
┌───────────────────────────────────────────────────────────────────────────┐
│  INSTABOX `metal` (Dedicated RAM Transit Node · PORT=3090)                │
│  • SERVER_ROLE=transit · NODE_OPTIONS configurable (--max-old-space=320)  │
│  • 100% RAM-only Map (AES-256 ciphertext + documented envelope metadata)  │
│  • Explicit Burn ACK + 6-pull safety ceiling + 15m TTL auto-eviction      │
│  • Avoids occupied ports 3000 (mirachat), 3001 (diecut), 8088 (trading)   │
└───────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State Changes
- **Auth Registry Schema (Backward-Compatible Upgrade)**:
  - Tracks per-device `sessionVersion` (monotonically incremented on revoke) and `revokedSessionIds` (bounded/pruned map of explicitly logged-out `sid` values), plus permanent `revokedAtIso` enforcement so a revoked device fingerprint cannot be silently reactivated via an old invite code.
  - Session tokens embed `sv` (device `sessionVersion`) alongside `sid`, `accountId`, `deviceId`, `fpHash`, and `iat`, validated on every authenticated request.
- **OPFS Browser Vault Identity**:
  - Newly provisioned browser vaults derive their directory name strictly from `account.id` (`Traxs-Vault-${account.id}`), completely eliminating cross-account prefix collisions (`a@domain1` vs `a@domain2`), while respecting existing persisted metadata safely during upgrade.
- **Transit Drop-Box & Client State**:
  - Server pull response returns `{ dropId, burnToken, remainingPulls, burned }` cleanly; client retains a `pendingBurn` retry state if the post-decryption Burn request fails over the network instead of optimistically claiming destruction.
  - Default single-drop base64 ceiling is clearly documented (~12 MiB plaintext at 16 MiB base64 default, configurable via `TRANSIT_MAX_DROP_MB`) and distinguished from the 20 MB document import upload route.

### Verified Security Safeguards Built Into Execution
- **Zero Public Admin Takeover Surface**: Production HTTP bootstrap is disabled (`403`); initial Super Admin setup runs strictly via local CLI on `vps2`, and bootstrap status never exposes raw admin emails.
- **Authenticated Cost & Parsing Routes**: Every document parser/export route and the Gemini assistant endpoint verify an active, non-revoked member session and apply proxy-aware rate limiting (`trust proxy` + `req.ip`).
- **True Server-Side Revocation & Fail-Closed Persistence**: Logout immediately invalidates tokens server-side, revoked devices cannot resurrect old tokens via invite-code replay, and registry corruption fails closed with an automatic `.corrupt` backup.
- **Production Operations & Rollback Alignment**: Repository Compose uses env-driven `PORT`, `NODE_OPTIONS`, and a dedicated `3090` transit profile; `HERMES_INFRA_AND_SCHEMA_AUDIT.md`, `DEPLOYMENT.md`, and `AGENTS.md` unify `vps2` / Instabox `metal` naming, fix `/api/assistant/command` and strict healthcheck assertions, and replace in-place `git pull` rollback with immutable SHA-tagged image swaps plus auth volume and staging browser backups.
