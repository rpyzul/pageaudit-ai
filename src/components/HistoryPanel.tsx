'use client';

import { useState } from 'react';
import type { AuditRecord } from '@/lib/audit-constants';

interface HistoryPanelProps {
  audits: AuditRecord[];
  activeAuditId: string | null;
  isLoading: boolean;
  loadError: string | null;
  deletingId: string | null;
  onRetryLoad: () => void;
  onSelectAudit: (record: AuditRecord) => void;
  onDeleteAudit: (id: string) => Promise<void>;
}

export function HistoryPanel({
  audits,
  activeAuditId,
  isLoading,
  loadError,
  deletingId,
  onRetryLoad,
  onSelectAudit,
  onDeleteAudit,
}: HistoryPanelProps) {
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );

  return (
    <section
      aria-labelledby="history-heading"
      className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="history-heading" className="text-lg font-bold text-[var(--ink)]">
          Saved Audit History ({audits.length})
        </h2>
        <span className="font-mono text-xs text-[var(--ink-muted)]">
          Local JSON Store
        </span>
      </div>

      {isLoading ? (
        <p
          role="status"
          aria-live="polite"
          className="rounded-[6px] bg-[var(--surface-muted)] px-3.5 py-4 text-sm text-[var(--ink-muted)]"
        >
          Loading saved audits...
        </p>
      ) : loadError ? (
        <div
          role="alert"
          className="rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-3 space-y-2.5 text-sm text-[var(--danger-ink)]"
        >
          <p className="font-medium">Error: {loadError}</p>
          <button
            type="button"
            onClick={onRetryLoad}
            className="min-h-[44px] rounded-[6px] border border-[var(--danger-border)] bg-[var(--surface)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)]"
          >
            Retry loading
          </button>
        </div>
      ) : audits.length === 0 ? (
        <p className="rounded-[6px] border border-dashed border-[var(--border-control)] bg-[var(--surface-muted)] px-3.5 py-5 text-sm text-[var(--ink-muted)]">
          No saved audits yet. Run an audit and click Save to History to keep
          runs for comparison or webhook re-dispatch.
        </p>
      ) : (
        <ul className="space-y-3">
          {audits.map((record) => {
            const isSelected = activeAuditId === record.id;
            const isConfirming = confirmingDeleteId === record.id;
            const isDeleting = deletingId === record.id;

            return (
              <li
                key={record.id}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && isConfirming) {
                    setConfirmingDeleteId(null);
                  }
                }}
                className={`rounded-[8px] border p-3.5 space-y-2.5 ${
                  isSelected
                    ? 'border-[var(--accent)] bg-[var(--surface-muted)]'
                    : 'border-[var(--border)] bg-[var(--surface-muted)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-sm text-[var(--ink)] break-words">
                      {record.pageTitle}
                    </p>
                    <p className="font-mono text-xs text-[var(--ink-muted)]">
                      {record.source === 'ai' ? 'Gemini AI' : 'Local Demo'} |{' '}
                      {record.createdAt.slice(0, 10)}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-[6px] bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-xs font-bold text-[var(--accent-soft-ink)] num-tabular">
                    {record.audit.overallScore}/100
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => onSelectAudit(record)}
                    className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--border)] disabled:opacity-60 transition-colors duration-150"
                  >
                    Load
                  </button>

                  {!isConfirming ? (
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => setConfirmingDeleteId(record.id)}
                      className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--danger-ink)] hover:bg-[var(--danger-bg)] disabled:opacity-60 transition-colors duration-150"
                    >
                      Delete
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => {
                          setConfirmingDeleteId(null);
                          void onDeleteAudit(record.id);
                        }}
                        className="min-h-[44px] rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[var(--danger-ink)] disabled:opacity-60"
                      >
                        {isDeleting ? 'Deleting...' : 'Confirm delete'}
                      </button>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setConfirmingDeleteId(null)}
                        className="min-h-[44px] rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs sm:text-sm font-medium text-[var(--ink-muted)]"
                      >
                        Cancel
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
