/**
 * Aggregate token usage from a session branch, grouped by model.
 *
 * Works on the structural shape of pi session entries so it stays testable
 * without importing the pi runtime. Two entry shapes carry usage:
 *  - `{ type: "message", message: { role: "assistant", model, usage } }`
 *  - `{ type: "usage", model, usage }` (non-context usage such as cache warming)
 */

export interface TokenTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Number of usage-bearing messages counted. */
  requests: number;
}

export interface SessionUsage {
  /** Totals keyed by model id. */
  perModel: Record<string, TokenTotals>;
  /** Grand totals across all models. */
  totals: TokenTotals;
}

interface UsageLike {
  input?: unknown;
  output?: unknown;
  cacheRead?: unknown;
  cacheWrite?: unknown;
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function emptyTotals(): TokenTotals {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, requests: 0 };
}

function addUsage(target: TokenTotals, usage: UsageLike | undefined): void {
  if (!usage || typeof usage !== 'object') return;
  target.input += num(usage.input);
  target.output += num(usage.output);
  target.cacheRead += num(usage.cacheRead);
  target.cacheWrite += num(usage.cacheWrite);
  target.requests += 1;
}

/** Collect per-model and total token usage from session entries. */
export function collectSessionUsage(entries: readonly unknown[]): SessionUsage {
  const perModel: Record<string, TokenTotals> = {};
  const totals = emptyTotals();

  const record = (model: unknown, usage: unknown): void => {
    const key =
      typeof model === 'string' && model.length > 0 ? model : 'unknown';
    const bucket = (perModel[key] ??= emptyTotals());
    addUsage(bucket, usage as UsageLike);
    addUsage(totals, usage as UsageLike);
  };

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as {
      type?: unknown;
      message?: unknown;
      model?: unknown;
      usage?: unknown;
    };
    if (e.type === 'message') {
      const message = e.message as
        { role?: unknown; model?: unknown; usage?: unknown } | undefined;
      if (message && message.role === 'assistant' && message.usage) {
        record(message.model, message.usage);
      }
    } else if (e.type === 'usage' && e.usage) {
      record(e.model, e.usage);
    }
  }

  return { perModel, totals };
}

/** Custom-entry type marking a counter reset. Usage before it is ignored. */
export const RESET_MARKER = 'pi-eco-reset';

/**
 * Slice a session branch to start after the most recent reset marker.
 * Returns the input unchanged when no marker is present.
 */
export function entriesAfterReset(
  entries: readonly unknown[],
  marker = RESET_MARKER,
): readonly unknown[] {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i] as
      { type?: unknown; customType?: unknown } | undefined;
    if (entry?.type === 'custom' && entry.customType === marker) {
      return entries.slice(i + 1);
    }
  }
  return entries;
}

/** Sum of every token category in a totals object. */
export function totalTokens(totals: TokenTotals): number {
  return totals.input + totals.output + totals.cacheRead + totals.cacheWrite;
}
