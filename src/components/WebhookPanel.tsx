'use client';

import { useMemo, useState } from 'react';
import type { AuditRecord, WebhookDispatchResult } from '@/lib/audit-constants';
import { trackProductEvent } from '@/lib/telemetry-client';
import { buildN8nWebhookPayload } from '@/lib/webhook-payload';

interface WebhookPanelProps {
  activeAudit: AuditRecord | null;
}

export function WebhookPanel({ activeAudit }: WebhookPanelProps) {
  const [webhookUrl, setWebhookUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [result, setResult] = useState<WebhookDispatchResult | null>(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [copiedPayload, setCopiedPayload] = useState(false);

  const payloadPreview = useMemo(() => {
    if (!activeAudit) return null;
    return buildN8nWebhookPayload(activeAudit);
  }, [activeAudit]);

  async function handleDispatch(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeAudit || !payloadPreview) return;

    setDispatchError(null);
    setResult(null);

    if (!webhookUrl.trim()) {
      setDispatchError('Enter a public HTTPS webhook URL (such as n8n Cloud).');
      return;
    }

    setIsSending(true);
    try {
      const res = await fetch('/api/webhooks/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: webhookUrl.trim(),
          secret: secret.trim() || undefined,
          payload: payloadPreview,
        }),
      });

      const body = (await res.json()) as WebhookDispatchResult & {
        error?: string;
        code?: string;
      };

      if (!res.ok) {
        trackProductEvent('webhook_failed', {
          status: res.status,
          code: body.code ?? 'WEBHOOK_FAILED',
        });
        setDispatchError(
          `${body.error ?? 'Webhook delivery failed.'} (HTTP ${res.status})`,
        );
        return;
      }

      trackProductEvent('webhook_dispatched', {
        status: body.statusCode,
        latencyMs: body.latencyMs,
      });
      setResult(body);
    } catch {
      trackProductEvent('webhook_failed', {
        status: 0,
        code: 'NETWORK_ERROR',
      });
      setDispatchError('Network error while dispatching webhook.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleCopyPayload() {
    if (!payloadPreview) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(payloadPreview, null, 2));
      setCopiedPayload(true);
      setTimeout(() => setCopiedPayload(false), 2000);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  }

  const inputBaseClass =
    'w-full min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] font-mono transition-colors duration-150';

  return (
    <section
      aria-labelledby="webhook-heading"
      className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="webhook-heading" className="text-lg font-bold text-[var(--ink)]">
            Send to n8n / JSON Webhook
          </h2>
          <span className="rounded-[6px] bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-soft-ink)]">
            Automation
          </span>
        </div>
        <p className="text-xs sm:text-sm text-[var(--ink-muted)]">
          Push structured scores, top CRO issues, and rewrite copy straight into
          an n8n Webhook trigger or Slack workflow.
        </p>
      </div>

      {!activeAudit ? (
        <p className="rounded-[6px] border border-dashed border-[var(--border-control)] bg-[var(--surface-muted)] px-3.5 py-4 text-sm text-[var(--ink-muted)]">
          Run an audit first to unlock live webhook dispatch and inspect the JSON
          envelope.
        </p>
      ) : (
        <form onSubmit={(e) => void handleDispatch(e)} className="space-y-3.5">
          <div className="space-y-1.5">
            <label
              htmlFor="webhook-url"
              className="block text-sm font-medium text-[var(--ink)]"
            >
              Webhook URL (n8n / HTTPS)
            </label>
            <input
              id="webhook-url"
              type="url"
              value={webhookUrl}
              onChange={(e) => {
                setWebhookUrl(e.target.value);
                setDispatchError(null);
              }}
              placeholder="https://your-n8n.app/webhook/pageaudit"
              className={inputBaseClass}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="webhook-secret"
              className="block text-sm font-medium text-[var(--ink)]"
            >
              Optional secret header (X-PageAudit-Secret)
            </label>
            <input
              id="webhook-secret"
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="Optional shared secret token"
              className={inputBaseClass}
            />
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="submit"
              disabled={isSending}
              className="min-h-[44px] flex-1 rounded-[6px] bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-60 transition-colors duration-150"
            >
              {isSending ? 'Dispatching...' : 'Send to Webhook'}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyPayload()}
              className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
            >
              {copiedPayload ? 'Copied JSON' : 'Copy JSON'}
            </button>
          </div>

          {dispatchError && (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger-ink)]"
            >
              Error: {dispatchError}
            </div>
          )}

          {result && (
            <div
              role="status"
              className="rounded-[6px] border border-[var(--border-control)] bg-[var(--surface-muted)] px-3.5 py-2.5 font-mono text-xs text-[var(--ink)] space-y-1"
            >
              <p className="font-semibold">
                Delivered: HTTP {result.statusCode} ({result.latencyMs} ms)
              </p>
              <p className="text-[var(--ink-muted)]">
                Delivery ID: {result.eventId}
              </p>
            </div>
          )}

          <details className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2">
            <summary className="min-h-[44px] flex items-center text-xs sm:text-sm font-medium text-[var(--ink)] cursor-pointer">
              Inspect n8n JSON Payload
            </summary>
            <pre className="num-tabular mt-2 max-h-64 overflow-auto rounded-[6px] border border-[var(--border)] bg-[var(--surface)] p-3 font-mono text-xs text-[var(--ink)]">
              {JSON.stringify(payloadPreview, null, 2)}
            </pre>
          </details>
        </form>
      )}
    </section>
  );
}
