import { assertSafePublicUrl, SsrfBlockedError, type DnsLookupFn } from '@/lib/ssrf-guard';

export class PageFetchError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'PageFetchError';
    this.code = code;
    this.status = status;
  }
}

export interface ExtractedWebPage {
  finalUrl?: string;
  title: string;
  metaDescription: string;
  headings: string[];
  ctas: string[];
  cleanText: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function stripTagsAndNormalize(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractReadablePageContent(
  html: string,
  url?: string,
): ExtractedWebPage {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTagsAndNormalize(titleMatch[1]).slice(0, 160) : '';

  const metaMatch =
    html.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i,
    ) ??
    html.match(
      /<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i,
    );
  const metaDescription = metaMatch
    ? decodeHtmlEntities(metaMatch[1]).replace(/\s+/g, ' ').trim().slice(0, 320)
    : '';

  const headings: string[] = [];
  const headingRegex = /<(h1|h2)[^>]*>([\s\S]*?)<\/\1>/gi;
  let headingMatch: RegExpExecArray | null;
  while ((headingMatch = headingRegex.exec(html)) !== null && headings.length < 10) {
    const text = stripTagsAndNormalize(headingMatch[2]);
    if (text && !headings.includes(text)) {
      headings.push(text.slice(0, 180));
    }
  }

  const ctas: string[] = [];
  const ctaRegex = /<(button|a)[^>]*>([\s\S]*?)<\/\1>/gi;
  let ctaMatch: RegExpExecArray | null;
  while ((ctaMatch = ctaRegex.exec(html)) !== null && ctas.length < 12) {
    const text = stripTagsAndNormalize(ctaMatch[2]);
    if (text && text.length >= 2 && text.length <= 60 && !ctas.includes(text)) {
      ctas.push(text);
    }
  }

  const withoutNoise = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const bodyText = stripTagsAndNormalize(withoutNoise).slice(0, 8000);

  const summaryHeader = [
    title ? `Title: ${title}` : '',
    metaDescription ? `Meta Description: ${metaDescription}` : '',
    headings.length > 0 ? `Headings: ${headings.join(' | ')}` : '',
    ctas.length > 0 ? `CTAs & Links: ${ctas.join(' | ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const cleanText = [summaryHeader, bodyText ? `Page Copy:\n${bodyText}` : '']
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 8000);

  return {
    finalUrl: url,
    title: title || headings[0] || 'Untitled Landing Page',
    metaDescription,
    headings,
    ctas,
    cleanText,
  };
}

export async function fetchSafePublicPage(
  rawUrl: string,
  options?: {
    lookup?: DnsLookupFn;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    maxBytes?: number;
  },
): Promise<ExtractedWebPage> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 8000;
  const maxBytes = options?.maxBytes ?? 1_048_576;

  let currentUrl = rawUrl;
  let finalResponse: Response | null = null;
  let resolvedUrl = rawUrl;

  for (let hop = 0; hop < 4; hop += 1) {
    const safeUrl = await assertSafePublicUrl(currentUrl, {
      lookup: options?.lookup,
    });
    resolvedUrl = safeUrl.toString();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let res: Response;
    try {
      res = await fetchFn(resolvedUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'PageAuditAI/1.0 (+https://pageaudit.local)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
        },
      });
    } catch (error) {
      if (error instanceof SsrfBlockedError) {
        throw error;
      }
      const message = (error as Error)?.name === 'AbortError'
        ? 'Timed out while fetching the target URL.'
        : 'Network error while fetching the target URL.';
      throw new PageFetchError('PAGE_FETCH_FAILED', 502, message);
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new PageFetchError(
          'INVALID_REDIRECT',
          502,
          'Target URL returned a redirect without a destination.',
        );
      }
      currentUrl = new URL(location, resolvedUrl).toString();
      continue;
    }

    if (!res.ok) {
      throw new PageFetchError(
        'UPSTREAM_HTTP_ERROR',
        502,
        `Target page returned HTTP ${res.status}. Paste page copy directly if this site blocks bots.`,
      );
    }

    finalResponse = res;
    break;
  }

  if (!finalResponse) {
    throw new PageFetchError(
      'TOO_MANY_REDIRECTS',
      502,
      'Target URL exceeded maximum allowed redirects.',
    );
  }

  const contentType = (finalResponse.headers.get('content-type') ?? '').toLowerCase();
  if (
    contentType &&
    !contentType.includes('text/html') &&
    !contentType.includes('text/plain') &&
    !contentType.includes('application/xhtml+xml')
  ) {
    throw new PageFetchError(
      'UNSUPPORTED_CONTENT_TYPE',
      400,
      'Target URL must return HTML or plain text.',
    );
  }

  const rawBody = await finalResponse.text();
  if (Buffer.byteLength(rawBody, 'utf8') > maxBytes) {
    const truncated = rawBody.slice(0, maxBytes);
    return extractReadablePageContent(truncated, resolvedUrl);
  }

  if (!rawBody.trim()) {
    throw new PageFetchError(
      'EMPTY_PAGE',
      422,
      'Target URL returned empty content. If the page requires JavaScript rendering, paste page copy directly.',
    );
  }

  const extracted = extractReadablePageContent(rawBody, resolvedUrl);
  if (!extracted.cleanText.trim()) {
    throw new PageFetchError(
      'EMPTY_PAGE',
      422,
      'No readable text could be extracted from that URL. Paste page copy directly instead.',
    );
  }

  return extracted;
}
