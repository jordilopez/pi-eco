# ADR-0001: Adopt Node 24, Prettier, and ESLint flat config

## Status

Accepted

## Date

2026-10-16

## Context

- pi-eco is a single-package Pi extension loaded by `pi`, which itself ships a TypeScript loader. The extension must use the exact Node and pi runtime versions that match it; drift between extension and runtime breaks the loader and renders the math untrusted.
- The math is order-of-magnitude and exposes many constants. Without a formatter and linter, agent-generated edits diverge from human edits quickly.
- Unit tests need to run without a transpilation step so the pure modules (`src/*`) stay decoupled from the pi runtime (see [ADR-0005](0005-pure-modules-decoupled-from-pi.md)).

## Decision

- **Node 24**, pinned via `.nvmrc`. Engines field says `>=22.6` for safety; `.nvmrc` is the source of truth for development.
- **Prettier 3** with defaults, applied to `*.{ts,js,json,md}`, `src/**`, and `test/**`.
- **ESLint 9** flat config in `eslint.config.js`, using `@eslint/js` + `typescript-eslint`. No legacy `.eslintrc`.
- **EditorConfig** matching Prettier defaults (LF, 2-space, final newline).
- **`@earendil-works/pi-coding-agent`** and **`@earendil-works/pi-tui`** pinned to **exactly** `1.2.0` (no caret). The extension is loaded by an already-pinned runtime; silent bump defeats the match.
- Native **`node --test`** for unit tests; **`tsc --noEmit`** for typecheck; **no build step** in development.
- Scripts: `test`, `typecheck`, `lint`, `format`, `format:check`.

## Alternatives Considered

- **Vitest.** Faster, more batteries-included (parallel runs, snapshot, mocking). Rejected: it requires a loader the pure modules don't need and obscures the "no runtime leak" invariant.
- **Biome.** Faster than Prettier + ESLint combined. Rejected: lacks TypeScript-aware lint rules that we want from `typescript-eslint`.
- **Loose `^` pins on pi packages.** Rejected: lets the extension float to a newer pi while the user's runtime stays pinned; execution would fail on a missing symbol.

## Consequences

- `npm test` runs the pure modules under the Node 24 loader with zero transpilation.
- Bumping Pi (Node, or any of the pinned packages) is now an explicit decision that lands an ADR; the existing convention in `AGENTS.md` says `.nvmrc` and pi packages do not move without one.
- A new contributor can clone the repo, `nvm use`, `npm install`, and run `npm test` with no extra steps.
