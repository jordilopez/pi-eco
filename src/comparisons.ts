/**
 * Human-scale comparisons for a CO2e figure.
 *
 * Each comparison is an approximate anchor: the carbon footprint of one unit
 * of an everyday activity. Values are order-of-magnitude figures compiled from
 * published life-cycle estimates and a ~400 gCO2e/kWh grid. They exist to build
 * intuition, not to be precise — always present them as "about", never as an
 * exact equivalence. See README for the assumptions.
 */

/** Unit a carbon anchor is expressed per: one item, an hour, or a kilometre. */
export type ComparisonUnit = 'each' | 'hour' | 'km';

/** One everyday-activity anchor for a CO2e figure. */
export interface Comparison {
  id: string;
  /** Grams of CO2e for one unit of the activity. */
  gramsPerUnit: number;
  unit: ComparisonUnit;
  /** Singular noun phrase, e.g. "smartphone charge". */
  singular: string;
  /** Plural noun phrase, e.g. "smartphone charges". */
  plural: string;
  /** Short label for compact output, e.g. "phone charges". */
  short: string;
  /** Short singular label for compact output, e.g. "phone charge". */
  shortSingular: string;
}

/** Anchors sorted by footprint, smallest first. */
export const COMPARISONS: readonly Comparison[] = [
  {
    id: 'search',
    gramsPerUnit: 0.2,
    unit: 'each',
    singular: 'Google search',
    plural: 'Google searches',
    short: 'searches',
    shortSingular: 'search',
  },
  {
    id: 'phone',
    gramsPerUnit: 6,
    unit: 'each',
    singular: 'smartphone charge',
    plural: 'smartphone charges',
    short: 'phone charges',
    shortSingular: 'phone charge',
  },
  {
    id: 'kettle',
    gramsPerUnit: 45,
    unit: 'each',
    singular: 'boiled kettle',
    plural: 'boiled kettles',
    short: 'kettles',
    shortSingular: 'kettle',
  },
  {
    id: 'streaming',
    gramsPerUnit: 50,
    unit: 'hour',
    singular: 'streaming video',
    plural: 'streaming video',
    short: 'streaming',
    shortSingular: 'streaming',
  },
  {
    id: 'car',
    gramsPerUnit: 170,
    unit: 'km',
    singular: 'petrol-car driving',
    plural: 'petrol-car driving',
    short: 'petrol car',
    shortSingular: 'petrol car',
  },
  {
    id: 'pizza',
    gramsPerUnit: 250,
    unit: 'each',
    singular: 'pizza baked',
    plural: 'pizzas baked',
    short: 'pizzas',
    shortSingular: 'pizza',
  },
  {
    id: 'laundry',
    gramsPerUnit: 500,
    unit: 'each',
    singular: 'load of laundry',
    plural: 'loads of laundry',
    short: 'laundry loads',
    shortSingular: 'laundry load',
  },
  {
    id: 'burger',
    gramsPerUnit: 3000,
    unit: 'each',
    singular: 'cheeseburger',
    plural: 'cheeseburgers',
    short: 'cheeseburgers',
    shortSingular: 'cheeseburger',
  },
];

interface Match {
  comparison: Comparison;
  quantity: number;
}

/**
 * Pick the anchor whose quantity is closest to 1 on a log scale, so the
 * rendered figure lands in a human-readable range (roughly 0.1–10).
 */
function closestComparison(gramsCO2e: number): Match {
  let best = COMPARISONS[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const comparison of COMPARISONS) {
    const quantity = gramsCO2e / comparison.gramsPerUnit;
    const distance = Math.abs(Math.log10(Math.max(quantity, 1e-9)));
    if (distance < bestDistance) {
      bestDistance = distance;
      best = comparison;
    }
  }
  return { comparison: best, quantity: gramsCO2e / best.gramsPerUnit };
}

/** Count as a string, or null when the quantity is below one. */
/**
 * Format a comparison quantity (>0) into a count string suitable for
 * "1 glass" / "3 drops" / "2 smartphone charges".
 *
 * Public contract used by describeImpact and describeWaterImpact; see
 * those for the surrounding pluralisation logic.
 */
function formatSmallCount(quantity: number): string | null {
  if (quantity < 1) return null;
  if (quantity >= 10) return String(Math.round(quantity));
  const rounded = Math.round(quantity * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatDuration(hours: number): string {
  const seconds = hours * 3600;
  if (seconds < 90) return `${Math.max(1, Math.round(seconds))} seconds`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
  const rounded = Math.round(hours * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} ${rounded === 1 ? 'hour' : 'hours'}`;
}

function formatDurationShort(hours: number): string {
  const seconds = hours * 3600;
  if (seconds < 90) return `${Math.max(1, Math.round(seconds))} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  const rounded = Math.round(hours * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} h`;
}

function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  const rounded = Math.round(km * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} km`;
}

/**
 * Human-scale comparisons for a water (consumed) figure in litres.
 * Like the CO2e anchors, these are order-of-magnitude figures and exist to
 * build intuition, not to be precise. Volume is not water stress.
 */
export interface WaterComparison {
  id: string;
  /** Litres consumed for one unit of the activity. */
  litersPerUnit: number;
  /** Singular noun phrase. */
  singular: string;
  /** Plural noun phrase. */
  plural: string;
  /** Short plural label for compact output, e.g. "glasses". */
  short: string;
  /** Short singular label for compact output, e.g. "glass". */
  shortSingular: string;
}

/**
 * Anchors sorted by footprint, smallest first. The small end matters: a
 * single prompt lands in the microlitre range, so anchors coarser than a
 * teaspoon would render every figure as "less than one".
 */
export const WATER_COMPARISONS: readonly WaterComparison[] = [
  {
    id: 'drop',
    litersPerUnit: 0.00005,
    singular: 'drop of water',
    plural: 'drops of water',
    short: 'drops',
    shortSingular: 'drop',
  },
  {
    id: 'teaspoon',
    litersPerUnit: 0.005,
    singular: 'teaspoon',
    plural: 'teaspoons',
    short: 'teaspoons',
    shortSingular: 'teaspoon',
  },
  {
    id: 'glass',
    litersPerUnit: 0.25,
    singular: 'glass of water',
    plural: 'glasses of water',
    short: 'glasses',
    shortSingular: 'glass',
  },
  {
    id: 'flush',
    litersPerUnit: 6,
    singular: 'toilet flush',
    plural: 'toilet flushes',
    short: 'flushes',
    shortSingular: 'flush',
  },
  {
    id: 'dishwasher',
    litersPerUnit: 12,
    singular: 'dishwasher cycle',
    plural: 'dishwasher cycles',
    short: 'dishwashers',
    shortSingular: 'dishwasher',
  },
  {
    id: 'shower',
    litersPerUnit: 50,
    singular: 'short shower',
    plural: 'short showers',
    short: 'showers',
    shortSingular: 'shower',
  },
  {
    id: 'bath',
    litersPerUnit: 150,
    singular: 'bath',
    plural: 'baths',
    short: 'baths',
    shortSingular: 'bath',
  },
];

function closestWaterComparison(
  liters: number,
): { comparison: WaterComparison; quantity: number } | null {
  if (!Number.isFinite(liters) || liters <= 0) return null;
  let best = WATER_COMPARISONS[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const c of WATER_COMPARISONS) {
    const quantity = liters / c.litersPerUnit;
    const distance = Math.abs(Math.log10(Math.max(quantity, 1e-9)));
    if (distance < bestDistance) {
      bestDistance = distance;
      best = c;
    }
  }
  return { comparison: best, quantity: liters / best.litersPerUnit };
}

/**
 * Describe a water (consumed) footprint as a familiar everyday activity.
 * Uses {@link formatSmallCount}, the same count formatter as
 * {@link describeImpact}.
 */
export function describeWaterImpact(liters: number): string {
  const match = closestWaterComparison(liters);
  if (!match) return 'no measurable footprint';
  const count = formatSmallCount(match.quantity);
  if (count === null) return `less than one ${match.comparison.singular}`;
  return `${count} ${count === '1' ? match.comparison.singular : match.comparison.plural}`;
}

/**
 * Compact version of {@link describeWaterImpact} for tight UI spaces.
 * Uses {@link formatSmallCount}, the same count formatter as
 * {@link describeImpactCompact}.
 */
export function describeWaterImpactCompact(liters: number): string {
  const match = closestWaterComparison(liters);
  if (!match) return '';
  const singular = match.comparison.shortSingular;
  const count = formatSmallCount(match.quantity);
  return count === null
    ? `<1 ${singular}`
    : `${count} ${count === '1' ? singular : match.comparison.short}`;
}

/**
 * Describe a footprint as the closest everyday activity, e.g.
 * "1 hour of streaming video" or "less than one smartphone charge".
 * Returns "no measurable footprint" for zero or invalid input.
 */
export function describeImpact(gramsCO2e: number): string {
  if (!Number.isFinite(gramsCO2e) || gramsCO2e <= 0) {
    return 'no measurable footprint';
  }
  const { comparison, quantity } = closestComparison(gramsCO2e);
  switch (comparison.unit) {
    case 'hour':
      return `${formatDuration(quantity)} of ${comparison.singular}`;
    case 'km':
      return `${formatDistance(quantity)} of ${comparison.singular}`;
    case 'each': {
      const count = formatSmallCount(quantity);
      if (count === null) return `less than one ${comparison.singular}`;
      return `${count} ${count === '1' ? comparison.singular : comparison.plural}`;
    }
  }
}

/**
 * Compact version for the footer, e.g. "1 h streaming" or "<1 phone charge".
 * Returns an empty string for zero or invalid input.
 */
export function describeImpactCompact(gramsCO2e: number): string {
  if (!Number.isFinite(gramsCO2e) || gramsCO2e <= 0) return '';
  const { comparison, quantity } = closestComparison(gramsCO2e);
  if (comparison.unit === 'hour') {
    return `${formatDurationShort(quantity)} ${comparison.short}`;
  }
  if (comparison.unit === 'km') {
    return `${formatDistance(quantity)} ${comparison.short}`;
  }
  const singular = comparison.shortSingular;
  const count = formatSmallCount(quantity);
  return count === null
    ? `<1 ${singular}`
    : `${count} ${count === '1' ? singular : comparison.short}`;
}
