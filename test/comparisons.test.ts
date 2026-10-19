import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeImpact,
  describeImpactCompact,
  describeWaterImpact,
  describeWaterImpactCompact,
} from '../src/comparisons.ts';

test('picks the anchor whose quantity is near one', () => {
  assert.equal(describeImpact(6), '1 smartphone charge');
  assert.equal(describeImpact(50), '1 hour of streaming video');
  assert.equal(describeImpact(170), '1 km of petrol-car driving');
  assert.equal(describeImpact(3000), '1 cheeseburger');
});

test('uses plurals and decimals for small counts', () => {
  assert.equal(describeImpact(1), '5 Google searches');
  assert.equal(describeImpact(12), '2 smartphone charges');
});

test('falls back to "less than one" for tiny footprints', () => {
  assert.equal(describeImpact(0.054), 'less than one Google search');
});

test('handles zero and invalid input', () => {
  assert.equal(describeImpact(0), 'no measurable footprint');
  assert.equal(describeImpact(-1), 'no measurable footprint');
  assert.equal(describeImpact(Number.NaN), 'no measurable footprint');
});

test('compact form is short and grammatical', () => {
  assert.equal(describeImpactCompact(6), '1 phone charge');
  assert.equal(describeImpactCompact(12), '2 phone charges');
  assert.equal(describeImpactCompact(50), '1 h streaming');
  assert.equal(describeImpactCompact(0.054), '<1 search');
  assert.equal(describeImpactCompact(0), '');
});

test('larger footprints map to larger anchors', () => {
  assert.equal(describeImpact(1000), '2 loads of laundry');
  assert.equal(describeImpact(10_000), '3.3 cheeseburgers');
});

test('water anchors cover the microlitre-to-litre range', () => {
  // A single prompt lands in the microlitre range and must not collapse
  // to "less than one glass".
  assert.equal(describeWaterImpact(0.00015), '3 drops of water');
  assert.equal(describeWaterImpact(0.00126), 'less than one teaspoon');
  assert.equal(describeWaterImpact(0.25), '1 glass of water');
  assert.equal(describeWaterImpact(6), '1 toilet flush');
  assert.equal(describeWaterImpact(150), '1 bath');
});

test('water compact form pluralises correctly', () => {
  assert.equal(describeWaterImpactCompact(0.00015), '3 drops');
  assert.equal(describeWaterImpactCompact(0.00005), '1 drop');
  assert.equal(describeWaterImpactCompact(0.00126), '<1 teaspoon');
  assert.equal(describeWaterImpactCompact(0.25), '1 glass');
  assert.equal(describeWaterImpactCompact(0), '');
  assert.equal(describeWaterImpactCompact(-1), '');
});
