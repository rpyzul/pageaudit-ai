import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as auditPost } from '@/app/api/audit/route';
import { POST as webhookPost } from '@/app/api/webhooks/dispatch/route';
import { SAMPLE_SAAS_PAGE } from '@/lib/audit-constants';
import {
  ConversionAuditResultSchema,
  ExtractedPageStructureSchema,
} from '@/lib/audit-schema';
import { JsonFileAuditStore } from '@/lib/audit-store';
import { runAuditPipelineDemo } from '@/lib/gemini-pipeline';
import { formatStructuredLog, sanitizeLogProps } from '@/lib/logger';
import { formatAuditMarkdown } from '@/lib/markdown-export';
import { extractReadablePageContent } from '@/lib/page-fetcher';
import { resetRateLimiter } from '@/lib/rate-limit';
import { assertSafePublicUrl, SsrfBlockedError } from '@/lib/ssrf-guard';
import { buildN8nWebhookPayload } from '@/lib/webhook-dispatcher';

const tempDirs: string[] = [];

afterEach(async () => {
  resetRateLimiter();
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('SSRF protection (assertSafePublicUrl)', () => {
  it('blocks localhost, loopback, private IPv4/IPv6, cloud metadata, file protocol, and credentials', async () => {
    const blockedUrls = [
      'http://localhost:3000',
      'http://127.0.0.1:8080/webhook',
      'http://10.0.0.1/admin',
      'http://172.16.5.4/internal',
      'http://192.168.1.5/router',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]:5678',
      'http://[::ffff:127.0.0.1]/hook',
      'file:///etc/passwd',
      'https://user:pass@example.com/path',
    ];

    for (const candidate of blockedUrls) {
      await expect(assertSafePublicUrl(candidate)).rejects.toThrow(
        SsrfBlockedError,
      );
    }

    await expect(
      assertSafePublicUrl('https://internal.example.com', {
        lookup: async () => [{ address: '10.20.30.40', family: 4 }],
      }),
    ).rejects.toThrow(SsrfBlockedError);
  });

  it('allows public HTTPS URLs that resolve to public IP addresses', async () => {
    const safeUrl = await assertSafePublicUrl('https://example.com/pricing', {
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    expect(safeUrl.hostname).toBe('example.com');
  });
});

describe('HTML extractor and 2-step Demo pipeline', () => {
  it('strips scripts/styles and extracts title, headings, and CTA labels', () => {
    const html = `
      <html>
        <head>
          <title>ShipFast Telemetry</title>
          <meta name="description" content="Real-time SaaS latency monitoring." />
          <style>.hidden{display:none}</style>
        </head>
        <body>
          <script>console.log("ignore secret js");</script>
          <h1>Monitor Next.js Latency in Seconds</h1>
          <h2>Zero-config alerts for small teams</h2>
          <button>Start Free Trial</button>
          <p>Trusted by 400 indie SaaS teams.</p>
        </body>
      </html>
    `;

    const parsed = extractReadablePageContent(html, 'https://example.com');
    expect(parsed.title).toBe('ShipFast Telemetry');
    expect(parsed.headings).toContain('Monitor Next.js Latency in Seconds');
    expect(parsed.ctas).toContain('Start Free Trial');
    expect(parsed.cleanText).not.toContain('console.log');
    expect(parsed.cleanText).not.toContain('.hidden');
  });

  it('produces Zod-valid Step 1 structure, Step 2 audit, and 2-step telemetry in Demo mode', () => {
    const result = runAuditPipelineDemo({
      pageContent: SAMPLE_SAAS_PAGE,
      qualityMode: 'auto',
    });

    expect(ExtractedPageStructureSchema.safeParse(result.structure).success).toBe(true);
    expect(ConversionAuditResultSchema.safeParse(result.audit).success).toBe(true);
    expect(result.telemetry.steps).toHaveLength(2);
    expect(result.telemetry.steps[0].step).toBe('extract-structure');
    expect(result.telemetry.steps[1].step).toBe('conversion-audit');
    expect(result.audit.heroRewrites).toHaveLength(2);
    expect(result.telemetry.totalCostUsd).toBe(0);
  });
});

describe('API routes (/api/audit & /api/webhooks/dispatch)', () => {
  it('returns 200 with rate-limit headers in Demo mode and scrubs raw copy from logs', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

    const req = new Request('http://localhost/api/audit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '198.51.100.12',
      },
      body: JSON.stringify({
        rawText: SAMPLE_SAAS_PAGE,
        useDemo: true,
        qualityMode: 'fast',
      }),
    });

    const res = await auditPost(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-RateLimit-Limit')).toBe('10');
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('9');

    const body = (await res.json()) as {
      source: string;
      telemetry: { steps: unknown[] };
    };
    expect(body.source).toBe('demo');
    expect(body.telemetry.steps).toHaveLength(2);

    const logged = String(infoSpy.mock.calls[0]?.[0] ?? '');
    expect(logged).toContain('audit_completed');
    expect(logged).not.toContain('Unlock Next-Gen Synergy');
  });

  it('returns 400 SSRF_BLOCKED when /api/audit receives localhost or loopback IP', async () => {
    const req = new Request('http://localhost/api/audit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '198.51.100.13',
      },
      body: JSON.stringify({
        url: 'http://127.0.0.1:8080/internal',
        useDemo: true,
      }),
    });

    const res = await auditPost(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('SSRF_BLOCKED');
  });

  it('blocks localhost webhook URLs and dispatches public n8n payloads without logging secrets', async () => {
    const blockedReq = new Request('http://localhost/api/webhooks/dispatch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '198.51.100.14',
      },
      body: JSON.stringify({
        webhookUrl: 'http://localhost:5678/webhook-test/pageaudit',
        payload: { event: 'pageaudit.completed' },
      }),
    });

    const blockedRes = await webhookPost(blockedReq);
    expect(blockedRes.status).toBe(400);
    const blockedBody = (await blockedRes.json()) as { code: string };
    expect(blockedBody.code).toBe('SSRF_BLOCKED');

    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never);
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

    const sampleAudit = runAuditPipelineDemo({ pageContent: SAMPLE_SAAS_PAGE });
    const record = {
      id: 'aud_demo_001',
      pageTitle: sampleAudit.structure.pageTitle,
      createdAt: '2026-12-13T06:00:00.000Z',
      ...sampleAudit,
    };

    const okReq = new Request('http://localhost/api/webhooks/dispatch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '198.51.100.14',
      },
      body: JSON.stringify({
        webhookUrl: 'https://n8n.example.com/webhook/pageaudit',
        secret: 'super-secret-n8n-token',
        payload: buildN8nWebhookPayload(record),
      }),
    });

    const okRes = await webhookPost(okReq);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('X-RateLimit-Limit')).toBe('20');

    const sentHeaders = fetchSpy.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(sentHeaders['X-PageAudit-Event']).toBe('pageaudit.completed');
    expect(sentHeaders['X-PageAudit-Secret']).toBe('super-secret-n8n-token');

    const logged = String(infoSpy.mock.calls[0]?.[0] ?? '');
    expect(logged).not.toContain('super-secret-n8n-token');
  });
});

describe('Audit store, Markdown export & log scrubber', () => {
  it('supports create, list, and delete in JsonFileAuditStore', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pageaudit-store-'));
    tempDirs.push(tmpDir);
    const store = new JsonFileAuditStore(path.join(tmpDir, 'audits.json'));

    const demo = runAuditPipelineDemo({ pageContent: SAMPLE_SAAS_PAGE });
    const created = await store.create({
      source: demo.source,
      pageTitle: demo.structure.pageTitle,
      structure: demo.structure,
      audit: demo.audit,
      telemetry: demo.telemetry,
    });

    expect(created.id).toMatch(/^aud_/);
    const listed = await store.list();
    expect(listed).toHaveLength(1);

    const md = formatAuditMarkdown(created);
    expect(md).toContain('Dimension Scorecard');
    expect(md).toContain('Hero Rewrite Options');

    const removed = await store.remove(created.id);
    expect(removed).toBe(true);
    expect(await store.list()).toHaveLength(0);
  });

  it('scrubs forbidden keys from structured logs while preserving safe token metrics', () => {
    const clean = sanitizeLogProps({
      webhookSecret: 'secret-value',
      apiKey: 'AIza-secret',
      rawText: 'full html copy',
      totalTokens: 920,
      overallScore: 68,
    });

    expect(clean.webhookSecret).toBeUndefined();
    expect(clean.apiKey).toBeUndefined();
    expect(clean.rawText).toBeUndefined();
    expect(clean.totalTokens).toBe(920);
    expect(clean.overallScore).toBe(68);

    const line = formatStructuredLog('info', 'audit_completed', {
      route: '/api/audit',
      props: { totalTokens: 920, secret: 'drop-me' },
    });
    const parsed = JSON.parse(line) as { props: Record<string, unknown> };
    expect(parsed.props.totalTokens).toBe(920);
    expect(parsed.props.secret).toBeUndefined();
  });
});
