# ADR-0003: Static Ember/IEA grid-intensity table as the offline fallback

## Status

Accepted (the live-lookup portion is **superseded by [ADR-0007](0007-free-grid-providers-datacenter-region.md)**; the static Ember/IEA fallback remains in force)

## Date

2026-10-16

## Context

Grid intensity is the single largest lever in the formula. A typical US grid (`US-CAL-CISO` ≈ 200 g/kWh) versus a French grid (`FR` ≈ 60 g/kWh) versus a coal-heavy Chinese grid (`CN-CG` ≈ 700 g/kWh) swings the result ~10× for the same workload — much more than model size. Without a value the formula cannot produce anything.

Ember's yearly dataset and IEA's country averages cover the regions a developer is likely to query. They are available offline with no rate limits and no paid key.

The original first cut paired this static table with a paid Electricity Maps lookup for live intensity. [ADR-0007](0007-free-grid-providers-datacenter-region.md) replaced that path with free live sources for `GB` and eight US balancing authorities; the static table is still the failover everywhere else.

## Decision

- Embed a static table of annual-average `gCO2e/kWh` for ~70 regions drawn from Ember/IEA ~2023 in `src/grid.ts`.
- This table is the **fallback** when no live provenance applies. The report labels the source so the reader can see whether they are looking at a yearly average or a current-hour reading.
- Keep a stable constant layer in the file so future live providers can override only the grid term without touching the formula or the report.
- The picker does not silently fall back to `WORLD` if a live call errors; it logs `source: 'static'` and continues rather than aborting.

## Alternatives Considered

- **Hard-fail with no value.** Rejected: producing a labelled range beats refusing an answer. The reader can hedge on it; an empty answer can't.
- **Always require a live API.** Rejected for the cost / fragility / key friction reasons that motivated [ADR-0007](0007-free-grid-providers-datacenter-region.md). The static table is what makes the extension useful without configuration.
- **WattTime / marginal intensity.** WattTime is the standard provider for _causal_ attribution ("this request added X to the grid") rather than _average_ attribution ("this draw came from a grid mix at X"). Deferred — average intensity is right for the read-only surface we ship; marginal intensity is logged under [ADR-0007](0007-free-grid-providers-datacenter-region.md) as future work.

## Consequences

- The extension works offline and without keys.
- Reports are honest about provenance: `static Ember/IEA ~2023` appears by default.
- The table drifts as the grid mix changes; the maintenance load is one scheduled refresh per year.
- WattTime-style marginal intensity attribution is tracked but not implemented; adding it would not require changes to the static table.
