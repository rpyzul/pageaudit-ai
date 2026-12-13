import { NextResponse } from 'next/server';
import { WebhookDispatchRequestSchema } from '@/lib/audit-schema';
import { logServerEvent } from '@/lib/logger';
import { checkRateLimit } from '@/lib/rate-limit';
import { SsrfBlockedError } from '@/lib/ssrf-guard';
import { dispatchJsonWebhook } from '@/lib/webhook-dispatcher';

const WEBHOOK_RATE_LIMIT = 20;

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim() || 'local';
  }
  return 'local';
}

export async function POST(request: Request): Promise<NextResponse> {
  const ip = getClientIp(request);
  const limit = checkRateLimit(`webhook:${ip}`, WEBHOOK_RATE_LIMIT);
  const rateLimitHeaders = {
    'X-RateLimit-Limit': String(WEBHOOK_RATE_LIMIT),
    'X-RateLimit-Remaining': String(limit.remaining),
  };

  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: 'Too many webhook dispatches. Please wait a moment and try again.',
        code: 'RATE_LIMITED',
      },
      {
        status: 429,
        headers: {
          ...rateLimitHeaders,
          'Retry-After': String(limit.retryAfterSeconds),
        },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.', code: 'INVALID_JSON' },
      { status: 400, headers: rateLimitHeaders },
    );
  }

  const parsed = WebhookDispatchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Provide a valid webhookUrl and JSON payload.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      },
      { status: 400, headers: rateLimitHeaders },
    );
  }

  try {
    const result = await dispatchJsonWebhook({
      webhookUrl: parsed.data.webhookUrl,
      secret: parsed.data.secret,
      payload: parsed.data.payload,
    });

    logServerEvent(result.ok ? 'info' : 'warn', 'webhook_dispatched', {
      route: '/api/webhooks/dispatch',
      status: result.statusCode,
      props: {
        ok: result.ok,
        latencyMs: result.latencyMs,
        eventId: result.eventId,
        hasSecretHeader: Boolean(parsed.data.secret?.trim()),
      },
    });

    return NextResponse.json(result, {
      status: result.ok ? 200 : 502,
      headers: rateLimitHeaders,
    });
  } catch (error) {
    if (error instanceof SsrfBlockedError) {
      logServerEvent('warn', 'webhook_blocked_ssrf', {
        route: '/api/webhooks/dispatch',
        status: error.status,
        code: error.code,
      });
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: rateLimitHeaders },
      );
    }

    logServerEvent('error', 'webhook_dispatch_error', {
      route: '/api/webhooks/dispatch',
      status: 500,
      code: 'WEBHOOK_INTERNAL_ERROR',
    });
    return NextResponse.json(
      { error: 'Unexpected error dispatching webhook.', code: 'WEBHOOK_INTERNAL_ERROR' },
      { status: 500, headers: rateLimitHeaders },
    );
  }
}
