'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/telemetry-client';

export function ErrorMonitor() {
  useEffect(() => {
    function handleWindowError(event: ErrorEvent) {
      const message =
        event.message ||
        (event.error instanceof Error ? event.error.message : 'Window error');
      reportClientError({
        source: 'window-error',
        message,
      });
    }

    function handleUnhandledRejection(event: PromiseRejectionEvent) {
      const reason = event.reason;
      const message =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
            ? reason
            : 'Unhandled promise rejection';
      reportClientError({
        source: 'unhandled-rejection',
        message,
      });
    }

    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, []);

  return null;
}
