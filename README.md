<div align="center">

# TOTALE.TRAXS

### Desktop-Grade CPM Scheduling, Native `.mpp` Interoperability & Editorial Clarity — Self-Hosted on a Single VPS.

**Microsoft Project scheduling depth without the Windows lock-in. Modern multi-view velocity without the per-seat SaaS tax.**

[![Node.js 22 LTS](https://img.shields.io/badge/Node.js-22_LTS-141312?style=flat-square&logo=node.js&logoColor=fdfbf7)](https://nodejs.org/)
[![React 19 + Vite 8](https://img.shields.io/badge/React_19-Vite_8-141312?style=flat-square&logo=react&logoColor=fdfbf7)](https://react.dev/)
[![PWA Offline Ready](https://img.shields.io/badge/PWA-Offline_Ready-d9411e?style=flat-square)](./vite.config.ts)
[![Self-Hostable](https://img.shields.io/badge/Deploy-Dokploy_%7C_Debian_13-141312?style=flat-square)](./DEPLOYMENT.md)
[![AI Agent Ready](https://img.shields.io/badge/Ops-Antigravity_CLI_%7C_Hermes-d9411e?style=flat-square)](./AGENTS.md)

[Why Totale Traxs](#why-totale-traxs--commercial-comparison) · [Core Capabilities](#10-synchronized-views-one-canonical-engine) · [Document Interoperability](#native-microsoft-project--document-interoperability) · [Quick Start](#quick-start) · [Deploy on VPS](./DEPLOYMENT.md) · [AI Agent Runbook](./AGENTS.md)

</div>

---

## The Problem with Modern Project Management Tools

Project planners, engineers, and operations teams have been forced into an outdated trade-off:

- **Legacy desktop schedulers (Microsoft Project)** deliver real Critical Path Method (CPM) rigor, 8 scheduling constraints, slack calculation, and WBS hierarchies — but lock teams to expensive Windows licenses, clunky UI, and broken browser collaboration.
- **Spreadsheet trackers (Smartsheet)** feel familiar — until dependency chains break, baselines drift, and per-user enterprise add-ons multiply your annual bill.
- **All-in-one work apps (ClickUp)** pack hundreds of widgets — yet struggle with real working-day calendars, negative lead/lag formulas, native `.mpp` binary schedules, and clean visual focus on high-density schedules.

**Totale Traxs** closes that gap. Built on the **Inkpress Editorial Print & Dither** visual language, it combines a deterministic **Layer 2 CPM Scheduling Engine**, a **Layer 3 Native Document Interoperability Engine** (`.mpp`, MSPDI `.xml`, MS Project `.pdf`, `.xlsx`, `.csv`, `.svg`), and **10 synchronized views** inside a fast, offline-capable PWA that runs comfortably on a single **2 vCPU / 8 GB RAM Debian 13 VPS**.

---

## Why Totale Traxs? — Commercial Comparison

| Evaluation Dimension | **Totale Traxs** | **Microsoft Project** | **Smartsheet** | **ClickUp** |
| :--- | :--- | :--- | :--- | :--- |
| **Critical Path Method (CPM)** | **Full native pass**: ES/EF, LS/LF, Total & Free Slack, Critical & Near-Critical paths | Full desktop CPM (Windows-first) | Basic critical path highlight; limited slack math | Basic critical path; no full PERT/slack audit |
| **Dependencies & Constraints** | **FS, SS, FF, SF** + lag/lead + **all 8 constraints** (`ASAP`, `ALAP`, `MSO`, `MFO`, `SNET`, `SNLT`, `FNET`, `FNLT`) + Deadlines | Full support (desktop) | FS/SS/FF/SF with lag; no full 8-constraint engine | Basic dependencies; lacks formal constraint engine |
| **Native `.mpp` & MS Project Interop** | **Native binary `.mpp` extractor** (OLE2 CFBF + XOR unmasking) + **In-app MPP Diagnostics** + lossless **MSPDI `.xml`** + **MS Project `.pdf` schedule extractor** | Native `.mpp` (proprietary lock-in) | Basic import only; loses deep constraints & baselines | Limited import; frequent date/predecessor drift |
| **Interactive Gantt Precision** | **Auto-hover & click-to-pin date crosshair** across Day/Week/Month/Quarter/Year, sticky Today + off-screen direction pill, active row highlighting, 12 color themes | Dense legacy UI; weak zoom inspection | Functional Gantt; dated visual hierarchy | Visually noisy on 50+ task WBS schedules |
| **Self-Hosting & Data Sovereignty** | **100% self-hostable** (Docker, Dokploy, or bare-metal Debian 13) with optional Firebase cloud sync | Cloud or Windows desktop only | Closed SaaS cloud only | Closed SaaS cloud only |
| **Pricing & Total Cost of Ownership** | **Zero per-seat SaaS tax** — run your entire workspace on one ~$6–$15/mo VPS | $30–$55+ / user / month | $9–$32+ / user / month + add-ons | $7–$19+ / user / month + AI add-on |
| **AI Scheduling Safety** | **Deterministic Audit + What-If Simulator + Preview-Before-Apply** Gemini NL commands (never mutates silently) | Copilot add-on (extra seat fee) | Paid add-on; limited CPM simulation | Paid AI add-on; general text focus |
| **Offline Resilience & Speed** | **Installable PWA** with instant local responsiveness, Undo/Redo stack & crash recovery | Desktop offline only | Requires live connection | Heavy client bundle; lag on large lists |

---

## 10 Synchronized Views, One Canonical Engine

Every view in Totale Traxs is backed by one reactive canonical state store. Drag a bar in the Gantt Chart, edit a predecessor formula (`2FS+1d, 3SS`) in the Task Sheet, or level an over-allocated resource — every view recalculates immediately.

1. **Project Overview** — Executive KPIs, completion health, baseline variance table, and live compatibility verification.
2. **Interactive Gantt Chart** — 5 zoom scales (*Day, Week, Month, Quarter, Year*), Fit-to-Screen, grab-to-pan, drag-to-move, edge-resize, drag-to-link FS handles, **auto-hover & click-to-pin column/date crosshair**, active-task row highlighting, quick-add from clicked date, **sticky vertical Today marker + off-screen directional jump pill (`← Today` / `Today →`)**, 12 Gantt Color Studio themes, and vector `.svg` export.
3. **Tracking Gantt** — Dual-bar Baseline vs. Actual schedule comparison with variance day readouts (`+3d` / `-2d`).
4. **Task Sheet** — Microsoft Project-style inline WBS spreadsheet with Auto/Manual scheduling mode, inline Predecessor formulas, Constraints, Deadlines, Total/Free Slack, Indent/Outdent, Move, and Bulk Edit.
5. **Resource Sheet** — Work, Material, and Cost resources with Max Units %, Standard/Overtime rates, Peak Load, and budget rollup.
6. **Resource Usage** — Time-phased daily allocation heatmap with automatic over-allocation flags and non-destructive Resource Leveling proposals.
7. **Network / PERT Diagram** — Interactive CPM node graph surfacing `ES/EF`, `LS/LF`, Total Slack, and Critical Path chains.
8. **Calendar View** — Clean editorial calendar unified with project deadlines and custom events.
9. **Executive Timeline** — Condensed milestone and phase summary view for stakeholder briefings.
10. **Kanban Board** — Status-driven execution board synchronized directly with task progress and WBS metadata.

### Built-In Productivity & Governance
- **Full File Management Bar (`FileMenuBar`)**: `New` (Blank / Template / Import / Duplicate), `Open`, `Open Recent`, `Save`, `Save As / Export`, `Save a Copy`, `Version History & Baselines`, `Revert to Saved`, `Project Properties & Working Calendar`, Undo/Redo history, and full keyboard shortcuts (`Ctrl/Cmd + N, O, S, Shift+S, Z, Shift+Z, Esc`).
- **Intelligent Project Assistant (`AssistantDrawer`)**: 4-tab side drawer providing deterministic **Schedule Audit**, non-destructive **What-If Simulator**, **Smart CPM Recovery**, and server-side **Natural-Language Commands** (powered by Gemini with mandatory diff preview and user confirmation).
- **Inkpress Editorial UI System**: Archival Warm Paper & Carbon Ink (Light) paired with Obsidian Print Studio (Dark), Vermilion focal accents, collapsible desktop editorial rail, and full design specification in [`DESIGN.md`](./DESIGN.md).

---

## Native Microsoft Project & Document Interoperability

Totale Traxs takes file compatibility seriously — it never fakes `.mpp` support by renaming `.xml` or `.json`.

| Format / Capability | Engine Status | Details |
| :--- | :--- | :--- |
| **Binary Microsoft Project (`.mpp`) Read** | **Implemented (Native)** | Real OLE2 CFBF container parser (`Props14`/`Props12`/`Props9`, `TBkndTask`, `TBkndCons`, `TBkndRsrc`), MPP14 `VarMeta`/`FixedMeta`/`FixedData` decoding, XOR unmasking, deleted-link filtering, lag/lead decoding, and verbatim date preservation |
| **In-App MPP Diagnostics & Fact-Checker** | **Implemented (Native)** | Inspect raw OLE2 streams, task/link extraction telemetry, and fact-check external LLM HTML reports safely in-memory (`/api/documents/mpp-diagnostics`) |
| **Microsoft Project PDF Schedule (`.pdf`)** | **Implemented (Native)** | Coordinate-aware tabular extractor decoding IDs, durations (`days`/`wks`), dates, WBS hierarchy, and numeric FS predecessors |
| **Microsoft Project MSPDI XML (`.xml`)** | **Implemented (Native)** | Lossless round-trip import & export preserving calendars, holidays, resources, assignments, named baselines, constraints, deadlines, manual mode, WBS, and `FS/SS/FF/SF` dependencies |
| **Excel (`.xlsx`), CSV (`.csv`), SVG, `.traxs.json`** | **Implemented (Native)** | Interactive column mapper for spreadsheet import, vector Gantt SVG export, and native portable project snapshots |
| **Binary `.mpp` Native Write** | **Optional Sidecar** | Plug in a licensed Aspose.Tasks microservice via `MPP_SIDECAR_URL` (`POST /parse-mpp`, `POST /export-mpp`). Returns an honest HTTP `501` with guidance when unconfigured |

---

## Architecture (3 Replaceable Layers)

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ Layer 1 — Frontend Workspace & Synchronized Views (React 19 + Tailwind 4) │
│   10 Views · FileMenuBar · Import Wizard & MPP Diagnostics · PWA Offline  │
├───────────────────────────────────────────────────────────────────────────┤
│ Layer 2 — Canonical Scheduling & CPM Engine (TypeScript · Deterministic)  │
│   Working Calendars · 8 Constraints · Forward/Backward CPM · WBS Tree     │
├───────────────────────────────────────────────────────────────────────────┤
│ Layer 3 — Express Backend & Document Engine (Node.js 22 LTS · Port 3000)  │
│   OLE2 .mpp Parser · PDF Schedule Extractor · MSPDI XML · Gemini Proxy    │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## Quick Start

### Option 1 — Local Development (Node.js 22 LTS)

```bash
git clone <your-repo-url> totale-traxs
cd totale-traxs
cp .env.example .env

npm install
npm run dev
```

Open **`http://localhost:3000`** and verify health at **`http://localhost:3000/api/health`**.

### Option 2 — Production Container (Docker Compose)

```bash
cp .env.example .env
# Edit .env with your APP_URL and optional GEMINI_API_KEY
docker compose up -d --build
curl -fsS http://127.0.0.1:3000/api/health
```

### Verification Commands

```bash
npm run check:types   # Strict TypeScript check (tsc --noEmit)
npm run check:lint    # Oxlint static analysis across src/ and server/
npm run lint          # Combined typecheck + lint gate
npm run build         # Production Vite bundle -> dist/
npm start             # Production Node 22 server (NODE_ENV=production)
```

---

## Environment Configuration

All variables are templated in [`.env.example`](./.env.example). Never commit a populated `.env` file.

| Variable | Required | Default | Description |
| :--- | :---: | :---: | :--- |
| `NODE_ENV` | Production | `development` | Set to `production` on VPS/Dokploy to serve compiled `dist/` assets |
| `PORT` | No | `3000` | HTTP port bound on `0.0.0.0` |
| `APP_URL` | Recommended | `http://localhost:3000` | Public HTTPS domain of your deployment |
| `GEMINI_API_KEY` | Optional | *(empty)* | Server-side key enabling AI natural-language commands in Assistant Drawer |
| `MPP_SIDECAR_URL` | Optional | *(empty)* | HTTPS endpoint of an external Aspose.Tasks sidecar for binary `.mpp` writing |

---

## Documentation Hub

| Document | Audience | Purpose |
| :--- | :--- | :--- |
| **[`DEPLOYMENT.md`](./DEPLOYMENT.md)** | DevOps / VPS Owners | Complete **Debian 13 (2 vCPU / 8 GB RAM)** deployment guide for **Dokploy** and **Manual bare-metal (`systemd` + Caddy/Nginx)**, resource tuning, Firebase Authorized Domains, and rollback |
| **[`AGENTS.md`](./AGENTS.md)** | AI CLI Agents (**Antigravity CLI**, **Hermes**) | Machine-actionable operational runbook: build/lint gates, safety guardrails, Dokploy/SSH release playbooks, and PR handoff templates |
| **[`CONTRIBUTING.md`](./CONTRIBUTING.md)** | Developers & AI Agents | Trunk-based Git workflow, Conventional Commits, Pull Request review checklist, CI gates, **Squash & Merge** rules, and atomic 1-commit rollback |
| **[`DESIGN.md`](./DESIGN.md)** | Designers & UI Engineers | **Inkpress Editorial Print & Dither** design system specification, tokens, typography, and motion rules |
| **[`security_spec.md`](./security_spec.md)** | Security & Compliance | Secret handling, server-side proxy boundaries, input limits, and Firestore security rules posture |
