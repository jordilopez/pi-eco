import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchLiveGridIntensity,
  knownRegions,
  resolveGridIntensity,
  staticGridIntensity,
  unknownLocationGrid,
  widenGrid,
  DEFAULT_REGION,
  GRID_TABLE,
} from '../src/grid.ts';

test('known regions resolve to the table value', () => {
  const fr = staticGridIntensity('FR');
  assert.equal(fr.gramsPerKwh, GRID_TABLE.FR);
  assert.equal(fr.region, 'FR');
  assert.ok(fr.lowGramsPerKwh <= fr.gramsPerKwh);
  assert.ok(fr.highGramsPerKwh >= fr.gramsPerKwh);
});

test('region lookup is case-insensitive', () => {
  assert.equal(
    staticGridIntensity('fr').gramsPerKwh,
    staticGridIntensity('FR').gramsPerKwh,
  );
});

test('unknown regions fall back to WORLD', () => {
  const unknown = staticGridIntensity('ZZ-NOWHERE');
  assert.equal(unknown.gramsPerKwh, GRID_TABLE.WORLD);
  assert.ok(unknown.source.includes('unknown region'));
});

test('default region is WORLD', () => {
  assert.equal(staticGridIntensity().region, DEFAULT_REGION);
});

test('fetchLiveGridIntensity returns null for regions without a live provider', async () => {
  // FR has no live provider; the dispatcher should fall through to null
  // without ever hitting the network.
  assert.equal(await fetchLiveGridIntensity('FR'), null);
  assert.equal(await fetchLiveGridIntensity('DE'), null);
  assert.equal(await fetchLiveGridIntensity('XX-UNKNOWN'), null);
});

test('fetchLiveGridIntensity parses UK actual intensity', async () => {
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({ data: [{ intensity: { actual: 123 } }] }),
    })) as unknown as typeof fetch;
    const result = await fetchLiveGridIntensity('GB');
    assert.equal(result?.gramsPerKwh, 123);
    assert.equal(result?.live, true);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('fetchLiveGridIntensity falls back to UK forecast', async () => {
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({ data: [{ intensity: { forecast: 234 } }] }),
    })) as unknown as typeof fetch;
    const result = await fetchLiveGridIntensity('GB');
    assert.equal(result?.gramsPerKwh, 234);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('fetchLiveGridIntensity returns null for malformed UK data', async () => {
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({ data: [{ intensity: { actual: 'not-a-number' } }] }),
    })) as unknown as typeof fetch;
    assert.equal(await fetchLiveGridIntensity('GB'), null);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('fetchLiveGridIntensity aggregates the latest EIA fuel mix', async () => {
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.EIA_API_KEY;
  try {
    process.env.EIA_API_KEY = 'test-key';
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({
        response: {
          data: [
            { period: '2026-01-01T01', fueltypeid: 'NG', value: '10' },
            { period: '2026-01-01T01', fueltypeid: 'WND', value: '10' },
            { period: '2026-01-01T00', fueltypeid: 'COW', value: '100' },
          ],
        },
      }),
    })) as unknown as typeof fetch;
    const result = await fetchLiveGridIntensity('US-CAL-CISO');
    assert.equal(result?.gramsPerKwh, Math.round((10 * 430 + 10 * 11) / 20));
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.EIA_API_KEY;
    else process.env.EIA_API_KEY = previousKey;
  }
});

test('fetchLiveGridIntensity returns null for US zones when EIA_API_KEY is absent', async () => {
  const previous = process.env.EIA_API_KEY;
  try {
    delete process.env.EIA_API_KEY;
    assert.equal(await fetchLiveGridIntensity('US-CAL-CISO'), null);
  } finally {
    if (previous !== undefined) process.env.EIA_API_KEY = previous;
  }
});

test('resolveGridIntensity falls back to static when no live source applies', async () => {
  const resolved = await resolveGridIntensity('FR', { live: true });
  assert.equal(resolved.region, 'FR');
  assert.equal(resolved.live, false);
  assert.equal(resolved.gramsPerKwh, GRID_TABLE.FR);
});

test('knownRegions lists every static-table key', () => {
  const known = new Set(knownRegions());
  assert.equal(known.size, Object.keys(GRID_TABLE).length);
  assert.ok(known.has('WORLD'));
  assert.ok(known.has('GB'));
  assert.ok(known.has('US-CAL-CISO'));
});

test('unknownLocationGrid spans a wide plausible band', () => {
  const grid = unknownLocationGrid();
  assert.equal(grid.region, 'WORLD');
  assert.ok(grid.lowGramsPerKwh < grid.gramsPerKwh);
  assert.ok(grid.highGramsPerKwh > grid.gramsPerKwh);
  assert.ok(grid.lowGramsPerKwh <= 100);
  assert.ok(grid.highGramsPerKwh >= 650);
});

test('widenGrid expands the band without changing the central value', () => {
  const base = staticGridIntensity('GB');
  const wide = widenGrid(base, 0.6, 1.6);
  assert.equal(wide.gramsPerKwh, base.gramsPerKwh);
  assert.ok(wide.lowGramsPerKwh < base.lowGramsPerKwh);
  assert.ok(wide.highGramsPerKwh > base.highGramsPerKwh);
});
