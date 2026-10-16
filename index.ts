/**
 * pi-eco - prompt carbon-footprint extension for pi.
 *
 * Registers:
 *  - `carbon_estimate` tool: estimate CO2e for an explicit token count.
 *  - `carbon_session` tool: estimate CO2e for the current session branch.
 *  - `/carbon` command: print the current session report.
 *  - a footer status line with the running session estimate.
 *
 * All figures are order-of-magnitude estimates. See README.md for the model.
 */

import { Type } from 'typebox';
import {
  defineTool,
  type ExtensionAPI,
  type ExtensionContext,
  type Theme,
} from '@earendil-works/pi-coding-agent';
import { Text } from '@earendil-works/pi-tui';
import {
  DEFAULT_PUE,
  estimateCarbon,
  formatEnergy,
  formatEstimate,
  formatMass,
  type EstimateInput,
  type EstimateResult,
} from './src/estimator.ts';
import {
  DEFAULT_REGION,
  knownRegions,
  resolveGridIntensity,
  staticGridIntensity,
} from './src/grid.ts';
import { entriesAfterReset, RESET_MARKER } from './src/session.ts';
import {
  estimateSession,
  formatSessionReport,
  type SessionEstimate,
} from './src/report.ts';

const STATUS_KEY = 'pi-eco';

const estimateOutputSchema = Type.Object({
  model: Type.String(),
  activeParamsB: Type.Number(),
  modelConfidence: Type.String(),
  computeKwh: Type.Number(),
  facilityKwh: Type.Number(),
  pue: Type.Number(),
  gridIntensity: Type.Number(),
  region: Type.String(),
  gramsCO2e: Type.Number(),
  lowGramsCO2e: Type.Number(),
  highGramsCO2e: Type.Number(),
  embodiedGramsCO2e: Type.Number(),
});

function toStructured(result: EstimateResult) {
  return {
    model: result.model,
    activeParamsB: result.activeParamsB,
    modelConfidence: result.modelConfidence,
    computeKwh: result.computeKwh,
    facilityKwh: result.facilityKwh,
    pue: result.pue,
    gridIntensity: result.gridIntensity,
    region: result.region,
    gramsCO2e: result.gramsCO2e,
    lowGramsCO2e: result.lowGramsCO2e,
    highGramsCO2e: result.highGramsCO2e,
    embodiedGramsCO2e: result.embodiedGramsCO2e,
  };
}

const estimateTool = defineTool({
  name: 'carbon_estimate',
  label: 'Carbon Estimate',
  description:
    'Estimate the CO2e footprint of a prompt from its token counts. Uses a first-principles energy model (active parameters, prefill vs decode efficiency, PUE, grid intensity). Returns a central estimate plus a range. Use when the user asks for the carbon footprint, energy use, or emissions of a prompt or model call.',
  promptSnippet: 'Estimate the CO2e footprint of a prompt from token counts',
  promptGuidelines: [
    'Use carbon_estimate when asked about the carbon footprint, emissions, or energy use of a prompt or model call.',
    'Always report the result as an order-of-magnitude range, not a precise figure.',
  ],
  parameters: Type.Object({
    model: Type.Optional(
      Type.String({ description: 'Model id (defaults to the active model)' }),
    ),
    inputTokens: Type.Optional(
      Type.Number({ description: 'Non-cached input (prefill) tokens' }),
    ),
    outputTokens: Type.Optional(
      Type.Number({ description: 'Generated (decode) tokens' }),
    ),
    cacheReadTokens: Type.Optional(
      Type.Number({ description: 'Input tokens served from the prompt cache' }),
    ),
    cacheWriteTokens: Type.Optional(
      Type.Number({ description: 'Input tokens written to the prompt cache' }),
    ),
    region: Type.Optional(
      Type.String({
        description: `Grid region, e.g. FR, DE, US-CAL-CISO (default ${DEFAULT_REGION})`,
      }),
    ),
    pue: Type.Optional(
      Type.Number({ description: `Data-center PUE (default ${DEFAULT_PUE})` }),
    ),
    measuredEnergyKwh: Type.Optional(
      Type.Number({
        description:
          'Measured accelerator energy in kWh; bypasses the FLOPs model',
      }),
    ),
    includeEmbodied: Type.Optional(
      Type.Boolean({
        description: 'Include the embodied-hardware term (default false)',
      }),
    ),
  }),
  outputSchema: estimateOutputSchema,

  async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
    const grid = await resolveGridIntensity(params.region);
    const input: EstimateInput = {
      model: params.model ?? ctx.model?.id,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      cacheReadTokens: params.cacheReadTokens,
      cacheWriteTokens: params.cacheWriteTokens,
      measuredEnergyKwh: params.measuredEnergyKwh,
      pue: params.pue,
      includeEmbodied: params.includeEmbodied,
      gridIntensity: grid.gramsPerKwh,
      gridLow: grid.lowGramsPerKwh,
      gridHigh: grid.highGramsPerKwh,
      region: grid.region,
      gridSource: grid.source,
    };
    const result = estimateCarbon(input);
    return {
      content: [{ type: 'text', text: formatEstimate(result) }],
      details: result,
      structuredContent: toStructured(result),
    };
  },

  renderResult(result, _options, theme) {
    const details = result.details as EstimateResult | undefined;
    if (!details) {
      const text = result.content[0];
      return new Text(text?.type === 'text' ? text.text : '', 0, 0);
    }
    const lines = [
      `${theme.fg('success', '🌱 ')}${theme.fg('toolTitle', theme.bold(formatMass(details.gramsCO2e)))}${theme.fg('muted', ' CO2e')} ${theme.fg('dim', `(range ${formatMass(details.lowGramsCO2e)} – ${formatMass(details.highGramsCO2e)})`)}`,
      theme.fg(
        'muted',
        `${details.model} (~${details.activeParamsB}B active) · ${formatEnergy(details.facilityKwh)} · ${details.gridIntensity} gCO2e/kWh`,
      ),
    ];
    return new Text(lines.join('\n'), 0, 0);
  },
});

const sessionTool = defineTool({
  name: 'carbon_session',
  label: 'Carbon Session Report',
  description:
    'Estimate the total CO2e footprint of the current session branch from recorded token usage. Use when the user asks how much carbon or energy this conversation has used.',
  promptSnippet: 'Estimate the total CO2e footprint of the current session',
  parameters: Type.Object({
    region: Type.Optional(
      Type.String({
        description: `Grid region, e.g. FR, DE, US-CAL-CISO (default ${DEFAULT_REGION})`,
      }),
    ),
    pue: Type.Optional(
      Type.Number({ description: `Data-center PUE (default ${DEFAULT_PUE})` }),
    ),
    includeEmbodied: Type.Optional(
      Type.Boolean({
        description: 'Include the embodied-hardware term (default false)',
      }),
    ),
  }),

  async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
    const grid = await resolveGridIntensity(params.region);
    const report = estimateSession(sessionEntries(ctx), grid, {
      pue: params.pue,
      includeEmbodied: params.includeEmbodied,
    });
    return {
      content: [{ type: 'text', text: formatSessionReport(report) }],
      details: report,
    };
  },
});

function parsePue(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Session entries that count toward the running total: the current branch,
 * sliced to start after the most recent `/carbon reset` marker.
 */
function sessionEntries(ctx: ExtensionContext): readonly unknown[] {
  return entriesAfterReset(ctx.sessionManager.getBranch());
}

/** Build the dimmed "🌱 …" footer text shown after each turn and after `/carbon reset`. */
function carbonFooter(theme: Theme, gramsCO2e: number): string {
  return theme.fg('dim', `🌱 ${formatMass(gramsCO2e)}`);
}

/** Compute the static session estimate for the footer status line. */
function sessionStatus(ctx: ExtensionContext, region: string): SessionEstimate {
  return estimateSession(sessionEntries(ctx), staticGridIntensity(region), {});
}

export default function (pi: ExtensionAPI) {
  pi.registerFlag('carbon-region', {
    description: `Grid region for carbon estimates (default ${DEFAULT_REGION})`,
    type: 'string',
  });

  pi.registerTool(estimateTool);
  pi.registerTool(sessionTool);

  const configuredRegion = (): string => {
    const flag = pi.getFlag('carbon-region');
    const env =
      typeof process !== 'undefined' ? process.env?.PI_ECO_REGION : undefined;
    return (typeof flag === 'string' && flag) || env || DEFAULT_REGION;
  };

  pi.registerCommand('carbon', {
    description: 'Show or reset the estimated CO2e footprint of this session',
    getArgumentCompletions: (prefix) => {
      const lower = prefix.toLowerCase();
      const options = ['reset', ...knownRegions()].filter((value) =>
        value.toLowerCase().startsWith(lower),
      );
      return options.length > 0
        ? options.map((value) => ({ value, label: value }))
        : null;
    },
    handler: async (args, ctx) => {
      const parts = args.trim().split(/\s+/).filter(Boolean);

      if (parts[0] === 'reset') {
        pi.appendEntry(RESET_MARKER, { at: Date.now() });
        if (ctx.hasUI)
          ctx.ui.setStatus(STATUS_KEY, carbonFooter(ctx.ui.theme, 0));
        ctx.ui.notify('pi-eco: session counter reset.', 'info');
        return;
      }

      let region = configuredRegion();
      let pue: number | undefined;
      for (const part of parts) {
        if (part.startsWith('--pue=')) {
          pue = parsePue(part.slice('--pue='.length));
        } else if (!part.startsWith('--')) {
          region = part;
        }
      }
      const grid = await resolveGridIntensity(region);
      const report = estimateSession(sessionEntries(ctx), grid, { pue });
      ctx.ui.notify(formatSessionReport(report), 'info');
    },
  });

  pi.on('agent_end', async (_event, ctx) => {
    if (!ctx.hasUI) return;
    const theme = ctx.ui.theme;
    const report = sessionStatus(ctx, configuredRegion());
    ctx.ui.setStatus(STATUS_KEY, carbonFooter(theme, report.gramsCO2e));
  });
}
