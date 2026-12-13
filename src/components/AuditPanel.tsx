'use client';

import { useRef, useState } from 'react';
import {
  SAMPLE_SAAS_PAGE,
  type AuditDimension,
  type AuditRecord,
  type AuditSource,
  type ConversionAuditResult,
  type ExtractedPageStructure,
  type IssueSeverity,
  type PipelineTelemetry,
  type QualityMode,
} from '@/lib/audit-constants';
import { formatAuditMarkdown } from '@/lib/markdown-export';
import { trackProductEvent } from '@/lib/telemetry-client';

interface AuditPanelProps {
  activeAudit: AuditRecord | null;
  isSaving: boolean;
  isSaved: boolean;
  saveMessage: string | null;
  onAuditReady: (record: AuditRecord) => void;
  onSaveAudit: (record: AuditRecord) => Promise<void>;
}

const DIMENSION_LABELS: Record<AuditDimension, string> = {
  clarity: 'Clarity',
  valueProp: 'Value Prop',
  ctaStrength: 'CTA Strength',
  trustProof: 'Trust & Proof',
};

function severityBadgeStyle(severity: IssueSeverity): string {
  if (severity === 'high') {
    return 'border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-ink)]';
  }
  if (severity === 'medium') {
    return 'border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-ink)]';
  }
  return 'border border-[var(--border-control)] bg-[var(--surface-muted)] text-[var(--ink-muted)]';
}

function makeClientDraftId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `draft_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `draft_${Date.now().toString(36)}`;
}

export function AuditPanel({
  activeAudit,
  isSaving,
  isSaved,
  saveMessage,
  onAuditReady,
  onSaveAudit,
}: AuditPanelProps) {
  const [inputMode, setInputMode] = useState<'url' | 'copy'>('url');
  const [targetUrl, setTargetUrl] = useState('');
  const [rawText, setRawText] = useState('');
  const [qualityMode, setQualityMode] = useState<QualityMode>('auto');
  const [useDemo, setUseDemo] = useState(false);
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditError, setAuditError] = useState<{
    message: string;
    canRetryDemo: boolean;
  } | null>(null);

  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copiedRewriteIndex, setCopiedRewriteIndex] = useState<number | null>(
    null,
  );

  const urlTabRef = useRef<HTMLButtonElement>(null);
  const copyTabRef = useRef<HTMLButtonElement>(null);

  function handleTabKeyDown(
    e: React.KeyboardEvent<HTMLButtonElement>,
    current: 'url' | 'copy',
  ) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = current === 'url' ? 'copy' : 'url';
      setInputMode(next);
      setAuditError(null);
      if (next === 'url') {
        urlTabRef.current?.focus();
      } else {
        copyTabRef.current?.focus();
      }
    }
  }

  function handleTrySample() {
    setInputMode('copy');
    setTargetUrl('');
    setRawText(SAMPLE_SAAS_PAGE);
    setAuditError(null);
    trackProductEvent('sample_loaded');
  }

  function handleClearInputs() {
    setTargetUrl('');
    setRawText('');
    setAuditError(null);
  }

  async function runAudit(forceDemo?: boolean) {
    const demoMode = forceDemo ?? useDemo;
    setAuditError(null);

    if (inputMode === 'url' && !targetUrl.trim()) {
      setAuditError({
        message:
          'Landing page URL is empty (400). Enter an https:// URL or switch to Paste Copy.',
        canRetryDemo: false,
      });
      return;
    }

    if (inputMode === 'copy' && !rawText.trim()) {
      setAuditError({
        message:
          'Page copy is empty (400). Paste landing page text or click Try Sample SaaS Page.',
        canRetryDemo: false,
      });
      return;
    }

    setIsAuditing(true);

    try {
      const payload =
        inputMode === 'url'
          ? {
              url: targetUrl.trim(),
              useDemo: demoMode,
              qualityMode,
            }
          : {
              rawText: rawText.trim(),
              useDemo: demoMode,
              qualityMode,
            };

      const res = await fetch('/api/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const body = (await res.json()) as {
        source?: AuditSource;
        targetUrl?: string;
        pageTitle?: string;
        structure?: ExtractedPageStructure;
        audit?: ConversionAuditResult;
        telemetry?: PipelineTelemetry;
        code?: string;
        error?: string;
      };

      if (!res.ok || !body.structure || !body.audit || !body.telemetry) {
        const isSecurityOrValidation =
          body.code === 'SSRF_BLOCKED' ||
          body.code === 'INVALID_URL' ||
          body.code === 'VALIDATION_ERROR';

        trackProductEvent('audit_failed', {
          status: res.status,
          code: body.code ?? 'AUDIT_FAILED',
          demoMode,
          qualityMode,
        });

        setAuditError({
          message: `${body.error ?? 'Failed to run landing page audit.'} (HTTP ${res.status})`,
          canRetryDemo: !demoMode && !isSecurityOrValidation,
        });
        return;
      }

      const resolvedSource: AuditSource =
        body.source ?? (demoMode ? 'demo' : 'ai');

      const record: AuditRecord = {
        id: makeClientDraftId(),
        source: resolvedSource,
        targetUrl: body.targetUrl,
        pageTitle: body.pageTitle ?? body.structure.pageTitle,
        structure: body.structure,
        audit: body.audit,
        telemetry: body.telemetry,
        createdAt: new Date().toISOString(),
      };

      trackProductEvent('audit_completed', {
        source: resolvedSource,
        qualityMode,
        overallScore: body.audit.overallScore,
        totalTokens: body.telemetry.totalTokens,
        totalLatencyMs: body.telemetry.totalLatencyMs,
      });

      onAuditReady(record);
    } catch {
      trackProductEvent('audit_failed', {
        status: 0,
        code: 'NETWORK_ERROR',
        demoMode,
        qualityMode,
      });
      setAuditError({
        message: 'Network error while reaching /api/audit.',
        canRetryDemo: !demoMode,
      });
    } finally {
      setIsAuditing(false);
    }
  }

  async function handleCopyMarkdown() {
    if (!activeAudit) return;
    try {
      await navigator.clipboard.writeText(formatAuditMarkdown(activeAudit));
      setCopiedMarkdown(true);
      trackProductEvent('markdown_copied');
      setTimeout(() => setCopiedMarkdown(false), 2000);
    } catch {
      // Clipboard may be blocked in restricted browser contexts
    }
  }

  async function handleCopyRewrite(index: number, headline: string, subheadline: string, ctaLabel: string) {
    const formatted = `Headline: ${headline}\nSubheadline: ${subheadline}\nPrimary CTA: ${ctaLabel}`;
    try {
      await navigator.clipboard.writeText(formatted);
      setCopiedRewriteIndex(index);
      setTimeout(() => setCopiedRewriteIndex(null), 2000);
    } catch {
      // Clipboard may be blocked in restricted browser contexts
    }
  }

  const inputBaseClass =
    'w-full min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] transition-colors duration-150';

  return (
    <section aria-labelledby="auditor-heading" className="min-w-0 space-y-6">
      <div className="space-y-2">
        <h1
          id="auditor-heading"
          className="font-bold tracking-tight text-[var(--ink)]"
          style={{ fontSize: 'clamp(1.65rem, 3vw, 2.2rem)', lineHeight: 1.15 }}
        >
          Audit a SaaS landing page in two steps
        </h1>
        <p className="text-sm sm:text-base text-[var(--ink-muted)]">
          Inspect a public URL or paste page copy to extract structured positioning,
          score four conversion pillars, and ship JSON findings straight to n8n.
        </p>
      </div>

      <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div
            role="tablist"
            aria-label="Landing page input method"
            className="flex flex-wrap gap-2"
          >
            <button
              ref={urlTabRef}
              id="tab-audit-url"
              type="button"
              role="tab"
              aria-selected={inputMode === 'url'}
              aria-controls="panel-audit-url"
              tabIndex={inputMode === 'url' ? 0 : -1}
              onKeyDown={(e) => handleTabKeyDown(e, 'url')}
              onClick={() => {
                setInputMode('url');
                setAuditError(null);
              }}
              className={`min-h-[44px] rounded-[6px] px-4 py-2 text-sm font-medium transition-colors duration-150 ${
                inputMode === 'url'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-ink)] border border-[var(--accent)]'
                  : 'bg-[var(--surface-muted)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--border-control)]'
              }`}
            >
              Audit URL
            </button>

            <button
              ref={copyTabRef}
              id="tab-paste-copy"
              type="button"
              role="tab"
              aria-selected={inputMode === 'copy'}
              aria-controls="panel-paste-copy"
              tabIndex={inputMode === 'copy' ? 0 : -1}
              onKeyDown={(e) => handleTabKeyDown(e, 'copy')}
              onClick={() => {
                setInputMode('copy');
                setAuditError(null);
              }}
              className={`min-h-[44px] rounded-[6px] px-4 py-2 text-sm font-medium transition-colors duration-150 ${
                inputMode === 'copy'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-ink)] border border-[var(--accent)]'
                  : 'bg-[var(--surface-muted)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--border-control)]'
              }`}
            >
              Paste Copy
            </button>
          </div>

          <button
            type="button"
            onClick={handleTrySample}
            className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface-muted)] px-3 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--border)] transition-colors duration-150"
          >
            Try Sample SaaS Page
          </button>
        </div>

        {inputMode === 'url' ? (
          <div
            id="panel-audit-url"
            role="tabpanel"
            aria-labelledby="tab-audit-url"
            className="space-y-2"
          >
            <label
              htmlFor="audit-url"
              className="block text-sm font-medium text-[var(--ink)]"
            >
              Public landing page URL
            </label>
            <input
              id="audit-url"
              type="url"
              value={targetUrl}
              onChange={(e) => {
                setTargetUrl(e.target.value);
                setAuditError(null);
              }}
              placeholder="https://your-saas-landing-page.com"
              className={`${inputBaseClass} font-mono`}
            />
            <p className="text-xs text-[var(--ink-muted)]">
              Protected by SSRF guard: localhost, loopback, and private network IPs are blocked.
            </p>
          </div>
        ) : (
          <div
            id="panel-paste-copy"
            role="tabpanel"
            aria-labelledby="tab-paste-copy"
            className="space-y-2"
          >
            <label
              htmlFor="audit-copy"
              className="block text-sm font-medium text-[var(--ink)]"
            >
              Landing page copy (headline, subheadline, CTA, pricing)
            </label>
            <textarea
              id="audit-copy"
              rows={7}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setAuditError(null);
              }}
              placeholder="Paste your hero headline, value props, CTA button label, and pricing copy..."
              className={inputBaseClass}
            />
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1">
          <div className="space-y-1.5">
            <label
              htmlFor="audit-quality-mode"
              className="block text-sm font-medium text-[var(--ink)]"
            >
              Step 2 model
            </label>
            <select
              id="audit-quality-mode"
              value={qualityMode}
              disabled={useDemo || isAuditing}
              onChange={(e) => setQualityMode(e.target.value as QualityMode)}
              className="min-h-[44px] w-full sm:w-auto rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] disabled:opacity-60 transition-colors duration-150"
            >
              <option value="auto">Auto (Fast extract + Accurate audit)</option>
              <option value="fast">Fast (Low cost)</option>
              <option value="accurate">Accurate (Deeper CRO critique)</option>
            </select>
          </div>

          <label
            htmlFor="audit-demo-toggle"
            className="inline-flex min-h-[44px] items-center gap-2.5 text-sm text-[var(--ink)]"
          >
            <input
              id="audit-demo-toggle"
              type="checkbox"
              checked={useDemo}
              onChange={(e) => setUseDemo(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            <span>Use local Demo Mode (skip Gemini API)</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={isAuditing}
            onClick={() => void runAudit()}
            className="min-h-[44px] rounded-[6px] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-60 transition-colors duration-150"
          >
            {isAuditing ? 'Running 2-Step Pipeline...' : 'Run 2-Step Audit'}
          </button>

          <button
            type="button"
            disabled={isAuditing}
            onClick={handleClearInputs}
            className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] disabled:opacity-60 transition-colors duration-150"
          >
            Clear
          </button>
        </div>

        {isAuditing && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3 text-sm text-[var(--ink)]"
          >
            Running Step 1 structure extraction followed by Step 2 conversion critique...
          </div>
        )}

        {auditError && (
          <div
            role="alert"
            className="rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 space-y-2 text-sm text-[var(--danger-ink)]"
          >
            <p className="font-medium">Error: {auditError.message}</p>
            {auditError.canRetryDemo && (
              <button
                type="button"
                onClick={() => void runAudit(true)}
                className="min-h-[44px] rounded-[6px] border border-[var(--danger-border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
              >
                Retry with Demo Mode
              </button>
            )}
          </div>
        )}
      </div>

      {activeAudit ? (
        <article className="rounded-[10px] border border-[var(--border-control)] bg-[var(--surface)] p-4 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-[6px] bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-soft-ink)]">
                  {activeAudit.source === 'ai' ? 'Gemini AI Pipeline' : 'Local Demo'}
                </span>
                <span className="font-mono text-xs text-[var(--ink-muted)]">
                  {activeAudit.telemetry.steps.length} steps
                </span>
              </div>
              <h2 className="text-xl font-bold text-[var(--ink)] break-words">
                {activeAudit.pageTitle}
              </h2>
              {activeAudit.targetUrl && (
                <p className="font-mono text-xs text-[var(--ink-muted)] break-all">
                  {activeAudit.targetUrl}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isSaving || isSaved}
                onClick={() => void onSaveAudit(activeAudit)}
                className="min-h-[44px] rounded-[6px] bg-[var(--accent)] px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-60 transition-colors duration-150"
              >
                {isSaving
                  ? 'Saving...'
                  : isSaved
                    ? 'Saved in History'
                    : 'Save to History'}
              </button>

              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
              >
                {copiedMarkdown ? 'Copied Markdown' : 'Copy Markdown'}
              </button>
            </div>
          </div>

          {saveMessage && (
            <p
              role="status"
              className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-2 text-sm text-[var(--ink)]"
            >
              {saveMessage}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-4 items-center rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Overall score
              </p>
              <p className="num-tabular font-mono text-4xl font-bold text-[var(--accent)]">
                {activeAudit.audit.overallScore}
                <span className="text-lg font-medium text-[var(--ink-muted)]">
                  /100
                </span>
              </p>
            </div>
            <p className="text-sm text-[var(--ink)] leading-relaxed">
              {activeAudit.audit.summary}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(Object.keys(DIMENSION_LABELS) as AuditDimension[]).map((key) => {
              const score = activeAudit.audit.scores[key];
              return (
                <div
                  key={key}
                  className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-3 space-y-2"
                >
                  <p className="text-xs font-medium text-[var(--ink-muted)]">
                    {DIMENSION_LABELS[key]}
                  </p>
                  <p className="num-tabular font-mono text-lg font-bold text-[var(--ink)]">
                    {score}
                    <span className="text-xs font-normal text-[var(--ink-muted)]">
                      /100
                    </span>
                  </p>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${Math.min(100, Math.max(0, score))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <section
            aria-label="Pipeline telemetry"
            className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <h3 className="font-semibold text-[var(--ink)]">
                2-Step Pipeline Telemetry
              </h3>
              <p className="num-tabular font-mono text-[var(--ink-muted)]">
                Total: {activeAudit.telemetry.totalTokens} tokens |{' '}
                {activeAudit.telemetry.totalCostUsd === 0
                  ? '$0.0000'
                  : `$${activeAudit.telemetry.totalCostUsd.toFixed(6)}`}{' '}
                | {activeAudit.telemetry.totalLatencyMs} ms
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {activeAudit.telemetry.steps.map((step) => (
                <div
                  key={step.step}
                  className="min-w-0 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 space-y-1"
                >
                  <p className="font-mono font-semibold text-[var(--ink)]">
                    {step.step}
                  </p>
                  <p className="break-words font-mono text-[var(--ink-muted)]">
                    {step.model}
                    {step.fallbackUsed ? ' (fallback)' : ''}
                  </p>
                  <p className="num-tabular font-mono text-[var(--ink)]">
                    {step.totalTokens} tok ({step.promptTokens} in /{' '}
                    {step.outputTokens} out) | {step.latencyMs} ms
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-base font-bold text-[var(--ink)]">
              Prioritized Conversion Issues ({activeAudit.audit.issues.length})
            </h3>
            <ul className="space-y-3">
              {activeAudit.audit.issues.map((issue, idx) => (
                <li
                  key={`${issue.title}-${idx}`}
                  className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-[4px] px-2 py-0.5 text-xs font-semibold uppercase ${severityBadgeStyle(issue.severity)}`}
                    >
                      {issue.severity}
                    </span>
                    <span className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs font-medium text-[var(--ink-muted)]">
                      {DIMENSION_LABELS[issue.dimension]}
                    </span>
                  </div>
                  <p className="font-semibold text-[var(--ink)]">
                    {issue.title}
                  </p>
                  <p className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink-muted)] break-words">
                    Evidence: &ldquo;{issue.evidenceQuote}&rdquo;
                  </p>
                  <p className="text-sm text-[var(--ink)]">
                    <span className="font-semibold">Fix:</span>{' '}
                    {issue.recommendation}
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-3">
            <h3 className="text-base font-bold text-[var(--ink)]">
              Hero Rewrite Options
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeAudit.audit.heroRewrites.map((option, idx) => (
                <div
                  key={`${option.angle}-${idx}`}
                  className="rounded-[8px] border border-[var(--border-control)] bg-[var(--surface-muted)] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <span className="inline-block rounded-[4px] bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-soft-ink)]">
                      {option.angle}
                    </span>
                    <p className="text-base font-bold text-[var(--ink)]">
                      {option.headline}
                    </p>
                    <p className="text-sm text-[var(--ink-muted)]">
                      {option.subheadline}
                    </p>
                    <p className="text-xs font-mono text-[var(--ink)]">
                      Primary CTA: {option.ctaLabel}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyRewrite(
                        idx,
                        option.headline,
                        option.subheadline,
                        option.ctaLabel,
                      )
                    }
                    className="min-h-[44px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--border)] transition-colors duration-150"
                  >
                    {copiedRewriteIndex === idx ? 'Copied Rewrite' : 'Copy Rewrite'}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <details className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-2">
            <summary className="min-h-[44px] flex items-center text-sm font-medium text-[var(--ink)] cursor-pointer">
              Inspect Step 1 Extracted Structure (JSON)
            </summary>
            <pre className="num-tabular mt-2 max-w-full overflow-x-auto rounded-[6px] border border-[var(--border)] bg-[var(--surface)] p-3 font-mono text-xs text-[var(--ink)]">
              {JSON.stringify(activeAudit.structure, null, 2)}
            </pre>
          </details>
        </article>
      ) : (
        <div className="rounded-[10px] border border-dashed border-[var(--border-control)] bg-[var(--surface-muted)] px-4 py-6 text-sm text-[var(--ink-muted)]">
          Ready when you are. Click Try Sample SaaS Page or enter a live URL above
          to run the 2-step conversion audit pipeline.
        </div>
      )}
    </section>
  );
}
