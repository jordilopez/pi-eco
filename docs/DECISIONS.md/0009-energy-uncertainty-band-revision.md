# ADR-0009: Revise the energy uncertainty band and the decode-constant semantics

## Status

Accepted (supersedes the energy-band and decode-constant portions of [ADR-0002](0002-first-principles-flops-co2e.md); the first-principles approach itself remains in force)

## Date

2026-10-19

## Context

[ADR-0002](0002-first-principles-flops-co2e.md) fixed the energy uncertainty band at
`ENERGY_LOW_FACTOR = 0.4` / `ENERGY_HIGH_FACTOR = 2.5` — roughly 6× on energy alone — and
described the decode constant as simply "memory-bandwidth-bound". Neither number had ever been
derived bottom-up; both were plausibility tags chosen when the model was first wired.

Two things surfaced while writing [docs/MODEL.md](../MODEL.md):

1. **The decode constant's meaning was undocumented and, as written, wrong.** The comment
   claimed a single-stream memory-bound figure, but the arithmetic does not support that. For a
   dense model, decode reads ~2N bytes (BF16 weights) and performs 2N FLOPs per token, i.e. an
   arithmetic intensity of ~1 FLOP/byte. The single-stream ceiling is therefore `BW / TDP`,
   which on an H100 SXM5 (3.35 TB/s HBM3, 700 W) is ≈ 4.8e9 FLOPs/J — about **10× below** the
   shipped 5.0e10. The gap is batched decode: batching *B* concurrent sequences amortizes the
   weight read (FLOPs become 2*NB* while bytes stay 2N), so `η ≈ B × BW / TDP`, and 5.0e10
   corresponds to an **effective decode batch of ~10 at full TDP**. The constant is a
   *throughput* figure, not a *single-stream* one.

2. **The band did not cover the error sources it claimed to.** Enumerating them bottom-up:

   | Source | Prefill envelope | Decode envelope |
   | ------ | ---------------- | --------------- |
   | Hardware class (A100 → B200) | ≈ 0.55× – 2× | ≈ 0.55× – 2× |
   | Effective batch size | n/a (compute-bound) | **0.1× – 3×** (linear in *B*) |
   | Quantization | ≈ 0.7× – 1.3× | **0.5× – 4×** (bytes per token) |
   | Context length (KV-cache bytes) | small | **drags effective intensity down** |
   | Below-TDP power draw during the memory-bound phase | small | ≈ 1.4× |
   | **Corner-to-corner** | ≈ 0.3× – 3× | **≈ 0.05× – 17×** |

   For chat-style traffic (roughly 1/6 prefill, 5/6 decode by energy), the combined corner-to-
   corner envelope is ≈ 0.1× – 14.5× of central. A "typical 95%" trimming lands at ≈ 0.3× – 5×.
   The shipped 0.4× – 2.5× band corresponded to an optimistic-90% framing and was roughly **4×
   too narrow on the high side** for the workload that dominates this extension's output.

## Decision

- **Widen the band** to `ENERGY_LOW_FACTOR = 0.3`, `ENERGY_HIGH_FACTOR = 5.0` — the typical-95%
  envelope, ≈ 17× on energy alone. The **central estimate is unchanged**; only the printed range
  widens.
- **Document the decode constant as a throughput figure.** Its comment now carries the full
  derivation, the effective-batch result (`B ≈ 10`), and the four things it moves with (batch
  size, KV-cache length, quantization, below-TDP power), closing with "treat as ±3×".
- **Correct the prefill comment's arithmetic.** It previously read "~5e12 FLOPs/s at ~700 W, i.e.
  ~7e11 FLOPs/J" — which is off by two orders of magnitude (5e12/700 ≈ 7e9). The correct H100
  figure is ≈ 9.9e14 FLOPs/s dense BF16 → ≈ 1.4e12 FLOPs/J at peak, and the constant 2.5e11 is
  ≈ 18% of that. The constant itself was unchanged; only the worked example was wrong.
- **Calibrate for typical-95%, not worst corner.** Worst-corner scenarios (single-stream decode +
  FP32 + very long context, or H200 + 4-bit + heavy batching) can sit outside the band; this is
  documented rather than modelled.
- **State that the band remains a lower bound for `estimated`-confidence models.** The
  heuristic-tagged active-parameter count ([ADR-0002](0002-first-principles-flops-co2e.md),
  `src/models.ts`) is a separate, unfolded error source.

## Alternatives Considered

- **Keep `0.4` / `2.5`.** Rejected: it is demonstrably too narrow on the high side for
  decode-heavy traffic, and the extension would keep printing ranges it cannot defend.
- **Full 99% envelope (`0.15` / `10`).** Rejected: it makes every report visibly unreadable for
  the common case in order to cover corners that are rare and can be documented instead. The
  typical-95% band is the honest compromise between coverage and legibility.
- **Document the narrow band as a known limitation and ship it anyway.** Rejected: a defect that
  is cheap to fix should be fixed, not enshrined.
- **Per-workload bands (prefill-heavy vs decode-heavy).** Considered and deferred: it needs a
  workload classifier we do not have, and it would make the printed range depend on a guess about
  traffic shape rather than on measurable inputs.
- **Fold model-size uncertainty into the same band.** Rejected for now: it would conflate two
  independent error sources behind one multiplier and hide the `modelConfidence` signal.

## Consequences

- The reported range for a curated open-weight model on a known region is now ≈ 38× wide (was
  ≈ 22×); an unknown-region call can reach ≈ 250×. This is the intended effect: the range is the
  claim.
- **Relative comparisons are unchanged.** The central estimate does not move, so cross-model and
  cross-region comparisons remain valid.
- Decode is now documented as the **weakest link** in the chain, both in the code comment and in
  [docs/MODEL.md](../MODEL.md) §5.
- **Two known gaps remain, recorded rather than hidden:** the water band does not re-apply the
  energy band (so it is narrower than it should be relative to carbon — see
  [ADR-0008](0008-prompt-water-estimation.md)), and the printed range still excludes model-size
  uncertainty for heuristic-tagged closed models.
- Any future change to the band or the efficiency constants is a one-line edit plus a new ADR;
  [docs/MODEL.md](../MODEL.md) must be updated in the same commit.
