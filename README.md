<p align="right">
  <strong>English</strong> · <a href="./README.es.md">Español</a>
</p>

# Locus `v0.2.0-alpha.1`

> *The quiet plane where raw data and live math think together.*

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)
[![Status: Alpha](https://img.shields.io/badge/release-v0.2.0--alpha.1-orange.svg)](#)
[![Platform: macOS & Web](https://img.shields.io/badge/platform-macOS%20%7C%20Web-lightgrey.svg)](#)
[![Live Web Demo](https://img.shields.io/badge/demo-live%20web-2563EB.svg)](https://franmartinezsimi.github.io/locus/)

**Locus** is a local-first macOS desktop (Tauri v2 + Rust + SQLite) and web application designed as an infinite, distraction-free engineering notebook. It combines raw data exploration, live mathematical computing, publication-grade vector plots, and freehand ink on a single spatial canvas—bilingual (**English / Español**) out of the box.

<p align="center">
  <img src="./docs/screenshots/locus-canvas.png" alt="Locus macOS desktop canvas with dataset, live KaTeX calculations, OLS regression plot, and Smart Ink" width="100%" />
</p>

<p align="center">
  <img src="./docs/screenshots/locus-formula-dictionary.png" alt="Locus built-in searchable Formula Dictionary modal" width="100%" />
</p>

---

## Why Locus Exists

Daily technical and analytical work sits in an awkward gap:

- **Spreadsheets, notebooks, and IDEs** lock you into linear cells or throwaway scripts and encourage delegating math without inspecting the data.
- **Visual whiteboards** (Excalidraw, Miro) offer spatial freedom, but they are **dead ink**: they cannot parse a CSV, run a regression, or plot a live curve.

**Locus** lives in the middle: a calm spatial plane to **think, test hypotheses, run lightweight visual ETL, and organize research** at the speed of thought—100% local, with zero accounts, telemetry, or collaborative clutter.

---

## Key Capabilities

- **Raw Data & Plain-Language Diagnostics**: Drop a CSV/TSV/JSON file or paste directly from Excel/Sheets/terminal (`⌘V`). Draw reproducible seeded samples, chain immutable transforms (`Filter`, `Sample`, `Column`, `Group by`), or toggle **Summary** to surface missing values, outliers, and strong correlations with a 1-click suggested chart.
- **Live Math Without Any File**: Work purely with numbers, vectors, and functions (`f(x)`, central-difference derivative `f'(x)`, composite Simpson definite integral `integral(f, a, b)`, normal distribution `normal(μ, σ, threshold)`). Scalar parameters support live sliders, KaTeX rendering, keyboard autocomplete (`Tab`), and a built-in **Formula Dictionary (`?`)**.
- **Publication-Grade Vector Plots**: Scatter + OLS regression with exact **Student-$t$ 95% CI band ($t_{n-2}$)**, smooth curves with tangent/gradient lines and shaded integrals, normal density with tail probability, bar charts, and boxplots—exportable as crisp **SVG** and **Retina PNG**.
- **Smart Ink (Mouse & Drawing Tablets)**: Native `PointerEvent` pressure and high-frequency coalesced input, fountain-pen smoothing, **Auto-shape** geometric snapping (lines, arrows, circles, rectangles), and stroke-by-stroke eraser (`E`).
- **Research Notebook Freedom**: Background **Work Zones** (*Hypotheses*, *Experiment*, *Conclusions*), connectable geometric shapes, borderless free text, and color-coded **post-it notes** supporting **Markdown, safe HTML, KaTeX, and Mermaid diagrams**.
- **Quiet Craft & Real Persistence**: Switchable **English / Spanish** UI (`⌘,`), 3 paper themes (*White*, *Warm Cream*, *Dark*), configurable canvas background (*Fine grid*, *Dots*, *Plain paper*), native **SQLite** autosave on macOS (IndexedDB on web), unified Undo/Redo, and the open **`.locus`** file format (`schema: "locus/1"`).

---

## Design Principles

1. **Quiet by default**: No bloated toolbars, no stickers, no login walls.
2. **Explicit mathematical rigor**: Clear distinction between sample ($s$, $n-1$) and population ($\sigma$, $n$) standard deviation, deterministic seeded PRNG sampling, explicit omitted-null reporting, and cycle-safe DAG evaluation.
3. **Local-first & lightweight**: Runs 100% on your machine—~12 MB native macOS `.app` (~5.6 MB `.dmg`) without Electron.

---

## Architecture

Locus follows strict Clean Architecture boundaries: domain types and computation engines are pure TypeScript functions with zero DOM/UI dependencies, cleanly decoupled from the reactive canvas and the native Rust/SQLite shell.

```mermaid
flowchart TB
  subgraph Desktop["macOS Desktop App (Tauri v2) / Static Web"]
    subgraph UI["Minimalist UI (React + SVG)"]
      Canvas["Infinite Canvas + Smart Ink"]
      Nodes["Nodes (Dataset · Transform · Math · Plot · Note · Shapes/Zones)"]
      Shell["TopBar · Inspector · Settings (ES/EN)"]
    end

    Store["Reactive Store (Zustand + Unified Undo/Redo)"]

    subgraph Core["Pure Core (TypeScript, Zero DOM)"]
      DAG["DAG Engine (Kahn Sort + Cycle Guard)"]
      Data["Data Engine (Float64Array · CSV/JSON · PRNG · Summary)"]
      Math["Math Engine (OLS 95% CI · Calculus · KaTeX · Catalog)"]
      Ink["Ink Engine (Smoothing + Auto-shape)"]
    end

    Domain["Immutable Domain Contracts"]

    subgraph Native["Persistence Layer"]
      SQLite["Rust SQLite (rusqlite) / Web IndexedDB"]
      Export["Open .locus Format · SVG · PNG"]
    end
  end

  UI --> Store
  Store --> DAG
  Store --> Ink
  Store --> Native
  DAG --> Data
  DAG --> Math
  Core --> Domain
```

---

## Essential Shortcuts

| Action | Shortcut |
|---|---|
| Select / Pen / Arrow / Eraser | `V` / `P` / `A` / `E` |
| Return to select / close menu | `Esc` |
| Pan canvas / Zoom | `Space + drag` / `⌘ + wheel` |
| Fit all to view / Reset 100% | `⇧1` / `⌘0` |
| Paste table (CSV, TSV, JSON) | `⌘V` |
| Duplicate selected node | `⌘D` |
| Undo / Redo | `⌘Z` / `⇧⌘Z` |
| Save now / Settings | `⌘S` / `⌘,` |

---

## Development & Build (macOS / Web)

Requirements: **Node.js 20+** and **Rust / Cargo** (stable toolchain for desktop builds).

```bash
# Install dependencies
npm install

# Run web app in development mode
npm run dev

# Run native macOS desktop app in development mode
npm run tauri:dev

# Package macOS desktop bundle (.app & .dmg)
npm run tauri:build
```

### Verification & Tests

```bash
# TypeScript unit & integration suite (data, math rigor, DAG, ink, i18n, .locus)
npm test

# Strict type-check and production web bundle
npm run build

# Native Rust + SQLite backend tests
cd src-tauri && cargo test
```

---

## Contributing & License

Contributions are welcome—please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.

Locus is licensed under the **GNU General Public License v3.0 (GPL-3.0-only)** — see [LICENSE](./LICENSE) for full details.
