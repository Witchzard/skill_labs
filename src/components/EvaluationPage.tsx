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
  CheckCircle2,
  Eye,
  FlaskConical,
  Play,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  EvaluationRunRecord,
  EvaluationScenarioInfo,
} from '../../shared/types.ts';
import { PrimaryButton, SecondaryButton, TertiaryLink } from './ui/Button.tsx';
import { FeatureCard } from './ui/FeatureCard.tsx';
import { StaticPill } from './ui/Pill.tsx';

interface EvaluationPageProps {
  scenarios: EvaluationScenarioInfo[];
  runs: EvaluationRunRecord[];
  onRefresh: () => Promise<void>;
  onOpenIncidentById: (id: string) => Promise<void>;
}

export function EvaluationPage({
  scenarios,
  runs,
  onRefresh,
  onOpenIncidentById,
}: EvaluationPageProps) {
  const [runningScenarioId, setRunningScenarioId] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{
    info: EvaluationScenarioInfo;
    rawLogs: string;
  } | null>(null);

  const runSingle = async (scenarioId: string) => {
    setRunningScenarioId(scenarioId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/evaluation/run/${scenarioId}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Benchmark run failed');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to execute scenario');
    } finally {
      setRunningScenarioId(null);
    }
  };

  const runAll = async () => {
    setRunningAll(true);
    setErrorMsg(null);
    try {
      for (const s of scenarios) {
        setRunningScenarioId(s.id);
        const res = await fetch(`/api/evaluation/run/${s.id}`, { method: 'POST' });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || `Failed on ${s.shortLabel}`);
        }
        await onRefresh();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Benchmark suite failed');
    } finally {
      setRunningScenarioId(null);
      setRunningAll(false);
    }
  };

  const inspectScenario = async (scenarioId: string) => {
    try {
      const res = await fetch(`/api/evaluation/scenarios/${scenarioId}/sample`);
      const data = await res.json();
      if (res.ok) setPreviewData(data);
    } catch {
      // Ignore preview failure
    }
  };

  const clearHistory = async () => {
    await fetch('/api/evaluation/runs', { method: 'DELETE' });
    await onRefresh();
  };

  const completedRuns = runs.filter((r) => r.status !== 'ERROR');
  const successfulRuns = completedRuns.filter((r) => r.status === 'SUCCESS');
  const accuracyPct =
    completedRuns.length > 0
      ? ((successfulRuns.length / completedRuns.length) * 100).toFixed(1)
      : null;
  const avgReduction =
    runs.length > 0
      ? (runs.reduce((s, r) => s + r.tokenReductionPercent, 0) / runs.length).toFixed(1)
      : null;
  const avgProcMs =
    runs.length > 0
      ? (runs.reduce((s, r) => s + r.processingTimeMs, 0) / runs.length).toFixed(1)
      : null;

  const latestChartData = scenarios.map((s) => {
    const latest = runs.find((r) => r.scenarioId === s.id);
    return {
      name: s.shortLabel,
      originalTokens: latest?.originalTokens ?? 0,
      compressedTokens: latest?.compressedTokens ?? 0,
      reductionPct: latest?.tokenReductionPercent ?? 0,
    };
  });

  const solvedScenariosCount = scenarios.filter(
    (s) => runs.find((r) => r.scenarioId === s.id)?.status === 'SUCCESS'
  ).length;
  const executedScenariosCount = scenarios.filter((s) =>
    runs.some((r) => r.scenarioId === s.id)
  ).length;

  return (
    <div className="space-y-12">
      {/* Header & Run All */}
      <header className="border-b border-border-light pb-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="max-w-2xl space-y-3">
          <h1 className="type-section-display text-ink">Evaluation</h1>
          <p className="type-body-large text-ink-tertiary">
            Each scenario executes the deterministic preprocessing pipeline and Gemini root-cause analyzer blindly—without revealing the planted root cause—then scores concept match independently.
          </p>
          {runs.length > 0 && (
            <p className="type-body text-ink-secondary border-l-2 border-action pl-4 py-0.5">
              Measured result: cut input tokens by{' '}
              <span className="type-mono text-action">{avgReduction}%</span> while correctly identifying the root cause in{' '}
              <span className="type-mono text-ink">
                {solvedScenariosCount} of {executedScenariosCount}
              </span>{' '}
              test incidents.
            </p>
          )}
        </div>

        <PrimaryButton
          onClick={runAll}
          loading={runningAll}
          disabled={runningScenarioId !== null && !runningAll}
        >
          {!runningAll && <FlaskConical className="w-4 h-4" />}
          <span>{runningAll ? 'Running suite...' : 'Run all 3 scenarios'}</span>
        </PrimaryButton>
      </header>

      {errorMsg && (
        <div className="border border-[#B91C1C] bg-canvas rounded-xl p-4 type-body-small text-[#991B1B] flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Scenario Cards on Warm Surface Band */}
      <section className="bg-surface-warm rounded-xl p-6 sm:p-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {scenarios.map((s) => {
            const isRunning = runningScenarioId === s.id;
            const latestRun = runs.find((r) => r.scenarioId === s.id);

            return (
              <FeatureCard key={s.id} className="p-6 sm:p-7 flex flex-col justify-between space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <StaticPill>{s.expectedCategory}</StaticPill>
                    <span className="type-mono text-ink-tertiary">
                      {s.sampleLineCount} lines
                    </span>
                  </div>

                  <h2 className="type-card-headline text-ink">{s.name}</h2>
                  <p className="type-body-small text-ink-tertiary leading-relaxed">
                    {s.description}
                  </p>

                  <div className="bg-surface-cool rounded-lg p-3.5 space-y-1">
                    <span className="type-body-small text-ink-tertiary block">
                      Planted root cause (withheld from AI)
                    </span>
                    <span className="type-body-small font-medium text-ink block">
                      {s.expectedRootCause}
                    </span>
                  </div>
                </div>

                <div className="space-y-4 border-t border-border-light pt-4">
                  {latestRun && (
                    <div className="flex items-center justify-between type-mono">
                      <span className="text-ink-secondary">
                        {latestRun.status} · {latestRun.matchScore}%
                      </span>
                      <span className="text-action">-{latestRun.tokenReductionPercent}% tokens</span>
                    </div>
                  )}

                  <div className="flex items-center gap-2.5">
                    <PrimaryButton
                      onClick={() => runSingle(s.id)}
                      loading={isRunning}
                      disabled={runningScenarioId !== null && !isRunning}
                      className="flex-1 px-4 py-2"
                    >
                      {!isRunning && <Play className="w-3.5 h-3.5" />}
                      <span>{isRunning ? 'Executing...' : 'Run test'}</span>
                    </PrimaryButton>
                    <SecondaryButton
                      onClick={() => inspectScenario(s.id)}
                      className="px-4 py-2"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Logs</span>
                    </SecondaryButton>
                  </div>
                </div>
              </FeatureCard>
            );
          })}
        </div>
      </section>

      {/* Summary Metrics + Token Reduction Chart */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-5 grid grid-cols-2 gap-6">
          <div className="border-t border-border-light pt-4">
            <span className="type-label text-ink-tertiary block">Root-cause accuracy</span>
            <p className="font-serif text-[2.5rem] leading-none tracking-[-0.03em] text-ink mt-3">
              {accuracyPct !== null ? `${accuracyPct}%` : '—'}
            </p>
            <p className="type-mono text-ink-tertiary mt-2">
              {successfulRuns.length}/{completedRuns.length} successful
            </p>
          </div>

          <div className="border-t border-border-light pt-4">
            <span className="type-label text-ink-tertiary block">Avg token reduction</span>
            <p className="font-serif text-[2.5rem] leading-none tracking-[-0.03em] text-action mt-3">
              {avgReduction !== null ? `${avgReduction}%` : '—'}
            </p>
            <p className="type-body-small text-ink-tertiary mt-2">Across benchmark runs</p>
          </div>

          <div className="border-t border-border-light pt-4">
            <span className="type-label text-ink-tertiary block">Avg preprocessing</span>
            <p className="font-serif text-[2.5rem] leading-none tracking-[-0.03em] text-ink mt-3">
              {avgProcMs !== null ? `${avgProcMs}ms` : '—'}
            </p>
            <p className="type-body-small text-ink-tertiary mt-2">Deterministic S1–S6</p>
          </div>

          <div className="border-t border-border-light pt-4">
            <span className="type-label text-ink-tertiary block">Total runs</span>
            <p className="font-serif text-[2.5rem] leading-none tracking-[-0.03em] text-ink mt-3">
              {runs.length}
            </p>
            <p className="type-body-small text-ink-tertiary mt-2">Persisted in SQLite</p>
          </div>
        </div>

        <div className="lg:col-span-7 border-t border-border-light pt-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="type-label text-ink-secondary">
              Token reduction by benchmark scenario (latest run)
            </h3>
            <div className="flex items-center gap-4 type-body-small text-ink-tertiary">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-ink-secondary" />
                Original
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-action" />
                Compressed
              </span>
            </div>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={latestChartData}>
                <CartesianGrid stroke="#F2F2F2" vertical={false} />
                <XAxis
                  dataKey="name"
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
                <Bar dataKey="originalTokens" name="Original Tokens" fill="#242424" radius={[3, 3, 0, 0]} />
                <Bar dataKey="compressedTokens" name="Compressed Tokens" fill="#1A8917" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Benchmark History Table */}
      <section>
        <div className="pb-3 border-b border-border-light flex items-center justify-between">
          <h2 className="type-label text-ink-secondary">Benchmark execution history</h2>
          {runs.length > 0 && (
            <button
              type="button"
              onClick={clearHistory}
              className="inline-flex items-center gap-1.5 type-body-small text-ink-tertiary hover:text-[#991B1B] transition-colors focus-visible:outline-2 focus-visible:outline-ink rounded"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear runs</span>
            </button>
          )}
        </div>

        {runs.length === 0 ? (
          <p className="py-10 type-body-small text-ink-tertiary">
            No benchmark runs executed yet. Run any scenario above to verify pipeline accuracy and token compression.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-light type-label text-ink-tertiary">
                  <th className="py-3 pr-4 font-medium">Scenario</th>
                  <th className="py-3 px-3 font-medium">Outcome</th>
                  <th className="py-3 px-3 font-medium">AI identified root cause</th>
                  <th className="py-3 px-3 font-medium text-right">Match</th>
                  <th className="py-3 px-3 font-medium text-right">Token reduction</th>
                  <th className="py-3 px-3 font-medium text-right">Latency</th>
                  <th className="py-3 pl-4 font-medium text-right">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light type-body-small">
                {runs.map((run) => (
                  <tr key={run.id} className="hover:bg-surface-cool/60">
                    <td className="py-3.5 pr-4">
                      <div className="font-medium text-ink">{run.scenarioName}</div>
                      <div className="type-mono text-ink-tertiary">
                        {new Date(run.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      {run.status === 'SUCCESS' ? (
                        <span className="inline-flex items-center gap-1.5 text-action type-mono">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>SUCCESS</span>
                        </span>
                      ) : run.status === 'PARTIAL' ? (
                        <span className="inline-flex items-center gap-1.5 text-[#A16207] type-mono">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>PARTIAL</span>
                        </span>
                      ) : run.status === 'INCONCLUSIVE' ? (
                        <span className="inline-flex items-center gap-1.5 text-ink-secondary type-mono">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>INCONCLUSIVE</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[#991B1B] type-mono">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>{run.status}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 max-w-xs">
                      <div className="text-ink truncate">{run.identifiedRootCause}</div>
                      {run.errorMessage ? (
                        <div className="type-body-small text-[#991B1B] truncate">{run.errorMessage}</div>
                      ) : (
                        <div className="type-body-small text-ink-tertiary truncate">
                          Matched: {run.matchedConcepts.join(', ') || 'None'}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-right type-mono text-ink whitespace-nowrap">
                      {run.matchScore}% ({run.confidence}%)
                    </td>
                    <td className="py-3.5 px-3 text-right type-mono text-action whitespace-nowrap">
                      {run.tokenReductionPercent}% ({run.originalTokens}→{run.compressedTokens})
                    </td>
                    <td className="py-3.5 px-3 text-right type-mono text-ink-tertiary whitespace-nowrap">
                      {run.processingTimeMs}ms / {(run.aiAnalysisTimeMs / 1000).toFixed(1)}s
                    </td>
                    <td className="py-3.5 pl-4 text-right whitespace-nowrap">
                      {run.incidentId ? (
                        <TertiaryLink onClick={() => onOpenIncidentById(run.incidentId!)}>
                          Open report
                        </TertiaryLink>
                      ) : (
                        <span className="text-ink-tertiary">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Inspect Scenario Raw Logs Modal */}
      {previewData && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Raw logs for ${previewData.info.name}`}
          className="fixed inset-0 z-50 bg-ink/40 flex items-center justify-center p-4"
        >
          <div className="bg-canvas border border-border rounded-xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-border-light flex items-center justify-between">
              <div>
                <h4 className="type-body font-medium text-ink">{previewData.info.name}</h4>
                <p className="type-mono text-ink-tertiary mt-0.5">
                  {previewData.info.serviceName} · {previewData.info.sampleLineCount} raw log lines
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewData(null)}
                aria-label="Close raw log preview"
                className="p-2 text-ink-tertiary hover:text-ink rounded-full hover:bg-surface-cool focus-visible:outline-2 focus-visible:outline-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-6 type-mono text-ink-secondary overflow-auto flex-1 bg-surface-muted leading-relaxed">
              {previewData.rawLogs}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
