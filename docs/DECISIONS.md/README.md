# Architecture Decision Records

This directory holds the project's ADRs. One file per decision, numbered sequentially.

## Convention

- **Filename**: `NNNN-kebab-case-slug.md` (four-digit zero-padded).
- **Heading**: `# ADR-NNN: <short title>`.
- **Status**: `Proposed`, `Accepted`, `Superseded by ADR-NNN`, or `Deprecated`.
- **Date**: when the decision landed (commit date).
- **Sections**: Status, Date, Context, Decision, Alternatives Considered, Consequences.
- Supersede, don't delete: when a decision changes, write a new ADR that references and replaces the old one.

## Index

| ADR                                                   | Title                                                            | Status                                                                                       |
| ----------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [0001](0001-adopt-node-24-prettier-eslint.md)         | Adopt Node 24, Prettier, and ESLint flat config                  | Accepted                                                                                     |
| [0002](0002-first-principles-flops-co2e.md)           | CO2e from first principles using 2 × N_active FLOPs per token    | Accepted                                                                                     |
| [0003](0003-static-grid-table.md)                     | Static Ember/IEA grid-intensity table as fallback                | Accepted (live path superseded by [ADR-0007](0007-free-grid-providers-datacenter-region.md)) |
| [0004](0004-extension-three-surface.md)               | Three-surface extension: tools, `/carbon` command, footer status | Accepted                                                                                     |
| [0005](0005-pure-modules-decoupled-from-pi.md)        | Pure modules decoupled from the pi runtime                       | Accepted                                                                                     |
| [0006](0006-comparison-anchors.md)                    | Order-of-magnitude anchor comparisons                            | Accepted                                                                                     |
| [0007](0007-free-grid-providers-datacenter-region.md) | Free live grid providers and datacenter-aware region resolution  | Accepted                                                                                     |

## Adding a new ADR

1. Pick the next number (`NNNN`) from this index; add a row above the last line.
2. Copy the template from any existing ADR in this folder.
3. Reference any ADRs being superseded from `Status`.
4. Update the README and `AGENTS.md` alongside any user-visible change.
