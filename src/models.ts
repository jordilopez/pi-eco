/**
 * Model -> active-parameter registry.
 *
 * Carbon per token scales with the *active* parameters used per forward pass,
 * not the total parameter count. For dense models the two are equal; for
 * mixture-of-experts models only the routed experts count.
 *
 * Values for open-weight models are published. Values for closed models are
 * estimates and are deliberately labelled as such. Treat every number here as
 * an order-of-magnitude input, not a measurement.
 */

export type Confidence = 'published' | 'estimated';

export interface EnergyModel {
  /** Model id as resolved (the input string). */
  id: string;
  /** Active parameters per token, in billions. */
  activeParamsB: number;
  /** Provenance of the parameter count. */
  source: string;
  /** Whether the parameter count is published or estimated. */
  confidence: Confidence;
}

/** Fallback active-parameter count for an unknown frontier-class model. */
export const DEFAULT_FRONTIER_ACTIVE_PARAMS_B = 40;

interface CuratedEntry {
  activeParamsB: number;
  source: string;
}

/**
 * Curated open-weight models with published active-parameter counts.
 * Keys are matched as substrings of the normalized model id, longest key first.
 */
const CURATED: Record<string, CuratedEntry> = {
  'gpt-oss-120b': {
    activeParamsB: 5.1,
    source: 'OpenAI model card (5.1B active, 117B total)',
  },
  'gpt-oss-20b': {
    activeParamsB: 3.6,
    source: 'OpenAI model card (3.6B active, 21B total)',
  },
  'qwen3-235b-a22b': {
    activeParamsB: 22,
    source: 'Qwen3 model card (22B active, 235B total)',
  },
  'qwen3-30b-a3b': {
    activeParamsB: 3.3,
    source: 'Qwen3 model card (3.3B active, 30B total)',
  },
  'deepseek-r1': {
    activeParamsB: 37,
    source: 'DeepSeek-R1 model card (37B active, 671B total)',
  },
  'deepseek-v3': {
    activeParamsB: 37,
    source: 'DeepSeek-V3 model card (37B active, 671B total)',
  },
  'deepseek-v2': {
    activeParamsB: 21,
    source: 'DeepSeek-V2 model card (21B active, 236B total)',
  },
  'mixtral-8x22b': {
    activeParamsB: 39,
    source: 'Mistral model card (39B active, 141B total)',
  },
  'mixtral-8x7b': {
    activeParamsB: 12.9,
    source: 'Mistral model card (12.9B active, 46.7B total)',
  },
  'llama-3.1-405b': {
    activeParamsB: 405,
    source: 'Meta model card (dense 405B)',
  },
  'llama-3.1-70b': { activeParamsB: 70, source: 'Meta model card (dense 70B)' },
  'llama-3.1-8b': { activeParamsB: 8, source: 'Meta model card (dense 8B)' },
  'llama-3-70b': { activeParamsB: 70, source: 'Meta model card (dense 70B)' },
  'llama-3-8b': { activeParamsB: 8, source: 'Meta model card (dense 8B)' },
  'command-r-plus': {
    activeParamsB: 104,
    source: 'Cohere model card (dense 104B)',
  },
  'command-r': { activeParamsB: 35, source: 'Cohere model card (dense 35B)' },
  'qwen2.5-72b': { activeParamsB: 72, source: 'Qwen model card (dense 72B)' },
  'qwen2.5-32b': { activeParamsB: 32, source: 'Qwen model card (dense 32B)' },
  'qwen2.5-14b': { activeParamsB: 14, source: 'Qwen model card (dense 14B)' },
  'qwen2.5-7b': { activeParamsB: 7, source: 'Qwen model card (dense 7B)' },
  'qwen2.5-3b': { activeParamsB: 3, source: 'Qwen model card (dense 3B)' },
  'gemma-2-27b': { activeParamsB: 27, source: 'Google model card (dense 27B)' },
  'gemma-2-9b': { activeParamsB: 9, source: 'Google model card (dense 9B)' },
  'gemma-2-2b': { activeParamsB: 2, source: 'Google model card (dense 2B)' },
  'phi-3-medium': {
    activeParamsB: 14,
    source: 'Microsoft model card (dense 14B)',
  },
  'phi-3-mini': {
    activeParamsB: 3.8,
    source: 'Microsoft model card (dense 3.8B)',
  },
  'mistral-large': {
    activeParamsB: 123,
    source: 'Mistral model card (dense 123B)',
  },
  'mistral-small': {
    activeParamsB: 24,
    source: 'Mistral model card (dense 24B)',
  },
  'mistral-7b': { activeParamsB: 7, source: 'Mistral model card (dense 7B)' },
};

/** Normalize a model id for matching: lowercase, provider prefix and separators stripped. */
function normalize(id: string): string {
  return id
    .toLowerCase()
    .replace(/^[^/]*\//, '') // drop provider prefix, e.g. "meta-llama/"
    .replace(/[_\s]+/g, '-');
}

/** Heuristics for closed models whose parameter counts are not published. */
function heuristic(modelId: string): { activeParamsB: number; source: string } {
  const id = normalize(modelId);
  if (/(^|[-/])(nano|tiny|lite)([-/]|$)/.test(id) || /flash-lite/.test(id)) {
    return {
      activeParamsB: 3,
      source: 'heuristic: small/edge model (nano/tiny/lite)',
    };
  }
  if (/(^|[-/])(mini|small|flash|haiku|air)([-/]|$)/.test(id)) {
    return {
      activeParamsB: 10,
      source: 'heuristic: compact model (mini/small/flash/haiku)',
    };
  }
  if (/(^|[-/])(opus|ultra|max)([-/]|$)/.test(id)) {
    return {
      activeParamsB: 80,
      source: 'heuristic: top-tier model (opus/ultra/max)',
    };
  }
  if (/(^|[-/])(pro|sonnet|large|plus)([-/]|$)/.test(id)) {
    return {
      activeParamsB: 40,
      source: 'heuristic: frontier model (pro/sonnet/large/plus)',
    };
  }
  return {
    activeParamsB: DEFAULT_FRONTIER_ACTIVE_PARAMS_B,
    source: `default assumption: ${DEFAULT_FRONTIER_ACTIVE_PARAMS_B}B active frontier model`,
  };
}

/**
 * Resolve the active-parameter energy model for a model id.
 * Resolution order: curated table, explicit active-param notation (`a22b`),
 * MoE notation (`8x7b`), dense parameter count (`70b`), then name heuristics.
 */
export function resolveModelEnergy(modelId: string): EnergyModel {
  const id = modelId?.trim() || 'unknown';
  const norm = normalize(id);

  // Curated table: longest key first so "command-r-plus" beats "command-r".
  const curatedKey = Object.keys(CURATED)
    .filter((key) => norm.includes(key))
    .sort((a, b) => b.length - a.length)[0];
  if (curatedKey) {
    const entry = CURATED[curatedKey];
    return {
      id,
      activeParamsB: entry.activeParamsB,
      source: entry.source,
      confidence: 'published',
    };
  }

  // Explicit active-parameter notation, e.g. qwen3-235b-a22b.
  const activeMatch = norm.match(/a(\d+(?:\.\d+)?)b/);
  if (activeMatch) {
    return {
      id,
      activeParamsB: Number(activeMatch[1]),
      source: 'parsed active-parameter notation (a…b) from model id',
      confidence: 'published',
    };
  }

  // MoE notation, e.g. 8x7b. Assume top-2 routing.
  const moeMatch = norm.match(/(\d+)x(\d+(?:\.\d+)?)b/);
  if (moeMatch) {
    const experts = Number(moeMatch[1]);
    const expertB = Number(moeMatch[2]);
    const topK = Math.min(2, experts);
    return {
      id,
      activeParamsB: topK * expertB,
      source: `parsed MoE notation (${experts}x${expertB}b, top-${topK}) from model id`,
      confidence: 'estimated',
    };
  }

  // Dense parameter count, e.g. 70b.
  const denseMatch = norm.match(/(\d+(?:\.\d+)?)b/);
  if (denseMatch) {
    return {
      id,
      activeParamsB: Number(denseMatch[1]),
      source: 'parsed parameter count from model id',
      confidence: 'estimated',
    };
  }

  const h = heuristic(id);
  return {
    id,
    activeParamsB: h.activeParamsB,
    source: h.source,
    confidence: 'estimated',
  };
}
