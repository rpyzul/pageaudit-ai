'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/telemetry-client';

interface RouteErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function RouteError({ error, reset }: RouteErrorProps) {
  useEffect(() => {
    reportClientError({
      source: 'error-boundary',
      message: error.message || 'Unhandled route error',
      digest: error.digest,
    });
  }, [error]);

  return (
    <main className="min-h-screen bg-[var(--bg)] px-4 py-12 text-[var(--ink)] flex items-center justify-center">
      <section className="w-full max-w-md rounded-[10px] border border-[var(--border-control)] bg-[var(--surface)] p-6 space-y-4">
        <h1 className="text-2xl font-semibold text-[var(--ink)]">
          Something went wrong
        </h1>
        <p className="text-sm text-[var(--ink-muted)]">
          PageAudit AI hit an unexpected display error. Your backend API and
          saved audit records remain safe.
        </p>

        {error.digest && (
          <p className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 font-mono text-xs text-[var(--ink-muted)]">
            Reference ID: {error.digest}
          </p>
        )}

        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="min-h-[44px] rounded-[6px] bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors duration-150"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
          >
            Reload page
          </button>
        </div>
      </section>
    </main>
  );
}
