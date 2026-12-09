/**
 * Prompt water-footprint estimator.
 *
 *   liters = E_facility(kWh) x ( WUE_onsite + gridWaterIntensity )
 *
 * Two terms in the multiplier, both in litres *consumed* (evaporated/lost at
 * the site), not withdrawn (which is 10-100x larger and not what we want):
 *
 *   1. WUE (Water Usage Effectiveness, L/kWh): on-site datacenter cooling.
 *      Modern sealed / liquid-cooled sites report ~0.3 L/kWh (Microsoft);
 *      Google reports ~1.5 L/kWh but most is off-site; traditional
 *      chilled-water colo runs ~1.5-2.0 L/kWh in warm regions.
 *   2. Grid water intensity (L/kWh): thermoelectric consumption for the
 *      fuel mix of the grid used. Coal/gas/nuclear evaporate cooling
 *      water; wind/solar consume essentially zero.
 *
 * This module estimates per-prompt / per-session *consumed* water as a
 * rough idea, not a measurement. Volume is not scarcity: 1 L in Quebec and
 * 1 L in Arizona are not equivalent. That second axis (water stress) needs
 * a WRI Aqueduct overlay and is out of scope for this extension.
 *
 * Ranges are wide on purpose. WUE is rarely published per-machine, grid
 * water intensity is less populated than grid carbon intensity, and the
 * "right" answer depends on cooling technology, season, and the balance of
 * off-site vs on-site accounting. Treat every figure here as an order of
 * magnitude.
 */

import { GRID_WATER_LOW_FACTOR, GRID_WATER_HIGH_FACTOR } from './grid.ts';
import { nonNegative } from './numbers.ts';

/** Whether the underlying figure is published or an engineering estimate. */
export type WaterConfidence = 'published' | 'estimated';

/**
 * Input to the water estimate. Every field except {@link WaterInput.facilityKwh}
 * is optional; omitted bounds fall back to the shipped defaults.
 */
export interface WaterInput {
  /**
   * Total facility energy the water consumer sees. Required (zero or
   * negative is treated as no usage, not an error).
   */
  facilityKwh: number;
  /** On-site WUE override in L/kWh. Defaults to {@link WUE_DEFAULT_L_PER_KWH}. */
  wue?: number;
  /** Lower bound for on-site WUE in L/kWh. Defaults to {@link WUE_LOW_L_PER_KWH}. */
  wueLow?: number;
  /** Upper bound for on-site WUE in L/kWh. Defaults to {@link WUE_HIGH_L_PER_KWH}. */
  wueHigh?: number;
  /** Off-site grid water intensity in L/kWh. */
  gridWaterIntensity?: number;
  /** Lower bound for off-site grid water in L/kWh. Defaults to half of central. */
  gridWaterLow?: number;
  /** Upper bound for off-site grid water in L/kWh. Defaults to 1.5x central. */
  gridWaterHigh?: number;
  /** Label for the region used for the grid water term. */
  region?: string;
  /** Provenance of the grid water value, for reporting. */
  gridWaterSource?: string;
}

/**
 * Consumed-water result for one estimate, always reported as a range.
 * `confidence` is currently always `'estimated'`: the on-site WUE default is
 * an industry estimate, not a published per-datacenter figure.
 */
export interface WaterResult {
  /** Central estimate, litres of water consumed. */
  liters: number;
  /** Lower bound (water consumed). */
  lowLiters: number;
  /** Upper bound (water consumed). */
  highLiters: number;
  /** On-site WUE used, L/kWh. */
  wue: number;
  /** Off-site grid water intensity used, L/kWh. */
  gridWaterIntensity: number;
  /** Grid region label, for reporting. */
  region: string;
  /** Provenance string for the grid water term. */
  gridWaterSource: string;
  /** Whether the figure is published or estimated; always 'estimated' today. */
  confidence: WaterConfidence;
  notes: string[];
}

/**
 * Central on-site WUE, L/kWh. Modern hyperscaler liquid-cooled datacenters
 * lean toward 0.3; mixed fleets average closer to 1.0; old chilled-water
 * sites run 1.5-2.0 in warm climates. Picking the middle as the central
 * estimate and bracketing below.
 */
export const WUE_DEFAULT_L_PER_KWH = 1.0;

/** Lower bound for on-site WUE, modern sealed / liquid-cooled sites. */
export const WUE_LOW_L_PER_KWH = 0.3;

/** Upper bound for on-site WUE, traditional chilled-water in warm regions. */
export const WUE_HIGH_L_PER_KWH = 2.0;

/**
 * Estimate the water footprint of an energy expenditure.
 * Returns 0 + a note when no facility energy is supplied.
 */
export function estimateWater(input: WaterInput): WaterResult {
  const facilityKwh = nonNegative(input.facilityKwh);
  const wue =
    input.wue === undefined ? WUE_DEFAULT_L_PER_KWH : nonNegative(input.wue);
  const wueLow =
    input.wueLow === undefined ? WUE_LOW_L_PER_KWH : nonNegative(input.wueLow);
  const wueHigh =
    input.wueHigh === undefined
      ? WUE_HIGH_L_PER_KWH
      : nonNegative(input.wueHigh);
  const gridWaterIntensity = nonNegative(input.gridWaterIntensity);
  const gridWaterLow =
    input.gridWaterLow === undefined
      ? gridWaterIntensity * GRID_WATER_LOW_FACTOR
      : nonNegative(input.gridWaterLow);
  const gridWaterHigh =
    input.gridWaterHigh === undefined
      ? gridWaterIntensity * GRID_WATER_HIGH_FACTOR
      : nonNegative(input.gridWaterHigh);
  const region = input.region ?? 'unknown';
  const gridWaterSource = input.gridWaterSource ?? 'unspecified';

  const notes: string[] = [];

  if (facilityKwh <= 0) {
    notes.push('No facility energy supplied; water footprint is zero.');
    return {
      liters: 0,
      lowLiters: 0,
      highLiters: 0,
      wue,
      gridWaterIntensity,
      region,
      gridWaterSource,
      confidence: 'estimated',
      notes,
    };
  }

  const central = facilityKwh * (wue + gridWaterIntensity);
  const low = facilityKwh * (wueLow + gridWaterLow);
  const high = facilityKwh * (wueHigh + gridWaterHigh);

  if (gridWaterIntensity <= 0) {
    notes.push(
      'No grid water intensity supplied; off-site term is zero. Provide a region or gridWaterIntensity.',
    );
  }

  notes.push(
    'Volume is not water stress; 1 L in a water-rich grid equals 1 L in a water-stressed grid only by analogy, not by moral equivalence.',
  );
  notes.push(
    'Order-of-magnitude estimate; report as a range, not a precise figure.',
  );

  return {
    liters: central,
    lowLiters: low,
    highLiters: high,
    wue,
    gridWaterIntensity,
    region,
    gridWaterSource,
    confidence: 'estimated',
    notes,
  };
}

/** Format a volume in litres using a sensible unit. */
export function formatVolume(liters: number): string {
  const abs = Math.abs(liters);
  if (abs === 0) return '0 L';
  if (abs >= 1000) return `${(liters / 1000).toFixed(2)} m³`;
  if (abs >= 1) return `${liters.toFixed(3)} L`;
  if (abs >= 0.001) return `${(liters * 1000).toFixed(2)} mL`;
  return `${(liters * 1e6).toFixed(2)} µL`;
}
