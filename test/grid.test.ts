import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  staticGridIntensity,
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
