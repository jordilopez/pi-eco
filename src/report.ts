/**
 * Session-level carbon report: aggregate token usage, estimate each model's
 * share, and total the footprint.
 */

import {
  DEFAULT_PUE,
  estimateCarbon,
  formatEnergy,
  formatMass,
  type EstimateResult,
} from './estimator.ts';
import {
  describeImpact,
  describeImpactCompact,
  describeWaterImpact,
  describeWaterImpactCompact,
} from './comparisons.ts';
import { formatVolume } from './water.ts';
import type { GridIntensity } from './grid.ts';
import {
  collectSessionUsage,
  totalTokens,
  type TokenTotals,
} from './session.ts';

/** One model's share of a session's usage and its individual estimate. */
export interface ModelSessionEstimate {
  model: string;
  tokens: TokenTotals;
  estimate: EstimateResult;
}

/** Aggregated carbon + water footprint over one session branch. */
export interface SessionEstimate {
  perModel: ModelSessionEstimate[];
  gramsCO2e: number;
  lowGramsCO2e: number;
  highGramsCO2e: number;
  waterLiters: number;
  lowWaterLiters: number;
  highWaterLiters: number;
  facilityKwh: number;
  totals: TokenTotals;
  grid: GridIntensity;
  pue: number;
  /** Number of usage-bearing messages counted. */
  requests: number;
}

/** Overrides applied to every per-model estimate in the session. */
export interface SessionEstimateOptions {
  /** Data-center PUE; omit for the shipped default. */
  pue?: number;
  /** Include the embodied-hardware term; default false. */
  includeEmbodied?: boolean;
}

/** Estimate the footprint of all usage recorded in a session branch. */
export function estimateSession(
  entries: readonly unknown[],
  grid: GridIntensity,
  opts: SessionEstimateOptions = {},
): SessionEstimate {
  const usage = collectSessionUsage(entries);
  const effectivePue =
    typeof opts.pue === 'number' && opts.pue > 0 ? opts.pue : DEFAULT_PUE;
  const perModel: ModelSessionEstimate[] = [];

  for (const [model, tokens] of Object.entries(usage.perModel)) {
    const estimate = estimateCarbon({
      model,
      inputTokens: tokens.input,
      outputTokens: tokens.output,
      cacheReadTokens: tokens.cacheRead,
      cacheWriteTokens: tokens.cacheWrite,
      pue: effectivePue,
      gridIntensity: grid.gramsPerKwh,
      gridLow: grid.lowGramsPerKwh,
      gridHigh: grid.highGramsPerKwh,
      region: grid.region,
      gridSource: grid.source,
      includeEmbodied: opts.includeEmbodied,
    });
    perModel.push({ model, tokens, estimate });
  }

  perModel.sort((a, b) => b.estimate.gramsCO2e - a.estimate.gramsCO2e);

  return {
    perModel,
    gramsCO2e: perModel.reduce(
      (sum, entry) => sum + entry.estimate.gramsCO2e,
      0,
    ),
    lowGramsCO2e: perModel.reduce(
      (sum, entry) => sum + entry.estimate.lowGramsCO2e,
      0,
    ),
    highGramsCO2e: perModel.reduce(
      (sum, entry) => sum + entry.estimate.highGramsCO2e,
      0,
    ),
    waterLiters: perModel.reduce(
      (sum, entry) => sum + entry.estimate.water.liters,
      0,
    ),
    lowWaterLiters: perModel.reduce(
      (sum, entry) => sum + entry.estimate.water.lowLiters,
      0,
    ),
    highWaterLiters: perModel.reduce(
      (sum, entry) => sum + entry.estimate.water.highLiters,
      0,
    ),
    facilityKwh: perModel.reduce(
      (sum, entry) => sum + entry.estimate.facilityKwh,
      0,
    ),
    totals: usage.totals,
    grid,
    pue: effectivePue,
    requests: usage.totals.requests,
  };
}

/** Human-readable session report. */
export function formatSessionReport(estimate: SessionEstimate): string {
  if (estimate.perModel.length === 0) {
    return 'No token usage recorded in this session branch yet.';
  }

  const lines = [
    `Session footprint: ${formatMass(estimate.gramsCO2e)} CO2e (range ${formatMass(estimate.lowGramsCO2e)} – ${formatMass(estimate.highGramsCO2e)})`,
    `About the same as: ${describeImpact(estimate.gramsCO2e)}`,
    `Energy: ${formatEnergy(estimate.facilityKwh)} facility | Grid: ${estimate.grid.gramsPerKwh} gCO2e/kWh (${estimate.grid.region})`,
    `Water: ${formatVolume(estimate.waterLiters)} consumed (range ${formatVolume(estimate.lowWaterLiters)} – ${formatVolume(estimate.highWaterLiters)}) - about ${describeWaterImpact(estimate.waterLiters)}`,
    `Usage: ${estimate.requests} responses, ${totalTokens(estimate.totals)} tokens`,
    '',
    'By model:',
  ];
  for (const entry of estimate.perModel) {
    const tokens = totalTokens(entry.tokens);
    lines.push(
      `  ${entry.model}: ${formatMass(entry.estimate.gramsCO2e)} CO2e, ${formatVolume(entry.estimate.water.liters)} water, ${tokens} tokens (${entry.tokens.input} in, ${entry.tokens.output} out, ${entry.tokens.cacheRead} cached)`,
    );
  }
  lines.push(
    '',
    'Order-of-magnitude estimate; report as a range, not a precise figure.',
  );
  return lines.join('\n');
}

/**
 * Compact one-line summary for the footer status, e.g.
 * `🌱 53.89 mg ≈ 1 h streaming · 💧 1.26 mL ≈ 1 glass`.
 *
 * The water half is omitted when there is no water to report (zero or
 * non-finite litres), so a carbon-only session still renders as before.
 */
export function formatFooterSummary(
  gramsCO2e: number,
  waterLiters: number,
): string {
  const carbon = footerLine(
    '🌱',
    formatMass(gramsCO2e),
    describeImpactCompact(gramsCO2e),
  );
  if (!Number.isFinite(waterLiters) || waterLiters <= 0) return carbon;
  const water = footerLine(
    '💧',
    formatVolume(waterLiters),
    describeWaterImpactCompact(waterLiters),
  );
  return `${carbon} · ${water}`;
}

/** One half of the footer: emoji, formatted value, and an optional comparison anchor. */
function footerLine(emoji: string, value: string, impact: string): string {
  return impact ? `${emoji} ${value} ≈ ${impact}` : `${emoji} ${value}`;
}
