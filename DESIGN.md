# Inkpress UI — Editorial Print & Dither Studio

> **Version**: 1.0.0  
> **Classification**: Commercial Design System, Tactile Interaction Language & AI Agent Specification  
> **Aesthetic Lineage**: High-Contrast Archival Editorial Print · Ordered Bayer 4×4 Dither · Refractive Liquid Glass · Tactile Micro-Physics  
> **Stack Compatibility**: Framework-agnostic CSS Custom Properties + Tailwind CSS v4 + React 19 / Motion (`motion/react`) Reference Recipes

---

## Table of Contents

1. [Identity, Philosophy & Conflict Resolution](#1-identity-philosophy--conflict-resolution)
2. [Taste Constitution & Anti-Slop Laws](#2-taste-constitution--anti-slop-laws)
3. [Color Architecture & Dual-Theme System](#3-color-architecture--dual-theme-system)
4. [Typography, Optical Compensation & Custom Font Hydration](#4-typography-optical-compensation--custom-font-hydration)
5. [Elevation, Micro-Shadows, Radii & Density Scaling](#5-elevation-micro-shadows-radii--density-scaling)
6. [Procedural Effects Engine (Living Bayer 4×4 Dither & Stipple Art)](#6-procedural-effects-engine-living-bayer-4x4-dither--stipple-art)
7. [Liquid Glass Materiality & Dither-Ink Navigation Highlight](#7-liquid-glass-materiality--dither-ink-navigation-highlight)
8. [Motion Choreography & Gesture Physics](#8-motion-choreography--gesture-physics)
9. [Zero-Shake Spatial Shell & Synchronized Data Canvas](#9-zero-shake-spatial-shell--synchronized-data-canvas)
10. [Canonical Component Primitive Catalog](#10-canonical-component-primitive-catalog)
11. [Runtime Customization Studio Pattern](#11-runtime-customization-studio-pattern)
12. [AI Agent Execution Protocol & Pre-Flight Audit](#12-ai-agent-execution-protocol--pre-flight-audit)

---

## 1. Identity, Philosophy & Conflict Resolution

**Inkpress UI** is a production-grade interface design language built around a single deliberate tension: **the tactile permanence of archival risograph/letterpress print fused with the optical clarity of modern refractive glass and spring-driven micro-physics.**

Modern web applications often drift into two sterile extremes: cold, flat, gray-on-white SaaS templates, or noisy "AI slop" soaked in purple gradients, glowing neon cards, and decorative pill clutter. **Inkpress UI** rejects both. Every surface feels pressed onto warm paper stock (or deep matte obsidian in dark mode), anchored by hairline registration ink, punctuated by a restrained **10% Vermilion Press** focal budget, and brought to life through deterministic pixel-scaled Bayer dither contours and tactile springs.

### Core Materiality Pillars

| Pillar | Physical Reference | Digital Translation |
| :--- | :--- | :--- |
| **Archival Paper & Carbon Ink** | Heavyweight cotton rag paper (`#f6f3ec`) & dense carbon press ink (`#141312`) | Low-chroma warm neutral ramp (`--ink-1`..`--ink-12`) with crisp 1px registration rings |
| **Living Bayer Dither** | Risograph / halftone print plates with ordered dot matrices | Real-time low-res Bayer 4×4 `<canvas>` (`image-rendering: pixelated`) synced to `--accent-rgb` |
| **Refractive Liquid Glass** | Polished optical glass loupe over printed drafting sheets | `backdrop-filter: blur(16px–28px) saturate(165%–175%)` + double inset specular rims |
| **Die-Cut Tactility** | Sunken letterpress wells, raised switch caps, crisp registration lines | Sunken `--ink-3` input wells, raised `--bg-surface` segmented pills, `scale(0.97)` press response |
| **Zero-Shake Stability** | Locked architectural drafting board | `h-[100dvh] overflow-hidden` root shell with static chrome + `scrollbar-gutter: stable` scroller |

### Order of Resolution (Strict Priority Hierarchy)

Whenever two requirements conflict during design or implementation, resolve them in this exact order. A lower-priority rule **never** justifies violating a higher one:

1. **Function**: Every visible control must execute a real handler. Zero dead buttons, placeholder stubs, or unwired affordances.
2. **Legibility & Accessibility**: WCAG AA contrast ($\ge 4.5:1$ normal text, $\ge 3:1$ large text/UI icons), visible `:focus-visible` rings, touch targets $\ge 40\text{px}$ ($\ge 44\text{px}$ mobile), coarse-pointer `16px` input floor, and full `prefers-reduced-motion` compliance.
3. **Layout Integrity**: Zero scroll shaking, zero unexpected text wrapping on single-line controls, zero clipped viewports, and zero blank clipping gaps in split panes.
4. **Spatial & Typographic Math**: Outer container padding $\ge$ inner child gap (minimum `16px` outer sheet padding), horizontal button padding $\approx 2\times$ vertical padding, and nested corner radius math ($r_{\text{inner}} = r_{\text{outer}} - \text{padding}$).
5. **Aesthetic Direction**: Inkpress UI palette discipline, typography pairing, procedural dither, Liquid Glass materiality, and motion physics.

---

## 2. Taste Constitution & Anti-Slop Laws

Inkpress UI is defined as much by what it **forbids** as by what it builds.

### A. Zero-Pill & Metadata Discipline
- **Static Metadata Is Never Boxed**: Categories, tags, dates, counts, durations, WBS codes, and read-only statuses render as clean, unboxed inline typography separated by quiet typographic delimiters (`·` or `/`).
- **Interactive Controls May Be Structured**: Segmented view switchers, filter tabs, and `<select>` dropdowns are interactive controls—not metadata pills—and use sunken recessed tracks (`--ink-3`) or crisp hairline borders.
- **No Badge Sandwiches**: Never stack multiple colored pill badges above a card title. Lead directly with the title or a single clean inline metadata line.
- **No Header Badges**: Never attach version chips, "BETA" pills, or secondary descriptor tags next to the brand wordmark.

### B. Eradication of Pseudo-Technical Clutter
- **No Code-Comment Headers**: Never prefix section titles with `//`, `/* */`, `>_`, or `UPPER_SNAKE_CASE` identifiers. Natural editorial numbering (`01. Schedule Architecture`) is permitted when listing curated chapters.
- **No Fabricated Telemetry**: Never invent fake compiler tags, latency monitors, system status tickers, or arbitrary innovation scorecards unless building a real telemetry monitor backed by live metrics.
- **No Decorative Pulsing Dots**: Reserve colored status dots strictly for live streaming connections. Never place green or pulsing dots next to headings, brand marks, or table rows as eye candy.
- **No Thick Left Accent Stripes**: Never apply `border-l-4` or colored vertical bars to cards, callouts, or banners. Establish hierarchy via whitespace, hairline all-around borders, or subtle surface contrast (`--bg-surface` vs `--bg-surface-subtle`).
- **No Ghost Watermarks**: Never place oversized low-opacity background words behind content.

### C. Single-Elevation Depth & Spatial Rhythm
- **One Elevation Level Per Screen**: Never nest bordered, shadowed cards inside other bordered, shadowed cards. Separate internal sections with `1px solid var(--border-subtle)` hairlines and generous vertical breathing room.
- **One Dominant Focal Anchor**: Every viewport frame has one clear primary action (solid Carbon Ink CTA in light mode, inverted Bone Paper CTA in dark mode) and at most one focal vermilion accent anchor.
- **Studio Craft Copywriting**: Write short, warm, direct human prose (`"Add to sheet"`, `"Draft new project"`, `"Export XML"`). Never use roleplay jargon (`"Initiate Sequence"`, `"Invoke Engine"`) or robotic filler.

---

## 3. Color Architecture & Dual-Theme System

Inkpress UI enforces a strict **60–30–10** chromatic discipline:
- **60% Neutral Canvas**: Warm archival paper (`#f6f3ec`) or deep matte obsidian (`#111010`).
- **30% Structural Surfaces & Ink**: Raised sheets, sunken wells, hairline borders, and ink typography ramps.
- **10% Intentional Accent Budget**: Concentrated exclusively at primary focal indicators, active nav highlights, critical-path states, and dither ridge accents.

### Mandatory Tailwind CSS v4 Dual-Theme Rule

When using Tailwind CSS v4 (`@import "tailwindcss";`) with class-based theme switching (`<html class="dark">`), **always** declare `@custom-variant dark` immediately on line 2 of your global stylesheet. Never use `!important` inversion hacks.

```css
@import "tailwindcss";
@custom-variant dark (&:where(.dark, .dark *));
```

### Complete CSS Custom Property Matrix

```css
/* ============================================================================
 * Inkpress UI — Archival Paper & Carbon Ink (Light)
 * ============================================================================ */
:root {
  color-scheme: light;

  /* Archival Warm Paper & Carbon Ink Ramp (Ink 1–12) */
  --ink-1: #fdfbf7;          /* Raised studio sheet / surface */
  --ink-1-soft: #f9f6f0;     /* Sidebar rail & subtle elevated hover */
  --ink-2: #f6f3ec;          /* Primary canvas background */
  --ink-3: #efebe2;          /* Sunken input well / recessed track */
  --ink-4: #e6e1d6;          /* Hovered sunken well / active hover */
  --ink-5: #dad3c6;          /* Muted structural divider */
  --ink-6: #c9c1b2;          /* Grabber handle / strong neutral stroke */
  --ink-9: #7c766d;          /* Muted icon / placeholder ink */
  --ink-10: #635e56;         /* Tertiary metadata ink */
  --ink-11: #4b4741;         /* Secondary body ink */
  --ink-12: #141312;         /* Primary carbon ink */

  /* Primary Solid Carbon Ink CTA */
  --primary-bg: #141312;
  --primary-hover: #292624;
  --primary-fg: #fdfbf7;

  /* Vermilion Press Accent Ramp (Default 10% Focal Budget) */
  --accent-rgb: 217, 65, 30;
  --accent-3: rgba(217, 65, 30, 0.09);
  --accent-6: rgba(217, 65, 30, 0.34);
  --accent-9: #d9411e;
  --accent-10: #bf3616;
  --accent-11: #9e2a0f;

  /* Semantic Data Ramps (Always paired with explicit labels/icons) */
  --green-3: #edf7f0;  --green-6: #a7d7b8;  --green-9: #15803d;  --green-11: #166534;
  --amber-3: #fdf6e7;  --amber-6: #ebd094;  --amber-9: #b45309;  --amber-11: #92400e;
  --red-3:   #fdf0ed;  --red-6:   #f3b5a7;  --red-9:   #c22e1a;  --red-11:   #9a2212;
  --blue-3:  #eef4fa;  --blue-6:  #b8cfe8;  --blue-9:  #1d4ed8;  --blue-11:  #1e40af;

  /* Semantic Workspace Bridge Tokens */
  --bg-canvas: var(--ink-2);
  --bg-sidebar: var(--ink-1-soft);
  --bg-surface: var(--ink-1);
  --bg-surface-subtle: var(--ink-3);
  --bg-surface-hover: var(--ink-4);
  --border-subtle: rgba(20, 19, 18, 0.10);
  --border-strong: rgba(20, 19, 18, 0.22);
  --text-primary: var(--ink-12);
  --text-secondary: var(--ink-11);
  --text-tertiary: var(--ink-10);
  --accent-primary: var(--accent-9);
  --accent-hover: var(--accent-10);
  --accent-tint: var(--accent-3);
  --focus-ring: rgba(217, 65, 30, 0.24);

  /* Skeleton & Scrollbar */
  --skeleton-a: #ebe6dc;
  --skeleton-b: #e0dace;
  --scrollbar-thumb: rgba(20, 19, 18, 0.22);
  --scrollbar-thumb-hover: rgba(20, 19, 18, 0.38);
}

/* ============================================================================
 * Inkpress UI — Obsidian Print Studio (Dark)
 * ============================================================================ */
.dark {
  color-scheme: dark;

  --ink-1: #181716;
  --ink-1-soft: #141312;
  --ink-2: #111010;
  --ink-3: #201e1c;
  --ink-4: #292624;
  --ink-5: #332f2c;
  --ink-6: #403b37;
  --ink-9: #8a847c;
  --ink-10: #9f988f;
  --ink-11: #bdb7ae;
  --ink-12: #f4f1ea;

  /* Inverted High-Contrast Paper Primary CTA */
  --primary-bg: #f4f1ea;
  --primary-hover: #ffffff;
  --primary-fg: #141312;

  /* Luminous Vermilion Dark Accent */
  --accent-rgb: 242, 92, 59;
  --accent-3: rgba(242, 92, 59, 0.14);
  --accent-6: rgba(242, 92, 59, 0.38);
  --accent-9: #f25c3b;
  --accent-10: #ff7152;
  --accent-11: #ff947c;

  --green-3: rgba(34, 197, 94, 0.14);  --green-6: rgba(74, 222, 128, 0.28);  --green-9: #22c55e; --green-11: #4ade80;
  --amber-3: rgba(245, 158, 11, 0.15); --amber-6: rgba(251, 191, 36, 0.30);  --amber-9: #f59e0b; --amber-11: #fbbf24;
  --red-3:   rgba(242, 92, 59, 0.16);  --red-6:   rgba(248, 113, 113, 0.34); --red-9:   #f25c3b; --red-11:   #fca5a5;
  --blue-3:  rgba(59, 130, 246, 0.16); --blue-6:  rgba(96, 165, 250, 0.32);  --blue-9:  #3b82f6; --blue-11:  #93c5fd;

  --bg-canvas: var(--ink-2);
  --bg-sidebar: var(--ink-1-soft);
  --bg-surface: var(--ink-1);
  --bg-surface-subtle: var(--ink-3);
  --bg-surface-hover: var(--ink-4);
  --border-subtle: rgba(244, 241, 234, 0.10);
  --border-strong: rgba(244, 241, 234, 0.20);
  --text-primary: var(--ink-12);
  --text-secondary: var(--ink-11);
  --text-tertiary: var(--ink-10);
  --accent-primary: var(--accent-9);
  --accent-hover: var(--accent-10);
  --accent-tint: var(--accent-3);
  --focus-ring: rgba(242, 92, 59, 0.32);

  --skeleton-a: #201e1c;
  --skeleton-b: #2b2825;
  --scrollbar-thumb: rgba(244, 241, 234, 0.20);
  --scrollbar-thumb-hover: rgba(244, 241, 234, 0.36);
}
```

### Curated Studio Accent Presets & Dynamic Hex Derivation

When supporting customizable brand accents, derive `--accent-10` (hover), `--accent-11` (deep contrast text), `--accent-3` (tint), `--accent-6` (border), `--focus-ring`, and `--accent-rgb` dynamically from a single base hex:

| Preset ID | Studio Name | Light Hex | Dark Hex | Character |
| :--- | :--- | :---: | :---: | :--- |
| `vermilion` | **Vermilion Press** *(Default)* | `#d9411e` | `#f25c3b` | Editorial risograph warmth & urgency |
| `cobalt` | **Cobalt Draft** | `#2563eb` | `#60a5fa` | Architectural blueprint clarity |
| `forest` | **Forest Ink** | `#15803d` | `#4ade80` | Botanical archival print |
| `ochre` | **Ochre Proof** | `#b45309` | `#f59e0b` | Vintage brass & warm manuscript |
| `violet` | **Risograph Violet** | `#6d28d9` | `#a78bfa` | Independent zine / studio edition |
| `carbon` | **Monochrome Ink** | `#141312` | `#e7e2d8` | Pure gallery brutalism (zero chroma) |

**Dynamic Accent Derivation Rules**:
- **Hover (`--accent-10`)**: Light mode = brightness factor `0.88`; Dark mode = brightness factor `1.15`.
- **Deep Ink (`--accent-11`)**: Light mode = brightness factor `0.74`; Dark mode = brightness factor `1.28`.
- **Tint (`--accent-3`)**: `rgba(r, g, b, 0.09)` (Light) / `rgba(r, g, b, 0.16)` (Dark).
- **Border (`--accent-6`)**: `rgba(r, g, b, 0.34)` (Light) / `rgba(r, g, b, 0.42)` (Dark).
- **Focus Ring (`--focus-ring`)**: `rgba(r, g, b, 0.24)` (Light) / `rgba(r, g, b, 0.34)` (Dark).
- **RGB Tuple (`--accent-rgb`)**: `"r, g, b"` — consumed directly by `.nav-liquid-dither-grain` and `DitherSurface` canvas quantization so procedural effects re-tint instantaneously without re-mounting.

### No Hue-Only Signaling Law
Every semantic state (`completed`, `in_progress`, `in_review`, `blocked`, `at_risk`, `on_hold`, `not_started`) **must** combine semantic color with a distinct geometric vector glyph (`StateIcon`) and explicit text label.

---

## 4. Typography, Optical Compensation & Custom Font Hydration

### The 2+1 Font Rule
Every Inkpress UI product uses **at most 2 primary font families** (`--font-display` + `--font-ui`) plus **1 monospace face** (`--font-mono`) strictly for numeric data, codes, timestamps, and tabular alignments. Generic defaults (`Inter`, `Geist`, `Roboto`) are prohibited.

### Curated Typographic Pairings

| Pair ID | Display Stack (`--font-display`) | Body Stack (`--font-ui`) | Mood |
| :--- | :--- | :--- | :--- |
| `timeless-bobby` *(Default)* | `"Bobby Jones Soft", "Fredoka", "Plus Jakarta Sans", sans-serif` | `"Timeless Sans", "DM Sans", "Plus Jakarta Sans", -apple-system, sans-serif` | Warm human studio craft + tactile rounded display |
| `timeless-evil` | `"CC Evil Doings", "Bangers", "Fredoka", cursive, sans-serif` | `"Timeless Sans", "DM Sans", "Plus Jakarta Sans", -apple-system, sans-serif` | Expressive hand-inked poster display + clean UI |
| `editorial-print` | `"Fraunces", Georgia, "Times New Roman", serif` | `"Plus Jakarta Sans", -apple-system, sans-serif` | Classic literary monograph & archival press |
| `studio-grotesk` | `"Space Grotesk", "DM Sans", sans-serif` | `"DM Sans", "Plus Jakarta Sans", sans-serif` | Precision technical drafting & engineering logs |
| **Monospace (`--font-mono`)** | — | `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace` | Tabular metrics, WBS codes, dates, timers |

### Tailwind v4 `@theme` Bridge & Optical Rules

```css
@theme {
  --font-serif: var(--font-display);
  --font-sans: var(--font-ui);
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;

  --color-canvas: var(--bg-canvas);
  --color-surface: var(--bg-surface);
  --color-surface-subtle: var(--bg-surface-subtle);
  --color-ink: var(--text-primary);
  --color-ink-muted: var(--text-secondary);
  --color-ink-faint: var(--text-tertiary);
  --color-hairline: var(--border-subtle);
  --color-accent: var(--accent-primary);
  --color-accent-hover: var(--accent-hover);
  --color-accent-tint: var(--accent-tint);
}

:root {
  --text-body: 13px;
  --text-field: 13px;
}

/* Prevent iOS Safari viewport zoom on coarse touch inputs */
@media (pointer: coarse) {
  :root {
    --text-field: 16px;
  }
}

/* Dark mode optical weight compensation to prevent spindly light-on-dark glyphs */
html.dark {
  letter-spacing: 0.008em;
}

.font-editorial {
  font-family: var(--font-display);
  font-optical-sizing: auto;
  text-wrap: balance; /* Eliminates single-word headline orphans */
}

.tabular-nums {
  font-variant-numeric: tabular-nums;
}
```

### Typography Hierarchy & Discipline
- **Display / Page Title**: `.font-editorial`, `text-2xl` to `clamp(1.75rem, 3vw, 2.5rem)`, `font-medium` (500), tight tracking (`-0.02em`), always `text-wrap: balance`.
- **Section Heading**: `13px–14px`, `font-semibold` (600), sentence or natural title case (never all-caps shouting).
- **Body / Workspace Prose**: `var(--text-body)` (`13px` default, range `12px–15px`), `line-height: 1.5`.
- **Metadata & Sublabels**: `11px–12px`, `var(--text-secondary)` or `var(--text-tertiary)`.
- **Numeric Telemetry**: Every percentage, day count, date, timer, and WBS code **must** carry `font-mono tabular-nums` so vertical columns never jitter during live updates.

### Self-Hosted Repository Fonts & Local Commercial Font Hydration
All 7 core open-licensed typefaces (`Bangers`, `DM Sans`, `Fraunces`, `Fredoka`, `JetBrains Mono`, `Plus Jakarta Sans`, and `Space Grotesk` — both `latin` and `latin-ext` subsets) are **physically bundled in `public/fonts/*.woff2`** and declared directly via `@font-face` in `src/index.css`. Production deployments (`dist/fonts/`) and the Workbox PWA service worker serve every font locally with **zero runtime requests to external Google Fonts CDNs**.

In addition, because commercial studio typefaces (such as `Timeless Sans`, `Bobby Jones Soft`, or `CC Evil Doings`) cannot be redistributed publicly, Inkpress UI retains a **zero-backend local font hydration pattern**:
1. Accept `.woff2`, `.woff`, `.ttf`, or `.otf` files into two explicit slots: `display` and `body`.
2. Read the file as an `ArrayBuffer` and load via `new FontFace(familyName, buffer).load()`, registering it with `document.fonts.add(loaded)`.
3. Persist the raw binary `ArrayBuffer` locally in IndexedDB (`fonts` object store keyed by `slot`), keeping metadata in `localStorage`.
4. Prepend `"${customFamilyName}"` ahead of the active fallback stack in `--font-display` / `--font-ui` on boot.

### Centralized Theme Control Rule
Light, Dark, and System theme selection is centralized inside **Settings → Appearance** (and retained on the entry **Welcome Portal**). Primary workspace navigation chrome (desktop sidebar and mobile top bar) stays uncluttered without redundant theme toggles.

---

## 5. Elevation, Micro-Shadows, Radii & Density Scaling

### Crisp Print Micro-Shadows (Zero Blurry Glows)
Inkpress UI replaces muddy drop shadows with multi-stop **1px registration rings** paired with crisp downward depth:

```css
/* Light Mode Print Micro-Shadows */
:root {
  --shadow-button:
    0 1px 1px 0 rgb(20 19 18 / 0.08),
    0 0 0 1px rgb(20 19 18 / 0.11);
  --shadow-button-hover:
    0 2px 4px 0 rgb(20 19 18 / 0.12),
    0 0 0 1px rgb(20 19 18 / 0.18);
  --shadow-primary:
    0 0 0 1px rgb(20 19 18 / 0.92),
    0 2px 4px 0 rgb(20 19 18 / 0.18);
  --shadow-card:
    0 0 0 1px rgb(20 19 18 / 0.09),
    0 1px 2px 0 rgb(20 19 18 / 0.06),
    0 4px 10px -4px rgb(20 19 18 / 0.06);
  --shadow-menu:
    0 0 0 1px rgb(20 19 18 / 0.10),
    0 10px 28px -6px rgb(20 19 18 / 0.16),
    0 2px 6px -1px rgb(20 19 18 / 0.08);
  --shadow-modal:
    0 0 0 1px rgb(20 19 18 / 0.11),
    0 20px 48px -10px rgb(20 19 18 / 0.24),
    0 4px 14px -2px rgb(20 19 18 / 0.10);
  --shadow-segmented-pill:
    0 1px 2px 0 rgb(20 19 18 / 0.10),
    0 0 0 0.5px rgb(20 19 18 / 0.09);
}

/* Dark Mode Obsidian Micro-Shadows */
.dark {
  --shadow-button:
    0 1px 2px 0 rgb(0 0 0 / 0.40),
    0 0 0 1px rgb(244 241 234 / 0.09);
  --shadow-button-hover:
    0 2px 5px 0 rgb(0 0 0 / 0.50),
    0 0 0 1px rgb(244 241 234 / 0.16);
  --shadow-primary:
    0 1px 2px 0 rgb(0 0 0 / 0.45),
    0 0 0 1px rgb(244 241 234 / 0.22);
  --shadow-card:
    0 0 0 1px rgb(244 241 234 / 0.08),
    0 1px 2px 0 rgb(0 0 0 / 0.35),
    0 6px 14px -4px rgb(0 0 0 / 0.30);
  --shadow-menu:
    0 0 0 1px rgb(244 241 234 / 0.12),
    0 14px 32px -6px rgb(0 0 0 / 0.65);
  --shadow-modal:
    0 0 0 1px rgb(244 241 234 / 0.12),
    0 24px 56px -10px rgb(0 0 0 / 0.72);
  --shadow-segmented-pill:
    0 1px 2px 0 rgb(0 0 0 / 0.45),
    0 0 0 0.5px rgb(244 241 234 / 0.12);
}
```

### Radii Ladder & Presets

All nested corners follow $r_{\text{inner}} = r_{\text{outer}} - \text{padding}$ (e.g., `7px` segmented track with `3px` padding houses a `5px` active pill).

| Token | `sharp` | `tactile` *(Default)* | `soft` | Role |
| :--- | :---: | :---: | :---: | :--- |
| `--radius-sm` | `2px` | `4px` | `6px` | Skeleton bars, micro tags, inline indicators |
| `--radius-control` | `4px` | `6px` | `10px` | Buttons, inputs, selects, icon triggers |
| `--radius-container` | `5px` | `8px` | `14px` | Tactile cards, menus, popovers, nav capsules |
| `--radius-feature` | `8px` | `14px` | `18px` | Modals, hero studio banners |
| `--radius-genie` | `18px` | `18px` | `18px` | Mobile Genie Sheet floating card |

### UI Density Scaling
Controlled via `html[data-density]` and `--ui-density-scale`:
- **`compact`**: `html { font-size: 15px }`, `--ui-density-scale: 0.94` — high-throughput tables and Gantt timelines.
- **`balanced`** *(Default)*: `html { font-size: 16px }`, `--ui-density-scale: 1.00` — primary studio rhythm.
- **`spacious`**: `html { font-size: 17px }`, `--ui-density-scale: 1.05` — executive reviews and reading focus.

---

## 6. Procedural Effects Engine (Living Bayer 4×4 Dither & Stipple Art)

### A. Living Bayer 4×4 Ordered Dither Surface (`DitherSurface`)

Instead of static noise PNGs or heavy WebGL shaders, Inkpress UI generates crisp, resolution-independent ordered halftone ridges on a low-resolution 2D `<canvas>` scaled cleanly with `image-rendering: pixelated`.

#### Authentic 4×4 Bayer Threshold Matrix
```ts
const BAYER_4X4 = [
   0,  8,  2, 10,
  12,  4, 14,  6,
   3, 11,  1,  9,
  15,  7, 13,  5,
];
```

#### Field Generation & Quantization Algorithm
1. **Pixel Scaling**: Compute internal canvas buffer at `targetW = max(56, round(rect.width / pixelScale))` and `targetH = max(36, round(rect.height / pixelScale))` (default `pixelScale = 3` for hero/cover surfaces, `4` for subtle empty states).
2. **Organic Contour Field**: For normalized pixel $(n_x, n_y) \in [0, 1]^2$ at time $t = \text{timeMs} \times 0.0011 \times \text{speed}$:
   - Moving focal center: $c_x = 0.72 + 0.14\sin(0.55t + s_1)$, $c_y = s_3 + 0.15\cos(0.48t + s_2)$
   - Organic ridge wave: $\text{ridge} = 0.5\sin(4.2n_x + 0.85t + 1.15\cos(2.4n_y - 0.55t) + s_1) + 0.5$
   - Cross-diagonal drift: $\text{drift} = 0.5\cos(2.6n_x - 3.1n_y - 0.72t + s_2) + 0.5$
   - Elliptical radial field: $\text{radial} = \text{clamp}_{0..1}(1 - \sqrt{1.05(n_x - c_x)^2 + 1.35(n_y - c_y)^2})$
   - Intensity shaping: $\text{field} = \text{clamp}_{0..1}(\text{rawField} \times (0.55 + 0.52 \times \text{intensity}))$
3. **Ordered Quantization**:
   - Threshold: $\tau = \frac{\text{BAYER\_4X4}[((y \mathbin{\&} 3) \ll 2) + (x \mathbin{\&} 3)] + 0.5}{16} - 0.5$
   - Palette level: $\text{idx} = \text{round}(\text{clamp}_{0..1}(\text{field} + \tau / L_{\max}) \times L_{\max})$ where $L_{\max} = 3$ (4-stop palette).
   - Micro-anti-band interpolation: blend 5%–8% toward `palette[min(maxLevel, idx + 1)]`.
4. **Live Accent Synchronization**: Read `--accent-rgb` from `getComputedStyle(document.documentElement)` on each frame and re-render immediately via `MutationObserver` watching `html[class, style]`.
5. **Four Official Presets**:
   - `vermilion-horizon` *(Default hero)*: Warm paper → parchment → carbon → active `--accent-rgb` (dark mode: obsidian → charcoal → 42% tinted charcoal → active `--accent-rgb`).
   - `monochrome-paper` *(Empty state backdrop)*: Pure archival monochrome gradient with zero chromatic saturation.
   - `monochrome-ink` *(High-contrast editorial banner)*: Deep carbon ink dominance with optional dark-mode accent highlight.
   - `cover-print` *(Project cover / hover preview)*: Diagonal editorial print wash combining carbon and active studio accent.
6. **Mandatory Performance & Accessibility Safeguards**:
   - Frame throttle at `>= 40ms` (~25 fps) for authentic print-plate cadence and minimal CPU overhead.
   - Pause automatically via `IntersectionObserver` (`threshold: 0.01`) when scrolled offscreen and when `document.hidden === true`.
   - Render a single crisp static frame (`drawFrame(0)`) when `prefers-reduced-motion: reduce` is active or `animated={false}`.
   - Always pair hero text over `DitherSurface` with an asymmetric directional paper/obsidian veil so copy achieves $\ge 4.5:1$ contrast while leaving the opposite corner vivid and unobstructed.

### B. CSS Halftone Surface Utilities

```css
.halftone-subtle {
  background-image: radial-gradient(rgba(20, 19, 18, 0.08) 1px, transparent 1px);
  background-size: 8px 8px;
}
.dark .halftone-subtle {
  background-image: radial-gradient(rgba(244, 241, 234, 0.07) 1px, transparent 1px);
}

.halftone-accent {
  background-image: radial-gradient(rgba(var(--accent-rgb), 0.16) 1px, transparent 1px);
  background-size: 6px 6px;
}

.halftone-fade {
  background-image: radial-gradient(rgba(20, 19, 18, 0.09) 1px, transparent 1px);
  background-size: 6px 6px;
  mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.85), transparent);
  -webkit-mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.85), transparent);
}
```

### C. Organic Stipple Ink Screen-Print Blending

For black-on-white calligraphic or stipple ink illustrations placed onto archival paper or obsidian dark sheets:

```css
.stipple-ink-art {
  mix-blend-mode: multiply;
  filter: contrast(1.08);
  opacity: 0.88;
}
.dark .stipple-ink-art {
  mix-blend-mode: screen;
  filter: invert(1) contrast(1.06);
  opacity: 0.82;
}
```

### D. Stipple-Bleed Liquid Ink Engine (`CoverIdentityStudio`)

Project covers replace static templates with an interactive **Cover Identity Studio** offering direct image upload (drag-and-drop or file picker) alongside a real-time **Stipple-Bleed Liquid Ink Draw** canvas (`800 × 420` native 1:1 buffer) whose background automatically adapts to Light (`#F7F5F0`) and Dark (`#161514`) themes:

1. **Continuous Scalar Ink Potential Field `F(x, y)`**:
   - Each continuous stroke ribbon combines overlapping points via local `max` (`passPeak`), ensuring a single stroke peaks cleanly at `F = 1.0` (solid saturated core with fine capillary stipple rim).
   - Whenever **2+ strokes touch/cross** (or a single stroke loops back across itself beyond `SELF_CROSS_GAP`), their potentials **sum** (`F > 1.07`).
2. **Organic Bleed & Non-Solid Stipple Erosion**:
   - `0.13 < F < 0.62`: Outer capillary stipple halo & liquid webbing between nearby strokes.
   - `0.62 <= F <= 1.07`: Crisp solid single-stroke body and widened outer bleed meniscus.
   - `F > 1.07`: Overlap interior dissolves organically into **non-solid airy stipple dots** (`coverage: 0.96 -> 0.14`) using deterministic Interleaved Gradient Noise + integer spatial hash, revealing the paper canvas underneath with zero frame-to-frame flicker.
3. **Precision Reticle Cursor (`⊙`)**: Hovering the canvas with a mouse/stylus replaces the OS pointer (`cursor-none`) with a scaled ring-and-dot reticle tinted to the active ink color.

---

## 7. Liquid Glass Materiality & Dither-Ink Navigation Highlight

### A. Optical Liquid Glass Tokens & Surfaces

Inspired by physical optical lenses (and iOS `.glass` specular refractions), Liquid Glass layers **frosted saturation**, **a crisp 1px outer rim**, **an upper white specular catchlight**, and **a soft lower contact shadow**:

```css
:root {
  --glass-bg: rgba(253, 251, 247, 0.72);
  --glass-popover-bg: rgba(253, 251, 247, 0.86);
  --glass-border: rgba(20, 19, 18, 0.14);
  --glass-specular:
    inset 0 1px 0 0 rgba(255, 255, 255, 0.85),
    inset 0 -1px 0 0 rgba(20, 19, 18, 0.06);
  --glass-shadow:
    0 12px 32px -6px rgba(20, 19, 18, 0.22),
    0 2px 8px -1px rgba(20, 19, 18, 0.12);
}

.dark {
  --glass-bg: rgba(32, 30, 28, 0.72);
  --glass-popover-bg: rgba(24, 23, 22, 0.86);
  --glass-border: rgba(244, 241, 234, 0.16);
  --glass-specular:
    inset 0 1px 0 0 rgba(255, 255, 255, 0.20),
    inset 0 -1px 0 0 rgba(0, 0, 0, 0.35);
  --glass-shadow:
    0 16px 40px -6px rgba(0, 0, 0, 0.65),
    0 2px 10px -1px rgba(0, 0, 0, 0.40);
}

.liquid-glass {
  background: var(--glass-bg);
  backdrop-filter: blur(22px) saturate(165%);
  -webkit-backdrop-filter: blur(22px) saturate(165%);
  border: 1px solid var(--glass-border);
  box-shadow: var(--glass-specular), var(--glass-shadow);
}

.liquid-glass-popover {
  background: var(--glass-popover-bg);
  backdrop-filter: blur(28px) saturate(175%);
  -webkit-backdrop-filter: blur(28px) saturate(175%);
  border: 1px solid var(--glass-border);
  box-shadow: var(--glass-specular), var(--glass-shadow);
}
```

### B. Signature Active Navigation Highlight (`LiquidDitherNavHighlight`)

Inkpress UI's signature active state across desktop sidebars, collapsed icon rails, and mobile spring docks combines **three stacked optical planes** inside a `motion.span` with a shared `layoutId`:

1. **Base Translucent Glass Gradient (`.nav-liquid-dither`)**: `118deg` frosted sweep transitioning from translucent archival paper into `rgba(var(--accent-rgb), 0.13)` (light) or `0.20` (dark) with `blur(16px) saturate(165%)`.
2. **Internal Halftone Dither Ink Veil (`.nav-liquid-dither-grain`)**: Dual-frequency radial dot matrix (`4px × 4px` accent dots + `6px × 6px` offset carbon/bone dots) revealed through a directional linear mask (`100deg`, transparent on the leading text edge, rising to `0.92` on the trailing edge) so text legibility remains razor-sharp.
3. **Top Specular Rim (`.nav-liquid-dither-specular`)**: `180deg` vertical white catchlight fading to transparent at `48%`.

```css
.nav-liquid-dither {
  background: linear-gradient(
    118deg,
    rgba(255, 255, 255, 0.72) 0%,
    rgba(253, 251, 247, 0.52) 55%,
    rgba(var(--accent-rgb), 0.13) 100%
  );
  backdrop-filter: blur(16px) saturate(165%);
  -webkit-backdrop-filter: blur(16px) saturate(165%);
  border: 1px solid rgba(20, 19, 18, 0.11);
  box-shadow:
    inset 0 1px 0 0 rgba(255, 255, 255, 0.92),
    inset 0 -1px 0 0 rgba(20, 19, 18, 0.05),
    0 2px 10px -3px rgba(20, 19, 18, 0.11),
    0 1px 2px 0 rgba(20, 19, 18, 0.06);
}

.dark .nav-liquid-dither {
  background: linear-gradient(
    118deg,
    rgba(255, 255, 255, 0.09) 0%,
    rgba(32, 30, 28, 0.56) 56%,
    rgba(var(--accent-rgb), 0.20) 100%
  );
  border: 1px solid rgba(244, 241, 234, 0.14);
  box-shadow:
    inset 0 1px 0 0 rgba(255, 255, 255, 0.20),
    inset 0 -1px 0 0 rgba(0, 0, 0, 0.35),
    0 4px 14px -4px rgba(0, 0, 0, 0.50);
}

.nav-liquid-dither-grain {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    radial-gradient(rgba(var(--accent-rgb), 0.38) 0.75px, transparent 0.75px),
    radial-gradient(rgba(20, 19, 18, 0.16) 0.65px, transparent 0.65px);
  background-size: 4px 4px, 6px 6px;
  background-position: 0 0, 2px 2px;
  mask-image: linear-gradient(100deg, transparent 18%, rgba(0, 0, 0, 0.35) 56%, rgba(0, 0, 0, 0.92) 100%);
  -webkit-mask-image: linear-gradient(100deg, transparent 18%, rgba(0, 0, 0, 0.35) 56%, rgba(0, 0, 0, 0.92) 100%);
  opacity: 0.78;
}

.dark .nav-liquid-dither-grain {
  background-image:
    radial-gradient(rgba(var(--accent-rgb), 0.52) 0.8px, transparent 0.8px),
    radial-gradient(rgba(244, 241, 234, 0.16) 0.65px, transparent 0.65px);
  opacity: 0.72;
}

.nav-liquid-dither-specular {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.36) 0%, rgba(255, 255, 255, 0) 48%);
}

.dark .nav-liquid-dither-specular {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.11) 0%, rgba(255, 255, 255, 0) 48%);
}

/* Optional Minimal Ink fallback when user prefers ultra-quiet chrome */
.nav-minimal-ink {
  background-color: var(--accent-tint);
  border: 1px solid var(--accent-6);
}
```

---

## 8. Motion Choreography & Gesture Physics

### A. Latency Budgets & Compositor Law
- **Routine Micro-Feedback**: `150ms–200ms` using `--ease-tactile: cubic-bezier(0.23, 1, 0.32, 1)`.
- **Tactile Press Scale**: Interactive buttons depress to `transform: scale(0.97)` on `:active:not(:disabled)`.
- **Compositor-Only Rule**: Animate exclusively `transform`, `opacity`, and `filter`. Never animate `width`, `height`, `top`, `left`, or `margin` during hover or scroll.
- **Zero-Latency Content Availability**: Never hide critical primary content behind scroll-triggered reveal gates.

### B. Canonical Spring Physics Registry (`motion/react`)

| Interaction | Type | `stiffness` | `damping` | `mass` | Feel |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Nav Liquid-Dither Slide** (`layoutId`) | Spring | `460` | `34` | `0.72` | Crisp optical glide between tabs/rails |
| **Recessed Segmented Pill** (`layoutId`) | Spring | `520` | `38` | `0.80` | Snappy physical hardware toggle detent |
| **Liquid Glass FAB Trigger → Popover** | Spring | `420–440` | `32` | `0.75–0.80` | Matched-transition iOS 26 glass morph |
| **Kinetic Numeric Odometer** (`useSpring`) | Spring | `180` | `26` | `0.70` | Smooth editorial roll without overshoot jitter |
| **Hover Preview & Modal Entry** | Tween | — | — | — | `150ms–160ms`, `ease: [0.23, 1, 0.32, 1]`, `scale(0.97→1)` |
| **Stipple Empty Artwork Reveal** | Tween | — | — | — | `350ms`, `ease: [0.23, 1, 0.32, 1]`, `y: 6→0`, `scale(0.96→1)` |

### C. CSS Compositor Keyframe Entrances

```css
@keyframes genie-sheet-in {
  from { transform: translateY(28px) scale(0.96); opacity: 0; }
  to   { transform: translateY(0) scale(1);       opacity: 1; }
}
@keyframes plane-peek-in {
  from { transform: translateX(24px); opacity: 0; }
  to   { transform: translateX(0);    opacity: 1; }
}
@keyframes plane-modal-in {
  from { transform: scale(0.97) translateY(6px); opacity: 0; }
  to   { transform: scale(1) translateY(0);      opacity: 1; }
}
@keyframes orbit-signal {
  from { stroke-dashoffset: 36; }
  to   { stroke-dashoffset: 0; }
}
```
- `.animate-genie-in`: `220ms var(--ease-tactile) both`
- `.animate-plane-peek`: `160ms var(--ease-tactile) both`
- `.animate-plane-modal`: `150ms var(--ease-tactile) both`
- `.animate-orbit-signal`: `stroke-dasharray: 4 8; animation: orbit-signal 2.4s linear infinite;`

### D. Mobile Genie Sheet Touch Physics (`MobileGenieSheet`)
Mobile drawers render as floating centered cards (`max-w-[480px]`, `max-h-[86dvh]`, `rounded-[18px]`) with a `22px` drag-grabber zone (`36px × 4px` centered bar in `--ink-6`):
- **Downward Drag (`delta >= 0`)**: Exact `1:1` pixel tracking (`dragY = rawDelta`).
- **Upward Over-Pull (`delta < 0`)**: Non-linear rubber-band resistance: `dragY = -Math.pow(Math.abs(rawDelta), 0.72) * 1.4`.
- **Dismiss Thresholds**: Dismiss on release if `dragY > 88px` OR (`dragY > 24px` AND instantaneous `velocityY > 0.45 px/ms`).
- **Live Transform Interpolation**:
  - `progress = min(1, max(0, dragY) / 260)`
  - `dynamicScale = 1 - progress * 0.04` (subtle `1.00 → 0.96` shrink while pulling down)
  - `backdropOpacity = max(0.12, 0.45 * (1 - progress * 0.75))`
- **Snap-Back Curve**: When released below threshold, transition `transform` with `360ms cubic-bezier(0.22, 1, 0.36, 1)`.

### E. Mandatory Reduced Motion Contract

```css
@media (prefers-reduced-motion: reduce) {
  .ascii-skeleton-bar,
  .animate-genie-in,
  .animate-plane-sheet,
  .animate-plane-peek,
  .animate-plane-modal,
  .animate-orbit-signal,
  .marquee-track {
    animation: none !important;
  }
  * {
    scroll-behavior: auto !important;
  }
}
```

---

## 9. Zero-Shake Spatial Shell & Synchronized Data Canvas

### A. Zero-Shake `100dvh` Application Shell

Sticky headers (`position: sticky`) inside document-level scrollers cause micro-jitter during rubber-band overscroll and scrollbar appearance/disappearance. Inkpress UI eliminates scroll shaking permanently using an **overflow-locked viewport shell**:

```
┌────────────────────────────────────────────────────────────────────────────┐
│  ROOT SHELL: h-[100dvh] w-full overflow-hidden flex                        │
├──────────────────┬─────────────────────────────────────────────────────────┤
│  DESKTOP RAIL    │  MAIN COLUMN: flex-1 min-w-0 flex flex-col overflow-hidden
│  (Static, non-   ├─────────────────────────────────────────────────────────┤
│   sticky)        │  STATIC HEADER BAR (h-[52px], shrink-0, 3-Zone Contract)│
│                  │  [Breadcrumb / Context] ─── [Search] ─── [Primary CTA]  │
│  w-[232px]       ├─────────────────────────────────────────────────────────┤
│  or collapsed    │                                                         │
│  w-[58px]        │  DEDICATED VIEWPORT SCROLLER (<main>)                   │
│                  │  flex-1 min-h-0 overflow-y-auto .viewport-scroller      │
│  Internal tree   │  • scrollbar-gutter: stable                             │
│  scrolls inside  │  • overscroll-behavior: contain                         │
│  flex-1 min-h-0  │  • Full-height work canvases use flex-1 min-h-0         │
│                  │                                                         │
│                  ├─────────────────────────────────────────────────────────┤
│                  │  MOBILE SPRING DOCK (lg:hidden, ≤15% mobile height cap) │
└──────────────────┴─────────────────────────────────────────────────────────┘
```

```css
.viewport-scroller {
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}
```

- **Brand Zone**: Crisp inline SVG wordmark (`fill="currentColor"`, accent-tinted geometric period separator) at `16px` height when expanded; collapses to a `13px` monogram mark (`w-9 h-9` button) in the `58px` collapsed rail.
- **Mobile Sticky Cap**: Total combined height of top mobile bar + floating bottom Spring Dock + active status strip must stay $\le 15\%$ of mobile viewport height and respect `pb-[max(0.375rem,env(safe-area-inset-bottom))]`.

### B. Synchronized 2-Pane Timeline / Gantt Canvas Pattern

Never nest an `overflow-x-auto` right timeline inside an `overflow-y-auto` flex parent—doing so clamps the right pane to the viewport height, hides the horizontal scrollbar below the fold, and creates blank white clipping gaps beneath mid-height rows.

Use this **Pinned-Header + Lockstep 2-Pane Body** architecture instead:
1. **Pinned Header Row (`shrink-0 flex`)**:
   - Left fixed-width WBS/Activity header (`shrink-0`).
   - Right date header (`flex-1 overflow-x-hidden`, `headerScrollRef`) synchronized horizontally to the body canvas via `scrollLeft`.
2. **Synchronized Body Row (`flex-1 min-h-0 flex overflow-hidden`)**:
   - Left row list (`overflow-y-auto`, `leftListRef`): vertically synced 1:1 with the timeline body (`timelineEl.scrollTop = leftEl.scrollTop`).
   - Right 2D timeline canvas (`flex-1 overflow-auto`, `timelineScrollRef`): single native 2D scroller keeping the horizontal scrollbar pinned permanently at the bottom of the viewport. Inner grid container uses `height: rows.length * ROW_HEIGHT + 12; minHeight: '100%'` so both sparse and dense schedules fill 100% height cleanly.
3. **Direct Manipulation — Grab-and-Slide + Smart Wheel**:
   - **Grab-and-Slide**: Pointer down on empty timeline canvas or date header (`pointerType !== 'touch'`, primary or middle button, excluding `[data-gantt-interactive="true"]` and form controls) pans both `scrollLeft` and `scrollTop` simultaneously (`cursor-grab` → `cursor-grabbing`).
   - **Smart Mouse Wheel** (`{ passive: false }`): Native trackpad `deltaX` glides horizontally; `Shift + Wheel`, wheel over the date header, or vertical wheel when vertical scroll isn't needed or has reached its top/bottom edge translates `deltaY` smoothly into horizontal timeline scrolling.
4. **Floating Action Clearance**: Any full-height workspace footer carrying a right-aligned submit button reserves `lg:pr-20` so the floating `LiquidGlassFab` never overlaps interactive controls.

---

## 10. Canonical Component Primitive Catalog

### 1. Tactile Buttons (`TactileButton`)
Single-line (`whitespace-nowrap select-none`), 4 heights, 7 semantic variants:

| Size | Height | Horizontal Padding | Font Size | Icon-Only Box |
| :---: | :---: | :---: | :---: | :---: |
| `xs` | `28px` | `10px` (`px-2.5`) | `11px` | `28 × 28px` |
| `sm` | `30px` | `12px` (`px-3`) | `12px` | `30 × 30px` |
| `md` | `34px` | `14px` (`px-3.5`) | `12px` | `34 × 34px` |
| `lg` | `38px` | `16px` (`px-4`) | `13px` | `40 × 40px` |

- `primary`: Solid Carbon Ink (`--primary-bg` / `--primary-fg`), `--shadow-primary`, `font-semibold`.
- `secondary`: Raised archival sheet (`--bg-surface`), `--shadow-button` → `--shadow-button-hover`.
- `accent`: `--accent-tint` fill, `--accent-primary` text, `1px solid var(--accent-6)`.
- `ghost` / `icon`: Transparent at rest, `--ink-3` hover fill, `tactile-press`.
- `destructive`: Secondary surface with `--red-11` text and `--red-3` hover tint.
- `destructive-confirm`: Solid `--red-9` fill with crisp white text for final confirmation only.

### 2. Sunken Input Wells (`.tactile-well`)
Inputs, selects, and textareas feel recessed into the paper surface rather than floating above it:
- Rest: `background: var(--ink-3)`, `border: 1px solid transparent`, `border-radius: var(--radius-control)`.
- Hover: `background: var(--ink-4)`.
- Focus: `background: var(--ink-4)`, `border-color: var(--accent-6)`, `box-shadow: 0 0 0 2px var(--focus-ring)`.
- Standard height `34px` (`px-3`); compact toolbar height `30px` (`px-2.5`, matching `sm` buttons when aligned inline).

### 3. Recessed Segmented Control (`TactileSegmented`)
- Outer track: `p-[3px] rounded-[7px] bg-[var(--ink-3)] border border-[var(--border-subtle)]/70`.
- Active indicator: `motion.span` with `layoutId`, `rounded-[5px] bg-[var(--bg-surface)]`, `box-shadow: var(--shadow-segmented-pill)`, spring `{ stiffness: 520, damping: 38, mass: 0.8 }`.
- Active icon inherits `var(--accent-primary)`.

### 4. Liquid Glass Morphing FAB (`LiquidGlassFab`)
- Resting state: `w-12 h-12 rounded-full liquid-glass` anchored bottom-right (`right-4 sm:right-6`, `bottom-6` desktop / `bottom-[74px]` mobile above dock).
- Triggered by click or global keyboard shortcut `N` (ignored inside inputs/contenteditable); dismissed via `Escape` or soft scrim click (`bg-black/20 dark:bg-black/45 backdrop-blur-[2px]`).
- Morphs seamlessly via shared `layoutId="liquid-glass-quick-create"` (and nested icon `layoutId`) into a `w-[min(360px,calc(100vw-2rem))] rounded-[20px] liquid-glass-popover` quick-capture form with mode segmented tabs.

### 5. Kinetic Numeric Odometer (`KineticNumber`)
- Uses `useSpring(value, { stiffness: 180, damping: 26, mass: 0.7 })` + `useTransform(Math.round)`.
- Wraps digit transitions in `tabular-nums` with a `3px` micro-rise settle (`duration: 0.16`, `ease: [0.23, 1, 0.32, 1]`).

### 6. Overflow-Aware Hover/Focus Running Text (`MarqueeText`)
- Measures `content.scrollWidth - container.clientWidth` via `ResizeObserver`; labels with overflow $\le 3\text{px}$ remain 100% static with zero mask or animation.
- When overflowing (`is-overflowing`): applies a `14px` trailing alpha fade mask (`linear-gradient(to right, #000 0%, #000 calc(100% - 14px), transparent 100%)`) and native `title` fallback.
- On `:hover`, `:focus-within`, or parent `button:hover` / `.group:hover`: glides horizontally by `-(overflowPx + 18)px` with velocity driven by speed preset (`slow: 26px/s`, `normal: 38px/s`, `brisk: 56px/s`, clamped `2.6s–12s`), pausing gently at start (`0%–10%`) and end (`75%–88%`).

### 7. Floating Editorial Hover Preview (`HoverProjectPreview`)
- Disabled automatically on touch devices (`@media (pointer: coarse)`).
- Opens after `180ms` dwell with viewport-edge collision clamping (`cardW: 280px`, `cardH: 196px`, `14px` offset).
- Top `h-20` cover renders a deterministic seeded static `DitherSurface` (`preset="cover-print"`) behind a measured contrast scrim (`from-black/65 via-black/15 to-transparent`) so white display text stays readable across every seed.

### 8. Radial Orbit Topology Map (`OrbitMap`)
- Deterministic elliptical `520 × 340` SVG + absolute-positioned interactive node canvas with dual concentric rings (`RX_INNER: 114, RY_INNER: 82`, `RX_OUTER: 204, RY_OUTER: 132`) and editorial crosshairs.
- Curved quadratic Bézier connectors from the `104 × 104px` central core to every satellite; active and critical/delayed routes overlay an animated dashed `.animate-orbit-signal` stroke (`var(--accent-primary)` for critical/delayed).
- Hovering or focusing any satellite isolates its path (`opacity: 1` vs `0.18` for sibling connectors; `0.35` for dimmed nodes) and updates a dedicated bottom inspection readout bar.

### 9. Stipple Empty State (`StippleEmptyState`) & Geometry-Matched Skeletons (`AsciiSkeleton`)
- **Empty State**: Fills full remaining flex height (`flex-1 min-h-[380px]`), layering a subtle `monochrome-paper` static dither horizon (`opacity: 0.35 / 0.25`), architectural center crosshairs, `.stipple-ink-art` calligraphy illustration, `.font-editorial` headline, concise copy, and direct primary/secondary tactile CTAs.
- **Skeletons**: Match real table/card grid geometry within $\le 2\text{px}$ using a warm archival shimmer (`--skeleton-a` → `--skeleton-b`, `1.6s ease-in-out infinite`).

### 10. Accessible Vector State & Priority Atoms
- **`StateIcon` + `StatusText`**: `16 × 16` geometric rings (hollow = not started, quarter-pie = active/in progress, three-quarter pie = in review, crossed circle = blocked/at risk, dashed circle = on hold, filled checkmark = completed).
- **`PriorityText`**: 4-bar ascending signal meter (`14 × 12` SVG) paired with explicit text (`Low`, `Medium`, `High`, `Urgent`).
- **Tactile Range Slider (`input[type="range"].tactile-range`)**: `6px` recessed `--ink-3` track with inset shadow and `16 × 16px` raised `--bg-surface` circular thumb scaling to `1.1` on hover and `0.95` on press.

### 11. Real-Date Aurora Red Signal & Project Header Ticker
- **Purpose**: Surface work items that intersect **today's real calendar date** (active today) or have passed their finish date (**overdue**) without noisy badge clutter.
- **Row & Card Highlight (`.aurora-red-row` / `.aurora-red-card`)**: Subtle animated crimson gradient wash + breathing inset/outer border glow calibrated separately for Light and Dark modes, fully paused under `prefers-reduced-motion: reduce`.
- **Header Running Text Ticker (`.header-ticker-viewport` / `.header-ticker-track`)**: Continuous horizontal marquee inside the project header listing live active/overdue tasks with edge alpha-fade masks, pausing on hover/focus and clicking straight into the corresponding task detail drawer.

### 12. Contextual Productivity Menus & Synced Highlights (`ProductivityContextMenu`)
- Right-clicking rows, bars, cards, calendar items, or sidebar/overview projects opens a viewport-clamped `.tactile-menu` with domain-specific actions (highlight color swatches, indent/outdent, duplicate, timer start/stop, milestone toggle, dependency links, and delete).
- Highlight colors (`amber`, `rose`, `emerald`, `sky`, `violet`, `slate`) synchronize seamlessly across Work Items rows, Gantt Chart rows, and Kanban Board cards in both Light and Dark themes.

---

## 11. Runtime Customization Studio Pattern

To empower users and developers to tune aesthetics live without altering backend database schemas or fighting hardcoded utility classes, Inkpress UI recommends a **client-local Visual Studio token engine**:

### Portable Token State Schema

```ts
export interface InkpressVisualConfig {
  fontPair: 'timeless-bobby' | 'timeless-evil' | 'editorial-print' | 'studio-grotesk' | 'custom';
  customDisplayFont: { slot: 'display'; familyName: string; fileName: string; mimeType: string } | null;
  customBodyFont: { slot: 'body'; familyName: string; fileName: string; mimeType: string } | null;
  accentPresetId: 'vermilion' | 'cobalt' | 'forest' | 'ochre' | 'violet' | 'carbon';
  customAccentHex: string | null;
  uiDensity: 'compact' | 'balanced' | 'spacious';
  baseFontSize: number;               // Clamped 12..15 px (default 13)
  cornerRadius: 'sharp' | 'tactile' | 'soft';
  ditherEnabled: boolean;             // Default true
  ditherSpeed: number;                // Clamped 0.4..2.5 (default 1.3)
  ditherIntensity: number;            // Clamped 0.25..1.0 (default 0.78)
  navHighlightStyle: 'liquid-dither' | 'minimal-ink';
  marqueeEnabled: boolean;            // Default true
  marqueeSpeed: 'slow' | 'normal' | 'brisk';
}
```

### Wiring Contract
1. Persist JSON configuration in `localStorage` and uploaded custom font binaries in `IndexedDB` (never push arbitrary visual preferences into strict backend profile schemas).
2. Mutate CSS custom properties directly on `document.documentElement.style` (`--font-display`, `--font-ui`, `--accent-*`, `--accent-rgb`, `--text-body`, `--radius-*`) and set `data-density` / `data-nav-highlight` attributes.
3. Attach a `MutationObserver` on `document.documentElement` watching `['class']` so toggling `.dark` automatically recalculates dark-adapted accent brightness, tint opacities, and `--accent-rgb` in the same tick.
4. Always provide a one-click **Reset to Studio Defaults** action that restores tokens and purges IndexedDB font blobs cleanly.

---

## 12. AI Agent Execution Protocol & Pre-Flight Audit

Drop this entire `DESIGN.md` file into any repository (or system prompt) to instruct an AI coding agent to build with **Inkpress UI**.

### Agent System Preamble (Copy-Paste Ready)

> You are implementing an interface using **Inkpress UI (Editorial Print & Dither Studio)** as specified in `DESIGN.md`. Treat every token, elevation rule, spring constant, anti-slop ban, and layout constraint in `DESIGN.md` as binding. Never substitute generic SaaS defaults (`Inter`, `Geist`, `slate-900` cards, pill badge clutter, blurry neon shadows, or `position: sticky` shaking headers). Prioritize Function → Accessibility → Layout Integrity → Spatial Math → Inkpress Aesthetics.

### High-Impact DO / DON'T Diffs

```tsx
// ❌ DON'T: Pill metadata sandwich, code-comment header, thick left border, pulsing dot
<div className="border-l-4 border-indigo-500 rounded-2xl bg-white p-4 shadow-xl">
  <div className="flex gap-2 mb-2">
    <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs">DESIGN</span>
    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs flex items-center gap-1">
      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" /> ACTIVE
    </span>
  </div>
  <h3 className="font-mono text-lg">// 01_STUDIO_SCHEDULE</h3>
</div>

// ✅ DO: Inkpress UI single-elevation sheet, editorial display type, unboxed metadata + StateIcon
<article className="tactile-card p-5 space-y-2">
  <div className="flex items-center gap-2 text-xs text-[var(--text-tertiary)]">
    <span>Studio Operations</span>
    <span aria-hidden="true">·</span>
    <StatusText status="active" />
    <span aria-hidden="true">·</span>
    <span className="font-mono tabular-nums">Due 14 Nov</span>
  </div>
  <h3 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
    Gallery Acoustic Envelope & Handover
  </h3>
</article>
```

```tsx
// ❌ DON'T: Static truncated sidebar label with hard background box
<button className="w-full px-3 py-2 rounded-full bg-indigo-600 text-white truncate">
  {label}
</button>

// ✅ DO: Inkpress UI Liquid Glass + Dither Ink active highlight & overflow-aware MarqueeText
<button className="group relative flex items-center w-full px-2.5 py-1.5 rounded-[8px] text-[13px] font-semibold text-[var(--text-primary)] whitespace-nowrap">
  {isActive && <LiquidDitherNavHighlight layoutId="sidebar-nav" roundedClass="rounded-[8px]" />}
  <span className="relative z-10 flex items-center gap-2.5 min-w-0 flex-1">
    <Icon className="w-4 h-4 shrink-0 text-[var(--accent-primary)]" />
    <MarqueeText>{label}</MarqueeText>
  </span>
</button>
```

### 16-Point Pre-Flight Verification Checklist

Before declaring any Inkpress UI screen complete, verify every item:

1. **Dual-Theme Guard**: `@custom-variant dark (&:where(.dark, .dark *));` sits immediately below `@import "tailwindcss";` with zero `!important` inversion overrides.
2. **Token Fidelity**: All surfaces, borders, and text consume semantic CSS variables (`--bg-canvas`, `--bg-surface`, `--text-primary`, `--border-subtle`, `--accent-primary`), never hardcoded single-theme utility colors.
3. **60-30-10 Restraint**: Warm archival paper / obsidian canvas dominates; accent color (`--accent-9`) stays strictly within $\le 10\%$ focal budget.
4. **2+1 Typography**: Display (`--font-display`), UI sans (`--font-ui`), and monospace (`--font-mono`) only—no `Inter`/`Geist`/`Roboto` drift; display headlines use `text-wrap: balance`.
5. **Tabular Numerals**: Every number, date, percentage, duration, and counter uses `tabular-nums` (and `font-mono` in data views).
6. **Zero-Pill Metadata**: Static metadata renders as clean unboxed text with `·` or `/` separators; no badge sandwiches or header chips.
7. **Zero Mechanical Clutter**: No `//` comment prefixes, no fake telemetry bars, no decorative pulsing dots, no thick `border-l-4` accent bars, and no ghost watermarks.
8. **Single-Elevation Depth**: No bordered/shadowed cards nested inside other cards; internal divisions use `1px` hairlines and whitespace.
9. **Crisp Print Shadows**: Buttons, cards, menus, and modals use Inkpress micro-shadow ring tokens (`--shadow-*`) with zero blurry neon glows.
10. **Zero-Shake Shell**: Root viewport is `h-[100dvh] overflow-hidden` with static sidebar/header and `.viewport-scroller` (`scrollbar-gutter: stable`).
11. **Single-Line Controls**: All nav links, buttons, tabs, and inline `<select>` elements use `whitespace-nowrap shrink-0` and share matching row heights (`30px` compact / `34px` standard).
12. **Overflow Grace**: Narrow sidebar labels, breadcrumbs, and titles use `MarqueeText` so clipped strings glide smoothly on hover/focus while fitting strings stay static.
13. **Effect Efficiency**: Living `DitherSurface` canvases throttle at $\sim 25\text{fps}$, pause offscreen via `IntersectionObserver`, pause on `document.hidden`, and respect `prefers-reduced-motion`.
14. **Motion & Touch Safety**: Routine feedback settles in $\le 200\text{ms}$ on compositor-only properties (`transform`, `opacity`, `filter`); touch inputs enforce `16px` floor on `@media (pointer: coarse)` and $\ge 40\text{px}$ tap targets.
15. **No Hue-Only State**: Every status and priority indicator pairs color with geometric vector iconography (`StateIcon` / signal bars) and explicit labels.
16. **Complete States**: Every data view ships a populated state, an editorial `StippleEmptyState` with direct CTAs, geometry-matched `AsciiSkeleton` loading states, and resilient error recovery.
