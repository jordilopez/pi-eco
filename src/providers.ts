/**
 * Best-effort datacenter-location hints, by provider.
 *
 * pi exposes a model's provider id but not where it actually runs. For local
 * providers the answer is the user's own machine. For a few single-region
 * providers we can make a labelled guess. Everything else is genuinely
 * unknown — requests may be routed across regions per call — so we say so
 * rather than invent a zone.
 *
 * These hints are deliberately small and conservative. A wrong specific zone
 * is worse than an honest "unknown", because it hides the uncertainty.
 */

export type LocationKind = 'local' | 'region' | 'unknown';

export interface ProviderLocation {
  kind: LocationKind;
  /** Grid region key when kind is 'region'. */
  region?: string;
  /** Human-readable provenance. */
  label: string;
  /** Whether the location is published or a guess. */
  confidence: 'published' | 'estimated';
}

/** Providers that run on the user's own machine. */
const LOCAL_PROVIDERS = new Set([
  'ollama',
  'lmstudio',
  'llamacpp',
  'llama.cpp',
  'vllm',
  'localai',
  'jan',
  'koboldcpp',
  'text-generation-webui',
]);

/** Single-region providers we can place with a labelled, estimated guess. */
const PROVIDER_REGIONS: Record<string, { region: string; label: string }> = {
  deepseek: {
    region: 'CN',
    label: 'DeepSeek serves from mainland China (estimated)',
  },
  minimax: {
    region: 'CN',
    label: 'MiniMax serves from mainland China (estimated)',
  },
  mistral: {
    region: 'FR',
    label: 'Mistral is EU-based (estimated)',
  },
};

function normalizeProvider(provider: string | undefined): string {
  return (provider ?? '').trim().toLowerCase();
}

/** Resolve a provider's likely datacenter location. */
export function providerLocation(
  provider: string | undefined,
): ProviderLocation {
  const id = normalizeProvider(provider);
  if (!id) {
    return {
      kind: 'unknown',
      label: 'no provider information',
      confidence: 'estimated',
    };
  }
  if (
    LOCAL_PROVIDERS.has(id) ||
    id.includes('ollama') ||
    id.includes('lmstudio')
  ) {
    return {
      kind: 'local',
      label: `local provider "${id}" runs on this machine`,
      confidence: 'published',
    };
  }
  const known = PROVIDER_REGIONS[id];
  if (known) {
    return {
      kind: 'region',
      region: known.region,
      label: known.label,
      confidence: 'estimated',
    };
  }
  return {
    kind: 'unknown',
    label: `no reliable datacenter location for provider "${id}"`,
    confidence: 'estimated',
  };
}
