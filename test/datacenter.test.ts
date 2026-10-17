import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveDatacenterRegion } from '../src/datacenter.ts';

test('explicit region wins over everything', () => {
  const resolution = resolveDatacenterRegion({
    provider: 'deepseek',
    explicitRegion: 'gb',
    configuredRegion: 'DE',
  });
  assert.equal(resolution.region, 'GB');
  assert.equal(resolution.source, 'explicit');
  assert.equal(resolution.widen, 'none');
});

test('configured region wins over provider hints', () => {
  const resolution = resolveDatacenterRegion({
    provider: 'deepseek',
    configuredRegion: 'FR',
  });
  assert.equal(resolution.region, 'FR');
  assert.equal(resolution.source, 'config');
  assert.equal(resolution.widen, 'none');
});

test('local provider without config falls back to WORLD and widens fully', () => {
  const resolution = resolveDatacenterRegion({ provider: 'ollama' });
  assert.equal(resolution.region, 'WORLD');
  assert.equal(resolution.source, 'local');
  assert.equal(resolution.widen, 'full');
});

test('provider hint is used with a partial widen', () => {
  const resolution = resolveDatacenterRegion({ provider: 'deepseek' });
  assert.equal(resolution.region, 'CN');
  assert.equal(resolution.source, 'provider');
  assert.equal(resolution.widen, 'partial');
});

test('unknown provider widens fully', () => {
  const resolution = resolveDatacenterRegion({ provider: 'openrouter' });
  assert.equal(resolution.region, 'WORLD');
  assert.equal(resolution.source, 'unknown');
  assert.equal(resolution.widen, 'full');
});
