<div align="center">

# TOTALE.TRAXS

### Desktop-Grade CPM Scheduling, Native `.mpp` Interoperability & Local-First Privacy — Self-Hosted on `vps2` + Instabox `metal`.

**Microsoft Project scheduling depth without the Windows lock-in. Modern multi-view velocity without the per-seat SaaS tax.**

[![Bun 1.4 + Hono 5 + oRPC](https://img.shields.io/badge/Bun_1.4-Hono_5_+_oRPC-141312?style=flat-square&logo=bun&logoColor=fdfbf7)](https://bun.sh/)
[![TanStack Start + React 19.3 + Vite 8](https://img.shields.io/badge/TanStack_Start-React_19.3_+_Vite_8-141312?style=flat-square&logo=react&logoColor=fdfbf7)](https://tanstack.com/start)
[![PWA Offline Ready](https://img.shields.io/badge/PWA-Offline_Ready-d9411e?style=flat-square)](./public/manifest.webmanifest)
[![Self-Hostable](https://img.shields.io/badge/Deploy-vps2_%7C_Instabox_3090-141312?style=flat-square)](./DEPLOYMENT.md)
[![AI Agent Ready](https://img.shields.io/badge/Ops-Antigravity_CLI_%7C_Hermes-d9411e?style=flat-square)](./AGENTS.md)

[Why Totale Traxs](#why-totale-traxs--commercial-comparison) · [Core Capabilities](#10-synchronized-views-one-canonical-engine) · [Document Interoperability](#native-microsoft-project--document-interoperability) · [Quick Start](#quick-start) · [Deploy on vps2](./DEPLOYMENT.md) · [Security Spec](./security_spec.md)

</div>

---

## The Problem with Modern Project Management Tools

Project planners, engineers, and operations teams have been forced into an outdated trade-off:

- **Legacy desktop schedulers (Microsoft Project)** deliver real Critical Path Method (CPM) rigor, 8 scheduling constraints, slack calculation, and WBS hierarchies — but lock teams to expensive Windows licenses, clunky UI, and broken browser collaboration.
- **Spreadsheet trackers (Smartsheet)** feel familiar — until dependency chains break, baselines drift, and per-user enterprise add-ons multiply your annual bill.
- **All-in-one work apps (ClickUp)** pack hundreds of widgets — yet struggle with real working-day calendars, negative lead/lag formulas, native `.mpp` binary schedules, and clean visual focus on high-density schedules.

**Totale Traxs** closes that gap. Built on the **Inkpress Editorial Print & Dither** visual language with **100% self-hosted typography** (`public/fonts/*.woff2`), it combines a deterministic **Layer 2 CPM Scheduling Engine**, a **Layer 3 Native Document Interoperability Engine** (`.mpp`, MSPDI `.xml`, MS Project `.pdf`, `.xlsx`, `.csv`, `.svg`), **Account-Isolated Local Vault storage (IndexedDB + OPFS + optional OS folder)**, **Invite-Only Device Access Control**, and **E2EE Cross-Device RAM Transit Sync** across **`vps2`** (`traxs.totale.web.id`) and **Instabox `metal` (port `3090`)**.

---

## Why Totale Traxs? — Commercial Comparison

| Evaluation Dimension | **Totale Traxs** | **Microsoft Project** | **Smartsheet** | **ClickUp** |
| :--- | :--- | :--- | :--- | :--- |
| **Critical Path Method (CPM)** | **Full native pass**: ES/EF, LS/LF, Total & Free Slack, Critical & Near-Critical paths | Full desktop CPM (Windows-first) | Basic critical path highlight; limited slack math | Basic critical path; no full PERT/slack audit |
| **Dependencies & Constraints** | **FS, SS, FF, SF** + lag/lead + **all 8 constraints** (`ASAP`, `ALAP`, `MSO`, `MFO`, `SNET`, `SNLT`, `FNET`, `FNLT`) + Deadlines + Row `#` quick predecessors & Start/Finish drag-to-link | Full support (desktop) | FS/SS/FF/SF with lag; no full 8-constraint engine | Basic dependencies; lacks formal constraint engine |
| **Native `.mpp` & MS Project Interop** | **Native binary `.mpp` extractor** (OLE2 CFBF + XOR unmasking) + **In-app MPP Diagnostics** + lossless **MSPDI `.xml`** + **MS Project `.pdf` schedule extractor** | Native `.mpp` (proprietary lock-in) | Basic import only; loses deep constraints & baselines | Limited import; frequent date/predecessor drift |
| **Self-Hosting & Zero-Server Project Storage** | **100% self-hostable** (`vps2` + optional Instabox `metal:3090` RAM relay), **Local Vault (IndexedDB + OPFS)**, **E2EE AES-256-GCM burn-after-read sync**, and **44 self-hosted `.woff2` fonts** | Cloud or Windows desktop only | Closed SaaS cloud only | Closed SaaS cloud only |
| **Access Governance** | **Invite-Only Unique Codes**, cryptographic device binding, CLI-only production Super Admin bootstrap, immediate logout & device revocation | Enterprise AD seat license | Paid enterprise tier | Paid enterprise tier |
| **AI Scheduling Safety** | **Deterministic Audit + What-If Simulator + Preview-Before-Apply** authenticated Gemini NL commands (never mutates silently) | Copilot add-on (extra seat fee) | Paid add-on; limited CPM simulation | Paid AI add-on; general text focus |

---

## 10 Synchronized Views, One Canonical Engine

Every view in Totale Traxs is backed by one reactive canonical state store. Drag a bar in the Gantt Chart, edit a predecessor formula (`2FS+1d, 3SS`) in the Task Sheet, or level an over-allocated resource — every view recalculates immediately.

1. **Project Overview** — Executive KPIs, completion health, baseline variance table, and live compatibility verification.
2. **Interactive Gantt Chart** — 5 zoom scales (*Day, Week, Month, Quarter, Year*), Fit-to-Screen, grab-to-pan, drag-to-move, edge-resize, drag-to-link FS handles, auto-hover & click-to-pin date crosshair, sticky vertical Today marker with off-screen jump pill, 12 Gantt Color Studio themes, and vector `.svg` export.
3. **Tracking Gantt** — Dual-bar Baseline vs. Actual schedule comparison with variance day readouts (`+3d` / `-2d`).
4. **Work Items (Task Sheet)** — Microsoft Project-style inline WBS spreadsheet with row `#` quick predecessors, drag-to-reorder & sub-task nesting, inline Notes column, customizable columns popover, `(?)` terminology tooltips, multi-select bulk edit/delete, and synced row highlights.
5. **Resource Sheet** — Work, Material, and Cost resources with Max Units %, Standard/Overtime rates, Peak Load, and budget rollup.
6. **Resource Usage** — Time-phased daily allocation heatmap with automatic over-allocation flags and non-destructive Resource Leveling proposals.
7. **Network / PERT Diagram** — Interactive CPM node graph surfacing `ES/EF`, `LS/LF`, Total Slack, and Critical Path chains.
8. **Calendar View** — Clean editorial calendar unified with project deadlines, custom events, and contextual right-click actions.
9. **Executive Timeline** — Condensed milestone and phase summary view for stakeholder briefings.
10. **Kanban Board** — Status-driven execution board synchronized directly with task progress, row highlight colors, and WBS metadata.

### Built-In Privacy, Identity & Governance
- **Invite-Only Portal & CLI-Locked Production Bootstrap**: Access requests, Unique Code issuance (`TRXS-XXXX-XXXX-XXXX`), cryptographic device binding, immediate server-side logout revocation, and non-resurrectable device revocation. First-run production Super Admin setup runs exclusively via local server CLI (`bun run admin:bootstrap`).
- **Cross-Device E2EE RAM Transit Sync**: Client-side `PBKDF2-SHA256` (250k iterations, min. 10-character passphrase) + `AES-256-GCM` sync over stateless Instabox `metal:3090` RAM with 15-minute TTL, verified burn-after-read confirmation, and explicit retry controls.
- **Account-Isolated Local Vault & Go-Live Clear Data**: Per-account IndexedDB (`acct:<accountId>:*`) + OPFS (`Traxs-Vault-<accountId>`) + optional OS folder sync, portable `.json` backup/restore, and clean Go-Live data reset.
- **Intelligent Project Assistant (`AssistantDrawer`)**: Deterministic **Schedule Audit**, non-destructive **What-If Simulator**, **Smart CPM Recovery**, and authenticated server-side **Natural-Language Commands** (`/api/assistant/command`) with mandatory preview before apply.

---

## Native Microsoft Project & Document Interoperability

Totale Traxs never fakes `.mpp` support by renaming `.xml` or `.json`. All document processing routes require a valid authenticated session and execute statelessly in memory.

| Format / Capability | Engine Status | Details |
| :--- | :--- | :--- |
| **Binary Microsoft Project (`.mpp`) Read** | **Implemented (Native)** | OLE2 CFBF container parser (`Props14`/`Props12`/`Props9`, `TBkndTask`, `TBkndCons`, `TBkndRsrc`), MPP14 `VarMeta`/`FixedMeta`/`FixedData` decoding, XOR unmasking, deleted-link filtering, lag/lead decoding, and verbatim date preservation |
| **In-App MPP Diagnostics & Fact-Checker** | **Implemented (Native)** | Inspect raw OLE2 streams, task/link extraction telemetry, and fact-check external reports safely in memory (`/api/documents/mpp-diagnostics`) |
| **Microsoft Project PDF Schedule (`.pdf`)** | **Implemented (Native)** | Coordinate-aware tabular extractor decoding IDs, durations (`days`/`wks`), dates, WBS hierarchy, and numeric FS predecessors |
| **Microsoft Project MSPDI XML (`.xml`)** | **Implemented (Native)** | Lossless round-trip import & export preserving calendars, holidays, resources, assignments, named baselines, constraints, deadlines, manual mode, WBS, and `FS/SS/FF/SF` dependencies |
| **Excel (`.xlsx`), CSV (`.csv`), SVG, `.traxs.json`** | **Implemented (Native)** | Interactive column mapper for spreadsheet import, vector Gantt SVG export, and native portable project snapshots |
| **Binary `.mpp` Native Write** | **Optional Sidecar** | Plug in a licensed Aspose.Tasks microservice via `MPP_SIDECAR_URL`. Returns HTTP `501` honestly when unconfigured |

---

## Architecture (3 Layers + Optional Split-Node Relay)

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ Layer 1 — TanStack Start UI & Workspace Views (React 19.3 + Tailwind 4.3) │
│   10 Views · Per-Request CSP Nonce · Static PWA · Local Vault · 44 Fonts  │
├───────────────────────────────────────────────────────────────────────────┤
│ Layer 2 — Canonical Scheduling & CPM Engine (TypeScript 7 · Deterministic)│
│   Working Calendars · 8 Constraints · Forward/Backward CPM · WBS Tree     │
├───────────────────────────────────────────────────────────────────────────┤
│ Layer 3 — Bun + Hono 5 + oRPC Backend (vps2 · Port 3000)                  │
│   REST & /rpc/* · /api/openapi.json · Auth (/app/data) · .mpp/PDF/XML     │
├───────────────────────────────────────────────────────────────────────────┤
│ Optional Split-Node Relay — Transit Node (SERVER_ROLE=transit · :3090)    │
│   Isolated Hono RAM Drop-Box (transitApp.ts) · Burn-After-Read · 0 Disk   │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## Quick Start

### Option 1 — Local Development (Bun 1.4.5 via Mise)

```bash
git clone <your-repo-url> totale-traxs
cd totale-traxs
cp .env.example .env

bun install --frozen-lockfile
bun run dev
```

Open **`http://localhost:3000`** and verify health at **`http://localhost:3000/api/health`** or **`http://localhost:3000/api/openapi.json`**.

### Option 2 — Production Container (`vps2` + Optional `transit:3090`)

```bash
cp .env.example .env
# Edit .env with APP_URL, SESSION_SECRET, TRUST_PROXY=1, and optional TRANSIT_BRIDGE_URL
docker build -t "totale-traxs:vps2" .
docker compose -f /home/dev/services/totaletraxs/compose.yaml up -d --wait

# Mandatory first-run Super Admin bootstrap via local container CLI:
docker exec -it totale-traxs bun run admin:bootstrap -- --email admin@totale.web.id
```

### Verification Commands

```bash
bun run check:types     # TypeScript 7 check (tsc --noEmit)
bun run check:lint      # Oxlint type-aware analysis across src/, server/, tests/
bun run format:check    # Oxfmt formatting check
bun run test            # Vitest 5.1 test suites (22 tests)
bun run check           # Full combined verification gate
bun run build           # Vite 8 rolldownOptions client + SSR build -> dist/
bun run admin:bootstrap # Local CLI Super Admin setup / password reset
bun start               # Production Bun + Hono server (NODE_ENV=production)
```

---

## Environment Configuration

All variables are templated in [`.env.example`](./.env.example). Never commit a populated `.env` file.

| Variable | Required | Default | Description |
| :--- | :---: | :---: | :--- |
| `NODE_ENV` | Production | `development` | Set to `production` to serve `dist/` and enforce CLI-only admin bootstrap |
| `PORT` | No | `3000` | `3000` on `vps2`, **`3090`** on Instabox `metal` |
| `SERVER_ROLE` | Production | `full` | `app` (`vps2`), `transit` (Instabox `metal`), or `full` (single-node) |
| `TRUST_PROXY` | Production | `1` | Reverse-proxy hop count for accurate client IP rate limiting |
| `APP_URL` | Recommended | `https://traxs.totale.web.id` | Public HTTPS origin of your deployment |
| `SESSION_SECRET` | Production | *(auto in `/app/data`)* | Root secret for HMAC subkeys (do not rotate casually without migration) |
| `AUTH_DATA_DIR` | Production | `/app/data` | Persistent volume directory for `auth-registry.json` (0 bytes project data) |
| `TRANSIT_BRIDGE_URL` | Optional | *(empty)* | Instabox `metal` relay URL (`https://transit...` or `http://<ip>:3090`) |
| `TRANSIT_SHARED_SECRET` | Split-node | *(empty)* | Shared 64-char hex secret between `vps2` and Instabox `metal` |
| `GEMINI_API_KEY` | Optional | *(empty)* | Server-side key enabling authenticated AI commands (`/api/assistant/command`) |
| `MPP_SIDECAR_URL` | Optional | *(empty)* | Optional Aspose.Tasks sidecar URL for native binary `.mpp` export |

---

## Documentation Hub

| Document | Audience | Purpose |
| :--- | :--- | :--- |
| **[`SPEC.md`](./SPEC.md)** | Engineers & AI Builders | Locked v3.0 architecture specification (Bun 1.4, Hono 5, oRPC, TanStack Start, Vite 8 `rolldownOptions`, CSP nonce, static PWA) |
| **[`HANDOFF.md`](./HANDOFF.md)** | Cross-Builder Operators | Live VPS 2 deployment summary, verification commands, rollback image tags, and Tailwind v4 Docker build invariants |
| **[`DEPLOYMENT.md`](./DEPLOYMENT.md)** | DevOps / Infrastructure | Routine Docker Compose upgrades & Clean-Slate Fresh Redeploy on `vps2` (`traxs.totale.web.id` + `transit.totale.web.id`), CLI bootstrap, and instant rollback |
| **[`HERMES_INFRA_AND_SCHEMA_AUDIT.md`](./HERMES_INFRA_AND_SCHEMA_AUDIT.md)** | Hermes / Ops Auditors | Full multi-VPS topology, port allocation map, cryptographic & storage schemas, HTTP API contract, and Go/No-Go audit protocol |
| **[`security_spec.md`](./security_spec.md)** | Security & Compliance | Production security invariants, CLI bootstrap lock, HMAC key separation, revocation guarantees, and verification matrix |
| **[`AGENTS.md`](./AGENTS.md)** | AI CLI Agents (**Antigravity CLI**, **Hermes**) | Machine-actionable operational runbook, **Operator Chat Override Rule**, Clean-Slate Pull/Merge/Redeploy (`Playbook F`), and copy-paste operator prompts |
| **[`CONTRIBUTING.md`](./CONTRIBUTING.md)** | Developers & AI Agents | Trunk-based Git workflow, Conventional Commits, zero-warning CI gates, PR checklist, and SHA-image rollback |
| **[`DESIGN.md`](./DESIGN.md)** | Designers & UI Engineers | **Inkpress Editorial Print & Dither** design system specification, Light/Dark tokens, typography, and motion rules |
