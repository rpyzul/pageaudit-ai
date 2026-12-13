import { GoogleGenAI, type Schema } from '@google/genai';
import { z } from 'zod';
import {
  combinePipelineTelemetry,
  estimateGeminiCostUsd,
  getFastModelName,
  selectStep2Model,
} from '@/lib/ai-pricing';
import type {
  AuditSource,
  ConversionAuditResult,
  ExtractedPageStructure,
  ModelTier,
  PipelineTelemetry,
  QualityMode,
  StepTelemetry,
} from '@/lib/audit-constants';
import {
  ConversionAuditResultSchema,
  ExtractedPageStructureSchema,
  GEMINI_STEP1_EXTRACTION_SCHEMA,
  GEMINI_STEP2_AUDIT_SCHEMA,
} from '@/lib/audit-schema';

export class GeminiPipelineError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'GeminiPipelineError';
    this.code = code;
    this.status = status;
  }
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getGeminiKeyMode(): 'vertex-express' | 'ai-studio' | 'none' {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return 'none';
  if (process.env.GEMINI_USE_VERTEXAI === 'true') {
    return 'vertex-express';
  }
  return 'ai-studio';
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiPipelineError(
      'MISSING_KEY',
      401,
      'GEMINI_API_KEY is not configured on the server.',
    );
  }

  if (getGeminiKeyMode() === 'vertex-express') {
    return new GoogleGenAI({ vertexai: true, apiKey });
  }
  return new GoogleGenAI({ apiKey });
}

function isRetryableModelError(error: unknown): boolean {
  const errObj = error as { status?: number; code?: string | number; message?: string };
  const status = typeof errObj?.status === 'number' ? errObj.status : undefined;
  if (status === 404 || status === 429 || status === 503) {
    return true;
  }

  const text = `${String(errObj?.code ?? '')} ${errObj?.message ?? ''}`.toLowerCase();
  return (
    text.includes('404') ||
    text.includes('429') ||
    text.includes('503') ||
    text.includes('model_not_found') ||
    text.includes('rate_limited') ||
    text.includes('quota') ||
    text.includes('overloaded') ||
    text.includes('unavailable') ||
    text.includes('timeout')
  );
}

function mapSdkError(error: unknown): GeminiPipelineError {
  if (error instanceof GeminiPipelineError) {
    return error;
  }

  const errObj = error as { status?: number; message?: string };
  const rawStatus = typeof errObj?.status === 'number' ? errObj.status : undefined;
  const rawMessage = typeof errObj?.message === 'string' ? errObj.message : '';
  const lower = rawMessage.toLowerCase();

  if (
    rawStatus === 401 ||
    rawStatus === 403 ||
    lower.includes('api key') ||
    lower.includes('unauthorized')
  ) {
    return new GeminiPipelineError(
      'AUTH_FAILED',
      401,
      'Gemini API authentication failed. Check GEMINI_API_KEY.',
    );
  }

  if (rawStatus === 404) {
    return new GeminiPipelineError(
      'MODEL_NOT_FOUND',
      502,
      'Configured Gemini model was unavailable.',
    );
  }

  if (rawStatus === 429 || lower.includes('quota') || lower.includes('rate limit')) {
    return new GeminiPipelineError(
      'RATE_LIMITED',
      429,
      'Gemini API rate limit exceeded. Please try again or use Demo Mode.',
    );
  }

  if (lower.includes('timeout') || lower.includes('aborted')) {
    return new GeminiPipelineError(
      'AI_TIMEOUT',
      504,
      'AI audit timed out. Please retry or use Demo Mode.',
    );
  }

  return new GeminiPipelineError(
    'AI_ERROR',
    500,
    'Failed to run conversion audit pipeline with Gemini AI.',
  );
}

async function runStructuredStep<T>(params: {
  ai: GoogleGenAI;
  stepName: StepTelemetry['step'];
  model: string;
  tier: Exclude<ModelTier, 'demo'>;
  prompt: string;
  responseSchema: Schema;
  zodSchema: z.ZodType<T, z.ZodTypeDef, unknown>;
  fallbackUsed: boolean;
}): Promise<{ data: T; telemetry: StepTelemetry }> {
  const startedAt = Date.now();
  const response = await params.ai.models.generateContent({
    model: params.model,
    contents: [{ role: 'user', parts: [{ text: params.prompt }] }],
    config: {
      responseMimeType: 'application/json',
      responseSchema: params.responseSchema,
      temperature: 0.2,
    },
  });

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new GeminiPipelineError(
      'EMPTY_AI_RESPONSE',
      502,
      `AI returned empty output in step ${params.stepName}.`,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new GeminiPipelineError(
      'INVALID_AI_OUTPUT',
      502,
      `AI returned invalid JSON in step ${params.stepName}.`,
    );
  }

  const validated = params.zodSchema.safeParse(parsedJson);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0];
    const fieldHint = firstIssue
      ? ` (${firstIssue.path.join('.') || 'root'}: ${firstIssue.message})`
      : '';
    throw new GeminiPipelineError(
      'INVALID_AI_SCHEMA',
      502,
      `AI JSON did not match expected schema in step ${params.stepName}${fieldHint}.`,
    );
  }

  const usage = response.usageMetadata;
  const promptTokens = usage?.promptTokenCount ?? 0;
  const outputTokens = usage?.candidatesTokenCount ?? 0;
  const totalTokens = usage?.totalTokenCount ?? promptTokens + outputTokens;

  return {
    data: validated.data,
    telemetry: {
      step: params.stepName,
      model: params.model,
      tier: params.tier,
      fallbackUsed: params.fallbackUsed,
      promptTokens,
      outputTokens,
      totalTokens,
      estimatedCostUsd: estimateGeminiCostUsd(
        params.model,
        promptTokens,
        outputTokens,
      ),
      latencyMs: Math.max(1, Date.now() - startedAt),
    },
  };
}

export interface AuditPipelineOutput {
  source: AuditSource;
  structure: ExtractedPageStructure;
  audit: ConversionAuditResult;
  telemetry: PipelineTelemetry;
}

export async function runAuditPipelineWithGemini(input: {
  url?: string;
  pageContent: string;
  qualityMode?: QualityMode;
}): Promise<AuditPipelineOutput> {
  const ai = createGeminiClient();
  const qualityMode: QualityMode = input.qualityMode ?? 'auto';
  const fastModel = getFastModelName();
  const step2Selection = selectStep2Model(qualityMode);
  const clippedContent = input.pageContent.trim().slice(0, 7000);

  try {
    const step1Prompt = [
      'You are Step 1 of a SaaS landing page conversion analyzer.',
      'Extract factual structure from the landing page copy below without inventing claims.',
      'If no customer proof, testimonials, logos, or metrics exist, return an empty trustSignals array.',
      input.url ? `Source URL: ${input.url}` : '',
      '',
      'Landing Page Content:',
      clippedContent,
    ]
      .filter(Boolean)
      .join('\n');

    const step1 = await runStructuredStep({
      ai,
      stepName: 'extract-structure',
      model: fastModel,
      tier: 'fast',
      prompt: step1Prompt,
      responseSchema: GEMINI_STEP1_EXTRACTION_SCHEMA,
      zodSchema: ExtractedPageStructureSchema,
      fallbackUsed: false,
    });

    const step2Prompt = [
      'You are Step 2 of an indie SaaS CRO auditor.',
      'Audit this landing page strictly based on the Step 1 structured extraction and page copy.',
      'Score each dimension 0-100 honestly (clarity, valueProp, ctaStrength, trustProof) and set overallScore.',
      'Return 3-5 concrete conversion issues quoting verbatim evidence from the page (or "Missing on page" if an element like social proof is absent), plus 2 distinct Hero Rewrite options tailored to the product.',
      'Keep summary under 400 characters and each recommendation under 250 characters. Avoid vague buzzwords.',
      '',
      'Step 1 Extracted Structure (JSON):',
      JSON.stringify(step1.data, null, 2),
      '',
      'Page Copy Excerpt:',
      clippedContent.slice(0, 4000),
    ].join('\n');

    let step2: { data: ConversionAuditResult; telemetry: StepTelemetry };
    try {
      step2 = await runStructuredStep({
        ai,
        stepName: 'conversion-audit',
        model: step2Selection.primaryModel,
        tier: step2Selection.primaryTier,
        prompt: step2Prompt,
        responseSchema: GEMINI_STEP2_AUDIT_SCHEMA,
        zodSchema: ConversionAuditResultSchema,
        fallbackUsed: false,
      });
    } catch (primaryError) {
      if (step2Selection.fallbackModel && isRetryableModelError(primaryError)) {
        step2 = await runStructuredStep({
          ai,
          stepName: 'conversion-audit',
          model: step2Selection.fallbackModel,
          tier: 'fast',
          prompt: step2Prompt,
          responseSchema: GEMINI_STEP2_AUDIT_SCHEMA,
          zodSchema: ConversionAuditResultSchema,
          fallbackUsed: true,
        });
      } else {
        throw primaryError;
      }
    }

    return {
      source: 'ai',
      structure: step1.data,
      audit: step2.data,
      telemetry: combinePipelineTelemetry(qualityMode, [
        step1.telemetry,
        step2.telemetry,
      ]),
    };
  } catch (error) {
    throw mapSdkError(error);
  }
}

export function runAuditPipelineDemo(input: {
  url?: string;
  pageContent: string;
  qualityMode?: QualityMode;
}): AuditPipelineOutput {
  const startedAt = Date.now();
  const qualityMode: QualityMode = input.qualityMode ?? 'auto';
  const raw = input.pageContent.trim();
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const pageTitle =
    lines.find((line) => /^title:/i.test(line))?.replace(/^title:\s*/i, '') ||
    lines[0]?.slice(0, 100) ||
    'Indie SaaS Landing Page';

  const headline =
    lines.find((line) => /^headline:/i.test(line))?.replace(/^headline:\s*/i, '') ||
    lines.find((line) => line.length > 10 && line.length < 140) ||
    pageTitle;

  const subheadline =
    lines.find((line) => /^subheadline:/i.test(line))?.replace(/^subheadline:\s*/i, '') ||
    lines[1]?.slice(0, 220) ||
    '';

  const primaryCta =
    lines.find((line) => /^primary cta:/i.test(line))?.replace(/^primary cta:\s*/i, '') ||
    lines.find((line) => /^ctas/i.test(line))?.replace(/^ctas[^:]*:\s*/i, '').split('|')[0]?.trim() ||
    'Get Started';

  const valueProps = lines
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, '').trim())
    .slice(0, 5);

  const lower = raw.toLowerCase();
  const hasTrustNumbers = /\b\d+[+%k]|\bcustomers\b|\bteams\b|\btestimonial\b|\breview/i.test(
    raw,
  );
  const trustSignals = hasTrustNumbers
    ? ['Contains numeric traction or customer proof']
    : [];

  const pricingMentioned = /\$\d+|pricing|\/month|\/mo|free plan|trial/i.test(lower);

  const structure: ExtractedPageStructure = {
    pageTitle: pageTitle.slice(0, 160),
    headline: headline.slice(0, 240),
    subheadline: subheadline.slice(0, 400),
    targetAudience: lower.includes('founder') || lower.includes('stripe')
      ? 'Indie SaaS founders and product teams'
      : 'SaaS product teams and operators',
    primaryCta: primaryCta.slice(0, 100),
    valueProps:
      valueProps.length > 0
        ? valueProps
        : ['Core product workflow summarized from page copy'],
    trustSignals,
    pricingMentioned,
  };

  const weakHeadline = /synergy|next-gen|platform|modern teams|streamline operations/i.test(
    `${headline} ${subheadline}`,
  );
  const weakCta = /^(submit|learn more|click here|get started)$/i.test(
    primaryCta.trim(),
  );

  const clarity = weakHeadline ? 46 : 74;
  const valuePropScore = valueProps.length >= 2 ? 70 : 52;
  const ctaStrength = weakCta ? 38 : 72;
  const trustProof = trustSignals.length > 0 ? 74 : 28;
  const overallScore = Math.round(
    (clarity + valuePropScore + ctaStrength + trustProof) / 4,
  );

  const issues: ConversionAuditResult['issues'] = [];
  if (weakHeadline) {
    issues.push({
      title: 'Headline relies on vague buzzwords instead of concrete outcome',
      severity: 'high',
      dimension: 'clarity',
      evidenceQuote: headline.slice(0, 200),
      recommendation:
        'State who the tool is for and the concrete metric or workflow problem solved above the fold.',
    });
  }
  if (weakCta) {
    issues.push({
      title: 'Generic CTA label creates hesitation before clicking',
      severity: 'high',
      dimension: 'ctaStrength',
      evidenceQuote: primaryCta.slice(0, 120),
      recommendation:
        'Replace generic wording with outcome-specific CTA copy such as "Audit My Metrics Free".',
    });
  }
  if (trustSignals.length === 0) {
    issues.push({
      title: 'No customer proof, usage count, or security reassurance near the hero',
      severity: 'medium',
      dimension: 'trustProof',
      evidenceQuote: lines[lines.length - 1]?.slice(0, 160) || pageTitle,
      recommendation:
        'Add one verifiable customer quote, founder story, or concrete benchmark above pricing.',
    });
  }
  if (issues.length === 0) {
    issues.push({
      title: 'Subheadline can quantify time saved even more sharply',
      severity: 'low',
      dimension: 'valueProp',
      evidenceQuote: subheadline || headline,
      recommendation:
        'Include expected setup time and primary integration directly below the headline.',
    });
  }

  const audit: ConversionAuditResult = {
    overallScore,
    scores: {
      clarity,
      valueProp: valuePropScore,
      ctaStrength,
      trustProof,
    },
    summary: `Demo audit scored ${overallScore}/100. Strongest signal is clear feature bullets; biggest conversion lift comes from sharpening the headline outcome and CTA specificity.`,
    issues,
    heroRewrites: [
      {
        angle: 'Outcome & Speed',
        headline: 'Track Stripe churn and Postgres MRR in one clean weekly digest',
        subheadline:
          valueProps[0] ??
          'Connect your revenue and product database in two minutes without manual spreadsheet exports.',
        ctaLabel: 'Connect Stripe Free',
      },
      {
        angle: 'Pain-Point First',
        headline: 'Catch revenue drops before churn hits your runway',
        subheadline:
          'Built for indie SaaS teams starting at $29/mo with automated alerts and teammate access.',
        ctaLabel: 'Start 14-Day Trial',
      },
    ],
  };

  const elapsed = Math.max(1, Date.now() - startedAt);
  const step1Meta: StepTelemetry = {
    step: 'extract-structure',
    model: 'local-demo-extractor',
    tier: 'demo',
    fallbackUsed: false,
    promptTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    estimatedCostUsd: 0,
    latencyMs: elapsed,
  };
  const step2Meta: StepTelemetry = {
    step: 'conversion-audit',
    model: 'local-demo-auditor',
    tier: 'demo',
    fallbackUsed: false,
    promptTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    estimatedCostUsd: 0,
    latencyMs: elapsed,
  };

  return {
    source: 'demo',
    structure,
    audit,
    telemetry: combinePipelineTelemetry(qualityMode, [step1Meta, step2Meta]),
  };
}
