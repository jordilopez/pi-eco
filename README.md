# pi-eco

A [pi](https://github.com/earendil-works/pi) extension that estimates the
carbon **and water** footprint of prompts and sessions.

It exposes two tools, a command, and a footer status line:

| Surface                      | What it does                                                                |
| ---------------------------- | --------------------------------------------------------------------------- |
| `carbon_estimate` tool       | Estimate CO2e for an explicit token count                                   |
| `carbon_session` tool        | Estimate CO2e for the current session branch                                |
| `/carbon [region] [--pue=N]` | Print the session report in the UI                                          |
| `/carbon reset`              | Reset the running session counter to zero                                   |
| footer status                | Running session carbon + water (`🌱 30.18 mg · 💧 1.26 mL`) after each turn |

Every figure is an **order-of-magnitude estimate with a range**, not a
measurement. See [Model](#model) and [Caveats](#caveats).

## Install

Load it directly:

```bash
pi --extension /path/to/pi-eco/index.ts
```

Or add it to your settings so pi discovers it automatically:

```bash
pi install /path/to/pi-eco
# or symlink into a configured extensions directory
```

## Usage

Ask the agent in natural language:

> How much carbon did that prompt use? It was about 800 input and 400 output tokens on Claude Sonnet.

> What's the carbon footprint of this whole session?

Or call the tools directly from the agent loop / codemode:

```jsonc
// carbon_estimate
{
  "model": "meta-llama/Llama-3.1-70B",
  "inputTokens": 800,
  "outputTokens": 400,
  "cacheReadTokens": 200,
  "region": "FR",
  "pue": 1.2,
  "includeEmbodied": false,
}
```

The `/carbon` command uses the region from `--carbon-region`, then
`PI_ECO_REGION`, then `WORLD`.

### Resetting the counter

`/carbon reset` appends a `pi-eco-reset` marker to the session and clears the
footer. Because the total is _derived_ from session history rather than stored
in a counter, resetting works by ignoring every usage entry before the most
recent marker. The marker is persisted in the session, so the reset survives a
resume, and it is branch-aware: navigating back to an earlier point in
`/tree` also reverts the reset.

## Model

```
CO2e (g) = E_compute(kWh) × PUE × CI_grid(g/kWh)
```

Compute energy comes from first principles:

```
FLOPs/token   = 2 × N_active_params
E_prefill     = prefill_tokens × FLOPs/token / PREFILL_FLOPS_PER_JOULE
E_decode      = output_tokens  × FLOPs/token / DECODE_FLOPS_PER_JOULE
```

| Constant                  | Value         | Notes                                            |
| ------------------------- | ------------- | ------------------------------------------------ |
| `PREFILL_FLOPS_PER_JOULE` | `2.5e11`      | H100-class, real serving load, ~18% of peak      |
| `DECODE_FLOPS_PER_JOULE`  | `5.0e10`      | memory-bandwidth-bound, ~effective batch=10      |
| `CACHE_READ_FACTOR`       | `0.1`         | cached input is ~10% of a full prefill           |
| `CACHE_WRITE_FACTOR`      | `1.25`        | writing to cache costs a little more             |
| `DEFAULT_PUE`             | `1.2`         | range `1.1`–`1.5`                                |
| `ENERGY_LOW/HIGH_FACTOR`  | `0.3` / `5.0` | typical-95% envelope; see docs/MODEL.md §5 & §11 |

The reported range combines the energy band, the PUE band, and the grid band.

### Model parameters

`src/models.ts` resolves active parameters per token. Resolution order:

1. Curated open-weight table with published counts (Llama, Qwen, DeepSeek,
   Mixtral, gpt-oss, …).
2. Explicit active-parameter notation (`qwen3-235b-a22b` → 22B).
3. MoE notation (`8x7b` → top-2 × 7B).
4. Dense parameter count (`70b` → 70B).
5. Name heuristics (mini/small/flash → 10B, nano/lite → 3B, opus/ultra → 80B,
   pro/sonnet → 40B, otherwise a 40B frontier default).

Closed frontier models are **guesses** and are labelled `estimated` in the output.

### Grid intensity

`src/grid.ts` ships a static table of annual-average grid intensity
(gCO2e/kWh, Ember/IEA ~2023) for ~70 regions. Where live data is available,
the tool prefers it for the current hour:

| Live provider                                                                              | Region                                                                   | Key                         |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | --------------------------- |
| UK National Grid ESO ([`api.carbonintensity.org.uk`](https://api.carbonintensity.org.uk/)) | `GB`                                                                     | none                        |
| EIA v2 ([`api.eia.gov`](https://api.eia.gov/))                                             | US balancing authorities (CISO, NYIS, ISNE, PJM, MISO, SOCO, ERCO, PACW) | `EIA_API_KEY` (free signup) |

When no live source applies, the static table is used and the report is
labelled accordingly. The EIA integration derives an average intensity from
the current hour's generation-by-fuel mix using combustion emission factors
(see `EIA_FUEL_EF_G_PER_KWH`).

Use **average** intensity for reporting ("this consumed X of the grid mix");
use **marginal** intensity for causal attribution ("this request added X") —
not implemented here. WattTime is the standard provider for that.

### Datacenter region

The grid term is the grid the **model runs on**, not where you are. pi exposes
a provider id but no datacenter location, so the region is resolved in order:

1. an explicit `datacenterRegion` (tool arg, `--carbon-datacenter-region`, or
   `PI_ECO_DATACENTER_REGION`);
2. `--carbon-region` / `PI_ECO_REGION`, if you set one;
3. a provider hint — local providers (`ollama`, `lmstudio`, …) use your
   machine's grid; a few single-region providers (DeepSeek, MiniMax → `CN`;
   Mistral → `FR`) use a labelled estimate;
4. otherwise `WORLD` with a wide range.

When the location is only an estimate or unknown, the range is widened and the
grid line says so, e.g. `WORLD average; datacenter location unknown`. Unknown
uses a `100–650 gCO2e/kWh` band (clean to coal-heavy grids); a provider estimate
uses a moderate widen. Multi-region providers (`openai`, `anthropic`, `google`,
`openrouter`, aggregators) are treated as unknown rather than guessed — a wrong
specific zone is worse than an honest wide range.

### Embodied emissions

The embodied-hardware term is opt-in (`includeEmbodied: true`) and reported
separately from the total. It uses a rough default of `3 gCO2e` per million
tokens, amortizing H100-class manufacturing over a shared fleet. Training
amortization is omitted: at per-prompt scale it is noise.

### Comparisons

Alongside the grams, reports show the footprint as the closest everyday
activity ("about the same as: 1 hour of streaming video"), and the footer shows
a compact form ("≈ 1 h streaming"). Anchors live in `src/comparisons.ts`:

| Anchor              | CO2e per unit |
| ------------------- | ------------- |
| Google search       | 0.2 g         |
| Smartphone charge   | 6 g           |
| Boiled kettle (1 L) | 45 g          |
| Streaming video     | 50 g/hour     |
| Petrol-car driving  | 170 g/km      |
| Pizza baked         | 250 g         |
| Load of laundry     | 500 g         |
| Cheeseburger        | 3000 g        |

The tool picks whichever anchor lands nearest to a quantity of 1, so the figure
stays readable at any scale. These are order-of-magnitude anchors for intuition
only — a session that "equals one smartphone charge" is an analogy, not a
measurement. Always present them as approximate.

## Water

Every carbon estimate also reports the **water consumed** — on-site WUE plus
off-site grid thermoelectric consumption. The formula mirrors carbon: it is a
linear multiplier on the same facility energy the CO2e term already uses, so
adding water costs no extra data collection on the user side.

```
water (L) = facility_energy (kWh) × ( WUE + gridWaterIntensity )
```

| Constant                 | Value | Notes                                                     |
| ------------------------ | ----- | --------------------------------------------------------- |
| `WUE_DEFAULT_L_PER_KWH`  | `1.0` | central on-site WUE; modern sealed ~0.3, traditional ~2.0 |
| `WUE_LOW_L_PER_KWH`      | `0.3` | Microsoft-class sealed liquid cooling                     |
| `WUE_HIGH_L_PER_KWH`     | `2.0` | traditional chilled-water in warm regions                 |
| `GRID_WATER_LOW_FACTOR`  | `0.5` | ±50% per-region uncertainty on grid water                 |
| `GRID_WATER_HIGH_FACTOR` | `1.5` | same                                                      |

The per-region grid water table in `src/grid.ts` (`GRID_WATER_TABLE`) covers
the same region keys as the carbon table. Hydro-dominant grids (`CA-QC`, `NO`)
sit near 0 because run-of-river hydro does not evaporate; coal-/nuclear-heavy
grids (`PL`, `CN`, `IN`, `CA-AB`, `FR`, `BE`) sit at 1.4–1.8 L/kWh because of
evaporative cooling.

### Water anchors

| Anchor           | L / unit  |
| ---------------- | --------- |
| Drop of water    | 0.00005 L |
| Teaspoon         | 0.005 L   |
| Glass of water   | 0.25 L    |
| Toilet flush     | 6 L       |
| Dishwasher cycle | 12 L      |
| Short shower     | 50 L      |
| Bath             | 150 L     |

The drop and teaspoon anchors exist because a single prompt lands in the
microlitre-to-millilitre range; without them every figure would render as
"less than one glass".

Same `closestComparison` log-scale selection as the CO2e anchors.

### Critical caveat: **volume ≠ water stress**

1 L in a water-rich grid (Quebec hydro) and 1 L in a water-stressed grid
(Arizona coal) are not equivalent in moral weight. This report tracks volume,
not stress. A second axis (WRI Aqueduct water-stress overlay) is out of scope;
see [ADR-0008](docs/DECISIONS.md/0008-prompt-water-estimation.md).

### Live water data

**Not implemented.** No equivalent of Ember/UK ESO/EIA publishes per-region
water intensity. The static table is used everywhere, with the same widening
logic the carbon path applies for unknown datacentre regions.

## Configuration

| Env var                    | Effect                                                                 |
| -------------------------- | ---------------------------------------------------------------------- |
| `PI_ECO_REGION`            | Grid region where compute runs (also your machine grid for local)      |
| `PI_ECO_DATACENTER_REGION` | Explicit datacenter grid region (overrides provider detection)         |
| `EIA_API_KEY`              | Enables live grid intensity for US balancing authorities (free signup) |

CLI flags: `--carbon-region <REGION>`, `--carbon-datacenter-region <REGION>`.

## Caveats

- Location matters more than model size for the same compute: a 5× difference in
  grid intensity swamps a 2× difference in model size.
- Per-request attribution is inherently fuzzy because requests are batched on
  shared hardware.
- Embodied emissions can dominate for lightly-used GPUs.
- Claims of "X mg CO2e" imply false precision. Report the range or the order of
  magnitude.
- Water is even less precisely known than carbon: per-datacenter WUE is rarely
  published; per-region grid water intensity has no live data source; **volume
  is not water stress** — a 1 L figure in Quebec and a 1 L figure in Arizona
  are not equivalent. Use the figure as intuition, not as a sustainability KPI.

## Architecture

- `index.ts` — extension entry; the only file that imports the pi runtime.
- `src/*.ts` — pure math and helpers; no pi imports (see [ADR-0005](docs/DECISIONS.md/0005-pure-modules-decoupled-from-pi.md)).
- `test/*.test.ts` — colocated unit tests under `node --test`.

Significant design decisions live in [docs/DECISIONS.md/](docs/DECISIONS.md/). Read the relevant ADR before changing a public surface or the formula.

Every formula, constant, and its provenance (physics / derived / literature / judgment / guess) is documented in **[docs/MODEL.md](docs/MODEL.md)** — the single reference for the scientific basis, including the error budget and known limitations.

## Development

```bash
npm install
npm test           # node --test (pure modules, no pi runtime needed)
npm run typecheck  # tsc --noEmit
npm run lint       # eslint (TypeScript-aware)
npm run format     # prettier --write
```

Layout:

```
index.ts            extension entry (tools, command, status line)
src/models.ts       model -> active-parameter registry
src/grid.ts         grid intensity tables (carbon + water) + live APIs
src/estimator.ts    the CO2e + water model
src/water.ts        water multiplier (WUE + grid consumption)
src/comparisons.ts  everyday-activity anchors (CO2e + water)
src/providers.ts    provider -> datacenter location hints
src/datacenter.ts   datacenter region resolution
src/session.ts      session usage aggregation
src/report.ts       session-level report
docs/DECISIONS.md/  architecture decision records
test/               unit tests for the pure modules
```

The pure modules (`src/*`) do not import the pi runtime, so they run under
Node's native TypeScript support and are unit-tested directly.
