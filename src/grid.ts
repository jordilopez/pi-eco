/**
 * Grid carbon intensity lookup.
 *
 * Values are approximate annual *average* grid carbon intensity in gCO2e/kWh,
 * compiled from Ember / IEA / national TSO figures (~2023). They vary by hour
 * and by season; use the live Electricity Maps API for a real-time figure.
 *
 * Use average intensity for reporting ("this request consumed X of the grid's
 * mix"). Use marginal intensity for causal attribution ("this request added X").
 */

export type GridMode = 'average' | 'marginal';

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

function normalizeRegion(region: string): string {
  return (region || DEFAULT_REGION).trim().toUpperCase();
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
      lowGramsPerKwh: Math.round(world * 0.8),
      highGramsPerKwh: Math.round(world * 1.3),
      source: `unknown region "${key}"; fell back to WORLD (Ember/IEA ~2023)`,
      mode: 'average',
      live: false,
    };
  }
  return {
    region: key,
    gramsPerKwh: value,
    lowGramsPerKwh: Math.round(value * 0.8),
    highGramsPerKwh: Math.round(value * 1.3),
    source: 'static table (Ember/IEA ~2023 annual average)',
    mode: 'average',
    live: false,
  };
}

/**
 * Fetch live grid intensity from Electricity Maps.
 * Requires ELECTRICITYMAPS_API_KEY. Returns null on any failure so callers can
 * fall back to the static table.
 */
export async function fetchLiveGridIntensity(
  region: string,
  timeoutMs = 3000,
): Promise<GridIntensity | null> {
  const apiKey =
    typeof process !== 'undefined'
      ? process.env?.ELECTRICITYMAPS_API_KEY
      : undefined;
  if (!apiKey) return null;

  const zone = normalizeRegion(region);
  const url = `https://api.electricitymap.org/v3/carbon-intensity/latest?zone=${encodeURIComponent(zone)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { 'auth-token': apiKey },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { carbonIntensity?: number };
    if (
      typeof body.carbonIntensity !== 'number' ||
      !Number.isFinite(body.carbonIntensity)
    )
      return null;
    const value = body.carbonIntensity;
    return {
      region: zone,
      gramsPerKwh: value,
      lowGramsPerKwh: Math.round(value * 0.85),
      highGramsPerKwh: Math.round(value * 1.2),
      source: 'Electricity Maps live API',
      mode: 'average',
      live: true,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Resolve grid intensity, preferring a live API value when a key is configured. */
export async function resolveGridIntensity(
  region?: string,
  opts?: { live?: boolean },
): Promise<GridIntensity> {
  const key = normalizeRegion(region ?? DEFAULT_REGION);
  if (opts?.live !== false) {
    const live = await fetchLiveGridIntensity(key);
    if (live) return live;
  }
  return staticGridIntensity(key);
}

/** List known region keys, for argument completion. */
export function knownRegions(): string[] {
  return Object.keys(GRID_TABLE).sort();
}
