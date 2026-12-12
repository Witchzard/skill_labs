import { useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FileText,
  HelpCircle,
  RefreshCw,
  Square,
  Terminal,
} from 'lucide-react';
import type { IncidentRecord, RootCauseHypothesis } from '../../shared/types.ts';
import { resolveSeverityToken } from '../styles/severity.ts';
import { PrimaryButton, SecondaryButton } from './ui/Button.tsx';
import { Pill, StaticPill } from './ui/Pill.tsx';
import { SeverityBadge } from './ui/SeverityBadge.tsx';
import {
  downloadCompressedLogsTxt,
  downloadJsonReport,
  downloadPdfReport,
} from '../utils/exportReport.ts';

interface AnalysisResultsPageProps {
  incident: IncidentRecord;
  onIncidentUpdated: (updated: IncidentRecord) => void;
  onBackToAnalyze: () => void;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1.5 px-3 py-1 type-body-small text-ink-secondary hover:text-ink bg-canvas border border-border-light rounded-full transition-colors duration-150 shrink-0 focus-visible:outline-2 focus-visible:outline-ink"
    >
      {copied ? <Check className="w-3.5 h-3.5 text-action" /> : <Copy className="w-3.5 h-3.5" />}
      <span>{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

function RootCauseCard({
  cause,
  rank,
  isPrimary,
}: {
  cause: RootCauseHypothesis;
  rank: number;
  isPrimary: boolean;
}) {
  const [showEvidence, setShowEvidence] = useState(isPrimary);
  const [showVerification, setShowVerification] = useState(isPrimary);

  return (
    <article
      className={`rounded-xl p-6 sm:p-8 space-y-5 ${
        isPrimary
          ? 'bg-surface-warm border border-border-light border-l-4 border-l-action'
          : 'bg-canvas border border-border-light'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <StaticPill>
              {isPrimary ? 'Primary root cause · Rank #1' : `Contributing cause · Rank #${rank}`}
            </StaticPill>
            <SeverityBadge compact severity={cause.severity} />
          </div>
          <h3 className="type-card-headline text-ink">{cause.title}</h3>
        </div>

        <div className="shrink-0 text-left sm:text-right">
          <span className="type-body-small text-ink-tertiary block">
            Estimated confidence
          </span>
          <span className="font-serif text-[2.25rem] leading-none tracking-[-0.03em] text-ink">
            {cause.confidence}%
          </span>
        </div>
      </div>

      {/* Confidence Track */}
      <div className="w-full h-1.5 bg-surface-muted rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full ${
            cause.confidence >= 75
              ? 'bg-action'
              : cause.confidence >= 45
                ? 'bg-[#A16207]'
                : 'bg-ink-tertiary'
          }`}
          style={{ width: `${Math.min(100, Math.max(0, cause.confidence))}%` }}
        />
      </div>

      <p className="type-body text-ink-secondary leading-relaxed">{cause.explanation}</p>

      {cause.why_likely && (
        <div className="bg-canvas border border-border-light rounded-xl p-4 type-body-small text-ink-secondary">
          <span className="font-medium text-ink">Causal reasoning: </span>
          {cause.why_likely}
        </div>
      )}

      {cause.affected_components.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 type-body-small text-ink-tertiary">
          <span>Affected components:</span>
          {cause.affected_components.map((comp, i) => (
            <span key={comp} className="type-mono text-ink">
              {comp}
              {i < cause.affected_components.length - 1 ? ' ·' : ''}
            </span>
          ))}
        </div>
      )}

      {/* Expandable Confirmed Evidence */}
      <div className="border-t border-border-light pt-4">
        <button
          type="button"
          aria-expanded={showEvidence}
          onClick={() => setShowEvidence(!showEvidence)}
          className="flex items-center gap-2 type-label text-ink hover:text-action transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded"
        >
          {showEvidence ? (
            <ChevronDown className="w-4 h-4 text-ink-tertiary" />
          ) : (
            <ChevronRight className="w-4 h-4 text-ink-tertiary" />
          )}
          <span>Confirmed log evidence ({cause.evidence.length})</span>
        </button>

        {showEvidence && (
          <div className="mt-3 space-y-2">
            {cause.evidence.length === 0 ? (
              <p className="type-body-small text-ink-tertiary">No direct log lines cited.</p>
            ) : (
              cause.evidence.map((ev, idx) => (
                <div
                  key={idx}
                  className="bg-surface-muted rounded-lg px-3.5 py-2.5 type-mono text-ink break-words"
                >
                  {ev}
                </div>
              ))
            )}
            {cause.related_timestamps.length > 0 && (
              <p className="type-mono text-ink-tertiary pt-1">
                Related timestamps: {cause.related_timestamps.join(' · ')}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Expandable Verification Steps & Commands */}
      {(cause.verification_steps.length > 0 ||
        cause.investigation_commands.length > 0 ||
        cause.config_areas_to_verify.length > 0 ||
        cause.corrective_actions.length > 0) && (
        <div className="border-t border-border-light pt-4">
          <button
            type="button"
            aria-expanded={showVerification}
            onClick={() => setShowVerification(!showVerification)}
            className="flex items-center gap-2 type-label text-ink hover:text-action transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded"
          >
            {showVerification ? (
              <ChevronDown className="w-4 h-4 text-ink-tertiary" />
            ) : (
              <ChevronRight className="w-4 h-4 text-ink-tertiary" />
            )}
            <span>Verification steps, diagnostic commands &amp; remediation</span>
          </button>

          {showVerification && (
            <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-6 type-body-small">
              {cause.verification_steps.length > 0 && (
                <div className="space-y-2">
                  <p className="type-label text-ink">Verification steps</p>
                  <ul className="space-y-1.5 text-ink-secondary list-disc list-inside">
                    {cause.verification_steps.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {cause.confirming_or_disproving_evidence.length > 0 && (
                <div className="space-y-2">
                  <p className="type-label text-ink">Confirm or disprove signals</p>
                  <ul className="space-y-1.5 text-ink-secondary list-disc list-inside">
                    {cause.confirming_or_disproving_evidence.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {cause.config_areas_to_verify.length > 0 && (
                <div className="space-y-2">
                  <p className="type-label text-ink">Configuration areas to inspect</p>
                  <ul className="space-y-1.5 text-ink-secondary list-disc list-inside">
                    {cause.config_areas_to_verify.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {cause.corrective_actions.length > 0 && (
                <div className="space-y-2">
                  <p className="type-label text-ink">Candidate corrective actions</p>
                  <ul className="space-y-1.5 text-ink-secondary list-disc list-inside">
                    {cause.corrective_actions.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {cause.investigation_commands.length > 0 && (
                <div className="lg:col-span-2 space-y-2.5">
                  <p className="type-label text-ink flex items-center gap-1.5">
                    <Terminal className="w-4 h-4 text-ink-tertiary" />
                    <span>Read-only diagnostic commands (manual execution only)</span>
                  </p>
                  <div className="space-y-2">
                    {cause.investigation_commands.map((cmd, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-3 bg-surface-muted rounded-xl px-4 py-2.5"
                      >
                        <code className="type-mono text-ink overflow-x-auto">{cmd}</code>
                        <CopyButton text={cmd} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function AnalysisResultsPage({
  incident,
  onIncidentUpdated,
  onBackToAnalyze,
}: AnalysisResultsPageProps) {
  const [retryingAi, setRetryingAi] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [timelineCollapsed, setTimelineCollapsed] = useState(false);
  const [expandedTimelineIdx, setExpandedTimelineIdx] = useState<Set<number>>(new Set());
  const [compressedCollapsed, setCompressedCollapsed] = useState(true);
  const [compressedTab, setCompressedTab] = useState<'groups' | 'raw'>('groups');
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);

  const m = incident.preprocessing.metrics;
  const analysis = incident.analysis;

  const handleRetryAi = async () => {
    setRetryingAi(true);
    setRetryError(null);
    try {
      const res = await fetch(`/api/incidents/${incident.id}/retry-ai`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Retry failed');
      onIncidentUpdated(data);
    } catch (err) {
      setRetryError(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setRetryingAi(false);
    }
  };

  const toggleChecklist = async (stepId: string) => {
    const updatedState = {
      ...incident.checklistState,
      [stepId]: !incident.checklistState[stepId],
    };
    onIncidentUpdated({ ...incident, checklistState: updatedState });
    try {
      await fetch(`/api/incidents/${incident.id}/checklist`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checklistState: updatedState }),
      });
    } catch {
      onIncidentUpdated(incident);
    }
  };

  const toggleTimelineRow = (idx: number) => {
    const next = new Set(expandedTimelineIdx);
    if (next.has(idx)) next.delete(idx);
    else next.add(idx);
    setExpandedTimelineIdx(next);
  };

  const tokenChartData = [
    { name: 'Original Logs', tokens: m.originalTokens },
    { name: 'Compressed Payload', tokens: m.compressedTokens },
  ];

  const groupChartData = incident.preprocessing.groups.slice(0, 8).map((g) => ({
    groupId: g.groupId,
    occurrences: g.occurrences,
  }));

  return (
    <div className="space-y-12">
      {/* Editorial Report Header + Exports */}
      <header className="border-b border-border-light pb-8 space-y-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <SeverityBadge
            severity={
              analysis?.overall_severity || (incident.status === 'AI_FAILED' ? 'WARN' : 'INFO')
            }
          />
          <StaticPill>{incident.serviceName}</StaticPill>
          <StaticPill>{incident.environment}</StaticPill>
          <span className="type-mono text-ink-tertiary">{incident.timeWindow}</span>
          <span className="type-mono text-ink-tertiary">· {incident.id}</span>
        </div>

        <h1 className="type-section-display text-ink max-w-4xl">
          {analysis
            ? analysis.primary_root_cause.title
            : 'Log preprocessing complete'}
        </h1>

        <p className="type-body-large text-ink-secondary max-w-3xl">
          {analysis
            ? analysis.incident_summary
            : incident.errorMessage ||
              'Logs were parsed and compressed, but AI analysis did not complete.'}
        </p>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-2">
          {analysis ? (
            <p className="type-mono text-ink-tertiary">
              Observed window: {analysis.incident_start} → {analysis.incident_end}
            </p>
          ) : (
            <span />
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <SecondaryButton onClick={() => downloadJsonReport(incident)} className="px-4 py-2">
              <FileJson className="w-4 h-4" />
              <span>Export JSON</span>
            </SecondaryButton>
            <SecondaryButton onClick={() => downloadPdfReport(incident)} className="px-4 py-2">
              <Download className="w-4 h-4" />
              <span>Export PDF</span>
            </SecondaryButton>
            <SecondaryButton
              onClick={() => downloadCompressedLogsTxt(incident)}
              className="px-4 py-2"
            >
              <FileText className="w-4 h-4" />
              <span>Compressed TXT</span>
            </SecondaryButton>
          </div>
        </div>

        {/* AI Failure Banner with Retry */}
        {incident.status === 'AI_FAILED' && (
          <div className="border border-[#B91C1C] bg-canvas rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 type-body-small">
              <p className="font-medium text-[#991B1B]">
                Gemini root-cause analysis failed ({incident.errorCode || 'API_ERROR'})
              </p>
              <p className="text-ink-secondary">{incident.errorMessage}</p>
              {retryError && <p className="text-[#9A3412]">Retry error: {retryError}</p>}
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <PrimaryButton onClick={handleRetryAi} loading={retryingAi}>
                {!retryingAi && <RefreshCw className="w-4 h-4" />}
                <span>Retry Gemini analysis</span>
              </PrimaryButton>
              <SecondaryButton onClick={onBackToAnalyze}>New upload</SecondaryButton>
            </div>
          </div>
        )}
      </header>

      {/* Compression Metrics & Charts */}
      <section className="space-y-8 border-b border-border-light pb-12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="type-card-headline text-ink">
              Automated preprocessing &amp; token reduction
            </h2>
            <p className="type-body-small text-ink-tertiary mt-1">
              {m.tokenCountNote}
              {incident.preprocessing.timezoneAssumedUtc
                ? ' Timestamps without explicit offset were assumed UTC.'
                : ''}
            </p>
          </div>
          <span className="type-mono text-ink-tertiary shrink-0">
            Preprocessed in {m.processingTimeMs}ms · AI in{' '}
            {(incident.aiAnalysisTimeMs / 1000).toFixed(2)}s
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-6">
          <div className="border-t border-border-light pt-3">
            <span className="type-body-small text-ink-tertiary block">Original lines</span>
            <span className="font-serif text-[2rem] leading-tight text-ink block mt-1">
              {m.originalLineCount.toLocaleString()}
            </span>
          </div>
          <div className="border-t border-border-light pt-3">
            <span className="type-body-small text-ink-tertiary block">In-window entries</span>
            <span className="font-serif text-[2rem] leading-tight text-ink block mt-1">
              {m.processedLineCount.toLocaleString()}
            </span>
            {m.excludedByTimeWindow > 0 && (
              <span className="type-mono text-[#A16207] block">
                {m.excludedByTimeWindow} excluded
              </span>
            )}
          </div>
          <div className="border-t border-border-light pt-3">
            <span className="type-body-small text-ink-tertiary block">Unique patterns</span>
            <span className="font-serif text-[2rem] leading-tight text-ink block mt-1">
              {m.uniqueErrorPatterns}
            </span>
            {m.nearDuplicatesMerged > 0 && (
              <span className="type-mono text-ink-tertiary block">
                {m.nearDuplicatesMerged} Jaccard merged
              </span>
            )}
          </div>
          <div className="border-t border-border-light pt-3">
            <span className="type-body-small text-ink-tertiary block">Duplicates collapsed</span>
            <span className="font-serif text-[2rem] leading-tight text-ink block mt-1">
              {m.duplicateEntriesIdentified.toLocaleString()}
            </span>
          </div>
          <div className="border-t border-border-light pt-3">
            <span className="type-body-small text-ink-tertiary block">
              Tokens ({m.tokenCountMethod === 'gemini_api' ? 'Gemini API' : 'Estimated'})
            </span>
            <span className="type-mono text-ink block mt-2">
              {m.originalTokens.toLocaleString()} → {m.compressedTokens.toLocaleString()}
            </span>
          </div>
          <div className="border-t border-border-light pt-3">
            <span className="type-body-small text-ink-tertiary block">Token reduction</span>
            <span className="font-serif text-[2rem] leading-tight text-action block mt-1">
              {m.tokenReductionPercent}%
            </span>
          </div>
        </div>

        {/* S1-S6 Stage Metrics */}
        {incident.preprocessing.stageMetrics && incident.preprocessing.stageMetrics.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {incident.preprocessing.stageMetrics.map((sm) => (
              <div key={sm.stage} className="bg-surface-cool rounded-lg px-3.5 py-2.5">
                <div className="type-body-small text-ink-tertiary truncate">{sm.label}</div>
                <div className="type-mono text-ink mt-1">
                  {sm.inCount} → {sm.outCount}{' '}
                  <span className="text-ink-tertiary">({sm.durationMs}ms)</span>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 pt-2">
          <div>
            <p className="type-label text-ink-secondary mb-3">Token volume comparison</p>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={tokenChartData} layout="vertical" margin={{ left: 16, right: 24 }}>
                  <CartesianGrid stroke="#F2F2F2" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fill: '#6B6B6B', fontSize: 11 }}
                    axisLine={{ stroke: '#F2F2F2' }}
                    tickLine={false}
                  />
                  <YAxis
                    dataKey="name"
                    type="category"
                    width={130}
                    tick={{ fill: '#242424', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#242424',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#000000',
                      boxShadow: 'none',
                    }}
                  />
                  <Bar dataKey="tokens" fill="#1A8917" radius={[0, 4, 4, 0]} barSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div>
            <p className="type-label text-ink-secondary mb-3">Top error group occurrences</p>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={groupChartData} margin={{ left: 0, right: 12 }}>
                  <CartesianGrid stroke="#F2F2F2" vertical={false} />
                  <XAxis
                    dataKey="groupId"
                    tick={{ fill: '#6B6B6B', fontSize: 11 }}
                    axisLine={{ stroke: '#F2F2F2' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#6B6B6B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#242424',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#000000',
                      boxShadow: 'none',
                    }}
                  />
                  <Bar dataKey="occurrences" fill="#242424" radius={[4, 4, 0, 0]} barSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </section>

      {/* Ranked Root-Cause Hypotheses */}
      {analysis && (
        <section className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <h2 className="type-card-headline text-ink">Ranked root-cause hypotheses</h2>
            <p className="type-body-small text-ink-tertiary">{analysis.confidence_disclaimer}</p>
          </div>

          <RootCauseCard cause={analysis.primary_root_cause} rank={1} isPrimary />

          {analysis.contributing_causes.map((cc, idx) => (
            <RootCauseCard key={idx} cause={cc} rank={idx + 2} isPrimary={false} />
          ))}

          {/* Downstream Symptoms & Missing Info */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-4">
            <div className="border-t border-border-light pt-5 space-y-4">
              <h3 className="type-label text-ink-secondary">
                Downstream symptoms (consequences)
              </h3>
              {analysis.downstream_symptoms.length === 0 ? (
                <p className="type-body-small text-ink-tertiary">
                  No separate downstream symptoms listed.
                </p>
              ) : (
                <div className="space-y-3">
                  {analysis.downstream_symptoms.map((sym, idx) => (
                    <div
                      key={idx}
                      className="bg-surface-cool rounded-xl p-4 space-y-1.5"
                    >
                      <p className="type-body-small font-medium text-ink">{sym.symptom}</p>
                      <p className="type-body-small text-ink-tertiary">
                        Caused by: {sym.caused_by}
                      </p>
                      {sym.evidence.length > 0 && (
                        <p className="type-mono text-ink-tertiary truncate">{sym.evidence[0]}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-border-light pt-5 space-y-4">
              <h3 className="type-label text-ink-secondary flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-[#A16207]" />
                <span>Missing information &amp; uncertainty</span>
              </h3>
              {analysis.missing_information.length === 0 ? (
                <p className="type-body-small text-ink-tertiary">
                  No major telemetry gaps flagged for this investigation.
                </p>
              ) : (
                <ul className="space-y-2.5 type-body-small text-ink-secondary">
                  {analysis.missing_information.map((gap, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 bg-surface-cool rounded-xl p-3.5"
                    >
                      <AlertTriangle className="w-4 h-4 text-[#A16207] shrink-0 mt-0.5" />
                      <span>{gap}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Chronological Incident Timeline (Collapsible) */}
      {analysis && analysis.incident_timeline.length > 0 && (
        <section className="border-t border-b border-border-light">
          <button
            type="button"
            aria-expanded={!timelineCollapsed}
            onClick={() => setTimelineCollapsed(!timelineCollapsed)}
            className="w-full py-6 flex items-center justify-between text-left hover:bg-surface-cool/50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded"
          >
            <div>
              <h2 className="type-card-headline text-ink">
                Chronological incident timeline ({analysis.incident_timeline.length} events)
              </h2>
              <p className="type-body-small text-ink-tertiary mt-1">
                Select any event to inspect supporting raw log evidence
              </p>
            </div>
            {timelineCollapsed ? (
              <ChevronRight className="w-5 h-5 text-ink-tertiary shrink-0" />
            ) : (
              <ChevronDown className="w-5 h-5 text-ink-tertiary shrink-0" />
            )}
          </button>

          {!timelineCollapsed && (
            <div className="divide-y divide-border-light border-t border-border-light">
              {analysis.incident_timeline.map((ev, idx) => {
                const isExpanded = expandedTimelineIdx.has(idx);
                const sevToken = resolveSeverityToken(ev.severity);
                return (
                  <div
                    key={idx}
                    className="py-4 pl-4 border-l-2"
                    style={{ borderLeftColor: sevToken.borderColor }}
                  >
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleTimelineRow(idx)}
                      className="w-full text-left flex flex-col md:flex-row md:items-center justify-between gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded"
                    >
                      <div className="flex flex-wrap items-center gap-3 min-w-0">
                        <span className="type-mono text-ink-secondary shrink-0">
                          {ev.timestamp}
                        </span>
                        <SeverityBadge compact severity={ev.severity} />
                        <span className="type-mono text-ink font-medium shrink-0">
                          {ev.service}
                        </span>
                        {ev.error_group_id && (
                          <span className="type-mono text-ink-tertiary shrink-0">
                            [{ev.error_group_id}]
                          </span>
                        )}
                        <span className="type-body-small text-ink">{ev.description}</span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <StaticPill>{ev.classification.replace(/_/g, ' ')}</StaticPill>
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-ink-tertiary" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-ink-tertiary" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="mt-3 bg-surface-muted rounded-lg p-3.5 type-mono text-ink break-words">
                        {ev.raw_evidence || 'No raw evidence snippet attached for this event.'}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Suggested Next Steps Checklist & Preventive Recommendations */}
      {analysis && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-7 space-y-4">
            <div>
              <h2 className="type-card-headline text-ink">Suggested debugging next steps</h2>
              <p className="type-body-small text-ink-tertiary mt-1">
                Persistent checklist tailored to this incident. Commands are read-only suggestions.
              </p>
            </div>

            <div className="divide-y divide-border-light border-t border-b border-border-light">
              {analysis.suggested_next_steps.map((step) => {
                const checked = Boolean(incident.checklistState[step.id]);
                return (
                  <div key={step.id} className="py-4 space-y-2.5">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => toggleChecklist(step.id)}
                      className="w-full text-left flex items-start gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded"
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-action shrink-0 mt-1" />
                      ) : (
                        <Square className="w-4 h-4 text-ink-tertiary shrink-0 mt-1" />
                      )}
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`type-body-small font-medium ${
                              checked ? 'line-through text-ink-tertiary' : 'text-ink'
                            }`}
                          >
                            {step.step}
                          </span>
                          <span className="type-mono text-ink-tertiary">
                            {step.priority} · {step.component}
                          </span>
                        </div>
                        <p className="type-body-small text-ink-tertiary">{step.rationale}</p>
                      </div>
                    </button>

                    {step.command_hint && (
                      <div className="ml-7 flex items-center justify-between gap-3 bg-surface-muted rounded-xl px-3.5 py-2">
                        <code className="type-mono text-ink overflow-x-auto">
                          {step.command_hint}
                        </code>
                        <CopyButton text={step.command_hint} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div>
              <h2 className="type-card-headline text-ink">Preventive hardening</h2>
              <p className="type-body-small text-ink-tertiary mt-1">
                Long-term safeguards to reduce recurrence risk
              </p>
            </div>
            <div className="space-y-3">
              {analysis.preventive_recommendations.map((rec, idx) => (
                <div key={idx} className="bg-surface-warm rounded-xl p-5 space-y-1.5">
                  <div className="type-body-small font-medium text-ink">{rec.title}</div>
                  <div className="type-mono text-action">{rec.area}</div>
                  <p className="type-body-small text-ink-secondary leading-relaxed pt-1">
                    {rec.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Clustered Error Groups & Compressed Log Payload */}
      <section className="border-t border-b border-border-light">
        <button
          type="button"
          aria-expanded={!compressedCollapsed}
          onClick={() => setCompressedCollapsed(!compressedCollapsed)}
          className="w-full py-6 flex items-center justify-between text-left hover:bg-surface-cool/50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded"
        >
          <div className="flex items-center gap-3">
            <FileCode2 className="w-5 h-5 text-ink-secondary shrink-0" />
            <div>
              <h2 className="type-card-headline text-ink">
                Clustered error groups &amp; compressed payload (
                {incident.preprocessing.groups.length} patterns)
              </h2>
              <p className="type-body-small text-ink-tertiary mt-1">
                Exact deterministic representation transmitted to Gemini
              </p>
            </div>
          </div>
          {compressedCollapsed ? (
            <ChevronRight className="w-5 h-5 text-ink-tertiary shrink-0" />
          ) : (
            <ChevronDown className="w-5 h-5 text-ink-tertiary shrink-0" />
          )}
        </button>

        {!compressedCollapsed && (
          <div className="border-t border-border-light py-6 space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <Pill active={compressedTab === 'groups'} onClick={() => setCompressedTab('groups')}>
                Top {incident.preprocessing.groups.length} error groups
              </Pill>
              <Pill active={compressedTab === 'raw'} onClick={() => setCompressedTab('raw')}>
                Compressed prompt text
              </Pill>
            </div>

            {compressedTab === 'groups' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse type-body-small">
                  <thead>
                    <tr className="border-b border-border-light type-label text-ink-tertiary">
                      <th className="py-3 pr-3 font-medium">Group ID</th>
                      <th className="py-3 px-3 font-medium">Severity</th>
                      <th className="py-3 px-3 font-medium">Service</th>
                      <th className="py-3 px-3 font-medium text-right">Count</th>
                      <th className="py-3 px-3 font-medium">First → last seen</th>
                      <th className="py-3 pl-3 font-medium">Normalized pattern</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-light">
                    {incident.preprocessing.groups.map((g) => {
                      const isOpen = expandedGroupId === g.groupId;
                      return (
                        <tr
                          key={g.groupId}
                          onClick={() => setExpandedGroupId(isOpen ? null : g.groupId)}
                          className="hover:bg-surface-cool/60 cursor-pointer align-top"
                        >
                          <td className="py-3 pr-3 type-mono text-action whitespace-nowrap">
                            {g.groupId}
                          </td>
                          <td className="py-3 px-3">
                            <SeverityBadge compact severity={g.severity} />
                          </td>
                          <td className="py-3 px-3 type-mono text-ink-secondary whitespace-nowrap">
                            {g.service}
                          </td>
                          <td className="py-3 px-3 type-mono text-right text-ink">
                            {g.occurrences}
                          </td>
                          <td className="py-3 px-3 type-mono text-ink-tertiary whitespace-nowrap">
                            {(g.firstSeen || `L${g.firstLineNumber}`).slice(0, 22)} →{' '}
                            {(g.lastSeen || `L${g.firstLineNumber}`).slice(0, 22)}
                          </td>
                          <td className="py-3 pl-3 type-mono text-ink">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedGroupId(isOpen ? null : g.groupId);
                              }}
                              className="text-left hover:underline focus-visible:outline-2 focus-visible:outline-ink rounded"
                            >
                              {g.normalizedPattern}
                            </button>
                            {isOpen && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="mt-3 space-y-2 bg-surface-muted rounded-lg p-3.5 type-mono text-ink-secondary"
                              >
                                <div>
                                  <span className="text-ink-tertiary">Sample raw line: </span>
                                  {g.sampleRawLines[0]}
                                </div>
                                {g.variableStats?.durationStats && (
                                  <div>
                                    <span className="text-ink-tertiary">Durations (ms): </span>
                                    min={g.variableStats.durationStats.minMs} · p50=
                                    {g.variableStats.durationStats.p50Ms} · p95=
                                    {g.variableStats.durationStats.p95Ms} · max=
                                    {g.variableStats.durationStats.maxMs}
                                  </div>
                                )}
                                {g.variableStats &&
                                  Object.keys(g.variableStats.httpStatusHistogram).length > 0 && (
                                    <div>
                                      <span className="text-ink-tertiary">HTTP statuses: </span>
                                      {Object.entries(g.variableStats.httpStatusHistogram)
                                        .map(([k, v]) => `${k} (${v}x)`)
                                        .join(', ')}
                                    </div>
                                  )}
                                {g.variableStats && g.variableStats.distinctHosts.length > 0 && (
                                  <div>
                                    <span className="text-ink-tertiary">Top hosts/upstreams: </span>
                                    {g.variableStats.distinctHosts
                                      .map((h) => `${h.host} (${h.count}x)`)
                                      .join(', ')}
                                  </div>
                                )}
                                {g.innermostFrames && g.innermostFrames.length > 0 ? (
                                  <pre className="whitespace-pre-wrap text-ink overflow-x-auto pt-1">
                                    Innermost 3 frames:{'\n'}
                                    {g.innermostFrames.join('\n')}
                                  </pre>
                                ) : (
                                  g.stackTrace && (
                                    <pre className="whitespace-pre-wrap text-ink overflow-x-auto pt-1">
                                      {g.stackTrace}
                                    </pre>
                                  )
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="relative">
                <div className="absolute top-3 right-3">
                  <CopyButton text={incident.preprocessing.compressedLog} />
                </div>
                <pre className="bg-surface-muted rounded-xl p-5 type-mono text-ink overflow-x-auto max-h-96 leading-relaxed">
                  {incident.preprocessing.compressedLog}
                </pre>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
