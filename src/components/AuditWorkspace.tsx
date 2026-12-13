'use client';

import { useCallback, useEffect, useState } from 'react';
import { AuditPanel } from '@/components/AuditPanel';
import { HistoryPanel } from '@/components/HistoryPanel';
import { WebhookPanel } from '@/components/WebhookPanel';
import type { AuditRecord } from '@/lib/audit-constants';
import { trackProductEvent } from '@/lib/telemetry-client';

interface HealthInfo {
  status: string;
  geminiConfigured: boolean;
  fastModel: string;
  accurateModel: string;
}

export function AuditWorkspace() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [healthText, setHealthText] = useState('Checking server...');
  const [activeAudit, setActiveAudit] = useState<AuditRecord | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());

  const [audits, setAudits] = useState<AuditRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    if (current === 'dark' || current === 'light') {
      setTheme(current);
    }
  }, []);

  const loadAudits = useCallback(async () => {
    setIsLoadingHistory(true);
    setHistoryError(null);
    try {
      const res = await fetch('/api/audits');
      const body = (await res.json()) as {
        audits?: AuditRecord[];
        error?: string;
      };

      if (!res.ok) {
        setHistoryError(
          `${body.error ?? 'Could not load audit history.'} (HTTP ${res.status})`,
        );
        return;
      }

      const list = body.audits ?? [];
      setAudits(list);
      setSavedIds(new Set(list.map((item) => item.id)));
    } catch {
      setHistoryError('Network error while loading /api/audits.');
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const res = await fetch('/api/health');
        if (res.ok && active) {
          const info = (await res.json()) as HealthInfo;
          setHealthText(
            info.geminiConfigured ? '2-Step AI Ready' : 'Demo Mode Ready',
          );
        } else if (active) {
          setHealthText('Server Check Failed');
        }
      } catch {
        if (active) {
          setHealthText('Server Unavailable');
        }
      }

      if (active) {
        await loadAudits();
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, [loadAudits]);

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('pageaudit-theme', next);
    } catch {
      // Ignore blocked storage
    }
  }

  function handleAuditReady(record: AuditRecord) {
    setActiveAudit(record);
    setSaveMessage(null);
  }

  async function handleSaveAudit(record: AuditRecord) {
    setIsSaving(true);
    setSaveMessage(null);

    try {
      const res = await fetch('/api/audits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: record.source,
          targetUrl: record.targetUrl,
          pageTitle: record.pageTitle,
          structure: record.structure,
          audit: record.audit,
          telemetry: record.telemetry,
        }),
      });

      const body = (await res.json()) as {
        audit?: AuditRecord;
        error?: string;
      };

      if (!res.ok || !body.audit) {
        setSaveMessage(
          `${body.error ?? 'Failed to save audit.'} (HTTP ${res.status})`,
        );
        return;
      }

      trackProductEvent('audit_saved', {
        source: body.audit.source,
        overallScore: body.audit.audit.overallScore,
      });

      setActiveAudit(body.audit);
      setSaveMessage('Saved to audit history.');
      await loadAudits();
    } catch {
      setSaveMessage('Network error while saving audit.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeleteAudit(id: string) {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/audits/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        setHistoryError(`Failed to delete audit (HTTP ${res.status}).`);
        return;
      }

      trackProductEvent('audit_deleted');
      if (activeAudit?.id === id) {
        setActiveAudit(null);
      }
      await loadAudits();
    } catch {
      setHistoryError('Network error while deleting audit.');
    } finally {
      setDeletingId(null);
    }
  }

  function handleSelectAudit(record: AuditRecord) {
    setActiveAudit(record);
    setSaveMessage(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink)]">
              PageAudit<span className="text-[var(--accent)]">AI</span>
            </span>
            <span className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--ink-muted)]">
              {healthText}
            </span>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
          >
            {theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-6 sm:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(320px,1fr)] gap-6 items-start">
          <AuditPanel
            activeAudit={activeAudit}
            isSaving={isSaving}
            isSaved={Boolean(activeAudit && savedIds.has(activeAudit.id))}
            saveMessage={saveMessage}
            onAuditReady={handleAuditReady}
            onSaveAudit={handleSaveAudit}
          />

          <aside className="min-w-0 space-y-6">
            <WebhookPanel activeAudit={activeAudit} />
            <HistoryPanel
              audits={audits}
              activeAuditId={activeAudit?.id ?? null}
              isLoading={isLoadingHistory}
              loadError={historyError}
              deletingId={deletingId}
              onRetryLoad={() => void loadAudits()}
              onSelectAudit={handleSelectAudit}
              onDeleteAudit={handleDeleteAudit}
            />
          </aside>
        </div>
      </main>

      <footer className="border-t border-[var(--border)] bg-[var(--surface)] py-4 text-center text-xs text-[var(--ink-muted)]">
        PageAudit AI | 2-Step Conversion Audit Pipeline &amp; SSRF-Protected n8n Webhook Studio
      </footer>
    </div>
  );
}
