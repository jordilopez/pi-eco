/**
 * Grid carbon-intensity lookup.
 *
 * Three sources, in priority order:
 *   1. Live API — UK National Grid ESO (no key) or EIA US (free API key).
 *   2. Static table — ~70 zones, Ember/IEA ~2023 annual averages.
 *   3. WORLD fallback.
 *
 * Use average intensity for reporting ("this consumed X of the grid mix").
 * Marginal intensity — what your request actually added — is not shipped here.
 * WattTime or equivalent needed for that.
 */

/** Only average intensity is modelled; marginal attribution is out of scope. */
export type GridMode = 'average';

/**
 * Resolved grid carbon intensity for one region, always with a range.
 */
export interface GridIntensity {
  /** Normalized region key that was resolved. */
  region: string;
  /** Central estimate in gCO2e/kWh. */
  gramsPerKwh: number;
  /** Lower bound for the range. */
  lowGramsPerKwh: number;
  /** Upper bound for the range. */
  highGramsPerKwh: number;
  /** Provenance of the value. */
  source: string;
  /** Whether this is average or marginal intensity. */
  mode: GridMode;
  /** True when the value came from a live API rather than the static table. */
  live: boolean;
}

/** Region key used when no region resolves, and the fallback table entry. */
export const DEFAULT_REGION = 'WORLD';

/**
 * Static average grid intensity table, gCO2e/kWh (~2023).
 * Keys are uppercase; sub-national Electricity Maps zones are included.
 */
export const GRID_TABLE: Record<string, number> = {
  WORLD: 480,
  EU: 230,
  'EU-27': 230,

  // North America
  US: 380,
  'US-CAL-CISO': 210,
  'US-TEX-ERCO': 400,
  'US-MIDA-PJM': 380,
  'US-NW-PACW': 120,
  'US-NE-ISNE': 250,
  'US-MIDW-MISO': 430,
  'US-SE-SOCO': 360,
  'US-NY-NYIS': 170,
  CA: 130,
  'CA-QC': 30,
  'CA-ON': 90,
  'CA-AB': 480,
  MX: 420,

  // Europe
  FR: 60,
  DE: 350,
  GB: 230,
  ES: 190,
  IT: 330,
  PL: 660,
  SE: 40,
  NO: 30,
  CH: 50,
  IE: 290,
  NL: 330,
  BE: 170,
  AT: 110,
  DK: 130,
  FI: 70,
  PT: 160,
  GR: 340,
  TR: 440,
  CZ: 400,
  RO: 300,
  HU: 240,
  BG: 420,

  // South America
  BR: 100,
  AR: 300,
  CL: 250,
  CO: 200,
  PE: 220,

  // Asia-Pacific
  IN: 630,
  CN: 550,
  JP: 470,
  KR: 420,
  AU: 510,
  NZ: 100,
  SG: 410,
  MY: 560,
  TH: 500,
  VN: 480,
  PH: 570,
  ID: 620,
  TW: 540,
  HK: 390,

  // Middle East & Africa
  ZA: 700,
  AE: 400,
  SA: 550,
  IL: 450,
  EG: 450,
  NG: 400,
  KE: 100,
  ET: 20,
  MA: 550,
};

/** Ratio of recent annual deviation we treat as a sensible ± uncertainty. */
const UNKNOWN_REGION_LOW = 0.8;
const UNKNOWN_REGION_HIGH = 1.3;

function normalizeRegion(region: string): string {
  return (region ?? '').trim().toUpperCase();
}

/** Resolve grid intensity from the static table. Synchronous, never throws. */
export function staticGridIntensity(region?: string): GridIntensity {
  const key = normalizeRegion(region ?? DEFAULT_REGION);
  const value = GRID_TABLE[key];
  if (value === undefined) {
    const world = GRID_TABLE.WORLD;
    return {
      region: key,
      gramsPerKwh: world,
      lowGramsPerKwh: Math.round(world * UNKNOWN_REGION_LOW),
      highGramsPerKwh: Math.round(world * UNKNOWN_REGION_HIGH),
      source: `unknown region "${key}"; fell back to WORLD (Ember/IEA ~2023)`,
      mode: 'average',
      live: false,
    };
  }
  return {
    region: key,
    gramsPerKwh: value,
    lowGramsPerKwh: Math.round(value * UNKNOWN_REGION_LOW),
    highGramsPerKwh: Math.round(value * UNKNOWN_REGION_HIGH),
    source: 'static table (Ember/IEA ~2023 annual average)',
    mode: 'average',
    live: false,
  };
}

// ─── Unknown / estimated locations ─────────────────────────────────────────

/**
 * Plausible span of grid intensities where large datacenters actually run,
 * gCO2e/kWh. Used when the datacenter location is unknown, so the range spans
 * clean grids (Nordic hydro) to dirty ones (coal-heavy) rather than pretending
 * the WORLD average is precise.
 */
export const UNKNOWN_DATACENTER_LOW = 100;
export const UNKNOWN_DATACENTER_HIGH = 650;

/** A WORLD-based intensity with the full unknown-datacenter band. */
export function unknownLocationGrid(): GridIntensity {
  const central = GRID_TABLE.WORLD;
  return {
    region: 'WORLD',
    gramsPerKwh: central,
    lowGramsPerKwh: UNKNOWN_DATACENTER_LOW,
    highGramsPerKwh: UNKNOWN_DATACENTER_HIGH,
    source: 'WORLD average; datacenter location unknown',
    mode: 'average',
    live: false,
  };
}

/**
 * Expand a grid band outward, for cases where the zone is only an estimate.
 * Low/high are multiplied by the given factors.
 */
export function widenGrid(
  grid: GridIntensity,
  lowFactor: number,
  highFactor: number,
): GridIntensity {
  return {
    ...grid,
    lowGramsPerKwh: Math.max(0, Math.round(grid.lowGramsPerKwh * lowFactor)),
    highGramsPerKwh: Math.round(grid.highGramsPerKwh * highFactor),
  };
}

// ─── Live providers ────────────────────────────────────────────────────────

const UK_LIVE_URL = 'https://api.carbonintensity.org.uk/intensity';

/** Fetch JSON with a hard timeout; returns null on any failure (timeout, non-2xx, parse error). */
async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** UK National Grid ESO live carbon intensity. No API key. */
async function fetchGBLive(timeoutMs: number): Promise<GridIntensity | null> {
  const body = (await fetchJsonWithTimeout(UK_LIVE_URL, timeoutMs)) as {
    data?: Array<{ intensity?: { actual?: number; forecast?: number } }>;
  } | null;
  if (!body) return null;
  const intensity = body.data?.[0]?.intensity;
  const value = intensity?.actual ?? intensity?.forecast;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return {
    region: 'GB',
    gramsPerKwh: rounded,
    lowGramsPerKwh: Math.round(rounded * 0.85),
    highGramsPerKwh: Math.round(rounded * 1.2),
    source: 'National Grid ESO (api.carbonintensity.org.uk)',
    mode: 'average',
    live: true,
  };
}

/** Map our region keys to EIA v2 `respondent` codes (balancing authorities). */
const EIA_RESPONDENT_BY_ZONE: Record<string, string> = {
  'US-CAL-CISO': 'CISO',
  'US-NY-NYIS': 'NYIS',
  'US-NE-ISNE': 'ISNE',
  'US-MIDA-PJM': 'PJM',
  'US-MIDW-MISO': 'MISO',
  'US-SE-SOCO': 'SOCO',
  'US-TEX-ERCO': 'ERCO',
  'US-NW-PACW': 'PACW',
};

/** Emission factors for EIA fuel-type-id codes, g CO2e / kWh (combustion). */
const EIA_FUEL_EF_G_PER_KWH: Record<string, number> = {
  COW: 950,
  NG: 430,
  NUC: 12,
  WAT: 24,
  WND: 11,
  SUN: 48,
  GEO: 38,
  BIO: 230,
  OIL: 700,
  OTH: 500,
};

/**
 * EIA live, hourly generation by fuel type for one balancing authority.
 * Aggregates the latest hour's mix into a single intensity figure.
 */
async function fetchEIALive(
  zone: string,
  apiKey: string,
  timeoutMs: number,
): Promise<GridIntensity | null> {
  const respondent = EIA_RESPONDENT_BY_ZONE[zone];
  if (!respondent) return null;
  const url =
    `https://api.eia.gov/v2/electricity/rto/fuel-type-data/data/?frequency=hourly` +
    `&data[0]=value&facets[respondent][]=${encodeURIComponent(respondent)}` +
    `&sort[0][column]=period&sort[0][direction]=desc&length=100` +
    `&api_key=${encodeURIComponent(apiKey)}`;
  const body = (await fetchJsonWithTimeout(url, timeoutMs)) as {
    response?: { data?: Array<Record<string, unknown>> };
  } | null;
  if (!body) return null;
  const rows = body.response?.data ?? [];
  if (rows.length === 0) return null;
  const latestPeriod = String(rows[0]['period'] ?? '');
  let totalGenMwh = 0;
  let totalCo2eG = 0;
  for (const row of rows) {
    if (String(row['period'] ?? '') !== latestPeriod) continue;
    const fuel = String(row['fueltypeid'] ?? '');
    const value = Number(row['value']);
    const ef = EIA_FUEL_EF_G_PER_KWH[fuel];
    if (!Number.isFinite(value) || ef === undefined) continue;
    totalGenMwh += value;
    totalCo2eG += value * ef;
  }
  if (totalGenMwh <= 0 || totalCo2eG <= 0) return null;
  const gramsPerKwh = Math.round(totalCo2eG / totalGenMwh);
  return {
    region: zone,
    gramsPerKwh,
    lowGramsPerKwh: Math.round(gramsPerKwh * 0.85),
    highGramsPerKwh: Math.round(gramsPerKwh * 1.2),
    source: `EIA live generation by fuel (respondent ${respondent}); composite EF`,
    mode: 'average',
    live: true,
  };
}

/**
 * Resolve a live value for the given region by dispatching to the right
 * provider. Returns null when no live coverage (so callers fall back to the
 * static table). Never throws.
 */
export async function fetchLiveGridIntensity(
  region: string,
  timeoutMs = 3000,
): Promise<GridIntensity | null> {
  const key = normalizeRegion(region);
  if (key === 'GB' || key === 'UK') {
    return fetchGBLive(timeoutMs);
  }
  const apiKey =
    typeof process !== 'undefined' ? process.env?.EIA_API_KEY : undefined;
  if (apiKey && EIA_RESPONDENT_BY_ZONE[key]) {
    return fetchEIALive(key, apiKey, timeoutMs);
  }
  return null;
}

/** Resolve grid intensity, preferring a live value when one is available. */
export async function resolveGridIntensity(
  region?: string,
  opts?: { live?: boolean },
): Promise<GridIntensity> {
  if (opts?.live !== false) {
    const live = await fetchLiveGridIntensity(region ?? DEFAULT_REGION);
    if (live) return live;
  }
  return staticGridIntensity(region ?? DEFAULT_REGION);
}

/** List known region keys, for argument completion. */
export function knownRegions(): string[] {
  return Object.keys(GRID_TABLE).sort();
}

// ─── Grid water intensity (consumed water for electricity generation) ────
//
// Values are litres CONSUMED per kWh (i.e. evaporated/lost), not withdrawn.
// Withdrawal is typically 5-50x higher and not what we want for a
// sustainability figure. Sources: Macknick et al. 2012 for fuel-level
// factors; mapped to regional averages from public utility data and
// World Bank ESMAP figures. Order-of-magnitude; +/-50% per region is
// realistic because season and cooling technology swing the figure.

/** Resolved grid consumed-water intensity for one region, always with a range. */
export interface GridWaterIntensity {
  /** Normalized region key that was resolved. */
  region: string;
  /** Central estimate in litres per kWh consumed. */
  litersPerKwh: number;
  /** Lower bound for the range. */
  lowLitersPerKwh: number;
  /** Upper bound for the range. */
  highLitersPerKwh: number;
  /** Provenance of the value. */
  source: string;
  /** True when the value came from a live API rather than the static table. */
  live: boolean;
}

/**
 * Per-region uncertainty band factor for grid water intensity. The per-region
 * static values in {@link GRID_WATER_TABLE} are gross order-of-magnitude
 * averages; +/-50% is realistic because season and cooling technology swing
 * the figure.
 */
export const GRID_WATER_LOW_FACTOR = 0.5;
export const GRID_WATER_HIGH_FACTOR = 1.5;

/**
 * Static average grid water-consumption table, L/kWh consumed.
 * Same region keys as {@link GRID_TABLE}. Hydro-dominant grids run near
 * zero (run-of-river hydro does not evaporate); coal- and nuclear-heavy
 * grids run high because of evaporative cooling.
 */
export const GRID_WATER_TABLE: Record<string, number> = {
  WORLD: 1.5,
  EU: 0.8,
  'EU-27': 0.8,

  // North America
  US: 0.7,
  'US-CAL-CISO': 0.5,
  'US-TEX-ERCO': 1.0,
  'US-MIDA-PJM': 0.8,
  'US-NW-PACW': 0.2,
  'US-NE-ISNE': 0.6,
  'US-MIDW-MISO': 0.9,
  'US-SE-SOCO': 0.8,
  'US-NY-NYIS': 0.6,
  CA: 0.4,
  'CA-QC': 0.05,
  'CA-ON': 0.7,
  'CA-AB': 1.6,
  MX: 1.0,

  // Europe
  FR: 1.5,
  DE: 0.6,
  GB: 0.4,
  ES: 0.5,
  IT: 0.8,
  PL: 1.7,
  SE: 0.1,
  NO: 0.05,
  CH: 0.2,
  IE: 0.1,
  NL: 0.6,
  BE: 1.4,
  AT: 0.4,
  DK: 0.2,
  FI: 0.5,
  PT: 0.6,
  GR: 0.9,
  TR: 1.1,
  CZ: 1.5,
  RO: 1.0,
  HU: 1.2,
  BG: 1.4,

  // South America
  BR: 0.5,
  AR: 1.0,
  CL: 0.6,
  CO: 0.7,
  PE: 0.7,

  // Asia-Pacific
  IN: 1.7,
  CN: 1.6,
  JP: 1.4,
  KR: 1.0,
  AU: 0.4,
  NZ: 0.1,
  SG: 1.0,
  MY: 1.0,
  TH: 1.0,
  VN: 1.0,
  PH: 1.0,
  ID: 1.0,
  TW: 1.5,
  HK: 1.5,

  // Middle East & Africa
  ZA: 1.8,
  AE: 1.5,
  SA: 1.4,
  IL: 1.4,
  EG: 1.4,
  NG: 1.2,
  KE: 0.6,
  ET: 0.2,
  MA: 1.0,
};

/** Resolve grid water intensity from the static table. Synchronous, never throws. */
export function staticGridWaterIntensity(region?: string): GridWaterIntensity {
  const key = normalizeRegion(region ?? DEFAULT_REGION);
  const value = GRID_WATER_TABLE[key];
  if (value === undefined) {
    const world = GRID_WATER_TABLE.WORLD;
    return {
      region: key,
      litersPerKwh: world,
      lowLitersPerKwh: Math.round(world * GRID_WATER_LOW_FACTOR * 100) / 100,
      highLitersPerKwh: Math.round(world * GRID_WATER_HIGH_FACTOR * 100) / 100,
      source: `unknown region "${key}"; fell back to WORLD consumed-water average`,
      live: false,
    };
  }
  return {
    region: key,
    litersPerKwh: value,
    lowLitersPerKwh: Math.round(value * GRID_WATER_LOW_FACTOR * 100) / 100,
    highLitersPerKwh: Math.round(value * GRID_WATER_HIGH_FACTOR * 100) / 100,
    source: 'static consumed-water table (fuel mix averages)',
    live: false,
  };
}

/**
 * Expand a grid water band outward, for cases where the zone is only an
 * estimate. Low/high are multiplied by the given factors.
 */
export function widenGridWater(
  grid: GridWaterIntensity,
  lowFactor: number,
  highFactor: number,
): GridWaterIntensity {
  return {
    ...grid,
    lowLitersPerKwh: Math.round(grid.lowLitersPerKwh * lowFactor * 100) / 100,
    highLitersPerKwh:
      Math.round(grid.highLitersPerKwh * highFactor * 100) / 100,
  };
}

/**
 * Plausible span of grid water intensities where large datacenters actually
 * run, L/kWh consumed. Used when the datacenter location is unknown. The
 * span covers clean hydro/wind-heavy grids through coal-heavy grids.
 */
export const UNKNOWN_DATACENTER_WATER_LOW = 0.1;
export const UNKNOWN_DATACENTER_WATER_HIGH = 2.5;

/** A WORLD-based grid water intensity with the full unknown-datacenter band. */
export function unknownLocationGridWater(): GridWaterIntensity {
  const central = GRID_WATER_TABLE.WORLD;
  return {
    region: 'WORLD',
    litersPerKwh: central,
    lowLitersPerKwh: UNKNOWN_DATACENTER_WATER_LOW,
    highLitersPerKwh: UNKNOWN_DATACENTER_WATER_HIGH,
    source: 'WORLD average; datacenter location unknown',
    live: false,
  };
}
