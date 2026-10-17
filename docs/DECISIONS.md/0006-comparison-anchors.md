# ADR-0006: Order-of-magnitude anchor comparisons

## Status

Accepted

## Date

2026-10-16

## Context

Reported grams are not useful to most users; "53 mg CO2e" is not a frame people carry. Asking them to internalize a number like that is asking too much. The standard practice in the LCA space is to attach a familiar anchor (a smartphone charge, a kettle boil, a kilo of cheeseburger). It still isn't a measurement, but it gives the reader something to compare against.

Two design choices matter:

- **Pick one anchor per figure**, not a class breakdown. The reader doesn't want a small report.
- **Stay readable across magnitudes.** A 0.01 g request, a 50 g prompt, and a 5 000 g batch sit three orders of magnitude apart; one anchor table needs to cover all of them.

## Decision

- `src/comparisons.ts` ships a sorted anchor table:
  - Google search ≈ `0.2 g`
  - Smartphone charge ≈ `6 g`
  - Boiled kettle (1 L) ≈ `45 g`
  - Streaming video (1 hour) ≈ `50 g`
  - Petrol-car driving ≈ `170 g/km`
  - Pizza baked ≈ `250 g`
  - Load of laundry ≈ `500 g`
  - Cheeseburger ≈ `3000 g`
- `describeImpact(grams)` picks whichever anchor's _quantity_ lands nearest 1 on a log scale of `figure / anchorUnits`. That keeps the phrasing readable from micrograms to kilograms without re-tuning.
- `formatEstimate` and `formatSessionReport` both include an "About the same as:" line. The footer shows a compact form (`≈ 1 h streaming`).
- Anchors are order-of-magnitude **intuition aids, not measurements**. The README documents the per-unit values plus that caveat, and `AGENTS.md` forbids single-number claims without a band.

## Alternatives Considered

- **Curated mapping per model class (per 1 M tokens of Llama 70B ≈ a kettle).** Rejected: users want one anchor per figure, not a class breakdown; mapping the same prompt to different anchors depending on `model` is more confusing than informative.
- **Local LCA-derived anchors.** Rejected as the v1 surface — would require per-region figures and the marginality question is unresolved.
- **No anchor.** Rejected because the raw grams are not usable for the intended audience.

## Consequences

- The "About the same as" line ships by default in every user-visible surface. It's part of the report contract.
- Refreshing the anchor table is part of keeping the model honest; the per-unit numbers are documented in the README so anyone can sanity-check them.
- The log-scale picker means the line stays grammatical at any magnitude; we don't need a separate "small unit" / "big unit" branch.
