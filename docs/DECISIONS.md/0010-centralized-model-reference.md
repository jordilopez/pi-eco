# ADR-0010: `docs/MODEL.md` as the centralized formula and evidence reference

## Status

Accepted

## Date

2026-10-19

## Context

By the time the water model landed, the project's numbers were defined across seven modules
(`models.ts`, `grid.ts`, `estimator.ts`, `water.ts`, `comparisons.ts`, `providers.ts`,
`datacenter.ts`) with a mix of comment styles and, more importantly, **no single place that said
where each constant came from**. A reader could see that `DECODE_FLOPS_PER_JOULE = 5.0e10` but
not whether it was measured, derived from a datasheet, or pulled from the air — and the answer
differed per constant.

Worse, the in-file comments had accumulated defects that only became visible when the constants
were read side by side: an arithmetic slip in the prefill derivation (fixed in
[ADR-0009](0009-energy-uncertainty-band-revision.md)), a decode constant whose stated meaning did
not match its value, and an uncertainty band that did not cover the error sources it claimed to.
None of these were caught by tests, because tests verify the code's behaviour, not the honesty of
its documentation.

## Decision

- **Add `docs/MODEL.md`** as the single reference for every formula and constant, covering the
  full token → FLOPs → joules → facility-kWh → CO2e/water chain, uncertainty propagation, the
  model-parameter resolution rules, the comparison anchors, and a per-scenario error budget.
- **Tier every constant by provenance**, so the reader can tell evidenced from assumed:

  | Tier | Meaning |
  | ---- | ------- |
  | **physics** | exact by definition (`JOULES_PER_KWH`) |
  | **derived** | arithmetic from a published hardware spec |
  | **literature range** | brackets a value reported in published sources |
  | **judgment** | a defensible engineering choice with no direct citation |
  | **placeholder / guess** | known to be weak; labelled in the output |

- **State the honesty note explicitly.** The reference names research *areas* in its reading list
  rather than claiming verified citations, and says that judgment-tier constants should be traced
  to a specific paper or datasheet before any external claim.
- **Record known defects in the document rather than smoothing them over** — the water band's
  missing energy term, the excluded model-size uncertainty, the withdrawal-vs-consumption
  distinction.
- **Add an `AGENTS.md` convention:** when a constant, formula, or data table changes,
  `docs/MODEL.md` is updated in the same commit.
- **Link it from the README** Architecture section so it is reachable.

## Alternatives Considered

- **Inline comments only.** Rejected: they cannot express the error budget, the cross-module
  view, or the provenance tiers, and they had already drifted into inconsistency.
- **One README per module.** Rejected: fragments the view. The value here is being able to read
  every constant side by side and spot the inconsistencies — which is exactly how the defects
  above were found.
- **Generate the reference from the code.** Rejected for now: the constants are already exported
  and could be extracted, but the provenance tiers and error budget are judgement that does not
  live in the code. Generation would produce the numbers without the reasoning.
- **Fold it into the ADR directory.** Rejected: ADRs are dated decisions that are never edited;
  this reference is living documentation that changes with every constant.

## Consequences

- One more document to keep in sync with the code, enforced by convention in `AGENTS.md`.
- The document is deliberately honest about its own weak spots, which makes it useful for review
  and for anyone deciding how much to trust a printed figure.
- It has already paid for itself: writing it surfaced the prefill arithmetic slip, the decode
  semantic error, and the narrow energy band, all of which are now fixed.
- **It does not replace tests.** It documents intent and evidence; the colocated tests under
  `test/` still verify behaviour. A change to a formula needs both.
