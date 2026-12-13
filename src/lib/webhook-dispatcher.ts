import crypto from 'node:crypto';
import type { WebhookDispatchResult } from '@/lib/audit-constants';
import { assertSafePublicUrl, SsrfBlockedError, type DnsLookupFn } from '@/lib/ssrf-guard';
import { buildN8nWebhookPayload } from '@/lib/webhook-payload';

export { buildN8nWebhookPayload };

export async function dispatchJsonWebhook(
  params: {
    webhookUrl: string;
    secret?: string;
    payload: Record<string, unknown>;
  },
  options?: {
    lookup?: DnsLookupFn;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<WebhookDispatchResult> {
  const safeUrl = await assertSafePublicUrl(params.webhookUrl, {
    lookup: options?.lookup,
  });

  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 8000;
  const eventId = `evt_${crypto.randomUUID().slice(0, 12)}`;
  const startedAt = Date.now();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'PageAuditAI-Webhook/1.0',
    'X-PageAudit-Event': 'pageaudit.completed',
    'X-PageAudit-Delivery-Id': eventId,
  };

  if (params.secret?.trim()) {
    headers['X-PageAudit-Secret'] = params.secret.trim();
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(safeUrl.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify(params.payload),
      redirect: 'error',
      signal: controller.signal,
    });

    const latencyMs = Math.max(1, Date.now() - startedAt);
    const deliveredAt = new Date().toISOString();

    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        latencyMs,
        eventId,
        deliveredAt,
        error: `Webhook endpoint responded with HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      statusCode: res.status,
      latencyMs,
      eventId,
      deliveredAt,
    };
  } catch (error) {
    if (error instanceof SsrfBlockedError) {
      throw error;
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      ok: false,
      statusCode: 502,
      latencyMs,
      eventId,
      deliveredAt: new Date().toISOString(),
      error:
        (error as Error)?.name === 'AbortError'
          ? 'Webhook delivery timed out after 8 seconds.'
          : 'Failed to connect to webhook endpoint.',
    };
  } finally {
    clearTimeout(timer);
  }
}
