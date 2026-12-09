# pi-eco — Formulas and Scientific Basis

This document is the single reference for **every formula and constant** the
extension uses, with the evidence (or the explicit absence of it) behind each
one. It is written to be auditable: if a number here disagrees with the code,
the code is wrong.

Read alongside:

- [ADR-0002](DECISIONS.md/0002-first-principles-flops-co2e.md) — why the energy
  model is first-principles rather than a trained predictor.
- [ADR-0003](DECISIONS.md/0003-static-grid-table.md) / [ADR-0007](DECISIONS.md/0007-free-grid-providers-datacenter-region.md)
  — the grid carbon table and its live providers.
- [ADR-0008](DECISIONS.md/0008-prompt-water-estimation.md) — the water model.

> **The single most important sentence in this document:** every figure pi-eco
> produces is an **order-of-magnitude estimate with a range**, not a
> measurement. The central value is a plausibility anchor. The range is the
> claim.

---

## 1. Pipeline overview

```
tokens ──► FLOPs ──► joules ──► compute kWh ──► facility kWh ──┬──► × grid carbon intensity ──► gCO2e
                                                               │
                                                               └──► × (WUE + grid water)   ──► litres
                                                                                                     │
                    tokens ──► × embodied g/token (opt-in) ───────────────────────────────────────► + gCO2e
```

Everything upstream of the two multipliers is pure arithmetic. The uncertainty
enters at four points: the token→FLOPs conversion (model size), the
FLOPs→joules conversion (hardware efficiency), the PUE multiplier (facility),
and the two intensity multipliers (grid).

---

## 2. Notation

| Symbol | Meaning | Unit |
| ------ | ------- | ---- |
| $N_{act}$ | active parameters per forward pass (not total) | billions (B) |
| $T_{in}$ | non-cached input tokens | tokens |
| $T_{out}$ | generated tokens | tokens |
| $T_{cr}$ | input tokens served from prompt cache | tokens |
| $T_{cw}$ | input tokens written to prompt cache | tokens |
| $E_{comp}$ | compute energy, before facility overhead | kWh |
| $E_{fac}$ | facility energy, after PUE | kWh |
| $\mathrm{PUE}$ | power usage effectiveness | dimensionless |
| $CI$ | grid carbon intensity | gCO2e/kWh |
| $WUE$ | water usage effectiveness (on-site cooling) | L/kWh |
| $GWI$ | grid water intensity (off-site, thermoelectric) | L/kWh |

Physical constant: $1\ \mathrm{kWh} = 3.6 \times 10^{6}\ \mathrm{J}$.

---

## 3. Stage 1 — Tokens

No model. Token counts come from the pi runtime's usage records, aggregated per
model by `src/session.ts`. Cache reads and writes are counted separately
because they are cheaper and more expensive respectively than a cold prefill
(§6).

The session total is a **branch-aware sum**: entries before the most recent
`/carbon reset` marker are discarded, so navigating the session tree in `/tree`
also reverts the counter.

---

## 4. Stage 2 — FLOPs per token

**Formula**

$$
\mathrm{FLOPs/token} = 2 \times N_{act} \times 10^{9}
$$

**Basis**

A transformer forward pass is dominated by matrix multiplies. Each multiply-
accumulate is 2 floating-point operations (one multiply, one add). For a dense
model, each token touches every parameter exactly once, so the forward pass
cost is $2N$ FLOPs for $N$ parameters. This is the standard convention in the
LLM energy literature and is a **derived** result, not an estimate.

**The MoE caveat.** For a mixture-of-experts model only the *routed* experts are
active, so $N_{act} \ll N_{total}$. Using total parameters inflates the estimate
by 10–30× for models like DeepSeek-V3 (37 B active of 671 B total) or
Mixtral-8x7B (12.9 B active of 46.7 B total). This is why `src/models.ts`
resolves *active* parameters and why the curated table exists.

**What is excluded:** attention's quadratic term. For context lengths below
roughly 32 k tokens it is a small correction to the $2N$ term; at very long
context it is not, and the model will under-count. This is a known, documented
omission.

---

## 5. Stage 3 — Joules

**Formulas**

$$
E_{prefill} = T_{eff} \times \frac{2 N_{act} \times 10^9}{\eta_{prefill}}
\qquad
E_{decode} = T_{out} \times \frac{2 N_{act} \times 10^9}{\eta_{decode}}
$$

with $\eta_{prefill} = 2.5 \times 10^{11}$ FLOPs/J and
$\eta_{decode} = 5.0 \times 10^{10}$ FLOPs/J.

**Why prefill and decode differ.** Prefill processes many tokens in parallel and
is compute-bound: the accelerator's tensor cores saturate. Decode generates one
token at a time and must stream the entire weight matrix from HBM for each
token; it is memory-bandwidth-bound, and the tensor cores idle waiting for
data. Empirically decode achieves a several-times lower effective FLOPs/J. This
split is the single most important structural choice in the energy model
(ADR-0002), because for chat-style traffic decode dominates total energy.

### Derivation of the prefill constant (compute-bound)

Prefill is limited by tensor-core throughput, so the ceiling is peak FLOPs
over TDP, discounted by an assumed model-flop-utilization (MFU):

| Quantity | H100 SXM5 value | Source |
| -------- | --------------- | ------ |
| Dense BF16 tensor throughput | $\approx 9.9 \times 10^{14}$ FLOPs/s | NVIDIA H100 datasheet (989 TFLOPS dense) |
| TDP | 700 W | NVIDIA H100 datasheet |
| **Peak efficiency** | $\approx 1.4 \times 10^{12}$ FLOPs/J | $9.9\times10^{14} / 700$ |
| $\eta_{prefill}$ | $2.5\times10^{11}$ | $\approx 18\,\%$ of peak |

### Derivation of the decode constant (memory-bound)

Decode is **not** MFU-limited — the tensor cores idle — so the prefill
reasoning does not apply. The right ceiling is bandwidth, and it is worth
showing the arithmetic because the shipped value is ~10× the naive one.

Per decoded token, a dense model of $N$ parameters must stream the whole
weight matrix from HBM (weights are read once and used once):

| Quantity | Expression | H100 SXM5 |
| -------- | ---------- | --------- |
| Bytes read per token | $2N$ (BF16) | — |
| FLOPs per token | $2N$ | — |
| **Arithmetic intensity** | $2N / 2N = 1$ | 1 FLOP/byte |
| HBM3 bandwidth | $\mathrm{BW}$ | 3.35 TB/s |
| Single-stream ceiling | $\mathrm{BW}/\mathrm{TDP}$ | $3.35\times10^{12}/700 \approx 4.8\times10^{9}$ FLOPs/J |

That ceiling is ~50× below the shipped decode constant. The gap is **batched
decode**. Serving runs concurrent sequences, and batching $B$ requests
amortises the weight read across the batch: FLOPs become $2NB$ while bytes
stay $2N$, so arithmetic intensity rises to $B$ FLOPs/byte and

$$
\eta_{decode} \approx \frac{B \times \mathrm{BW}}{\mathrm{TDP}}
$$

Setting $\eta_{decode} = 5.0\times10^{10}$ therefore corresponds to an
effective decode batch of $B \approx 10$ at full TDP:

$$
B = \frac{5.0\times10^{10} \times 700}{3.35\times10^{12}} \approx 10.4
$$

**This is a throughput figure, not a single-stream one.** It is the
least-supported constant in the model, because it moves with:

- **batch size** — linear in $B$; a batch of 1 would be ~10× lower;
- **context length** — KV-cache reads add bytes without adding FLOPs,
  pushing the effective arithmetic intensity down as context grows;
- **quantisation** — 8-bit or 4-bit weights halve/quarter the bytes per
  token, raising the ceiling by the same factor;
- **power draw** — the memory-bound phase runs well below the 700 W TDP, so
  the real efficiency is higher than this formula suggests.

Treat it as **±3×**.

**Provenance tier:** both constants are **judgment** values anchored on
**derived** hardware specs. The prefill MFU and the decode effective batch are
not measured for any specific deployment and are not cited to a paper.

**Cross-model scaling.** The constants assume H100-class hardware. Rough
sensitivity for the same workload:

| Accelerator | Approx. dense BF16 | Relative $\eta$ |
| ----------- | ------------------ | --------------- |
| A100 SXM | 312 TFLOPS @ 400 W | ≈ 0.55× |
| H100 SXM | 989 TFLOPS @ 700 W | 1.00× |
| H200 | ≈ H100 compute, higher BW | ≈ 1.0–1.2× (decode-heavy) |
| B200 / Blackwell | ≈ 2× H100 (class) | ≈ 2× |

A single pair of constants therefore carries a **±2× band** purely from
hardware choice, and the decode constant carries a further **±3×** from batch
size and context length (§5). Both are folded into the energy band (§11), not
modelled per-accelerator. The decode term is the larger contributor and the
weakest link in the chain.

---

## 6. Stage 3b — Cache adjustment

**Formula**

$$
T_{eff} = T_{in} + T_{cr} \times 0.1 + T_{cw} \times 1.25
$$

**Basis**

A prompt-cache hit skips the prefill recomputation for the cached prefix, so a
cached token costs roughly 10 % of a cold prefill token
(`CACHE_READ_FACTOR = 0.1`). Writing to the cache performs the prefill *and*
stores the key/value tensors, costing roughly 25 % more
(`CACHE_WRITE_FACTOR = 1.25`).

**Provenance tier:** **judgment.** Both factors are plausible engineering
estimates. They are not measured, and the true ratios depend on the serving
stack, cache granularity, and prefix length. At typical chat cache-hit rates
this term is a modest correction, so the error contribution is small — but it
is not zero.

---

## 7. Stage 4 — Facility energy

**Formula**

$$
E_{fac} = E_{comp} \times \mathrm{PUE}
\qquad\text{where}\qquad
E_{comp} = \frac{E_{prefill} + E_{decode}}{3.6\times10^{6}}
$$

**Basis**

PUE is the ratio of total facility power to IT-equipment power. It covers
cooling, power distribution losses, lighting, and everything else in the
building. It is an industry-standard metric.

| Constant | Value | Provenance |
| -------- | ----- | ---------- |
| `DEFAULT_PUE` | 1.2 | **literature range**, mid-point |
| `PUE_LOW` | 1.1 | best-in-class hyperscaler |
| `PUE_HIGH` | 1.5 | older / less efficient fleet |

**Basis for the range:** hyperscalers have published trailing-twelve-month PUE
around 1.1–1.2 in recent years; the global fleet average sits higher, and
older on-premise stock runs 1.4–1.8. A single default of 1.2 is a reasonable
central value; the honest statement is that a *specific* datacenter can be
anywhere in 1.1–1.5.

**Note:** PUE is applied to *all* energy, including the energy that becomes the
compute itself. This is correct — PUE is defined against total IT load.

---

## 8. Stage 5 — Carbon

**Formula**

$$
\mathrm{CO_2e\ (g)} = E_{fac} \times CI
$$

where $CI$ is the grid carbon intensity of the **datacenter's** grid, in
gCO2e/kWh.

**The location problem.** The grid term must be the grid the *model* runs on,
not the user's. pi exposes a provider id but no datacenter location. The
resolution ladder (`src/datacenter.ts`) is:

1. explicit `datacenterRegion` argument;
2. configured region (flag / env);
3. provider hint — local providers use the machine's grid; a few single-region
   providers get a labelled estimate (DeepSeek, MiniMax → `CN`; Mistral → `FR`);
4. otherwise `WORLD` with the widest band.

Multi-region providers (OpenAI, Anthropic, Google, OpenRouter) are deliberately
**not guessed** — a wrong specific zone is worse than an honest wide range.

**Average vs marginal.** The shipped values are *average* intensity: "this
request consumed X of the grid mix". The causally correct figure is *marginal*
intensity: "this request caused X additional generation". Marginal intensity can
be several times higher or lower depending on the hour and the merit order.
WattTime or Electricity Maps are the standard providers. **Not implemented.**

**Data table:** `GRID_TABLE` in `src/grid.ts`, ~70 regions, annual averages from
Ember / IEA ~2023 (ADR-0003). Sub-national Electricity Maps zones are included
for US balancing authorities.

| Grid archetype | Representative value | Sanity check |
| -------------- | -------------------- | ------------ |
| Hydro / nuclear dominant | `CA-QC` 30, `NO` 30, `SE` 40, `FR` 60 | consistent with low-carbon generation |
| Mixed European | `DE` 350, `GB` 230, `ES` 190 | consistent with Ember annual averages |
| Gas-heavy | `US` 380, `MX` 420 | consistent with EIA state data |
| Coal-heavy | `PL` 660, `ZA` 700, `IN` 630 | consistent with high coal share |
| World average | `WORLD` 480 | Ember global average |

### Unknown-location band

When the datacenter location is unknown, the range is widened to
**100–650 gCO2e/kWh** (`UNKNOWN_DATACENTER_LOW/HIGH`), spanning Nordic hydro to
coal-heavy grids. This is the honest expression of "we don't know where this
ran".

### Provider-estimate band

When the location is a labelled estimate (not explicit), the resolved band is
widened by **0.6× / 1.6×** (`PARTIAL_LOW_FACTOR` / `PARTIAL_HIGH_FACTOR` in
`index.ts`). These are **judgment** values chosen to reflect one tier of
location uncertainty.

### Live providers

| Region | Provider | Key | Provenance |
| ------ | -------- | --- | ---------- |
| `GB` | National Grid ESO `api.carbonintensity.org.uk` | none | live, hourly |
| US BAs (`CISO`, `NYIS`, `ISNE`, `PJM`, `MISO`, `SOCO`, `ERCO`, `PACW`) | EIA v2 `api.eia.gov` | `EIA_API_KEY` | live, hourly, composited from fuel mix |

The EIA path computes a composite intensity from the latest hour's generation
by fuel type:

$$
CI_{live} = \frac{\sum_f G_f \times EF_f}{\sum_f G_f}
$$

with $G_f$ generation by fuel and $EF_f$ the combustion emission factor
(`EIA_FUEL_EF_G_PER_KWH`, gCO2e/kWh):

| Fuel | Code | $EF_f$ |
| ---- | ---- | ------ |
| Coal | `COW` | 950 |
| Natural gas | `NG` | 430 |
| Nuclear | `NUC` | 12 |
| Oil | `OIL` | 700 |
| Biomass | `BIO` | 230 |
| Hydro | `WAT` | 24 |
| Wind | `WND` | 11 |
| Solar | `SUN` | 48 |
| Geothermal | `GEO` | 38 |
| Other | `OTH` | 500 |

**Provenance tier:** fuel emission factors are **literature** values (life-cycle
or combustion factors from standard inventories); the specific table is not
cited inline and should be verified against an EPA/IPCC inventory before formal
publication.

---

## 9. Stage 6 — Water

**Formula**

$$
\mathrm{water\ (L)} = E_{fac} \times \left( WUE + GWI \right)
$$

This is a **linear multiplier on the same facility energy** the carbon term
uses. It adds no new upstream data; it adds one new table and one new constant
group. See ADR-0008.

### 9.1 On-site term — WUE

Water Usage Effectiveness: litres of water consumed (evaporated or otherwise
lost to the site) per kWh of IT load.

| Constant | Value | Interpretation | Provenance |
| -------- | ----- | -------------- | ---------- |
| `WUE_DEFAULT_L_PER_KWH` | 1.0 | mixed-fleet central | **judgment** |
| `WUE_LOW_L_PER_KWH` | 0.3 | sealed / liquid-cooled (Microsoft-class) | **literature range** |
| `WUE_HIGH_L_PER_KWH` | 2.0 | traditional chilled-water, warm climate | **literature range** |

**Why the band is wide.** WUE is site- and season-specific. A sealed
liquid-cooled facility can approach 0.1–0.3 L/kWh; an evaporative-cooled
facility in a hot, dry climate can exceed 2 L/kWh. Per-datacenter WUE is almost
never published per-model, so the on-site term is always
`confidence: 'estimated'`.

### 9.2 Off-site term — grid water intensity

Thermoelectric generation evaporates cooling water. The intensity depends on
the fuel mix:

| Fuel | Approx. consumption (L/kWh) | Notes |
| ---- | --------------------------- | ----- |
| Coal | 1.5 – 2.0 | once-through or evaporative cooling |
| Nuclear | 1.4 – 2.5 | large cooling load; varies by reactor |
| Natural gas (CCGT) | 0.4 – 1.0 | combined cycle is more efficient |
| Hydro (reservoir) | 0 – 1.0+ | reservoir evaporation is real but contested |
| Wind / solar PV | ≈ 0 | no cooling water |
| Solar CSP | 1.0 – 2.0 | wet-cooled only |

**Source:** the fuel-level factors follow Macknick et al. (2012, NREL)
operational water consumption factors, mapped to regional averages from public
utility data and World Bank ESMAP figures (per the comment in `src/grid.ts`).
The per-region values in `GRID_WATER_TABLE` are **not** individually cited and
carry a **±50 % band** (`GRID_WATER_LOW/HIGH_FACTOR`).

Representative encoded values:

| Region | `GRID_WATER_TABLE` | Why |
| ------ | ------------------ | --- |
| `CA-QC`, `NO` | 0.05 | run-of-river hydro — negligible evaporation |
| `SE`, `NZ` | 0.1 | hydro / geothermal dominant |
| `US-NW-PACW` | 0.2 | hydro-heavy |
| `FR`, `BE` | 1.4 – 1.5 | nuclear-heavy, evaporative cooling |
| `PL`, `CN`, `IN`, `CA-AB`, `ZA` | 1.6 – 1.8 | coal-heavy |
| `WORLD` | 1.5 | global mix average |

**Unknown-location band:** 0.1 – 2.5 L/kWh
(`UNKNOWN_DATACENTER_WATER_LOW/HIGH`).

**No live provider exists.** Unlike carbon, there is no free hourly API
publishing per-region water intensity. The static table is used everywhere.

### 9.3 What is deliberately excluded

- **Withdrawal vs consumption.** The model reports *consumed* water
  (evaporated/lost). *Withdrawn* water is 5–50× larger and returns to the
  watershed. Mixing them is a common and misleading error.
- **Water stress.** Volume is not scarcity. 1 L in Quebec and 1 L in Arizona
  are not equivalent. A proper treatment needs a WRI Aqueduct water-stress
  overlay; out of scope (ADR-0008).
- **Embodied hardware water.** Manufacturing water exists; per-prompt
  amortisation is noise at this scale, matching the embodied-carbon decision.

---

## 10. Stage 7 — Embodied carbon (opt-in)

**Formula**

$$
\mathrm{CO_2e_{embodied} (g)} = \frac{T_{total}}{10^6} \times 3
$$

with `DEFAULT_EMBODIED_G_PER_MILLION_TOKENS = 3`.

**Basis:** amortise the manufacturing emissions of an H100-class accelerator
over a shared fleet's lifetime token throughput. **Provenance tier:**
**judgment / placeholder.** This is a rough figure, reported **separately** from
the total and excluded by default. Training amortisation is omitted entirely —
at per-prompt scale it is below the noise floor.

---

## 11. Uncertainty propagation

The reported range is the product of three independent bands:

$$
\mathrm{CO_2e_{low}} = E_{comp} \times 0.3 \times \mathrm{PUE}_{low} \times CI_{low}
$$

$$
\mathrm{CO_2e_{high}} = E_{comp} \times 5.0 \times \mathrm{PUE}_{high} \times CI_{high}
$$

| Band | Low | High | Source |
| ---- | --- | ---- | ------ |
| Energy (`ENERGY_LOW/HIGH_FACTOR`) | 0.3× | 5.0× | hardware + MFU + batch size + quant + context; see §5 |
| PUE | 1.1 | 1.5 | fleet spread (or ±10/15 % around an explicit value) |
| Grid carbon | region band | region band | 0.8×/1.3× known; 100–650 unknown |
| Grid water | 0.5× | 1.5× | per-region uncertainty |
| WUE | 0.3 | 2.0 | cooling-technology spread |

The combined central-to-bound ratio on energy alone is roughly **17×**;
with PUE ≈ 1.4× and a known region's grid ≈ 1.6×, the printed range for a
known-region known-model call spans **~38×**. Multiplied by the unknown-
location grid band (≈ 6.5×) it can reach **~250×**. That worst case reflects
"we do not know what hardware, what batch, what model, what grid zone" — not
a claim that any specific call is at the worst corner. For a specific
curated-model call on a known region, the printed range is closer to the
~38× figure.

> ⚠️ **The band is calibrated for the typical-95% envelope**, not the worst
> corner. Worst-corner scenarios (single-stream decode + FP32 weights + very
> long context, or modern H200 + 4-bit + heavy batching) can sit outside it.
> The band is also a **lower bound on the true uncertainty for
> `estimated`-confidence models**: the heuristic-tagged active-parameter
> count is the additional source not folded in here. See §12 and §14.
> The `modelConfidence` field says `estimated` in that case; **the range is
> a lower bound on the true uncertainty, not a confidence interval.**

### Water range

$$
\mathrm{water_{low}} = E_{fac} \times (WUE_{low} + GWI_{low})
\qquad
\mathrm{water_{high}} = E_{fac} \times (WUE_{high} + GWI_{high})
$$

Note the water band does **not** separately re-apply the energy band in the
current implementation — the facility energy is the central value, and only the
WUE and grid-water terms carry their own bands. This makes the water range
**narrower than it should be** relative to carbon. Documented as a known
limitation.

---

## 12. Model parameter resolution

`src/models.ts` resolves $N_{act}$ in strict priority order:

| Order | Rule | Confidence | Example |
| ----- | ---- | ---------- | ------- |
| 1 | Curated open-weight table | `published` | `llama-3.1-70b` → 70 B |
| 2 | Explicit active-param notation `a…b` | `published` | `qwen3-235b-a22b` → 22 B |
| 3 | MoE notation `NxMb` (assumes top-2) | `estimated` | `8x7b` → 2 × 7 = 14 B |
| 4 | Dense parameter count `Nb` | `estimated` | `70b` → 70 B |
| 5 | Name heuristic | `estimated` | `sonnet` → 40 B |

### The heuristic table — the weakest link

| Pattern | Assumed $N_{act}$ |
| ------- | ----------------- |
| `nano`, `tiny`, `lite`, `flash-lite` | 3 B |
| `mini`, `small`, `flash`, `haiku`, `air` | 10 B |
| `opus`, `ultra`, `max` | 80 B |
| `pro`, `sonnet`, `large`, `plus` | 40 B |
| *(fallback)* | 40 B (`DEFAULT_FRONTIER_ACTIVE_PARAMS_B`) |

**These numbers are not published and are not measured.** Anthropic, OpenAI,
and Google have not disclosed active parameter counts for their frontier
models. The values are **plausibility tags**. A closed model tagged `sonnet →
40 B` could plausibly be a 17 B-active MoE or a dense 70 B, i.e. **±3× in
compute before any other term contributes.**

The MoE parser's top-2 assumption is also a known inaccuracy: DeepSeek-V3/R1
route top-8. Those models are covered by the curated table, but an unfamiliar
`16x3b` id would be parsed as 6 B instead of the correct ~24 B (**4× low**).

---

## 13. Comparison anchors

Anchors convert a figure into intuition. They are **not** part of the model and
do not affect the reported grams; they only pick a familiar reference.

### Carbon anchors (`src/comparisons.ts`)

| Anchor | gCO2e / unit | Provenance |
| ------ | ------------ | ---------- |
| Google search | 0.2 | **contested** — a 2009 figure; later estimates put it near 0.03 |
| Smartphone charge | 6 | literature, reasonable |
| Boiled kettle (1 L) | 45 | literature, reasonable |
| Streaming video (1 h) | 50 | literature, order-of-magnitude |
| Petrol car | 170 /km | combustion stoichiometry, solid |
| Pizza baked | 250 | literature, rough |
| Load of laundry | 500 | literature, rough |
| Cheeseburger | 3000 | life-cycle literature, high variance |

### Water anchors

| Anchor | L / unit |
| ------ | -------- |
| Drop of water | 0.00005 |
| Teaspoon | 0.005 |
| Glass of water | 0.25 |
| Toilet flush | 6 |
| Dishwasher cycle | 12 |
| Short shower | 50 |
| Bath | 150 |

Selection is by nearest quantity on a **log scale**, so the rendered number
stays in a readable range at any magnitude.

---

## 14. Error budget — how much to trust each figure

| Scenario | Realistic accuracy | Why |
| -------- | ------------------ | --- |
| Relative comparison, same grid, same confidence class | **±30 %** | most terms cancel |
| Absolute, curated open-weight model, explicit region | **±2–5× on each side** | armed-energy band plus grid annual-vs-hourly; the central is plausibly ±30 %, but the printed range covers the wider systematic envelope |
| Absolute, closed model (`estimated`) | **±3–10× on each side** | parameter-count guess added to the energy band |
| Absolute, multi-region provider, no region set | **unknowable from the client** | 100–650 gCO2e/kWh band |
| Water, any case | **conditional on central energy; roughly ±3–10×** | WUE guess + grid-water band; energy uncertainty is not reapplied |

**Use it for:** comparing models on the same prompt; comparing regions;
building intuition about scale; spotting that a long cached session is cheaper
than it looks.

**Do not use it for:** reporting a specific prompt's emissions as fact;
compliance or offset accounting; claiming a vendor is "green"; anything where
the difference between 1 mg and 10 mg matters.

---

## 15. References and reading list

**Explicitly encoded in the code:**

- **Ember** / **IEA** — annual average grid carbon intensity, ~2023
  (`GRID_TABLE`).
- **Macknick et al. (2012), NREL** — operational water consumption and
  withdrawal factors for electricity generating technologies
  (fuel-level water factors behind `GRID_WATER_TABLE`).
- **NVIDIA H100 datasheet** — dense BF16 throughput and TDP (basis for the
  prefill/decode efficiency derivation).
- **National Grid ESO** (`api.carbonintensity.org.uk`) and **EIA v2**
  (`api.eia.gov`) — live grid carbon intensity.

**Context literature (informs constant choices; not cited inline):**

- The LLM inference energy literature that establishes the
  $2N$ FLOPs/token convention and prefill-vs-decode asymmetry, and the
  memory-bandwidth-bound nature of decode.
- The datacenter water literature behind WUE ranges (hyperscaler sustainability
  reports; WUE definitions).
- Standard life-cycle inventories for the carbon comparison anchors.

> **Honesty note:** the context list above names research areas, not verified
> citations. Before this document is used for any external claim, each
> **judgment**-tier constant should be traced to a specific paper or datasheet
> and cited inline in the code. Until then, treat the constants as *documented
> engineering choices*, not *evidenced facts*.

---

## Appendix A — Constant index

| Constant | Value | File | Tier |
| -------- | ----- | ---- | ---- |
| `PREFILL_FLOPS_PER_JOULE` | 2.5e11 | `estimator.ts` | judgment (on derived spec) |
| `DECODE_FLOPS_PER_JOULE` | 5.0e10 | `estimator.ts` | judgment (on derived spec) |
| `CACHE_READ_FACTOR` | 0.1 | `estimator.ts` | judgment |
| `CACHE_WRITE_FACTOR` | 1.25 | `estimator.ts` | judgment |
| `DEFAULT_PUE` / `PUE_LOW` / `PUE_HIGH` | 1.2 / 1.1 / 1.5 | `estimator.ts` | literature range |
| `ENERGY_LOW_FACTOR` / `ENERGY_HIGH_FACTOR` | 0.3 / 5.0 | `estimator.ts` | judgment (typical-95% envelope) |
| `DEFAULT_EMBODIED_G_PER_MILLION_TOKENS` | 3 | `estimator.ts` | placeholder |
| `JOULES_PER_KWH` | 3.6e6 | `estimator.ts` | physics |
| `WUE_DEFAULT_L_PER_KWH` | 1.0 | `water.ts` | judgment |
| `WUE_LOW_L_PER_KWH` / `WUE_HIGH_L_PER_KWH` | 0.3 / 2.0 | `water.ts` | literature range |
| `GRID_WATER_LOW_FACTOR` / `GRID_WATER_HIGH_FACTOR` | 0.5 / 1.5 | `water.ts` | judgment |
| `UNKNOWN_DATACENTER_LOW` / `_HIGH` | 100 / 650 | `grid.ts` | judgment (plausible span) |
| `UNKNOWN_DATACENTER_WATER_LOW` / `_HIGH` | 0.1 / 2.5 | `grid.ts` | judgment (plausible span) |
| `UNKNOWN_REGION_LOW` / `_HIGH` | 0.8 / 1.3 | `grid.ts` | judgment |
| `PARTIAL_LOW_FACTOR` / `PARTIAL_HIGH_FACTOR` | 0.6 / 1.6 | `index.ts` | judgment |
| `DEFAULT_FRONTIER_ACTIVE_PARAMS_B` | 40 | `models.ts` | guess |
| Heuristic sizes (3 / 10 / 40 / 80 B) | — | `models.ts` | guess |

**Tier legend**

- **physics** — exact by definition.
- **derived** — arithmetic from a published hardware spec.
- **literature range** — brackets a value reported in published sources.
- **judgment** — a defensible engineering choice with no direct citation.
- **placeholder / guess** — known to be weak; labeled in output.
