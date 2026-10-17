# pi-eco

A [pi](https://github.com/earendil-works/pi) extension that estimates the carbon
footprint of prompts and sessions.

It exposes two tools, a command, and a footer status line:

| Surface                      | What it does                                             |
| ---------------------------- | -------------------------------------------------------- |
| `carbon_estimate` tool       | Estimate CO2e for an explicit token count                |
| `carbon_session` tool        | Estimate CO2e for the current session branch             |
| `/carbon [region] [--pue=N]` | Print the session report in the UI                       |
| `/carbon reset`              | Reset the running session counter to zero                |
| footer status                | Running session estimate (`🌱 53.89 mg`) after each turn |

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

| Constant                  | Value         | Notes                                  |
| ------------------------- | ------------- | -------------------------------------- |
| `PREFILL_FLOPS_PER_JOULE` | `2.5e11`      | H100-class, real serving load          |
| `DECODE_FLOPS_PER_JOULE`  | `5.0e10`      | decode is memory-bandwidth-bound       |
| `CACHE_READ_FACTOR`       | `0.1`         | cached input is ~10% of a full prefill |
| `CACHE_WRITE_FACTOR`      | `1.25`        | writing to cache costs a little more   |
| `DEFAULT_PUE`             | `1.2`         | range `1.1`–`1.5`                      |
| `ENERGY_LOW/HIGH_FACTOR`  | `0.4` / `2.5` | hardware/utilization uncertainty       |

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
(gCO2e/kWh, Ember/IEA ~2023) for ~70 regions and Electricity Maps zones. If
`ELECTRICITYMAPS_API_KEY` is set, the tools try the live
[carbon-intensity API](https://portal.electricitymaps.com/) first and fall back
to the table on any error.

Use **average** intensity for reporting ("this consumed X of the grid's mix");
use **marginal** intensity for causal attribution ("this request added X"). The
static table is average-only.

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

## Configuration

| Env var                   | Effect                                                |
| ------------------------- | ----------------------------------------------------- |
| `PI_ECO_REGION`           | Default grid region (overridden by `--carbon-region`) |
| `ELECTRICITYMAPS_API_KEY` | Enables live grid intensity lookups                   |

CLI flag: `--carbon-region <REGION>`.

## Caveats

- Location matters more than model size for the same compute: a 5× difference in
  grid intensity swamps a 2× difference in model size.
- Per-request attribution is inherently fuzzy because requests are batched on
  shared hardware.
- Embodied emissions can dominate for lightly-used GPUs.
- Claims of "X mg CO2e" imply false precision. Report the range or the order of
  magnitude.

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
src/grid.ts         grid intensity table + live API
src/estimator.ts    the CO2e model
src/session.ts      session usage aggregation
src/report.ts       session-level report
test/               unit tests for the pure modules
```

The pure modules (`src/*`) do not import the pi runtime, so they run under
Node's native TypeScript support and are unit-tested directly.
