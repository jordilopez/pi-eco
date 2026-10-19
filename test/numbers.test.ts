import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nonNegative } from '../src/numbers.ts';

test('nonNegative passes through a positive finite number', () => {
  assert.equal(nonNegative(5), 5);
  assert.equal(nonNegative(0.001), 0.001);
  assert.equal(nonNegative(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
});

test('nonNegative rejects the various failure shapes', () => {
  assert.equal(nonNegative(undefined), 0);
  assert.equal(nonNegative(0), 0);
  assert.equal(nonNegative(-1), 0);
  assert.equal(nonNegative(Number.NaN), 0);
  assert.equal(nonNegative(Number.POSITIVE_INFINITY), 0);
  assert.equal(nonNegative(Number.NEGATIVE_INFINITY), 0);
});
