import { test } from 'node:test';
import assert from 'node:assert/strict';
import { providerLocation } from '../src/providers.ts';

test('local providers are recognised', () => {
  assert.equal(providerLocation('ollama').kind, 'local');
  assert.equal(providerLocation('lmstudio').kind, 'local');
  assert.equal(providerLocation('LMStudio').kind, 'local');
});

test('single-region providers resolve to a labelled estimate', () => {
  const deepseek = providerLocation('deepseek');
  assert.equal(deepseek.kind, 'region');
  assert.equal(deepseek.region, 'CN');
  assert.equal(deepseek.confidence, 'estimated');

  const mistral = providerLocation('mistral');
  assert.equal(mistral.kind, 'region');
  assert.equal(mistral.region, 'FR');
});

test('aggregators and multi-region providers are unknown', () => {
  assert.equal(providerLocation('openrouter').kind, 'unknown');
  assert.equal(providerLocation('openai').kind, 'unknown');
  assert.equal(providerLocation('anthropic').kind, 'unknown');
  assert.equal(providerLocation('hyper').kind, 'unknown');
});

test('missing provider is unknown, not a crash', () => {
  assert.equal(providerLocation(undefined).kind, 'unknown');
  assert.equal(providerLocation('').kind, 'unknown');
});
