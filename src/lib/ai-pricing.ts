import type {
  ModelTier,
  PipelineTelemetry,
  QualityMode,
  StepTelemetry,
} from '@/lib/audit-constants';

const DEFAULT_FAST_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_ACCURATE_MODEL = 'gemini-3.5-flash';

const MODEL_RATES_PER_1M: Array<{
  match: string;
  inputUsd: number;
  outputUsd: number;
}> = [
  { match: 'flash-lite', inputUsd: 0.1, outputUsd: 0.4 },
  { match: 'flash', inputUsd: 0.3, outputUsd: 2.5 },
];

export function getFastModelName(): string {
  return process.env.GEMINI_FAST_MODEL?.trim() || DEFAULT_FAST_MODEL;
}

export function getAccurateModelName(): string {
  return process.env.GEMINI_ACCURATE_MODEL?.trim() || DEFAULT_ACCURATE_MODEL;
}

export function selectStep2Model(qualityMode: QualityMode = 'auto'): {
  primaryModel: string;
  primaryTier: Exclude<ModelTier, 'demo'>;
  fallbackModel: string | null;
} {
  const fastModel = getFastModelName();
  const accurateModel = getAccurateModelName();

  if (qualityMode === 'fast') {
    return {
      primaryModel: fastModel,
      primaryTier: 'fast',
      fallbackModel: null,
    };
  }

  return {
    primaryModel: accurateModel,
    primaryTier: 'accurate',
    fallbackModel: accurateModel !== fastModel ? fastModel : null,
  };
}

export function estimateGeminiCostUsd(
  model: string,
  promptTokens: number,
  outputTokens: number,
): number {
  const safePrompt = Math.max(0, promptTokens);
  const safeOutput = Math.max(0, outputTokens);
  if (safePrompt === 0 && safeOutput === 0) {
    return 0;
  }

  const lower = model.toLowerCase();
  const rate =
    MODEL_RATES_PER_1M.find((entry) => lower.includes(entry.match)) ??
    MODEL_RATES_PER_1M[MODEL_RATES_PER_1M.length - 1];

  const usd =
    (safePrompt / 1_000_000) * rate.inputUsd +
    (safeOutput / 1_000_000) * rate.outputUsd;

  return Number(usd.toFixed(6));
}

export function combinePipelineTelemetry(
  qualityMode: QualityMode,
  steps: StepTelemetry[],
): PipelineTelemetry {
  const totalTokens = steps.reduce((sum, step) => sum + step.totalTokens, 0);
  const totalCostUsd = Number(
    steps.reduce((sum, step) => sum + step.estimatedCostUsd, 0).toFixed(6),
  );
  const totalLatencyMs = steps.reduce((sum, step) => sum + step.latencyMs, 0);

  return {
    qualityMode,
    steps,
    totalTokens,
    totalCostUsd,
    totalLatencyMs,
  };
}
