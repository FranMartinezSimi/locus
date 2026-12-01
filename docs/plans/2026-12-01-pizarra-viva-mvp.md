# Pizarra Viva (Desktop MVP) — Implementation Plan

> **Methodology:** Uncle Bob `ub-mode` (First Make it Work → Then Make it Right → Follow Practice) + TDD + Disjoint Specialist Subagents.

**Goal:** Build Pizarra Viva as a native macOS desktop app (Tauri v2 + TypeScript/React/Vite) implementing `Concepto 3 — Fusión v2` from `pizarra.pen` with PhD-grade mathematical rigor, zero-file pure math mode, and Smart Ink (`PointerEvent` + `Auto-forma`).

**Architecture:** Strict Clean Architecture — `src/domain/types.ts` (zero-dependency domain contracts) ← `src/core/{data,math,dag,ink,persistence}` (pure functions, 100% unit tested, zero DOM/React) ← `src/state/boardStore.ts` (Zustand + unified Undo/Redo) ← `src/ui/` (minimalist macOS UI matching `Concepto 3`, 3 themes).

**Spec:** `docs/specs/design-doc.md`

## Specialist Partitioning (Zero File Collisions)
1. **Core Data (`src/core/data/*` + `tests/core/data/*`)**: CSV/TSV/JSON boundary parser, `ColumnTable` (`Float64Array`), Mulberry32 seeded PRNG, column stats with explicit `nullCount`, immutable `TransformOp` pipes (`filter`, `sample`, `addColumn`, `groupBy`).
2. **Core Math (`src/core/math/*` + `tests/core/math/*`)**: Rigorous statistics (`mean`, `median`, `stdSample`, `stdPop`, `quantile`, `zscore`, `corr`, exact Student-$t$ inverse CDF, OLS with 95% CI, `normalPdf`/`normalCdf`), central-difference derivative `f'(x)` & composite Simpson `integral(f, a, b)`, `mathjs` evaluator + KaTeX LaTeX export + multi-input scoping.
3. **Core Ink & Persistence (`src/core/ink/*`, `src/core/persistence/*`, `tests/core/ink/*`)**: `perfect-freehand` smoothing (real pen pressure vs mouse velocity), geometric `Auto-forma` recognizer (line, arrow, ellipse, rect), IndexedDB autosave + `.pizarra.json` import/export, 2 PhD-ready demos (*Regresión & Muestreo en Datos* and *Matemáticas Puras & Curva de Gradiente*).
4. **DAG Engine & Store (`src/core/dag/*`, `src/state/boardStore.ts`, `tests/core/dag/*`)**: Kahn topological sort, cycle detection, 5-node evaluator, live variables registry, Zustand store with unified Undo/Redo.
5. **UI Shell & Canvas (`src/ui/theme/tokens.css`, `TopBar.tsx`, `Inspector.tsx`, `InkBar.tsx`, `Canvas.tsx`, `App.tsx`, `src/main.tsx`)**: 3 themes (white/cream/dark), infinite grid pan/zoom, `PointerEvent` + `getCoalescedEvents()` ink layer, SVG DAG cables with ports & labels.
6. **UI 5 Nodes & Vector Plots (`src/ui/components/nodes/*`)**: `DatasetNode`, `TransformNode`, `MathNode` (KaTeX + sliders), `PlotNode` (5 SVG publication-grade plots + IC 95% + integral shading + tangent/gradient + SVG/PNG export), `NoteNode`.
7. **QA & Verification**: Full Vitest suite + edge-case tests + `tsc --noEmit` + `vite build` + `cargo check` (Tauri desktop shell) + live visual verification.
