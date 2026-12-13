import type { AuditRecord } from '@/lib/audit-constants';

export function buildN8nWebhookPayload(record: AuditRecord): Record<string, unknown> {
  return {
    event: 'pageaudit.completed',
    version: '1.0',
    sentAt: new Date().toISOString(),
    audit: {
      id: record.id,
      source: record.source,
      targetUrl: record.targetUrl ?? null,
      pageTitle: record.pageTitle,
      overallScore: record.audit.overallScore,
      scores: record.audit.scores,
      summary: record.audit.summary,
      topIssues: record.audit.issues.slice(0, 3),
      recommendedHeroRewrite: record.audit.heroRewrites[0] ?? null,
      telemetry: {
        qualityMode: record.telemetry.qualityMode,
        totalTokens: record.telemetry.totalTokens,
        totalCostUsd: record.telemetry.totalCostUsd,
        totalLatencyMs: record.telemetry.totalLatencyMs,
      },
      createdAt: record.createdAt,
    },
  };
}
