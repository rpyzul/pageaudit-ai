export const QUALITY_MODES = ['auto', 'fast', 'accurate'] as const;
export type QualityMode = (typeof QUALITY_MODES)[number];

export type ModelTier = 'fast' | 'accurate' | 'demo';
export type IssueSeverity = 'high' | 'medium' | 'low';
export type AuditDimension = 'clarity' | 'valueProp' | 'ctaStrength' | 'trustProof';
export type AuditSource = 'ai' | 'demo';

export interface ExtractedPageStructure {
  pageTitle: string;
  headline: string;
  subheadline: string;
  targetAudience: string;
  primaryCta: string;
  valueProps: string[];
  trustSignals: string[];
  pricingMentioned: boolean;
}

export interface DimensionScores {
  clarity: number;
  valueProp: number;
  ctaStrength: number;
  trustProof: number;
}

export interface ConversionIssue {
  title: string;
  severity: IssueSeverity;
  dimension: AuditDimension;
  evidenceQuote: string;
  recommendation: string;
}

export interface HeroRewriteOption {
  angle: string;
  headline: string;
  subheadline: string;
  ctaLabel: string;
}

export interface ConversionAuditResult {
  overallScore: number;
  scores: DimensionScores;
  summary: string;
  issues: ConversionIssue[];
  heroRewrites: HeroRewriteOption[];
}

export interface StepTelemetry {
  step: 'extract-structure' | 'conversion-audit';
  model: string;
  tier: ModelTier;
  fallbackUsed: boolean;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
}

export interface PipelineTelemetry {
  qualityMode: QualityMode;
  steps: StepTelemetry[];
  totalTokens: number;
  totalCostUsd: number;
  totalLatencyMs: number;
}

export interface AuditRecord {
  id: string;
  source: AuditSource;
  targetUrl?: string;
  pageTitle: string;
  structure: ExtractedPageStructure;
  audit: ConversionAuditResult;
  telemetry: PipelineTelemetry;
  createdAt: string;
}

export interface WebhookDispatchResult {
  ok: boolean;
  statusCode: number;
  latencyMs: number;
  eventId: string;
  deliveredAt: string;
  error?: string;
}

export const SAMPLE_SAAS_PAGE = `MetricsPulse - All-in-One Workspace Software
Headline: Unlock Next-Gen Synergy for Modern Teams
Subheadline: Our platform uses advanced technology to help organizations streamline operations and scale faster every day.
Primary CTA: Submit

Key Features:
- Connect Stripe and Postgres metrics into one dashboard
- Receive weekly digest emails for churn and MRR drops
- Invite unlimited teammates on the Growth tier

Pricing: Plans starting at $29/month. Cancel anytime.
Footer: Built with love in 2026.`;
