/**
 * Prompt carbon-footprint estimator.
 *
 *   CO2e = E_compute(kWh) x PUE x CI_grid(g/kWh) + embodied
 *
 * Compute energy is modelled from first principles: a forward pass costs about
 * 2 x N_active FLOPs per token, divided by the effective FLOPs-per-joule of the
 * serving hardware. Prefill (input) is compute-bound and efficient; decode
 * (output) is memory-bandwidth-bound and several times less efficient per token.
 *
 * This is an order-of-magnitude model, not a measurement. Ranges are wide on
 * purpose: hardware, batching, utilization, PUE, and grid intensity all vary.
 */

import { resolveModelEnergy, type Confidence } from './models.ts';
import { describeImpact, describeWaterImpact } from './comparisons.ts';
import {
  staticGridWaterIntensity,
  GRID_WATER_LOW_FACTOR,
  GRID_WATER_HIGH_FACTOR,
} from './grid.ts';
import { nonNegative } from './numbers.ts';
import { estimateWater, formatVolume, type WaterResult } from './water.ts';

/**
 * Effective prefill efficiency of an H100-class accelerator under real serving
 * load, in FLOPs per joule. H100 SXM5 dense BF16 is ~9.9e14 FLOPs/s at the
 * 700 W envelope, i.e. ~1.4e12 FLOPs/J at 100% utilization. Real serving
 * achieves roughly 18% of peak (batching overhead, kernel gaps,
 * KV-cache bookkeeping), so the effective figure rounds to ~2.5e11.
 */
export const PREFILL_FLOPS_PER_JOULE = 2.5e11;

/**
 * Effective decode efficiency, memory-bandwidth-bound, in FLOPs per joule.
 *
 * Decode emits one token at a time, so the whole weight matrix must stream
 * from HBM for every token: it is bandwidth-bound, not MFU-bound, and the
 * tensor cores idle. Per token a dense model reads ~2N bytes (BF16 weights)
 * and does 2N FLOPs, i.e. an arithmetic intensity of ~1 FLOP/byte. The
 * single-stream ceiling is therefore BW / TDP, which on an H100 SXM5
 * (3.35 TB/s HBM3, 700 W) is ~4.8e9 FLOPs/J.
 *
 * The effective figure is ~10x that because real serving batches concurrent
 * sequences: batching B requests amortizes the weight read across the batch
 * (FLOPs become 2NB while bytes stay 2N), giving B x BW / TDP. So 5.0e10
 * corresponds to an effective decode batch of ~10 at full TDP. This is a
 * throughput figure, not a single-stream one, and is the least-supported
 * constant here: it moves with batch size (linear), context length (KV-cache
 * bytes), quantization (fewer bytes/token), and the below-TDP power draw of
 * the memory-bound phase. Treat as +/-3x.
 */
export const DECODE_FLOPS_PER_JOULE = 5.0e10;

/** Fraction of a full prefill paid when a token is served from the prompt cache. */
export const CACHE_READ_FACTOR = 0.1;

/** Multiplier on prefill cost when writing a token into the prompt cache. */
export const CACHE_WRITE_FACTOR = 1.25;

/** Default data-center Power Usage Effectiveness. */
export const DEFAULT_PUE = 1.2;
/** Fleet-spread band: best-in-class hyperscaler to older / less efficient stock. */
export const PUE_LOW = 1.1;
export const PUE_HIGH = 1.5;

/**
 * Energy uncertainty band applied to the central compute estimate. The band
 * is intentionally asymmetric and broad enough to cover the full
 * physically-defensible envelope, not just hardware-class spread.
 *
 * The low end (0.3) covers modern accelerators + heavy batching + 4-bit
 * quantization + short context: ~3x below central decode (effective batch
 * ~30 instead of 10), prefilled on H200/B200-class hardware.
 *
 * The high end (5.0) covers the worst-corner cases for chat traffic:
 * single-stream decode (effective batch ~1), FP32 weights, long KV cache.
 * For decode-heavy workloads the high side dominates; see docs/MODEL.md
 * section 5 and 11 for the per-component derivation.
 *
 * The combined central-to-bound ratio on energy is roughly 17x. The reported
 * range is a lower bound on the true uncertainty for `estimated`-confidence
 * models (heuristic-tagged active parameter count is the additional source).
 */
export const ENERGY_LOW_FACTOR = 0.3;
export const ENERGY_HIGH_FACTOR = 5.0;

/** Rough embodied-hardware share, gCO2e per million tokens, for a shared H100-class fleet. */
export const DEFAULT_EMBODIED_G_PER_MILLION_TOKENS = 3;

const JOULES_PER_KWH = 3.6e6;

/**
 * Input to the carbon estimate. Every field is optional; the water sub-fields
 * fall back to the static grid-water table for `region` when omitted.
 */
export interface EstimateInput {
  /** Model id used to resolve active parameters. */
  model?: string;
  /** Non-cached input (prefill) tokens. */
  inputTokens?: number;
  /** Generated (decode) tokens. */
  outputTokens?: number;
  /** Input tokens served from the prompt cache. */
  cacheReadTokens?: number;
  /** Input tokens written to the prompt cache. */
  cacheWriteTokens?: number;
  /** Measured accelerator energy in kWh. When set, bypasses the FLOPs model. */
  measuredEnergyKwh?: number;
  /** Data-center PUE. Defaults to {@link DEFAULT_PUE}. */
  pue?: number;
  /** Grid intensity override in gCO2e/kWh. */
  gridIntensity?: number;
  /** Lower bound of grid intensity, gCO2e/kWh. */
  gridLow?: number;
  /** Upper bound of grid intensity, gCO2e/kWh. */
  gridHigh?: number;
  /** Label for the grid region used, for reporting. */
  region?: string;
  /** Provenance of the grid intensity, for reporting. */
  gridSource?: string;
  /** Off-site grid water intensity, L/kWh consumed. Resolved from region when omitted. */
  gridWaterIntensity?: number;
  /** Lower bound for off-site grid water intensity, L/kWh. */
  gridWaterLow?: number;
  /** Upper bound for off-site grid water intensity, L/kWh. */
  gridWaterHigh?: number;
  /** Provenance of the grid water intensity, for reporting. */
  gridWaterSource?: string;
  /** Include the embodied-hardware term. Default false. */
  includeEmbodied?: boolean;
  /** Embodied share, gCO2e per million tokens. */
  embodiedGramsPerMillionTokens?: number;
}

/** Intermediate prefill/decode work split, in tokens and joules. */
export interface EstimateBreakdown {
  /** Effective prefill token count after cache-read/write weighting. */
  prefillTokens: number;
  /** Generated (decode) token count, unweighted. */
  decodeTokens: number;
  /** Energy attributable to prefill, before PUE. */
  prefillJoules: number;
  /** Energy attributable to decode, before PUE. */
  decodeJoules: number;
}

/** Full result of one prompt-level carbon + water estimate. */
export interface EstimateResult {
  model: string;
  activeParamsB: number;
  modelSource: string;
  modelConfidence: Confidence;
  /** Compute energy before PUE, in kWh. */
  computeKwh: number;
  /** Total facility energy after PUE, in kWh. */
  facilityKwh: number;
  pue: number;
  gridIntensity: number;
  region: string;
  gridSource: string;
  /** Central estimate, gCO2e. */
  gramsCO2e: number;
  lowGramsCO2e: number;
  highGramsCO2e: number;
  embodiedGramsCO2e: number;
  /**
   * Water consumed: on-site WUE + off-site grid consumption. Off-site term is
   * zero when no region or grid water intensity was supplied.
   */
  water: WaterResult;
  breakdown: EstimateBreakdown;
  notes: string[];
}

/** Estimate the carbon footprint of a single prompt/response exchange. */
export function estimateCarbon(input: EstimateInput): EstimateResult {
  const inputTokens = nonNegative(input.inputTokens);
  const outputTokens = nonNegative(input.outputTokens);
  const cacheReadTokens = nonNegative(input.cacheReadTokens);
  const cacheWriteTokens = nonNegative(input.cacheWriteTokens);

  const model = resolveModelEnergy(input.model ?? 'unknown');
  const notes: string[] = [];

  // Prefill work: full-cost input, discounted cache reads, premium cache writes.
  const prefillTokens =
    inputTokens +
    cacheReadTokens * CACHE_READ_FACTOR +
    cacheWriteTokens * CACHE_WRITE_FACTOR;
  const flopsPerToken = 2 * model.activeParamsB * 1e9;
  const prefillJoules =
    prefillTokens * (flopsPerToken / PREFILL_FLOPS_PER_JOULE);
  const decodeJoules = outputTokens * (flopsPerToken / DECODE_FLOPS_PER_JOULE);

  let computeKwh: number;
  if (
    typeof input.measuredEnergyKwh === 'number' &&
    Number.isFinite(input.measuredEnergyKwh) &&
    input.measuredEnergyKwh >= 0
  ) {
    computeKwh = input.measuredEnergyKwh;
    notes.push('Energy taken from measuredEnergyKwh; FLOPs model skipped.');
  } else {
    computeKwh = (prefillJoules + decodeJoules) / JOULES_PER_KWH;
  }

  const pue =
    typeof input.pue === 'number' && input.pue > 0 ? input.pue : DEFAULT_PUE;
  const facilityKwh = computeKwh * pue;

  const gridIntensity = nonNegative(input.gridIntensity);
  const gridLow =
    input.gridLow === undefined ? gridIntensity : nonNegative(input.gridLow);
  const gridHigh =
    input.gridHigh === undefined ? gridIntensity : nonNegative(input.gridHigh);

  const gramsCO2e = facilityKwh * gridIntensity;

  // Range: energy uncertainty x PUE band x grid band.
  const pueLow = input.pue ? pue * 0.9 : PUE_LOW;
  const pueHigh = input.pue ? pue * 1.15 : PUE_HIGH;
  const lowGramsCO2e = computeKwh * ENERGY_LOW_FACTOR * pueLow * gridLow;
  const highGramsCO2e = computeKwh * ENERGY_HIGH_FACTOR * pueHigh * gridHigh;

  const totalTokens =
    inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
  const embodiedGramsCO2e = input.includeEmbodied
    ? (totalTokens / 1e6) *
      (input.embodiedGramsPerMillionTokens ??
        DEFAULT_EMBODIED_G_PER_MILLION_TOKENS)
    : 0;

  if (model.confidence === 'estimated') {
    notes.push(
      `Active parameter count for "${model.id}" is estimated: ${model.source}.`,
    );
  }
  if (gridIntensity <= 0) {
    notes.push(
      'No grid intensity supplied; CO2e is zero. Provide a region or gridIntensity.',
    );
  }
  notes.push(
    'Order-of-magnitude estimate; report as a range, not a precise figure.',
  );

  // Water footprint. If the caller did not supply a grid water intensity,
  // fall back to the static table for the same region. A missing region
  // falls back further to the WORLD average, so the off-site term is never
  // zero on this path.
  const resolvedWaterGrid =
    typeof input.gridWaterIntensity === 'number' &&
    Number.isFinite(input.gridWaterIntensity) &&
    input.gridWaterIntensity >= 0
      ? {
          litersPerKwh: input.gridWaterIntensity,
          lowLitersPerKwh:
            input.gridWaterLow ??
            input.gridWaterIntensity * GRID_WATER_LOW_FACTOR,
          highLitersPerKwh:
            input.gridWaterHigh ??
            input.gridWaterIntensity * GRID_WATER_HIGH_FACTOR,
          region: input.region ?? 'unknown',
          source: input.gridWaterSource ?? 'caller-supplied',
          live: false,
        }
      : staticGridWaterIntensity(input.region);

  const water = estimateWater({
    facilityKwh,
    gridWaterIntensity: resolvedWaterGrid.litersPerKwh,
    gridWaterLow: resolvedWaterGrid.lowLitersPerKwh,
    gridWaterHigh: resolvedWaterGrid.highLitersPerKwh,
    region: resolvedWaterGrid.region,
    gridWaterSource: input.gridWaterSource ?? `${resolvedWaterGrid.source}`,
  });

  return {
    model: model.id,
    activeParamsB: model.activeParamsB,
    modelSource: model.source,
    modelConfidence: model.confidence,
    computeKwh,
    facilityKwh,
    pue,
    gridIntensity,
    region: input.region ?? 'unknown',
    gridSource: input.gridSource ?? 'unspecified',
    gramsCO2e,
    lowGramsCO2e,
    highGramsCO2e,
    embodiedGramsCO2e: embodiedGramsCO2e,
    water,
    breakdown: {
      prefillTokens,
      decodeTokens: outputTokens,
      prefillJoules,
      decodeJoules,
    },
    notes,
  };
}

/** Format a mass in grams using a sensible unit. */
export function formatMass(grams: number): string {
  const abs = Math.abs(grams);
  if (abs >= 1000) return `${(grams / 1000).toFixed(2)} kg`;
  if (abs >= 1) return `${grams.toFixed(3)} g`;
  if (abs >= 0.001) return `${(grams * 1000).toFixed(2)} mg`;
  if (abs === 0) return '0 g';
  return `${(grams * 1e6).toFixed(2)} µg`;
}

/** Format energy in kWh using a sensible unit. */
export function formatEnergy(kwh: number): string {
  if (kwh >= 1) return `${kwh.toFixed(3)} kWh`;
  if (kwh >= 0.001) return `${(kwh * 1000).toFixed(3)} Wh`;
  if (kwh >= 1e-6) return `${(kwh * 1e6).toFixed(2)} mWh`;
  return `${(kwh * 1e9).toFixed(2)} µWh`;
}

/** Human-readable multi-line summary of an estimate. */
export function formatEstimate(result: EstimateResult): string {
  const lines = [
    `Estimated footprint: ${formatMass(result.gramsCO2e)} CO2e (range ${formatMass(result.lowGramsCO2e)} – ${formatMass(result.highGramsCO2e)})`,
    `About the same as: ${describeImpact(result.gramsCO2e)}`,
    `Model: ${result.model} (~${result.activeParamsB}B active, ${result.modelConfidence})`,
    `Energy: ${formatEnergy(result.facilityKwh)} facility (${formatEnergy(result.computeKwh)} compute x PUE ${result.pue})`,
    `Grid: ${result.gridIntensity} gCO2e/kWh (${result.region}) - ${result.gridSource}`,
    `Water: ${formatVolume(result.water.liters)} consumed (range ${formatVolume(result.water.lowLiters)} – ${formatVolume(result.water.highLiters)}) - WUE ${result.water.wue} L/kWh, grid ${result.water.gridWaterIntensity} L/kWh (${result.water.region})${result.water.liters > 0 ? `, about ${describeWaterImpact(result.water.liters)}` : ''}`,
    `Tokens: ${Math.round(result.breakdown.prefillTokens)} prefill, ${result.breakdown.decodeTokens} decode`,
    `Compute split: ${result.breakdown.prefillJoules.toFixed(2)} J prefill, ${result.breakdown.decodeJoules.toFixed(2)} J decode`,
  ];
  if (result.embodiedGramsCO2e > 0) {
    lines.push(
      `Embodied share: ${formatMass(result.embodiedGramsCO2e)} CO2e (excluded from total)`,
    );
  }
  if (result.notes.length > 0) {
    lines.push('', ...result.notes.map((note) => `- ${note}`));
  }
  return lines.join('\n');
}
