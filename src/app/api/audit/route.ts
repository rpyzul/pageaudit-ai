import { NextResponse } from 'next/server';
import { AuditRequestSchema } from '@/lib/audit-schema';
import {
  GeminiPipelineError,
  runAuditPipelineDemo,
  runAuditPipelineWithGemini,
} from '@/lib/gemini-pipeline';
import { logServerEvent } from '@/lib/logger';
import { fetchSafePublicPage, PageFetchError } from '@/lib/page-fetcher';
import { checkRateLimit } from '@/lib/rate-limit';
import { assertSafePublicUrl, SsrfBlockedError } from '@/lib/ssrf-guard';

const AUDIT_RATE_LIMIT = 10;

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim() || 'local';
  }
  return 'local';
}

export async function POST(request: Request): Promise<NextResponse> {
  const ip = getClientIp(request);
  const limit = checkRateLimit(`audit:${ip}`, AUDIT_RATE_LIMIT);
  const rateLimitHeaders = {
    'X-RateLimit-Limit': String(AUDIT_RATE_LIMIT),
    'X-RateLimit-Remaining': String(limit.remaining),
  };

  if (!limit.allowed) {
    logServerEvent('warn', 'rate_limit_exceeded', {
      route: '/api/audit',
      status: 429,
      props: { limit: AUDIT_RATE_LIMIT },
    });
    return NextResponse.json(
      {
        error: 'Too many audit requests. Please wait a moment and try again.',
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

  const parsed = AuditRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Provide a public landing page URL or paste page copy to audit.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      },
      { status: 400, headers: rateLimitHeaders },
    );
  }

  let targetUrl = parsed.data.url?.trim() || undefined;
  let pageContent = parsed.data.rawText?.trim() || '';
  let fetchedTitle: string | undefined;

  if (targetUrl) {
    try {
      if (pageContent) {
        const verified = await assertSafePublicUrl(targetUrl);
        targetUrl = verified.toString();
      } else {
        const fetched = await fetchSafePublicPage(targetUrl);
        targetUrl = fetched.finalUrl ?? targetUrl;
        fetchedTitle = fetched.title;
        pageContent = fetched.cleanText;
      }
    } catch (error) {
      if (error instanceof SsrfBlockedError) {
        logServerEvent('warn', 'audit_blocked_ssrf', {
          route: '/api/audit',
          status: error.status,
          code: error.code,
        });
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.status, headers: rateLimitHeaders },
        );
      }

      if (error instanceof PageFetchError) {
        logServerEvent('warn', 'audit_fetch_failed', {
          route: '/api/audit',
          status: error.status,
          code: error.code,
        });
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.status, headers: rateLimitHeaders },
        );
      }

      logServerEvent('error', 'audit_failed', {
        route: '/api/audit',
        status: 500,
        code: 'FETCH_ERROR',
      });
      return NextResponse.json(
        { error: 'Failed to inspect target URL.', code: 'FETCH_ERROR' },
        { status: 500, headers: rateLimitHeaders },
      );
    }
  }

  if (parsed.data.useDemo) {
    const result = runAuditPipelineDemo({
      url: targetUrl,
      pageContent,
      qualityMode: parsed.data.qualityMode,
    });
    const pageTitle = fetchedTitle || result.structure.pageTitle;
    logServerEvent('info', 'audit_completed', {
      route: '/api/audit',
      status: 200,
      props: {
        source: result.source,
        qualityMode: result.telemetry.qualityMode,
        overallScore: result.audit.overallScore,
        totalTokens: result.telemetry.totalTokens,
        totalLatencyMs: result.telemetry.totalLatencyMs,
      },
    });
    return NextResponse.json(
      {
        source: result.source,
        targetUrl,
        pageTitle,
        structure: { ...result.structure, pageTitle },
        audit: result.audit,
        telemetry: result.telemetry,
      },
      { status: 200, headers: rateLimitHeaders },
    );
  }

  try {
    const result = await runAuditPipelineWithGemini({
      url: targetUrl,
      pageContent,
      qualityMode: parsed.data.qualityMode,
    });
    const pageTitle = fetchedTitle || result.structure.pageTitle;
    logServerEvent('info', 'audit_completed', {
      route: '/api/audit',
      status: 200,
      props: {
        source: result.source,
        qualityMode: result.telemetry.qualityMode,
        overallScore: result.audit.overallScore,
        totalTokens: result.telemetry.totalTokens,
        totalLatencyMs: result.telemetry.totalLatencyMs,
      },
    });
    return NextResponse.json(
      {
        source: result.source,
        targetUrl,
        pageTitle,
        structure: { ...result.structure, pageTitle },
        audit: result.audit,
        telemetry: result.telemetry,
      },
      { status: 200, headers: rateLimitHeaders },
    );
  } catch (error) {
    if (error instanceof GeminiPipelineError) {
      logServerEvent('error', 'audit_failed', {
        route: '/api/audit',
        status: error.status,
        code: error.code,
      });
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: rateLimitHeaders },
      );
    }

    logServerEvent('error', 'audit_failed', {
      route: '/api/audit',
      status: 500,
      code: 'INTERNAL_ERROR',
    });
    return NextResponse.json(
      { error: 'Unexpected error while running landing page audit.', code: 'INTERNAL_ERROR' },
      { status: 500, headers: rateLimitHeaders },
    );
  }
}
