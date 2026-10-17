# ADR-0005: Pure modules decoupled from the pi runtime

## Status

Accepted

## Date

2026-10-16

## Context

Pi extensions are loaded by an already-pinned runtime. If the math lives next to the runtime wiring, every change to the formula re-runs extension loading, hides what shipped, and prevents the math from being exercised under `node --test` (which is what [ADR-0001](0001-adopt-node-24-prettier-eslint.md) commits to).

We also want the math to be reusable outside the extension — a future CLI, an agent harness, or a new report — without dragging the pi dep graph along.

## Decision

- All math lives in `src/{models,grid,estimator,session,report,comparisons,providers,datacenter}.ts`.
- **`src/*` must not import `@earendil-works/pi-coding-agent` or any pi subpackage.** `index.ts` is the only file that does.
- Tests colocated under `test/` and run under `node --test`, which understands the project's `*.ts` shape natively in Node 24. There is no `vitest.config.*`, no `jest.config.*`, no loader wrapper.
- The boundary is enforced by review and (informally) by `grep`'ing for `from '@earendil-works` in `src/*` during PRs.

## Alternatives Considered

- **Single-file extension with mixed concerns.** Rejected: makes every math change re-validate extension wiring and obscures the shipped surface.
- **Vitest with `@swc-node/register`.** Rejected for the same reason as [ADR-0001](0001-adopt-node-24-prettier-eslint.md) — the native loader covers what we need and keeps `src/*` runtime-free.
- **Mocha + ts-node.** Rejected for the same reason.
- **A formal CI gate (`rg -l "from '@earendil-works" src/`).** Deferred — review-time discipline is sufficient for one file (`index.ts`); add a script only when it gets violated.

## Consequences

- Pure modules can be unit-tested in milliseconds without the pi runtime loaded.
- `src/*` is the candidate set for a future `pi-eco-core` package; it has no transitive deps on the extension host.
- `index.ts` grows over time; this is fine because it is a thin wiring layer and any new branch is trivially reviewable.
- Releasing `src/*` independently is now a packaging decision, not a refactor.
