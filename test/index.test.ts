import { test } from 'node:test';
import assert from 'node:assert/strict';
import extension from '../index.ts';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

interface RegisteredCommandLike {
  handler: (args: string, context: unknown) => Promise<void>;
}

interface RegisteredToolLike {
  name: string;
  execute: (...args: readonly unknown[]) => Promise<unknown>;
}

test('registers both tools and the carbon command', () => {
  const tools: string[] = [];
  const commands: string[] = [];
  const pi = {
    registerFlag: () => undefined,
    getFlag: () => undefined,
    registerTool: (tool: { name: string }) => tools.push(tool.name),
    registerCommand: (name: string) => commands.push(name),
    on: () => () => undefined,
  } as unknown as ExtensionAPI;

  extension(pi);

  assert.deepEqual(tools.sort(), ['carbon_estimate', 'carbon_session']);
  assert.deepEqual(commands, ['carbon']);
});

test('carbon_estimate structured output includes declared water fields', async () => {
  const tools: RegisteredToolLike[] = [];
  const pi = {
    registerFlag: () => undefined,
    getFlag: () => undefined,
    registerTool: (tool: RegisteredToolLike) => tools.push(tool),
    registerCommand: () => undefined,
    on: () => () => undefined,
  } as unknown as ExtensionAPI;

  extension(pi);
  const tool = tools.find(({ name }) => name === 'carbon_estimate');
  assert.ok(tool);

  const result = (await tool.execute(
    'test-call',
    {
      model: '70b',
      inputTokens: 10,
      outputTokens: 10,
      datacenterRegion: 'FR',
    },
    undefined,
    undefined,
    {
      hasUI: false,
      model: { id: '70b', provider: 'test' },
    },
  )) as { structuredContent: Record<string, unknown> };

  assert.equal(typeof result.structuredContent.waterWue, 'number');
  assert.equal(typeof result.structuredContent.gridWaterIntensity, 'number');
  assert.equal(typeof result.structuredContent.waterLiters, 'number');
  assert.equal(typeof result.structuredContent.highWaterLiters, 'number');
});

test('carbon reset is safe in a headless context', async () => {
  const commands = new Map<string, RegisteredCommandLike>();
  const appended: string[] = [];
  const pi = {
    registerFlag: () => undefined,
    getFlag: () => undefined,
    registerTool: () => undefined,
    registerCommand: (name: string, options: RegisteredCommandLike) =>
      commands.set(name, options),
    on: () => () => undefined,
    appendEntry: (type: string) => appended.push(type),
  } as unknown as ExtensionAPI;

  extension(pi);
  const context = {
    hasUI: false,
    sessionManager: { getBranch: () => [] },
  };
  await commands.get('carbon')?.handler('reset', context);
  assert.deepEqual(appended, ['pi-eco-reset']);
});
