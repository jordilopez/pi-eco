/**
 * pi-eco - prompt carbon-footprint extension for pi.
 *
 * Registers:
 *  - `carbon_estimate` tool: estimate CO2e for an explicit token count.
 *  - `carbon_session` tool: estimate CO2e for the current session branch.
 *  - `/carbon` command: print the current session report.
 *  - a footer status line with the running session estimate.
 *
 * The grid term is the datacenter's grid, resolved from an explicit region,
 * config, or a provider hint. All figures are order-of-magnitude estimates.
 * See README.md for the model.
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
  staticGridWaterIntensity,
  unknownLocationGrid,
  unknownLocationGridWater,
  widenGrid,
  widenGridWater,
  type GridIntensity,
  type GridWaterIntensity,
} from './src/grid.ts';
import {
  resolveDatacenterRegion,
  type DatacenterRegion,
} from './src/datacenter.ts';
import { entriesAfterReset, RESET_MARKER } from './src/session.ts';
import { describeImpact, describeWaterImpact } from './src/comparisons.ts';
import {
  estimateSession,
  formatFooterSummary,
  formatSessionReport,
  type SessionEstimate,
} from './src/report.ts';
import { formatVolume } from './src/water.ts';

const STATUS_KEY = 'pi-eco';

/** Band expansion applied when the datacenter zone is only an estimate. */
const PARTIAL_LOW_FACTOR = 0.6;
const PARTIAL_HIGH_FACTOR = 1.6;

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
  waterLiters: Type.Number(),
  lowWaterLiters: Type.Number(),
  highWaterLiters: Type.Number(),
  waterWue: Type.Number(),
  gridWaterIntensity: Type.Number(),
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
    waterLiters: result.water.liters,
    lowWaterLiters: result.water.lowLiters,
    highWaterLiters: result.water.highLiters,
    waterWue: result.water.wue,
    gridWaterIntensity: result.water.gridWaterIntensity,
  };
}

const regionParam = (description: string) =>
  Type.Optional(Type.String({ description }));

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

/**
 * Build the dimmed footer text shown after each turn and after `/carbon reset`.
 * Shows carbon and, once the session has any, water.
 */
function footprintFooter(
  theme: Theme,
  gramsCO2e: number,
  waterLiters: number,
): string {
  return theme.fg('dim', formatFooterSummary(gramsCO2e, waterLiters));
}

/**
 * Registers the carbon/water tools, the /carbon command, and the footer
 * status line. See the module header for the full surface contract.
 */
export default function (pi: ExtensionAPI) {
  pi.registerFlag('carbon-region', {
    description: `Grid region where compute runs (default ${DEFAULT_REGION})`,
    type: 'string',
  });
  pi.registerFlag('carbon-datacenter-region', {
    description:
      'Explicit datacenter grid region; overrides provider detection',
    type: 'string',
  });

  const configuredRegionIfSet = (): string | undefined => {
    const datacenterFlag = pi.getFlag('carbon-datacenter-region');
    const regionFlag = pi.getFlag('carbon-region');
    const env =
      typeof process !== 'undefined'
        ? (process.env?.PI_ECO_DATACENTER_REGION ?? process.env?.PI_ECO_REGION)
        : undefined;
    if (typeof datacenterFlag === 'string' && datacenterFlag) {
      return datacenterFlag;
    }
    if (typeof regionFlag === 'string' && regionFlag) return regionFlag;
    return env || undefined;
  };

  const resolutionFor = (
    ctx: ExtensionContext,
    explicitRegion?: string,
  ): DatacenterRegion =>
    resolveDatacenterRegion({
      provider: ctx.model?.provider,
      explicitRegion,
      configuredRegion: configuredRegionIfSet(),
    });

  const annotate = (
    grid: GridIntensity,
    resolution: DatacenterRegion,
  ): GridIntensity => ({
    ...grid,
    source: `${grid.source}; ${resolution.note}`,
  });

  /** Apply partial widening and provenance annotation to a resolved grid. */
  const applyResolution = (
    base: GridIntensity,
    resolution: DatacenterRegion,
  ): GridIntensity => {
    const grid =
      resolution.widen === 'partial'
        ? widenGrid(base, PARTIAL_LOW_FACTOR, PARTIAL_HIGH_FACTOR)
        : base;
    return annotate(grid, resolution);
  };

  /** Water-grid counterpart of {@link annotate}. */
  const annotateWater = (
    grid: GridWaterIntensity,
    resolution: DatacenterRegion,
  ): GridWaterIntensity => ({
    ...grid,
    source: `${grid.source}; ${resolution.note}`,
  });

  /** Water-grid counterpart of {@link applyResolution}. */
  const applyWaterResolution = (
    base: GridWaterIntensity,
    resolution: DatacenterRegion,
  ): GridWaterIntensity => {
    const grid =
      resolution.widen === 'partial'
        ? widenGridWater(base, PARTIAL_LOW_FACTOR, PARTIAL_HIGH_FACTOR)
        : base;
    return annotateWater(grid, resolution);
  };

  /** Static grid for a resolved datacenter region (used by the footer). */
  const staticGridFor = (resolution: DatacenterRegion): GridIntensity => {
    if (resolution.widen === 'full') {
      return annotate(unknownLocationGrid(), resolution);
    }
    return applyResolution(staticGridIntensity(resolution.region), resolution);
  };

  /** Live-preferred grid for a resolved datacenter region. */
  const liveGridFor = async (
    resolution: DatacenterRegion,
  ): Promise<GridIntensity> => {
    if (resolution.widen === 'full') {
      return annotate(unknownLocationGrid(), resolution);
    }
    return applyResolution(
      await resolveGridIntensity(resolution.region),
      resolution,
    );
  };

  /** Static-only water grid for a resolved datacenter region. */
  const waterGridFor = (resolution: DatacenterRegion): GridWaterIntensity => {
    if (resolution.widen === 'full') {
      return annotateWater(unknownLocationGridWater(), resolution);
    }
    return applyWaterResolution(
      staticGridWaterIntensity(resolution.region),
      resolution,
    );
  };

  const estimateTool = defineTool({
    name: 'carbon_estimate',
    label: 'Carbon Estimate',
    description:
      'Estimate the CO2e footprint of a prompt from its token counts. Uses a first-principles energy model (active parameters, prefill vs decode efficiency, PUE, grid intensity). The grid intensity is for the datacenter where the model runs, not the user. Returns a central estimate plus a range. Use when the user asks for the carbon footprint, energy use, or emissions of a prompt or model call.',
    promptSnippet: 'Estimate the CO2e footprint of a prompt from token counts',
    promptGuidelines: [
      'Use carbon_estimate when asked about the carbon footprint, emissions, or energy use of a prompt or model call.',
      'Always report the result as an order-of-magnitude range, not a precise figure.',
      'Pass datacenterRegion only when you know where the model runs; otherwise the tool infers it and widens the range.',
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
        Type.Number({
          description: 'Input tokens served from the prompt cache',
        }),
      ),
      cacheWriteTokens: Type.Optional(
        Type.Number({
          description: 'Input tokens written to the prompt cache',
        }),
      ),
      datacenterRegion: regionParam(
        `Grid region where the model runs, e.g. FR, DE, US-CAL-CISO (overrides provider detection; default ${DEFAULT_REGION})`,
      ),
      region: regionParam('Alias for datacenterRegion (deprecated).'),
      pue: Type.Optional(
        Type.Number({
          description: `Data-center PUE (default ${DEFAULT_PUE})`,
        }),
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
      const resolution = resolutionFor(
        ctx,
        params.datacenterRegion ?? params.region,
      );
      const grid = await liveGridFor(resolution);
      const water = waterGridFor(resolution);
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
        gridWaterIntensity: water.litersPerKwh,
        gridWaterLow: water.lowLitersPerKwh,
        gridWaterHigh: water.highLitersPerKwh,
        gridWaterSource: water.source,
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
        theme.fg('muted', `≈ ${describeImpact(details.gramsCO2e)}`),
        theme.fg(
          'muted',
          `💧 ${theme.bold(formatVolume(details.water.liters))} ${theme.fg('dim', `(range ${formatVolume(details.water.lowLiters)} – ${formatVolume(details.water.highLiters)}) - ${describeWaterImpact(details.water.liters)}`)}`,
        ),
        theme.fg(
          'dim',
          `${details.model} (~${details.activeParamsB}B active) · ${formatEnergy(details.facilityKwh)} · ${details.gridIntensity} gCO2e/kWh · ${details.water.gridWaterIntensity} L/kWh water`,
        ),
      ];
      return new Text(lines.join('\n'), 0, 0);
    },
  });

  const sessionTool = defineTool({
    name: 'carbon_session',
    label: 'Carbon Session Report',
    description:
      'Estimate the total CO2e footprint of the current session branch from recorded token usage. The grid intensity is for the datacenter where the models run, not the user. Use when the user asks how much carbon or energy this conversation has used.',
    promptSnippet: 'Estimate the total CO2e footprint of the current session',
    parameters: Type.Object({
      datacenterRegion: regionParam(
        `Grid region where the models run, e.g. FR, DE, US-CAL-CISO (overrides provider detection; default ${DEFAULT_REGION})`,
      ),
      region: regionParam('Alias for datacenterRegion (deprecated).'),
      pue: Type.Optional(
        Type.Number({
          description: `Data-center PUE (default ${DEFAULT_PUE})`,
        }),
      ),
      includeEmbodied: Type.Optional(
        Type.Boolean({
          description: 'Include the embodied-hardware term (default false)',
        }),
      ),
    }),

    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const resolution = resolutionFor(
        ctx,
        params.datacenterRegion ?? params.region,
      );
      const grid = await liveGridFor(resolution);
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

  pi.registerTool(estimateTool);
  pi.registerTool(sessionTool);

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
        if (ctx.hasUI) {
          ctx.ui.setStatus(STATUS_KEY, footprintFooter(ctx.ui.theme, 0, 0));
        }
        if (ctx.hasUI) {
          ctx.ui.notify('pi-eco: session counter reset.', 'info');
        }
        return;
      }

      let explicitRegion: string | undefined;
      let pue: number | undefined;
      for (const part of parts) {
        if (part.startsWith('--pue=')) {
          pue = parsePue(part.slice('--pue='.length));
        } else if (part.startsWith('--datacenter-region=')) {
          explicitRegion = part.slice('--datacenter-region='.length);
        } else if (!part.startsWith('--')) {
          explicitRegion = part;
        }
      }
      const resolution = resolutionFor(ctx, explicitRegion);
      const grid = await liveGridFor(resolution);
      const report = estimateSession(sessionEntries(ctx), grid, { pue });
      if (ctx.hasUI) {
        ctx.ui.notify(formatSessionReport(report), 'info');
      }
    },
  });

  pi.on('agent_end', async (_event, ctx) => {
    if (!ctx.hasUI) return;
    const theme = ctx.ui.theme;
    const grid = staticGridFor(resolutionFor(ctx));
    const report: SessionEstimate = estimateSession(
      sessionEntries(ctx),
      grid,
      {},
    );
    ctx.ui.setStatus(
      STATUS_KEY,
      footprintFooter(theme, report.gramsCO2e, report.waterLiters),
    );
  });
}
