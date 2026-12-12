import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import type { EvaluationRunRecord, IncidentRecord } from '../../shared/types.ts';
import { PrimaryButton, SecondaryButton, TertiaryLink } from './ui/Button.tsx';
import { FeatureCard } from './ui/FeatureCard.tsx';
import { DirectoryList } from './ui/DirectoryList.tsx';
import { SeverityBadge } from './ui/SeverityBadge.tsx';

export interface OverviewData {
  totalIncidents: number;
  completedAnalyses: number;
  avgProcessingMs: number;
  avgAiMs: number;
  avgTokenReduction: number;
  benchmarkRunsCount: number;
  benchmarkSuccessRate: number | null;
  headlineSolvedCount: number;
  headlineTotalCount: number;
  recentIncidents: IncidentRecord[];
  recentEvaluations: EvaluationRunRecord[];
  geminiConfigured: boolean;
  modelName?: string;
  startupVerified?: boolean;
}

interface OverviewPageProps {
  data: OverviewData | null;
  loading: boolean;
  onNavigateAnalyze: () => void;
  onNavigateEvaluation: () => void;
  onOpenIncident: (incident: IncidentRecord) => void;
}

function EditorialLogIllustration() {
  return (
    <svg
      viewBox="0 0 360 280"
      fill="none"
      aria-hidden="true"
      className="w-full max-w-[340px] h-auto"
    >
      {/* Outer raw log stack lines */}
      <rect x="24" y="26" width="210" height="44" rx="8" fill="#FFFFFF" stroke="#242424" strokeWidth="1.5" />
      <line x1="42" y1="43" x2="178" y2="43" stroke="#242424" strokeWidth="1.5" />
      <line x1="42" y1="54" x2="132" y2="54" stroke="#6B6B6B" strokeWidth="1.5" />

      <rect x="44" y="84" width="210" height="44" rx="8" fill="#FFFFFF" stroke="#242424" strokeWidth="1.5" />
      <line x1="62" y1="101" x2="210" y2="101" stroke="#242424" strokeWidth="1.5" />
      <line x1="62" y1="112" x2="156" y2="112" stroke="#6B6B6B" strokeWidth="1.5" />

      {/* Compression funnel arrow */}
      <path d="M148 136 V168" stroke="#000000" strokeWidth="1.5" />
      <path d="M141 161 L148 169 L155 161" stroke="#000000" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />

      {/* Condensed signal card with green focal accent */}
      <rect x="64" y="180" width="256" height="74" rx="12" fill="#FFFFFF" stroke="#000000" strokeWidth="1.5" />
      <circle cx="92" cy="217" r="12" fill="#1A8917" />
      <path d="M87 217 L91 221 L98 213" stroke="#FFFFFF" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="118" y1="208" x2="278" y2="208" stroke="#000000" strokeWidth="2" />
      <line x1="118" y1="224" x2="232" y2="224" stroke="#6B6B6B" strokeWidth="1.5" />

      {/* Accent cluster badge */}
      <rect x="248" y="42" width="84" height="30" rx="15" fill="#1A8917" />
      <line x1="266" y1="57" x2="314" y2="57" stroke="#FFFFFF" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

export function OverviewPage({
  data,
  loading,
  onNavigateAnalyze,
  onNavigateEvaluation,
  onOpenIncident,
}: OverviewPageProps) {
  const recent = data?.recentIncidents ?? [];
  const chartData = [...recent]
    .reverse()
    .map((inc, idx) => ({
      name: inc.serviceName.length > 14 ? `${inc.serviceName.slice(0, 12)}..` : inc.serviceName,
      id: `${inc.id} (${idx + 1})`,
      originalTokens: inc.preprocessing.metrics.originalTokens,
      compressedTokens: inc.preprocessing.metrics.compressedTokens,
      reductionPct: inc.preprocessing.metrics.tokenReductionPercent,
    }));

  return (
    <div>
      {/* Warm Cream Hero Band */}
      <section className="bg-surface-warm border-b border-border-light py-20 sm:py-24">
        <div className="max-w-[1160px] mx-auto px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-8 space-y-6">
              <h1 className="type-hero-display text-ink">
                Find the root cause, not the noise.
              </h1>
              <p className="type-body-large text-ink-secondary max-w-2xl">
                Deterministic log deduplication, template clustering, and stack-trace condensation before Gemini ranks your most likely outage causes.
              </p>

              {data && data.headlineTotalCount > 0 && (
                <p className="type-body text-ink-secondary border-l-2 border-action pl-4 py-0.5">
                  Measured run result: cut input tokens by{' '}
                  <span className="type-mono text-action">{data.avgTokenReduction}%</span>{' '}
                  while correctly identifying the root cause in{' '}
                  <span className="type-mono text-ink">
                    {data.headlineSolvedCount} of {data.headlineTotalCount}
                  </span>{' '}
                  test incidents.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <PrimaryButton onClick={onNavigateAnalyze}>
                  <span>Analyze incident</span>
                  <ArrowRight className="w-4 h-4" />
                </PrimaryButton>
                <SecondaryButton onClick={onNavigateEvaluation}>
                  Run benchmark suite
                </SecondaryButton>
              </div>
            </div>

            <div className="hidden lg:flex lg:col-span-4 justify-end">
              <EditorialLogIllustration />
            </div>
          </div>

          {!data?.geminiConfigured && !loading && (
            <div className="mt-10 bg-canvas border border-border rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="type-label text-ink">Gemini API key not detected on server</p>
                <p className="type-body-small text-ink-tertiary mt-1">
                  Deterministic parsing, clustering, and compression run locally; add GEMINI_API_KEY in Settings &gt; Secrets for live root-cause analysis.
                </p>
              </div>
            </div>
          )}

          {/* White-on-Cream Key Metrics */}
          <div className="mt-14">
            {loading && !data ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-36 bg-canvas rounded-xl animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                <FeatureCard className="p-7 sm:p-8">
                  <p className="type-label text-ink-tertiary">Total incidents</p>
                  <p className="font-serif text-[2.75rem] leading-none tracking-[-0.03em] text-ink mt-4">
                    {data?.totalIncidents ?? 0}
                  </p>
                  <p className="type-mono text-ink-tertiary mt-3">
                    {data?.completedAnalyses ?? 0} AI completed
                  </p>
                </FeatureCard>

                <FeatureCard className="p-7 sm:p-8">
                  <p className="type-label text-ink-tertiary">Avg preprocessing</p>
                  <p className="font-serif text-[2.75rem] leading-none tracking-[-0.03em] text-ink mt-4">
                    {data?.avgProcessingMs ? `${data.avgProcessingMs}ms` : '—'}
                  </p>
                  <p className="type-mono text-ink-tertiary mt-3">
                    {data?.avgAiMs ? `AI ${(data.avgAiMs / 1000).toFixed(2)}s avg` : 'Deterministic S1–S6'}
                  </p>
                </FeatureCard>

                <FeatureCard className="p-7 sm:p-8">
                  <p className="type-label text-ink-tertiary">Avg token reduction</p>
                  <p className="font-serif text-[2.75rem] leading-none tracking-[-0.03em] text-action mt-4">
                    {data && data.totalIncidents > 0 ? `${data.avgTokenReduction}%` : '—'}
                  </p>
                  <p className="type-body-small text-ink-tertiary mt-3">
                    Deduplication &amp; clustering
                  </p>
                </FeatureCard>

                <FeatureCard className="p-7 sm:p-8">
                  <p className="type-label text-ink-tertiary">Benchmark accuracy</p>
                  <p className="font-serif text-[2.75rem] leading-none tracking-[-0.03em] text-ink mt-4">
                    {data?.benchmarkSuccessRate !== null && data?.benchmarkSuccessRate !== undefined
                      ? `${data.benchmarkSuccessRate}%`
                      : '—'}
                  </p>
                  <p className="type-mono text-ink-tertiary mt-3">
                    {data?.benchmarkRunsCount ?? 0} runs recorded
                  </p>
                </FeatureCard>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Pure White Editorial Analytics & Directory Band */}
      <section className="bg-canvas py-16 sm:py-20">
        <div className="max-w-[1160px] mx-auto px-6">
          {recent.length === 0 ? (
            <div className="py-12 border-t border-b border-border-light max-w-2xl">
              <h2 className="type-card-headline text-ink">No incident investigations recorded yet</h2>
              <p className="type-body text-ink-tertiary mt-3">
                Paste raw server logs or upload a log file to run deterministic preprocessing and Gemini root-cause analysis, or execute the blind benchmark suite.
              </p>
              <div className="flex flex-wrap items-center gap-4 mt-6">
                <PrimaryButton onClick={onNavigateAnalyze}>Analyze first incident</PrimaryButton>
                <TertiaryLink onClick={onNavigateEvaluation}>Open evaluation suite</TertiaryLink>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
              {/* Token Compression Chart */}
              <div className="lg:col-span-5">
                <div className="pb-3 border-b border-border-light mb-6">
                  <h2 className="type-label text-ink-secondary">
                    Original vs compressed tokens
                  </h2>
                  <p className="type-body-small text-ink-tertiary mt-1">
                    Token volume before and after S1–S6 deduplication
                  </p>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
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
                <div className="flex items-center gap-6 mt-4 type-body-small text-ink-tertiary">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-sm bg-ink-secondary" />
                    Original tokens
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-sm bg-action" />
                    Compressed tokens
                  </span>
                </div>
              </div>

              {/* Recent Investigations Directory */}
              <div className="lg:col-span-7">
                <DirectoryList
                  categoryLabel="Recent investigations"
                  items={recent}
                  initialVisibleCount={5}
                  headerAction={
                    <TertiaryLink onClick={onNavigateAnalyze}>New analysis</TertiaryLink>
                  }
                  renderRow={(inc) => (
                    <button
                      key={inc.id}
                      type="button"
                      onClick={() => onOpenIncident(inc)}
                      className="w-full py-4 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-cool/60 transition-colors duration-150 px-2 -mx-2 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="type-body font-medium text-ink truncate">
                            {inc.serviceName}
                          </span>
                          <SeverityBadge
                            compact
                            severity={
                              inc.analysis?.overall_severity ||
                              (inc.status === 'AI_FAILED' ? 'WARN' : 'INFO')
                            }
                          />
                        </div>
                        <p className="type-body-small text-ink-secondary truncate max-w-lg">
                          {inc.analysis?.primary_root_cause.title ||
                            inc.errorMessage ||
                            'Preprocessing only'}
                        </p>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0">
                        <span className="type-mono text-action">
                          -{inc.preprocessing.metrics.tokenReductionPercent}% tokens
                        </span>
                        <span className="type-mono text-ink-tertiary">
                          {inc.preprocessing.metrics.originalLineCount.toLocaleString()} lines ·{' '}
                          {inc.environment}
                        </span>
                      </div>
                    </button>
                  )}
                />
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
