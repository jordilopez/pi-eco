import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateWater,
  formatVolume,
  WUE_DEFAULT_L_PER_KWH,
  WUE_LOW_L_PER_KWH,
  WUE_HIGH_L_PER_KWH,
} from '../src/water.ts';
import { staticGridWaterIntensity } from '../src/grid.ts';

test('estimateWater returns positive litres with ordered range for non-zero input', () => {
  const result = estimateWater({
    facilityKwh: 1,
    region: 'US',
    gridWaterIntensity: 0.7,
    gridWaterLow: 0.35,
    gridWaterHigh: 1.05,
  });
  assert.ok(result.liters > 0);
  assert.ok(result.lowLiters > 0);
  assert.ok(result.highLiters > 0);
  assert.ok(result.lowLiters <= result.liters);
  assert.ok(result.liters <= result.highLiters);
  assert.equal(result.wue, WUE_DEFAULT_L_PER_KWH);
});

test('estimateWater rejects zero facility energy', () => {
  const result = estimateWater({ facilityKwh: 0, region: 'US' });
  assert.equal(result.liters, 0);
  assert.equal(result.lowLiters, 0);
  assert.equal(result.highLiters, 0);
  assert.ok(result.notes.some((n) => /No facility energy/i.test(n)));
});

test('estimateWater rejects negative facility energy as zero', () => {
  const result = estimateWater({ facilityKwh: -5, region: 'US' });
  assert.equal(result.liters, 0);
});

test('estimateWater respects explicit WUE overrides', () => {
  const tight = estimateWater({
    facilityKwh: 1,
    region: 'US',
    gridWaterIntensity: 0.7,
    gridWaterLow: 0.7,
    gridWaterHigh: 0.7,
    wue: 0.5,
    wueLow: 0.4,
    wueHigh: 0.6,
  });
  assert.ok(tight.liters > 0);
  assert.ok(tight.lowLiters < tight.liters);
  assert.ok(tight.liters < tight.highLiters);
  // Tight WUE band == tight water band
  assert.ok(tight.highLiters - tight.liters < 1);
});

test('preserves explicit zero water bounds', () => {
  const result = estimateWater({
    facilityKwh: 1,
    wue: 1,
    wueLow: 0,
    wueHigh: 1,
    gridWaterIntensity: 0.7,
    gridWaterLow: 0,
    gridWaterHigh: 0.7,
  });
  assert.equal(result.lowLiters, 0);
});

test('estimateWater without grid water intensity emits a warning note', () => {
  const result = estimateWater({ facilityKwh: 1 });
  assert.ok(result.notes.some((n) => /grid water intensity supplied/i.test(n)));
});

test('estimateWater is consistent with the defaults: central on-site term is WUE default', () => {
  const result = estimateWater({ facilityKwh: 1 });
  // No gridWaterIntensity supplied -> off-site term zero, central = facility * WUE.
  assert.ok(Math.abs(result.liters - WUE_DEFAULT_L_PER_KWH * 1) < 1e-9);
});

test('staticGridWaterIntensity returns a positive value for known regions', () => {
  const us = staticGridWaterIntensity('US');
  assert.ok(us.litersPerKwh > 0);
  assert.ok(us.lowLitersPerKwh <= us.litersPerKwh);
  assert.ok(us.litersPerKwh <= us.highLitersPerKwh);
  assert.equal(us.region, 'US');
});

test('staticGridWaterIntensity falls back to WORLD for unknown regions', () => {
  const unknown = staticGridWaterIntensity('XX-INVALID');
  assert.equal(unknown.region, 'XX-INVALID');
  assert.ok(unknown.litersPerKwh > 0);
});

test('staticGridWaterIntensity picks lower values for hydro-dominant grids', () => {
  const hydro = staticGridWaterIntensity('CA-QC');
  const coal = staticGridWaterIntensity('PL');
  assert.ok(
    hydro.litersPerKwh < coal.litersPerKwh,
    `expected CA-QC (${hydro.litersPerKwh} L/kWh) < PL (${coal.litersPerKwh} L/kWh)`,
  );
});

test('formatVolume uses mL / L / m³ appropriately', () => {
  assert.equal(formatVolume(0), '0 L');
  assert.match(formatVolume(0.5e-6), /µL/);
  assert.match(formatVolume(0.05), /mL/);
  assert.match(formatVolume(2.5), /^2\./);
  assert.match(formatVolume(1500), /m³/);
});

test('worst-case WUE band stays bounded', () => {
  // Even at 5 kWh with the high band, the figure is enumerable.
  const result = estimateWater({
    facilityKwh: 5,
    region: 'IN',
    gridWaterIntensity: 1.7,
    gridWaterLow: 0.85,
    gridWaterHigh: 2.55,
    wue: WUE_HIGH_L_PER_KWH,
    wueLow: WUE_LOW_L_PER_KWH,
    wueHigh: WUE_HIGH_L_PER_KWH,
  });
  // central = 5 * (1.0 + 1.7) = 13.5, high = 5 * (2.0 + 2.55) = 22.75
  assert.ok(result.liters > 0);
  assert.ok(result.highLiters > result.liters);
  assert.ok(
    Math.abs(result.highLiters - 5 * (WUE_HIGH_L_PER_KWH + 2.55)) < 1e-9,
  );
});
