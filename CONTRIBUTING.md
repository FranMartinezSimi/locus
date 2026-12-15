# Contributing to Locus / Contribuir a Locus

Thank you for your interest in contributing to **Locus**!  
¡Gracias por tu interés en contribuir a **Locus**!

---

## Guiding Principles / Principios Guía

Before proposing a feature or opening a pull request, please keep Locus's core philosophy in mind:

1. **Quiet by default**: Avoid adding crowded toolbars, decorative widgets, or noisy popups. Every control must earn its pixels.
2. **Clean Architecture boundaries**:
   - `src/domain/` holds immutable domain types with zero external dependencies.
   - `src/core/` holds pure computation engines (`data`, `math`, `dag`, `ink`, `i18n`, `persistence`) with **zero React or DOM imports**.
   - `src/state/` coordinates reactive evaluation and unified Undo/Redo.
   - `src/ui/` renders the minimalist interface and delegates all math/data logic to `src/core/`.
3. **Mathematical & data rigor**: Never silently swallow missing values, keep sample ($n-1$) vs population ($n$) explicit, and preserve deterministic seeded sampling.
4. **Bilingual UI (`ES / EN`)**: Any new user-facing string must be added to both `ES` and `EN` dictionaries in `src/core/i18n/translations.ts` (TypeScript enforces 100% parity).

---

## Development Setup / Entorno de Desarrollo

```bash
git clone <repo-url>
cd locus
npm install
npm run dev        # Web dev server
npm run tauri:dev  # Native macOS desktop window
```

---

## Pull Request Checklist / Antes de Abrir un PR

1. **Keep PRs focused**: One bugfix or cohesive feature per PR.
2. **Write tests for core logic**: Any change in `src/core/` or `src/state/` should include Vitest tests; any change in `src-tauri/` should include Rust unit tests.
3. **Run all verification gates locally**:
   ```bash
   npx tsc --noEmit
   npm test
   npm run build
   cd src-tauri && cargo test
   ```
4. **Respect the `.locus` format**: Changes to `BoardDocument` must remain backward-compatible with `schema: "locus/1"` documents.

---

## License / Licencia

By contributing to Locus, you agree that your contributions will be licensed under the **GNU General Public License v3.0 (GPL-3.0-only)** — see [LICENSE](./LICENSE).
