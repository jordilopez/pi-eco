/**
 * Decide which grid region the compute actually draws from.
 *
 * The carbon number depends on the datacenter's grid, not the user's. pi gives
 * us a provider id but no location, so this resolves, in order:
 *
 *   1. an explicit region from the caller;
 *   2. a configured region (CLI flag / env);
 *   3. a provider hint (local machine, or a labelled estimate);
 *   4. otherwise WORLD with a deliberately wide range.
 *
 * `widen` tells the caller how much to distrust the region: 'full' for an
 * unknown datacenter, 'partial' for a provider estimate.
 */

import { DEFAULT_REGION } from './grid.ts';
import { providerLocation } from './providers.ts';

export type WidenLevel = 'none' | 'partial' | 'full';

export type DatacenterSource =
  'explicit' | 'config' | 'local' | 'provider' | 'unknown';

export interface DatacenterRegion {
  /** Grid region key to use. */
  region: string;
  /** Why this region was chosen. */
  source: DatacenterSource;
  /** How much to widen the uncertainty band. */
  widen: WidenLevel;
  /** Human-readable provenance for the report. */
  note: string;
}

export interface DatacenterRegionInput {
  /** Provider id of the active model, when known. */
  provider?: string;
  /** Explicit region from the tool call. Highest precedence. */
  explicitRegion?: string;
  /** Region from config (flag/env), when the user set one. */
  configuredRegion?: string;
}

/** Resolve the datacenter grid region from the available signals. */
export function resolveDatacenterRegion(
  input: DatacenterRegionInput,
): DatacenterRegion {
  const explicit = input.explicitRegion?.trim();
  if (explicit) {
    const region = explicit.toUpperCase();
    return {
      region,
      source: 'explicit',
      widen: 'none',
      note: `datacenter region set explicitly to ${region}`,
    };
  }

  const configured = input.configuredRegion?.trim();
  if (configured) {
    const region = configured.toUpperCase();
    return {
      region,
      source: 'config',
      widen: 'none',
      note: `datacenter region configured as ${region}`,
    };
  }

  const location = providerLocation(input.provider);
  if (location.kind === 'local') {
    return {
      region: DEFAULT_REGION,
      source: 'local',
      widen: 'full',
      note: `${location.label}; machine region not configured, assuming ${DEFAULT_REGION}`,
    };
  }
  if (location.kind === 'region' && location.region) {
    return {
      region: location.region,
      source: 'provider',
      widen: 'partial',
      note: location.label,
    };
  }

  return {
    region: DEFAULT_REGION,
    source: 'unknown',
    widen: 'full',
    note: `${location.label}; datacenter location unknown`,
  };
}
