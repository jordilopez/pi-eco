# ADR-0008: Prompt water-footprint estimation

## Status

Accepted

## Date

2026-10-19

## Context

pi-eco has, until now, modelled carbon only. Users started asking how much **water** a prompt consumes, and the project's stance has always been: an order-of-magnitude estimate with a clearly labeled range is more honest than silence. Three design decisions had to be made before any code was written:

1. **Volume or water stress?** Most reported "L of water per kWh" figures are *consumed* water (evaporated at cooling towers and at the grid thermoelectric step). A 1 L figure in Quebec and a 1 L figure in Arizona are not equivalent in moral weight; that needs a second axis (WRI Aqueduct) which is out of scope. We model **consumed water only** and label the figure volume-not-scarcity in the report.
2. **Where does the term come from?** Two distinct water sources sit behind kWh of compute: on-site datacenter cooling (`WUE`, water usage effectiveness) and off-site grid thermoelectric consumption (L/kWh by fuel mix). They are independent; both must be in the formula.
3. **What confidence can we honestly claim?** Per-datacenter WUE is almost never published; per-region grid water intensity is less populated than per-region carbon intensity; the static table sources (Macknick 2012 plus regional fuel-mix averages) are ±50% right. Honest answer: this is `estimated` confidence with a wider band than the carbon term.

## Decision

### Distance from carbon

Carbon and water share the *facility* energy term — `compute * PUE` — already implemented in `src/estimator.ts`. Water is a parallel `liters = facilityKwh × (WUE + gridWaterIntensity)` multiplication on top. The two share the same `region` and the same `facilityKwh`; the wiring resolves both grids in one pass.

### New pure module: `src/water.ts`

```
liters      = facilityKwh × ( WUE_DEFAULT       + gridWaterLitersPerKwh )
lowLiters   = facilityKwh × ( WUE_LOW           + gridWaterLow )
highLiters  = facilityKwh × ( WUE_HIGH          + gridWaterHigh )
```

Constants (rounded; rationale in code comments):

| Constant                  | Value | Notes                                         |
| ------------------------- | ----- | --------------------------------------------- |
| `WUE_DEFAULT_L_PER_KWH`   | 1.0   | Modern sequestered / mid-fleet average        |
| `WUE_LOW_L_PER_KWH`       | 0.3   | Microsoft-class sealed liquid cooling        |
| `WUE_HIGH_L_PER_KWH`      | 2.0   | Traditional chilled-water in warm regions     |
| `GRID_WATER_LOW_FACTOR`   | 0.5   | ±50% per-region uncertainty on grid water     |
| `GRID_WATER_HIGH_FACTOR`  | 1.5   | same                                           |

Both band factors live in `src/grid.ts` next to `GRID_WATER_TABLE`, not in `src/water.ts`,
because they describe the table rather than the estimation. `src/estimator.ts` and
`src/water.ts` import them from there.

### New static table: `GRID_WATER_TABLE` in `src/grid.ts`

Same region keys as `GRID_TABLE`. Values are L consumed per kWh by dominant fuel mix:

- Hydro-dominant (`CA-QC`, `NO`, `BR`) → near 0 (run-of-river)
- Coal-heavy (`PL`, `CN`, `IN`, `CA-AB`, `ZA`) → 1.5–1.8 L/kWh (evaporative cooling)
- Nuclear-heavy (`FR`, `BE`) → 1.4–1.5 L/kWh (cooling water)
- Gas / wind / solar dominant → 0.4–1.0 L/kWh
- WORLD average → 1.5 L/kWh

Live API: **none** today. Making the table live would need an equivalent of Ember for water. Out of scope.

### Datacenter-aware resolution: `waterGridFor` in `index.ts`

Mirrors `staticGridFor`'s widen logic. Returns `unknownLocationGridWater()` (band 0.1–2.5 L/kWh) for unknown locations, otherwise the static table lookup with the same `partial` / `full` widening factor the carbon path uses.

### Surface

- `EstimateResult.water: WaterResult` — always populated. `formatEstimate` adds a `Water:` line with `formatVolume(L)` (µL / mL / L / m³).
- `SessionEstimate` adds `waterLiters`, `lowWaterLiters`, `highWaterLiters`. `formatSessionReport` adds a `Water:` line plus per-model water totals.
- `carbon_estimate` tool output schema adds `waterLiters`, `lowWaterLiters`, `highWaterLiters`. Tool card render shows a `💧` line beneath the CO2e line. The footer status line shows both: `🌱 30.18 mg ≈ <1 search · 💧 1.26 mL ≈ <1 teaspoon`, via the pure `formatFooterSummary` in `src/report.ts`. *(Revised after this ADR landed: the original decision kept the footer CO2e-only. Recorded here rather than in a new ADR because it changes a single layout line within the same unreleased feature, not the estimation approach.)*
- `/carbon` command prints the same session report.

### Comparisons: `WATER_COMPARISONS` in `src/comparisons.ts`

A small table analogous to the CO2e anchors:

| Anchor           | L per unit | Source                                |
| ---------------- | ---------- | ------------------------------------- |
| Drop of water    | 0.00005 L  | ~20 drops per mL                      |
| Teaspoon         | 0.005 L    | 5 mL metric teaspoon                  |
| Glass of water   | 0.25 L     | Single-serving cup                     |
| Toilet flush     | 6 L        | Typical US/EU 6 L/volume              |
| Dishwasher cycle | 12 L       | Volume per typical cycle              |
| Short shower     | 50 L       | 5 min, low-flow head                  |
| Bath             | 150 L      | Standard bathtub fill                 |

The drop and teaspoon anchors are load-bearing: a single prompt consumes
tens to hundreds of microlitres, so without them every compact comparison
would render as "less than one glass".

`describeWaterImpact(L)` selects the closest anchor on a log scale, same algorithm as `describeImpact`.

## Consequences

- Water is reported as a single number with a range, but the user is **always reminded** that volume ≠ water stress. The note lives in `WaterResult.notes` and in the formatEstimate output.
- Confidence is hardcoded `estimated` for the WUE term until per-datacenter WUE becomes published. This is honest; the alternative would be either dropping on-site WUE (significantly under-counting consumption) or pretending to know it (lying).
- Both grids are resolved in `index.ts` for every tool call and footer update; the resolution cost is one extra static-table lookup (live water is not implemented). Negligible.
- Per-region water intensity is **less vetted** than per-region carbon intensity. ±50% per region is honest; better numbers would need a published ETP/WRI panel.
- **Known limitation:** the water range intentionally does **not** re-apply the energy uncertainty band. `estimateWater` multiplies the *central* facility energy and carries only the WUE and grid-water bands. The printed water range is therefore conditional on the central facility-energy estimate, rather than a full end-to-end uncertainty interval. This keeps carbon and water uncertainty models independent; extending it would require threading `ENERGY_LOW_FACTOR` / `ENERGY_HIGH_FACTOR` (see [ADR-0009](0009-energy-uncertainty-band-revision.md)) through `estimateWater`. The limitation is also recorded in [docs/MODEL.md](../MODEL.md) §11.

## What we are deliberately NOT doing

- **Live water-intensity API.** None is maintained today; don't ship a TODO that pretends to be a feature.
- **Water-stress overlay** (WRI Aqueduct, country-level WSIs). Same shape, separate axis; would need curating ~50 WSI scores per region. Out of scope.
- **Withdrawal vs consumption.** Reports *consumed* water only. Withdrawal is 5–50× higher and would mislead readers who care about scarcity, not volume.
- **Embodied hardware water.** Manufacturing water exists and matters; per-prompt amortization is noise, same call as embodied carbon made in [ADR-0002](0002-first-principles-flops-co2e.md).
