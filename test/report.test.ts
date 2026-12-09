import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateSession,
  formatFooterSummary,
  formatSessionReport,
} from '../src/report.ts';
import { staticGridIntensity } from '../src/grid.ts';

const entries = [
  {
    type: 'message',
    message: {
      role: 'assistant',
      model: 'llama-3.1-8b',
      usage: { input: 1000, output: 500, cacheRead: 0, cacheWrite: 0 },
    },
  },
  {
    type: 'message',
    message: {
      role: 'assistant',
      model: 'gpt-4o',
      usage: { input: 1000, output: 500, cacheRead: 0, cacheWrite: 0 },
    },
  },
];

test('session estimate totals per-model results', () => {
  const report = estimateSession(entries, staticGridIntensity('FR'));
  assert.equal(report.perModel.length, 2);
  const sum = report.perModel.reduce(
    (total, entry) => total + entry.estimate.gramsCO2e,
    0,
  );
  assert.ok(Math.abs(sum - report.gramsCO2e) < 1e-12);
  assert.ok(report.gramsCO2e > 0);
  assert.ok(report.lowGramsCO2e <= report.gramsCO2e);
});

test('session report exposes the effective default PUE', () => {
  const report = estimateSession(entries, staticGridIntensity('FR'));
  assert.equal(report.pue, 1.2);
  assert.equal(
    estimateSession(entries, staticGridIntensity('FR'), { pue: 1.4 }).pue,
    1.4,
  );
  assert.equal(
    estimateSession(entries, staticGridIntensity('FR'), { pue: 0 }).pue,
    1.2,
  );
});

test('models are sorted by descending footprint', () => {
  const report = estimateSession(entries, staticGridIntensity('FR'));
  assert.ok(
    report.perModel[0].estimate.gramsCO2e >=
      report.perModel[1].estimate.gramsCO2e,
  );
});

test('empty session yields a friendly message', () => {
  const report = estimateSession([], staticGridIntensity('FR'));
  assert.match(formatSessionReport(report), /No token usage/);
});

test('non-empty session report includes a relatable comparison', () => {
  const report = estimateSession(entries, staticGridIntensity('FR'));
  assert.match(formatSessionReport(report), /About the same as: /);
});

test('non-empty session report includes aggregated water', () => {
  const report = estimateSession(entries, staticGridIntensity('FR'));
  assert.match(formatSessionReport(report), /Water:/);
  assert.ok(report.waterLiters > 0);
  assert.ok(report.lowWaterLiters <= report.waterLiters);
  assert.ok(report.waterLiters <= report.highWaterLiters);
  // Aggregation per-model sums cleanly.
  const sum = report.perModel.reduce(
    (total, entry) => total + entry.estimate.water.liters,
    0,
  );
  assert.ok(Math.abs(sum - report.waterLiters) < 1e-12);
});

test('formatFooterSummary shows carbon and water', () => {
  const summary = formatFooterSummary(6, 0.00126);
  assert.match(summary, /^🌱 6\.000 g/);
  assert.match(summary, /💧 1\.26 mL/);
  assert.match(summary, /·/);
});

test('formatFooterSummary omits the water half when there is none', () => {
  assert.equal(formatFooterSummary(6, 0), '🌱 6.000 g ≈ 1 phone charge');
  assert.ok(!formatFooterSummary(6, Number.NaN).includes('💧'));
});

test('formatFooterSummary still renders for a zero-footprint session', () => {
  assert.equal(formatFooterSummary(0, 0), '🌱 0 g');
});
