# ADR-0007: Free live grid providers and datacenter-aware region resolution

## Status

Accepted (supersedes the live-lookup portion of [ADR-0003](0003-static-grid-table.md); the static Ember/IEA fallback is preserved)

## Date

2026-10-17

## Context

Two distinct problems surfaced together:

1. **The live lookup path was paid-only.** The original implementation went through Electricity Maps, which costs money per request, has tiered rate limits, and is fragile to outages. We wanted honest live numbers where they are free, and the static table everywhere else.
2. **The grid term was using the user's grid.** The implementer noted (correctly) that on a US machine, querying Mistral ≠ US grid (it's French); the original wiring used the user region for both. A US caller running a French model has French grid intensity, not US. For multi-region providers (`openai`, `anthropic`, `google`, `openrouter` aggregators) the situation is worse: there is no single answer, and we should not pick one.

The two problems interact: an honest live number is useless if we resolve it against the wrong grid in the first place.

## Decision

### Live providers (`src/grid.ts`)

- **`GB`** → UK National Grid ESO via [`api.carbonintensity.org.uk`](https://api.carbonintensity.org.uk/). **No key required.**
- **US BAs** (`CISO`, `NYIS`, `ISNE`, `PJM`, `MISO`, `SOCO`, `ERCO`, `PACW`) → EIA v2 hourly generation-by-fuel via [`api.eia.gov`](https://api.eia.gov/). Composited to an intensity using combustion emission factors in `EIA_FUEL_EF_G_PER_KWH`. **Gated on `EIA_API_KEY`** (free signup at `eia.gov/opendata`).
- **Else** → the static Ember/IEA table from [ADR-0003](0003-static-grid-table.md), labelled `static`.

### Datacenter-aware region resolution (`src/datacenter.ts`)

Resolved in this fixed ladder, **centralised in one file**:

1. Explicit `datacenterRegion` (tool arg `--carbon-datacenter-region`, env `PI_ECO_DATACENTER_REGION`).
2. Configured region (flag `--carbon-region`, env `PI_ECO_REGION`).
3. **Provider hint.**
   - Local providers (`ollama`, `lmstudio`, …) → the _machine's_ grid (use `os.networkInterfaces` / host region).
   - Single-region providers: `DeepSeek` and `MiniMax` → `CN`, `Mistral` → `FR`. These are **labelled estimates**, not published facts.
4. `WORLD` with a wide band (`100`–`650 gCO2e/kWh`).

**Unknown beats wrong**: multi-region providers (`openai`, `anthropic`, `google`, `openrouter`, aggregators) are treated as **unknown, not guessed**. A specific-but-wrong grid zone is worse than an honest wide range, so we widen and mark. The grid line in the report says e.g. `WORLD average; datacenter location unknown`.

## Alternatives Considered

- **Keep Electricity Maps.** Rejected on cost, on fragility, and on key friction. Users start the extension and want a number immediately; a paid key conflicts with that.
- **Use the user's grid.** Rejected because it is wrong. A US caller querying Mistral has French grid intensity, not US. The original ladder conflated caller location with compute location.
- **Guess a region for multi-region providers.** Rejected: the centralising rule is _do not be more specific than the evidence_. A `us-east-1` provider spans coal-heavy PJM and nuclear-heavy NYIS; pretending to know is worse than admitting we don't.
- **WattTime marginal intensity.** Listed under Consequences as future work. WattTime is the right answer for _causal_ attribution ("this request added X") rather than _average_ attribution ("this draw came from a grid mix at X"). The current reports are average attribution; switching needs a UI design and a separate API key.

## Consequences

- Live intensities are **free** for `GB` and the eight US BAs.
- A provider estimate (e.g. `Mistral → FR`) presents a moderate widen; `WORLD` uses the full clean→coal-heavy band — the inverse of precision: the wider the band, the less we claim to know.
- **Future live providers** plug into `src/grid.ts` without touching the formula or `src/datacenter.ts`. A new provider simply adds a row to the table.
- **Marginal-intensity attribution** remains future work. WattTime is the canonical provider; the hook point is `src/grid.ts` `getGridIntensity` because everything funnels through it.
- The report contract now exposes `gridSource` (`live` / `static` / `unknown`) and `region` (the resolved region key) explicitly. Users can grep either of them out of a session for QA.
