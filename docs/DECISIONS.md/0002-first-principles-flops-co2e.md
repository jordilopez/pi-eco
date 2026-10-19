# ADR-0002: CO2e from first principles using 2 × N_active FLOPs per token

## Status

Accepted (the energy-band and decode-constant portions are **superseded by [ADR-0009](0009-energy-uncertainty-band-revision.md)**; the first-principles approach itself remains in force)

## Date

2026-10-16

## Context

We need a `tokens → CO2e` model that works without per-request telemetry and without trusting vendor self-reports. Two approaches are common in the literature:

1. **ML-based predictors** (LMArena, EcoLogits) trained on vendor-published numbers. Opaque; embeds vendor-specific assumptions.
2. **First-principles FLOPs × efficiency × PUE × grid intensity.** Inputs and constants are visible in-file.

The data-quality story for (1) is also weak: per-request energy numbers are not published for closed frontier models, and benchmarks like `ml-energy-benchmark` cover a narrow set. Readers of our report need to understand where the number came from.

## Decision

- Compute kWh from first principles:
  - `FLOPs/token = 2 × N_active_params`
  - Prefill (compute-bound): `PREFILL_FLOPS_PER_JOULE = 2.5e11`
  - Decode (memory-bandwidth-bound): `DECODE_FLOPS_PER_JOULE = 5.0e10`
  - Cache read: `CACHE_READ_FACTOR = 0.1` (≈ 10% of prefill cost)
  - Cache write: `CACHE_WRITE_FACTOR = 1.25` (≈ 25% over prefill cost)
- Data-center overhead: `PUE` default `1.2`, range `1.1`–`1.5`.
- Energy uncertainty band: `ENERGY_LOW_FACTOR = 0.4`, `ENERGY_HIGH_FACTOR = 2.5` (one order of magnitude overall). **Widened to `0.3`/`5.0` by [ADR-0009](0009-energy-uncertainty-band-revision.md).**
- **Always report a range** (central + low/high). A single-number CO2e figure is wrong by definition here.
- Math lives in `src/estimator.ts`. Pure, no I/O.
- Embodied emissions are opt-in (`includeEmbodied: true`) and reported separately (default `3 gCO2e` per million tokens for a shared H100-class fleet; training amortization omitted as noise at per-prompt scale).

## Alternatives Considered

- **Per-request ML predictor (EcoLogits).** Rejected: requires library hooks into specific serving stacks (Anthropic, OpenAI SDKs) and produces numbers the report cannot explain; we cannot extend it for new models.
- **Single combined efficiency for prefill + decode.** Rejected: prefill and decode differ by ~5× on modern accelerators and ~5× in real serving. Hiding that difference hides the dominant cost (decode) for chat-style traffic.
- **`2 × N` without MoE awareness.** Rejected: for MoE models the routed experts are the active parameters; using total params inflates the estimate by 10–30×. ADR-0005's pure-module boundary and the model-resolution rules in `src/models.ts` exist to keep this honest.

## Consequences

- Numbers are reproducible from constants; anyone can audit the math against an H100-class accelerator spec sheet.
- Constants sit at the top of `src/estimator.ts` with rationale comments; future bumps (Blackwell-class) are one-line edits + ADR.
- The reported band is _intentionally wide_: it carries the hardware, batching, utilization, PUE, and grid intensity uncertainty rather than hiding any one of them behind a single factor.
- New accelerators need updated efficiency constants, not a re-trained model.
