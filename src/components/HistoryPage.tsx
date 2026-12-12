import { useState } from 'react';
import { Search, Trash2, ExternalLink, Download } from 'lucide-react';
import type { IncidentRecord } from '../../shared/types.ts';
import { SeverityBadge } from './ui/SeverityBadge.tsx';
import { Pill } from './ui/Pill.tsx';
import { Input } from './ui/Input.tsx';
import { DirectoryList } from './ui/DirectoryList.tsx';
import { downloadJsonReport, downloadPdfReport } from '../utils/exportReport.ts';

interface HistoryPageProps {
  incidents: IncidentRecord[];
  onOpenIncident: (incident: IncidentRecord) => void;
  onRefresh: () => Promise<void>;
}

export function HistoryPage({ incidents, onOpenIncident, onRefresh }: HistoryPageProps) {
  const [search, setSearch] = useState('');
  const [envFilter, setEnvFilter] = useState<string>('ALL');

  const filtered = incidents.filter((inc) => {
    const matchesEnv = envFilter === 'ALL' || inc.environment === envFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      inc.serviceName.toLowerCase().includes(q) ||
      inc.id.toLowerCase().includes(q) ||
      (inc.analysis?.primary_root_cause.title.toLowerCase().includes(q) ?? false);
    return matchesEnv && matchesSearch;
  });

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await fetch(`/api/incidents/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  return (
    <div className="space-y-10">
      <header className="border-b border-border-light pb-8">
        <h1 className="type-section-display text-ink">Incident history</h1>
        <p className="type-body-large text-ink-tertiary mt-3 max-w-2xl">
          Stored investigations, compressed token footprints, and exportable incident reports.
        </p>
      </header>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-ink-tertiary absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by service, incident ID, or root cause..."
            className="pl-10"
            aria-label="Filter incident history"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {['ALL', 'Production', 'Staging', 'Development'].map((env) => (
            <Pill key={env} active={envFilter === env} onClick={() => setEnvFilter(env)}>
              {env === 'ALL' ? 'All environments' : env}
            </Pill>
          ))}
        </div>
      </div>

      <DirectoryList
        categoryLabel={`Stored investigations (${filtered.length})`}
        items={filtered}
        initialVisibleCount={12}
        emptyMessage="No matching incident records found."
        renderRow={(inc) => (
          <div
            key={inc.id}
            className="py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <button
              type="button"
              onClick={() => onOpenIncident(inc)}
              className="text-left min-w-0 flex-1 space-y-1.5 group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded"
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="type-body font-medium text-ink group-hover:underline underline-offset-4">
                  {inc.serviceName}
                </span>
                <SeverityBadge
                  compact
                  severity={
                    inc.analysis?.overall_severity ||
                    (inc.status === 'AI_FAILED' ? 'WARN' : 'INFO')
                  }
                />
                <span className="type-mono text-ink-tertiary">
                  {inc.environment} · {new Date(inc.createdAt).toLocaleString()}
                </span>
              </div>

              <p className="type-body-small text-ink-secondary">
                {inc.analysis?.primary_root_cause.title || inc.errorMessage || 'Pending AI'}
              </p>

              <p className="type-mono text-ink-tertiary">{inc.id}</p>
            </button>

            <div className="flex flex-wrap items-center gap-6 shrink-0">
              <div className="text-left lg:text-right">
                <span className="type-mono text-ink block">
                  {inc.preprocessing.metrics.originalLineCount.toLocaleString()} lines
                </span>
                <span className="type-mono text-action block">
                  -{inc.preprocessing.metrics.tokenReductionPercent}% tokens
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenIncident(inc)}
                  title="Open report"
                  aria-label={`Open report for ${inc.serviceName}`}
                  className="p-2 text-ink-secondary hover:text-ink rounded-full hover:bg-surface-cool focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <ExternalLink className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => downloadPdfReport(inc)}
                  title="Export PDF"
                  aria-label={`Export PDF for ${inc.serviceName}`}
                  className="p-2 text-ink-secondary hover:text-ink rounded-full hover:bg-surface-cool focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => downloadJsonReport(inc)}
                  title="Export JSON"
                  className="px-2.5 py-1 type-mono text-ink-secondary hover:text-ink rounded-full hover:bg-surface-cool focus-visible:outline-2 focus-visible:outline-ink"
                >
                  JSON
                </button>
                <button
                  type="button"
                  onClick={(e) => handleDelete(inc.id, e)}
                  title="Delete incident"
                  aria-label={`Delete ${inc.serviceName}`}
                  className="p-2 text-ink-tertiary hover:text-[#991B1B] rounded-full hover:bg-surface-cool focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      />
    </div>
  );
}
