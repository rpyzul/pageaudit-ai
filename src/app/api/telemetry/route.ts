import { NextResponse } from 'next/server';
import { TelemetryPayloadSchema } from '@/lib/audit-schema';
import { logServerEvent } from '@/lib/logger';
import { checkRateLimit } from '@/lib/rate-limit';

const TELEMETRY_RATE_LIMIT = 60;

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim() || 'local';
  }
  return 'local';
}

export async function POST(request: Request): Promise<NextResponse> {
  const ip = getClientIp(request);
  const limit = checkRateLimit(`telemetry:${ip}`, TELEMETRY_RATE_LIMIT);
  const rateLimitHeaders = {
    'X-RateLimit-Limit': String(TELEMETRY_RATE_LIMIT),
    'X-RateLimit-Remaining': String(limit.remaining),
  };

  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: 'Too many telemetry requests. Please try again shortly.',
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

  const parsed = TelemetryPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid telemetry payload.', code: 'VALIDATION_ERROR' },
      { status: 400, headers: rateLimitHeaders },
    );
  }

  const { event, path, props, errorMessage, digest } = parsed.data;
  logServerEvent(event === 'client_error' ? 'error' : 'info', event, {
    route: path || '/api/telemetry',
    props: {
      ...(props ?? {}),
      ...(digest ? { digest } : {}),
    },
    errorMessage,
  });

  return NextResponse.json(
    { accepted: true },
    { status: 202, headers: rateLimitHeaders },
  );
}
