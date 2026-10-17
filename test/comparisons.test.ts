import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeImpact, describeImpactCompact } from '../src/comparisons.ts';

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
