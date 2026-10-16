import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveModelEnergy } from '../src/models.ts';

test('curated open-weight models resolve to published counts', () => {
  assert.equal(resolveModelEnergy('meta-llama/Llama-3.1-8B').activeParamsB, 8);
  assert.equal(
    resolveModelEnergy('meta-llama/Llama-3.1-70B').activeParamsB,
    70,
  );
  assert.equal(
    resolveModelEnergy('mistralai/Mixtral-8x7B-Instruct-v0.1').activeParamsB,
    12.9,
  );
  assert.equal(resolveModelEnergy('deepseek-ai/DeepSeek-V3').activeParamsB, 37);
  assert.equal(resolveModelEnergy('openai/gpt-oss-120b').activeParamsB, 5.1);
});

test('active-parameter notation wins over total-parameter notation', () => {
  const qwen = resolveModelEnergy('qwen3-235b-a22b');
  assert.equal(qwen.activeParamsB, 22);
});

test('MoE notation assumes top-2 routing', () => {
  assert.equal(resolveModelEnergy('8x7b').activeParamsB, 14);
});

test('dense parameter counts are parsed', () => {
  assert.equal(resolveModelEnergy('some-70b-model').activeParamsB, 70);
  assert.equal(resolveModelEnergy('phi-3-medium').activeParamsB, 14);
});

test('unknown models fall back to a frontier default', () => {
  const model = resolveModelEnergy('gpt-4o');
  assert.equal(model.confidence, 'estimated');
  assert.ok(model.activeParamsB > 0);
});

test('compact model heuristics apply', () => {
  assert.equal(resolveModelEnergy('gpt-4o-mini').activeParamsB, 10);
  assert.equal(resolveModelEnergy('gemini-2.0-flash-lite').activeParamsB, 3);
});
