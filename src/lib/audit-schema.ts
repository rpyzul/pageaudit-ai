import { Type, type Schema } from '@google/genai';
import { z } from 'zod';
import { QUALITY_MODES } from '@/lib/audit-constants';

const ScoreSchema = z
  .number()
  .finite()
  .min(0)
  .max(100)
  .transform((n) => Math.round(n));

export const ExtractedPageStructureSchema = z.object({
  pageTitle: z.string().trim().min(1).max(240),
  headline: z.string().trim().min(1).max(320),
  subheadline: z.string().trim().max(600),
  targetAudience: z.string().trim().min(1).max(240),
  primaryCta: z.string().trim().min(1).max(160),
  valueProps: z.array(z.string().trim().min(1).max(320)).max(10).default([]),
  trustSignals: z.array(z.string().trim().min(1).max(320)).max(10).default([]),
  pricingMentioned: z.boolean().default(false),
});

export const DimensionScoresSchema = z.object({
  clarity: ScoreSchema,
  valueProp: ScoreSchema,
  ctaStrength: ScoreSchema,
  trustProof: ScoreSchema,
});

export const ConversionIssueSchema = z.object({
  title: z.string().trim().min(1).max(240),
  severity: z.enum(['high', 'medium', 'low']),
  dimension: z.enum(['clarity', 'valueProp', 'ctaStrength', 'trustProof']),
  evidenceQuote: z
    .string()
    .trim()
    .max(500)
    .transform((value) => value || 'Missing on page'),
  recommendation: z.string().trim().min(1).max(800),
});

export const HeroRewriteOptionSchema = z.object({
  angle: z.string().trim().min(1).max(120),
  headline: z.string().trim().min(1).max(240),
  subheadline: z.string().trim().min(1).max(600),
  ctaLabel: z.string().trim().min(1).max(100),
});

export const ConversionAuditResultSchema = z.object({
  overallScore: ScoreSchema,
  scores: DimensionScoresSchema,
  summary: z.string().trim().min(1).max(1200),
  issues: z.array(ConversionIssueSchema).min(1).max(10),
  heroRewrites: z.array(HeroRewriteOptionSchema).min(1).max(6),
});

export const AuditRequestSchema = z
  .object({
    url: z.string().trim().max(500).optional(),
    rawText: z.string().trim().max(15_000).optional(),
    useDemo: z.boolean().optional(),
    qualityMode: z.enum(QUALITY_MODES).default('auto'),
  })
  .superRefine((val, ctx) => {
    const hasUrl = Boolean(val.url && val.url.length > 0);
    const hasText = Boolean(val.rawText && val.rawText.length > 0);
    if (!hasUrl && !hasText) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide a public landing page URL or paste page copy to audit.',
      });
    }
  });

export const StepTelemetrySchema = z.object({
  step: z.enum(['extract-structure', 'conversion-audit']),
  model: z.string().trim().min(1).max(80),
  tier: z.enum(['fast', 'accurate', 'demo']),
  fallbackUsed: z.boolean(),
  promptTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  totalTokens: z.number().int().min(0),
  estimatedCostUsd: z.number().min(0),
  latencyMs: z.number().int().min(0),
});

export const PipelineTelemetrySchema = z.object({
  qualityMode: z.enum(QUALITY_MODES),
  steps: z.array(StepTelemetrySchema).min(1).max(4),
  totalTokens: z.number().int().min(0),
  totalCostUsd: z.number().min(0),
  totalLatencyMs: z.number().int().min(0),
});

export const CreateAuditRecordSchema = z.object({
  source: z.enum(['ai', 'demo']).default('ai'),
  targetUrl: z.string().trim().max(500).optional(),
  pageTitle: z.string().trim().min(1).max(160),
  structure: ExtractedPageStructureSchema,
  audit: ConversionAuditResultSchema,
  telemetry: PipelineTelemetrySchema,
});

export const WebhookDispatchRequestSchema = z.object({
  webhookUrl: z.string().trim().min(1).max(500),
  secret: z.string().trim().max(200).optional(),
  payload: z.record(z.string(), z.unknown()),
});

export const PRODUCT_EVENTS = [
  'sample_loaded',
  'audit_completed',
  'audit_failed',
  'webhook_dispatched',
  'webhook_failed',
  'markdown_copied',
  'audit_saved',
  'audit_deleted',
  'client_error',
] as const;

export type ProductEventName = (typeof PRODUCT_EVENTS)[number];

export const TelemetryPropsSchema = z
  .record(
    z.string().max(40),
    z.union([z.string().max(120), z.number().finite(), z.boolean()]),
  )
  .default({})
  .refine((val) => Object.keys(val).length <= 12, {
    message: 'Maximum 12 telemetry properties allowed.',
  });

export const TelemetryPayloadSchema = z.object({
  event: z.enum(PRODUCT_EVENTS),
  path: z.string().trim().max(120).optional(),
  props: TelemetryPropsSchema.optional(),
  errorMessage: z.string().trim().max(300).optional(),
  digest: z.string().trim().max(80).optional(),
});

export const GEMINI_STEP1_EXTRACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    pageTitle: { type: Type.STRING },
    headline: { type: Type.STRING },
    subheadline: { type: Type.STRING },
    targetAudience: { type: Type.STRING },
    primaryCta: { type: Type.STRING },
    valueProps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    trustSignals: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    pricingMentioned: { type: Type.BOOLEAN },
  },
  required: [
    'pageTitle',
    'headline',
    'subheadline',
    'targetAudience',
    'primaryCta',
    'valueProps',
    'trustSignals',
    'pricingMentioned',
  ],
};

export const GEMINI_STEP2_AUDIT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    overallScore: { type: Type.INTEGER },
    scores: {
      type: Type.OBJECT,
      properties: {
        clarity: { type: Type.INTEGER },
        valueProp: { type: Type.INTEGER },
        ctaStrength: { type: Type.INTEGER },
        trustProof: { type: Type.INTEGER },
      },
      required: ['clarity', 'valueProp', 'ctaStrength', 'trustProof'],
    },
    summary: { type: Type.STRING },
    issues: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          dimension: {
            type: Type.STRING,
            enum: ['clarity', 'valueProp', 'ctaStrength', 'trustProof'],
          },
          evidenceQuote: { type: Type.STRING },
          recommendation: { type: Type.STRING },
        },
        required: [
          'title',
          'severity',
          'dimension',
          'evidenceQuote',
          'recommendation',
        ],
      },
    },
    heroRewrites: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          angle: { type: Type.STRING },
          headline: { type: Type.STRING },
          subheadline: { type: Type.STRING },
          ctaLabel: { type: Type.STRING },
        },
        required: ['angle', 'headline', 'subheadline', 'ctaLabel'],
      },
    },
  },
  required: ['overallScore', 'scores', 'summary', 'issues', 'heroRewrites'],
};
