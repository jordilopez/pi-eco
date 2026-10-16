import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  collectSessionUsage,
  entriesAfterReset,
  totalTokens,
} from '../src/session.ts';

const entries = [
  { type: 'message', message: { role: 'user', content: 'hi' } },
  {
    type: 'message',
    message: {
      role: 'assistant',
      model: 'llama-3.1-8b',
      usage: { input: 100, output: 50, cacheRead: 10, cacheWrite: 5 },
    },
  },
  {
    type: 'message',
    message: {
      role: 'assistant',
      model: 'llama-3.1-8b',
      usage: { input: 200, output: 100, cacheRead: 0, cacheWrite: 0 },
    },
  },
  {
    type: 'message',
    message: {
      role: 'assistant',
      model: 'gpt-4o',
      usage: { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 },
    },
  },
  {
    type: 'usage',
    model: 'gpt-4o',
    usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
  },
  { type: 'message', message: { role: 'assistant' } },
];

test('aggregates usage per model', () => {
  const usage = collectSessionUsage(entries);
  assert.equal(usage.perModel['llama-3.1-8b'].input, 300);
  assert.equal(usage.perModel['llama-3.1-8b'].output, 150);
  assert.equal(usage.perModel['llama-3.1-8b'].cacheRead, 10);
  assert.equal(usage.perModel['llama-3.1-8b'].requests, 2);
  assert.equal(usage.perModel['gpt-4o'].requests, 2);
});

test('totals span all models', () => {
  const usage = collectSessionUsage(entries);
  assert.equal(usage.totals.input, 311);
  assert.equal(usage.totals.output, 171);
  assert.equal(totalTokens(usage.totals), 311 + 171 + 10 + 5);
});

test('ignores malformed entries', () => {
  const usage = collectSessionUsage([
    null,
    undefined,
    {},
    { type: 'message' },
    'nope',
  ]);
  assert.equal(usage.totals.requests, 0);
});

test('entriesAfterReset drops usage before the last marker', () => {
  const marker = { type: 'custom', customType: 'pi-eco-reset' };
  const before = {
    type: 'message',
    message: {
      role: 'assistant',
      model: 'm',
      usage: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 },
    },
  };
  const after = {
    type: 'message',
    message: {
      role: 'assistant',
      model: 'm',
      usage: { input: 7, output: 0, cacheRead: 0, cacheWrite: 0 },
    },
  };
  const usage = collectSessionUsage(entriesAfterReset([before, marker, after]));
  assert.equal(usage.totals.input, 7, 'only usage after the marker counts');
});

test('entriesAfterReset keeps everything without a marker', () => {
  assert.equal(entriesAfterReset(entries).length, entries.length);
});

test('entriesAfterReset uses the most recent marker', () => {
  const marker = { type: 'custom', customType: 'pi-eco-reset' };
  const branch = [marker, entries[1], marker, entries[3]];
  assert.equal(entriesAfterReset(branch).length, 1);
});
