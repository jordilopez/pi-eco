import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateCarbon,
  formatEnergy,
  formatEstimate,
  formatMass,
} from '../src/estimator.ts';

test('estimateCarbon returns a positive estimate with an ordered range', () => {
  const result = estimateCarbon({
    model: 'meta-llama/Llama-3.1-8B',
    inputTokens: 500,
    outputTokens: 500,
    gridIntensity: 400,
    gridLow: 320,
    gridHigh: 520,
    region: 'WORLD',
  });
  assert.ok(result.gramsCO2e > 0, 'central estimate is positive');
  assert.ok(result.lowGramsCO2e <= result.gramsCO2e, 'low <= central');
  assert.ok(result.gramsCO2e <= result.highGramsCO2e, 'central <= high');
  assert.equal(result.activeParamsB, 8);
  assert.equal(result.modelConfidence, 'published');
  assert.ok(result.facilityKwh > result.computeKwh, 'PUE increases energy');
});

test('preserves an explicit zero lower grid bound', () => {
  const result = estimateCarbon({
    model: '70b',
    outputTokens: 1000,
    gridIntensity: 400,
    gridLow: 0,
    gridHigh: 500,
  });
  assert.equal(result.lowGramsCO2e, 0);
});

test('decode is less efficient per token than prefill', () => {
  const result = estimateCarbon({
    model: '70b',
    inputTokens: 1000,
    outputTokens: 1000,
    gridIntensity: 400,
  });
  // Same token count, but decode energy per token is higher.
  assert.ok(result.breakdown.decodeJoules > result.breakdown.prefillJoules);
});

test('cached input costs less than uncached input', () => {
  const uncached = estimateCarbon({
    model: '70b',
    inputTokens: 10_000,
    gridIntensity: 400,
  });
  const cached = estimateCarbon({
    model: '70b',
    cacheReadTokens: 10_000,
    gridIntensity: 400,
  });
  assert.ok(cached.computeKwh < uncached.computeKwh);
  assert.ok(cached.computeKwh > 0);
});

test('measured energy bypasses the FLOPs model', () => {
  const result = estimateCarbon({
    model: '70b',
    inputTokens: 1,
    outputTokens: 1,
    measuredEnergyKwh: 0.001,
    gridIntensity: 400,
    pue: 1.2,
  });
  assert.equal(result.computeKwh, 0.001);
  assert.ok(result.notes.some((note) => note.includes('measuredEnergyKwh')));
});

test('missing grid intensity yields zero CO2e and a note', () => {
  const result = estimateCarbon({
    model: '70b',
    inputTokens: 100,
    outputTokens: 100,
  });
  assert.equal(result.gramsCO2e, 0);
  assert.ok(result.notes.some((note) => note.includes('No grid intensity')));
});

test('embodied term is opt-in and excluded from the total', () => {
  const off = estimateCarbon({
    model: '70b',
    outputTokens: 1000,
    gridIntensity: 400,
  });
  const on = estimateCarbon({
    model: '70b',
    outputTokens: 1000,
    gridIntensity: 400,
    includeEmbodied: true,
  });
  assert.equal(off.embodiedGramsCO2e, 0);
  assert.ok(on.embodiedGramsCO2e > 0);
  assert.equal(on.gramsCO2e, off.gramsCO2e, 'embodied is reported separately');
});

test('formatMass picks sensible units', () => {
  assert.equal(formatMass(0), '0 g');
  assert.match(formatMass(0.000001), /µg$/);
  assert.match(formatMass(0.5), /mg$/);
  assert.match(formatMass(5), / g$/);
  assert.match(formatMass(5000), /kg$/);
});

test('formatEnergy picks sensible units', () => {
  assert.match(formatEnergy(1e-6), /mWh$/);
  assert.match(formatEnergy(0.01), /Wh$/);
  assert.match(formatEnergy(2), /kWh$/);
});

test('formatEstimate includes a relatable comparison', () => {
  const result = estimateCarbon({
    model: '70b',
    inputTokens: 10_000,
    outputTokens: 5_000,
    gridIntensity: 400,
  });
  assert.match(formatEstimate(result), /About the same as: /);
});

test('estimateCarbon always returns a Water result', () => {
  const result = estimateCarbon({
    model: '70b',
    inputTokens: 1_000,
    outputTokens: 500,
    gridIntensity: 400,
    region: 'US',
  });
  assert.ok(result.water, 'water object present');
  assert.ok(result.water.liters > 0, 'central > 0');
  assert.ok(result.water.lowLiters <= result.water.liters);
  assert.ok(result.water.liters <= result.water.highLiters);
});

test('formatEstimate includes a Water line', () => {
  const result = estimateCarbon({
    model: '70b',
    inputTokens: 1_000,
    outputTokens: 500,
    gridIntensity: 400,
    region: 'US',
  });
  assert.match(formatEstimate(result), /Water:/);
  assert.match(formatEstimate(result), /consumed/);
});
