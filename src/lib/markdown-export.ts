import type { AuditRecord } from '@/lib/audit-constants';

export function formatAuditMarkdown(record: AuditRecord): string {
  const { audit, structure, telemetry } = record;
  const issueLines = audit.issues.map(
    (issue, idx) =>
      `${idx + 1}. **[${issue.severity.toUpperCase()}] ${issue.title}** (${issue.dimension})\n` +
      `   - Evidence: "${issue.evidenceQuote}"\n` +
      `   - Fix: ${issue.recommendation}`,
  );

  const rewriteLines = audit.heroRewrites.map(
    (option, idx) =>
      `### Option ${idx + 1}: ${option.angle}\n` +
      `- **Headline:** ${option.headline}\n` +
      `- **Subheadline:** ${option.subheadline}\n` +
      `- **Primary CTA:** ${option.ctaLabel}`,
  );

  return [
    `# Landing Page Audit: ${record.pageTitle}`,
    '',
    record.targetUrl ? `- **Target URL:** ${record.targetUrl}` : '- **Target:** Pasted Page Copy',
    `- **Overall Conversion Score:** ${audit.overallScore}/100`,
    `- **Source:** ${record.source === 'ai' ? 'Gemini AI Pipeline' : 'Local Demo Mode'} (${telemetry.totalTokens} tokens, $${telemetry.totalCostUsd.toFixed(6)})`,
    '',
    '## Executive Summary',
    audit.summary,
    '',
    '## Dimension Scorecard',
    '| Dimension | Score |',
    '| :--- | :--- |',
    `| Clarity | ${audit.scores.clarity}/100 |`,
    `| Value Proposition | ${audit.scores.valueProp}/100 |`,
    `| CTA Strength | ${audit.scores.ctaStrength}/100 |`,
    `| Trust & Proof | ${audit.scores.trustProof}/100 |`,
    '',
    '## Extracted Page Snapshot',
    `- **Headline:** ${structure.headline}`,
    `- **Target Audience:** ${structure.targetAudience}`,
    `- **Primary CTA:** ${structure.primaryCta}`,
    `- **Pricing Mentioned:** ${structure.pricingMentioned ? 'Yes' : 'No'}`,
    '',
    '## Top Conversion Issues',
    ...issueLines,
    '',
    '## Hero Rewrite Options',
    ...rewriteLines,
  ].join('\n');
}
