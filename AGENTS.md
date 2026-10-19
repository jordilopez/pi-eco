# AGENTS.md

## Project: pi-eco

A Pi extension that estimates the carbon footprint of prompts and the running session.
Quick-look surface in the footer after each turn; full reports via `carbon_estimate`,
`carbon_session`, and the `/carbon` command. See [README.md](README.md) for usage and
[docs/DECISIONS.md/](docs/DECISIONS.md/) for the design rationale.

## Tech Stack

TypeScript (strict, ESM), Node 24 (`nvm use`), Pi 1.2.0 (exact-pinned).

## Selected modules

These are active and have conventions enforced; agents must respect each one.

- **Git** — one feature per commit; Conventional-Commits scope prefix matches the file area.
- **npm** — single-package; pi packages exact-pinned, others caret; lockfile committed.
- **.nvmrc** — Node 24; bump requires an ADR.
- **.env.example** — documents secrets; `.env` is gitignored.
- **Prettier** — `npm run format` is canonical.
- **ESLint** — TypeScript-aware flat config; no `@ts-ignore` / `eslint-disable` without justification + ADR.
- **EditorConfig** — matches Prettier defaults.
- **README.md** — update on every visible-surface change; link ADRs from the Architecture section.
- **AGENTS.md** — this file; update when the agent surface changes.
- **TypeScript** — strict; no `any` outside JSDoc-typed externals.
- **docs/DECISIONS.md/** — one ADR per design-direction change; supersede, never delete; links must be reachable from code or README.

## Commands

```
npm install        # install
npm test           # node --test (pure modules only)
npm run typecheck  # tsc --noEmit
npm run lint       # ESLint (TypeScript-aware)
npm run format     # Prettier write
npm run format:check
```

## Conventions

- No pi imports in `src/*`. `index.ts` is the only pi-aware file ([ADR-0005](docs/DECISIONS.md/0005-pure-modules-decoupled-from-pi.md)).
- Grid region is the **datacenter's** grid, not the user's — resolve via `src/datacenter.ts` only; multi-region providers get the wide `WORLD` band, not a guess ([ADR-0003](docs/DECISIONS.md/0003-static-grid-table.md), [ADR-0007](docs/DECISIONS.md/0007-free-grid-providers-datacenter-region.md)).
- Reports carry a **range** (central + low/high), never a single number.
- New pure modules go under `src/` with a colocated `test/*.test.ts` covering the happy path and one failure shape.
- Math constants live at the top of `src/estimator.ts` with rationale comments; never inline them. When a constant, formula, or data table changes, update [docs/MODEL.md](docs/MODEL.md) in the same commit.
- New model entries in `src/models.ts` declare `confidence: 'published' | 'estimated'`.
- Update README.md, AGENTS.md, and any relevant ADR in the same commit as a visible-surface change.
