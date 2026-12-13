'use client';

import type { ProductEventName } from '@/lib/audit-schema';

type TelemetryProps = Record<string, string | number | boolean>;

const MAX_CLIENT_ERROR_REPORTS = 5;
let clientErrorCount = 0;

function sendTelemetry(payload: {
  event: ProductEventName;
  path?: string;
  props?: TelemetryProps;
  errorMessage?: string;
  digest?: string;
}): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return;
  }

  try {
    void fetch('/api/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {
      // Telemetry failures must never disrupt user flows.
    });
  } catch {
    // Ignore synchronous fetch restrictions.
  }
}

export function trackProductEvent(
  event: ProductEventName,
  props?: TelemetryProps,
): void {
  const path =
    typeof window !== 'undefined' ? window.location.pathname : undefined;
  sendTelemetry({
    event,
    path,
    props,
  });
}

export function reportClientError(params: {
  source: 'error-boundary' | 'window-error' | 'unhandled-rejection';
  message: string;
  digest?: string;
}): void {
  if (clientErrorCount >= MAX_CLIENT_ERROR_REPORTS) {
    return;
  }
  clientErrorCount += 1;

  const path =
    typeof window !== 'undefined' ? window.location.pathname : undefined;

  sendTelemetry({
    event: 'client_error',
    path,
    props: { source: params.source },
    errorMessage: params.message.trim().slice(0, 300) || 'Unknown client error',
    digest: params.digest?.trim().slice(0, 80),
  });
}
