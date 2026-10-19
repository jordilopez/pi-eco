/**
 * Small numeric coercions used across the math modules.
 *
 * Lives in its own module so `src/estimator.ts` and `src/water.ts` share
 * one implementation. Keeping the helper short and pure makes the call
 * sites self-documenting.
 */

/** Coerce an optional number to a finite non-negative value, or 0. */
export function nonNegative(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 0;
}
