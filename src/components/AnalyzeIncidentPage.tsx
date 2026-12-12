import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Loader2,
  Play,
  Upload,
  X,
} from 'lucide-react';
import type {
  EnvironmentType,
  IncidentRecord,
  PipelineProgressEvent,
  PreprocessingResult,
  TimeWindowOption,
} from '../../shared/types.ts';
import { PrimaryButton } from './ui/Button.tsx';
import { Pill } from './ui/Pill.tsx';
import { Input, Select, Textarea } from './ui/Input.tsx';

interface AnalyzeIncidentPageProps {
  defaultTopN: number;
  maxUploadMb: number;
  onAnalysisComplete: (incident: IncidentRecord) => void;
}

const PIPELINE_STAGES: {
  key: PipelineProgressEvent['stage'];
  label: string;
}[] = [
  { key: 'validating', label: 'S1 Validate input, binary & size limits' },
  { key: 'parsing', label: 'S2 Parse formats & multi-line tracebacks' },
  { key: 'filtering', label: 'S3 Filter entries by time window' },
  { key: 'normalizing', label: 'S4 Normalize templates & variable stats' },
  { key: 'clustering', label: 'S5 Group & Jaccard near-dup merge' },
  { key: 'compressing', label: 'S6 Rank Top-N & build compressed payload' },
  { key: 'counting_tokens', label: 'Measure original vs compressed tokens' },
  { key: 'analyzing_ai', label: 'Analyze compressed logs with Gemini' },
  { key: 'validating_output', label: 'Validate structured root-cause schema' },
  { key: 'saving', label: 'Persist investigation to SQLite' },
];

const ALLOWED_EXTS = ['.log', '.txt', '.json'];

const ENVIRONMENTS: EnvironmentType[] = ['Production', 'Staging', 'Development'];

const TIME_WINDOWS: { value: TimeWindowOption; label: string }[] = [
  { value: 'all', label: 'All entries' },
  { value: '15m', label: 'Last 15m' },
  { value: '1h', label: 'Last 1h' },
  { value: '6h', label: 'Last 6h' },
  { value: '24h', label: 'Last 24h' },
  { value: 'custom', label: 'Custom UTC' },
];

export function AnalyzeIncidentPage({
  defaultTopN,
  maxUploadMb,
  onAnalysisComplete,
}: AnalyzeIncidentPageProps) {
  const MAX_FILE_SIZE = maxUploadMb * 1024 * 1024;
  const [inputMode, setInputMode] = useState<'paste' | 'upload'>('paste');
  const [rawLogs, setRawLogs] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [serviceName, setServiceName] = useState('payment-service');
  const [environment, setEnvironment] = useState<EnvironmentType>('Production');
  const [timeWindowOption, setTimeWindowOption] = useState<TimeWindowOption>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [topN, setTopN] = useState<number>(defaultTopN);
  const [description, setDescription] = useState('');

  const [isRunning, setIsRunning] = useState(false);
  const [currentStage, setCurrentStage] = useState<PipelineProgressEvent['stage'] | null>(null);
  const [completedStages, setCompletedStages] = useState<Set<string>>(new Set());
  const [stageMessage, setStageMessage] = useState<string>('');
  const [livePreprocessing, setLivePreprocessing] = useState<PreprocessingResult | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const validateAndAttachFile = (file: File) => {
    setFileError(null);
    const lowerName = file.name.toLowerCase();
    const hasValidExt = ALLOWED_EXTS.some((ext) => lowerName.endsWith(ext));
    if (!hasValidExt) {
      setFileError(`Unsupported file "${file.name}". Please upload a .log, .txt, or .json file.`);
      return;
    }
    if (file.size === 0) {
      setFileError(`File "${file.name}" is empty.`);
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setFileError(
        `File "${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB, exceeding the ${maxUploadMb} MB limit.`
      );
      return;
    }
    setSelectedFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) validateAndAttachFile(file);
  };

  const handleLoadSample = async (scenarioId: string) => {
    if (!scenarioId) return;
    setLoadingSample(true);
    setFileError(null);
    setPipelineError(null);
    try {
      const res = await fetch(`/api/evaluation/scenarios/${scenarioId}/sample`);
      if (!res.ok) throw new Error('Failed to load scenario logs.');
      const data = await res.json();
      setInputMode('paste');
      setRawLogs(data.rawLogs);
      setServiceName(data.info.serviceName);
      setEnvironment(data.info.environment);
      setTimeWindowOption('all');
      setDescription(data.info.description);
    } catch (err) {
      setPipelineError(err instanceof Error ? err.message : 'Unable to load sample logs.');
    } finally {
      setLoadingSample(false);
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setPipelineError(null);
    setFileError(null);

    if (inputMode === 'paste' && !rawLogs.trim()) {
      setPipelineError('Please paste raw log lines before starting an investigation.');
      return;
    }
    if (inputMode === 'upload' && !selectedFile) {
      setPipelineError('Please select or drop a .log, .txt, or .json file to analyze.');
      return;
    }

    const customStartMs = customStart ? Date.parse(customStart) : null;
    const customEndMs = customEnd ? Date.parse(customEnd) : null;
    const windowLabels: Record<TimeWindowOption, string> = {
      '15m': 'Last 15m (rel. to latest log)',
      '1h': 'Last 1h (rel. to latest log)',
      '6h': 'Last 6h (rel. to latest log)',
      '24h': 'Last 24h (rel. to latest log)',
      all: 'All log entries',
      custom: `${customStart || 'start'} → ${customEnd || 'end'}`,
    };

    setIsRunning(true);
    setCurrentStage('validating');
    setCompletedStages(new Set());
    setStageMessage('Submitting log payload to S1-S6 preprocessing pipeline...');
    setLivePreprocessing(null);

    try {
      let response: Response;
      if (inputMode === 'upload' && selectedFile) {
        const formData = new FormData();
        formData.append('logFile', selectedFile);
        formData.append('serviceName', serviceName.trim() || 'application');
        formData.append('environment', environment);
        formData.append('timeWindow', windowLabels[timeWindowOption]);
        formData.append('timeWindowOption', timeWindowOption);
        if (customStartMs && !Number.isNaN(customStartMs)) formData.append('customStartMs', String(customStartMs));
        if (customEndMs && !Number.isNaN(customEndMs)) formData.append('customEndMs', String(customEndMs));
        formData.append('description', description.trim());
        formData.append('topN', String(topN));

        response = await fetch('/api/incidents/analyze-stream', {
          method: 'POST',
          body: formData,
        });
      } else {
        response = await fetch('/api/incidents/analyze-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rawLogs,
            serviceName: serviceName.trim() || 'application',
            environment,
            timeWindow: windowLabels[timeWindowOption],
            timeWindowOption,
            customStartMs: customStartMs && !Number.isNaN(customStartMs) ? customStartMs : null,
            customEndMs: customEndMs && !Number.isNaN(customEndMs) ? customEndMs : null,
            description: description.trim(),
            topN,
          }),
        });
      }

      if (!response.ok || !response.body) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalIncident: IncidentRecord | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const chunk of parts) {
          const line = chunk.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          const ev = JSON.parse(line.slice(6)) as PipelineProgressEvent;

          if (ev.stage === 'error') {
            setPipelineError(ev.error || ev.message);
            setIsRunning(false);
            return;
          }

          if (ev.preprocessing) {
            setLivePreprocessing(ev.preprocessing);
          }

          setStageMessage(ev.message);

          if (ev.stage === 'completed' && ev.incident) {
            finalIncident = ev.incident;
            setCompletedStages(new Set(PIPELINE_STAGES.map((s) => s.key)));
            setCurrentStage('completed');
          } else {
            const idx = PIPELINE_STAGES.findIndex((s) => s.key === ev.stage);
            if (idx >= 0) {
              setCompletedStages(new Set(PIPELINE_STAGES.slice(0, idx).map((s) => s.key)));
              setCurrentStage(ev.stage);
            }
          }
        }
      }

      if (finalIncident) {
        onAnalysisComplete(finalIncident);
      }
    } catch (err) {
      setPipelineError(err instanceof Error ? err.message : 'Investigation failed.');
    } finally {
      setIsRunning(false);
    }
  };

  const lineCount = rawLogs ? rawLogs.split('\n').filter((l) => l.trim().length > 0).length : 0;
  const activeStageIndex = currentStage
    ? PIPELINE_STAGES.findIndex((s) => s.key === currentStage)
    : -1;

  return (
    <div className="space-y-10">
      {/* Editorial Section Header */}
      <header className="border-b border-border-light pb-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="max-w-2xl">
          <h1 className="type-section-display text-ink">Analyze incident</h1>
          <p className="type-body-large text-ink-tertiary mt-3">
            Logs pass through six deterministic stages—validation, multi-line parsing, time-window filtering, normalization, Jaccard clustering, and Top-N compression—before Gemini investigates.
          </p>
        </div>

        <div className="w-full md:w-64 shrink-0">
          <Select
            aria-label="Load realistic sample scenario logs"
            disabled={isRunning || loadingSample}
            onChange={(e) => {
              handleLoadSample(e.target.value);
              e.target.value = '';
            }}
            defaultValue=""
          >
            <option value="" disabled>
              {loadingSample ? 'Loading sample...' : 'Load sample incident...'}
            </option>
            <option value="db-pool-exhaustion">Sample: DB Pool Exhaustion</option>
            <option value="network-timeout">Sample: Network Timeout</option>
            <option value="slow-db-queries">Sample: Slow DB Queries</option>
          </Select>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        {/* Left 8 cols: Submission Form */}
        <form onSubmit={handleAnalyze} className="lg:col-span-8 space-y-8">
          <div className="flex flex-wrap items-center gap-2">
            <Pill active={inputMode === 'paste'} onClick={() => setInputMode('paste')}>
              Paste raw logs
            </Pill>
            <Pill active={inputMode === 'upload'} onClick={() => setInputMode('upload')}>
              Upload log file
            </Pill>
          </div>

          {inputMode === 'paste' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="raw-logs" className="type-label text-ink">
                  Application or server logs
                </label>
                <span className="type-mono text-ink-tertiary">
                  {lineCount.toLocaleString()} non-empty lines
                </span>
              </div>
              <Textarea
                id="raw-logs"
                value={rawLogs}
                onChange={(e) => setRawLogs(e.target.value)}
                disabled={isRunning}
                rows={13}
                placeholder="Paste Nginx, PostgreSQL, Python tracebacks, JSON logs, or unstructured server logs..."
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !isRunning) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => !isRunning && fileInputRef.current?.click()}
                className={`border border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                  dragActive
                    ? 'border-action bg-surface-cool'
                    : 'border-border bg-surface-muted/60 hover:bg-surface-muted'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".log,.txt,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) validateAndAttachFile(f);
                  }}
                />
                <Upload className="w-7 h-7 text-ink-secondary mx-auto mb-3" />
                <p className="type-body font-medium text-ink">
                  Drop a log file here, or browse from disk
                </p>
                <p className="type-body-small text-ink-tertiary mt-1">
                  Accepted: .log, .txt, .json (max {maxUploadMb} MB UTF-8)
                </p>
              </div>

              {selectedFile && (
                <div className="flex items-center justify-between border border-border-light bg-surface-cool rounded-full px-4 py-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-ink-secondary shrink-0" />
                    <span className="type-body-small font-medium text-ink truncate">
                      {selectedFile.name}
                    </span>
                    <span className="type-mono text-ink-tertiary shrink-0">
                      {(selectedFile.size / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedFile(null)}
                    className="p-1 text-ink-tertiary hover:text-ink focus-visible:outline-2 focus-visible:outline-ink rounded-full"
                    aria-label="Remove selected file"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {fileError && (
                <div className="flex items-start gap-2.5 type-body-small text-[#991B1B] border border-[#B91C1C] bg-canvas rounded-xl px-4 py-3">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{fileError}</span>
                </div>
              )}
            </div>
          )}

          {/* Context & Metadata */}
          <div className="space-y-6 border-t border-border-light pt-8">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <label htmlFor="service-name" className="block type-label text-ink mb-2">
                  Service name
                </label>
                <Input
                  id="service-name"
                  type="text"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  disabled={isRunning}
                />
              </div>

              <div>
                <label htmlFor="top-n" className="block type-label text-ink mb-2">
                  Top N error clusters
                </label>
                <Input
                  id="top-n"
                  type="number"
                  min={1}
                  max={50}
                  value={topN}
                  onChange={(e) => setTopN(Number(e.target.value) || 10)}
                  disabled={isRunning}
                  className="font-mono"
                />
              </div>
            </div>

            <div>
              <span className="block type-label text-ink mb-2">Environment</span>
              <div className="flex flex-wrap gap-2">
                {ENVIRONMENTS.map((env) => (
                  <Pill
                    key={env}
                    active={environment === env}
                    disabled={isRunning}
                    onClick={() => setEnvironment(env)}
                  >
                    {env}
                  </Pill>
                ))}
              </div>
            </div>

            <div>
              <span className="block type-label text-ink mb-2">
                Time window (relative to latest log timestamp)
              </span>
              <div className="flex flex-wrap gap-2">
                {TIME_WINDOWS.map((tw) => (
                  <Pill
                    key={tw.value}
                    active={timeWindowOption === tw.value}
                    disabled={isRunning}
                    onClick={() => setTimeWindowOption(tw.value)}
                  >
                    {tw.label}
                  </Pill>
                ))}
              </div>
            </div>

            {timeWindowOption === 'custom' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <label htmlFor="custom-start" className="block type-label text-ink mb-2">
                    Custom start (ISO UTC)
                  </label>
                  <Input
                    id="custom-start"
                    type="text"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    disabled={isRunning}
                    placeholder="2026-12-11T10:10:00Z"
                    className="font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="custom-end" className="block type-label text-ink mb-2">
                    Custom end (ISO UTC)
                  </label>
                  <Input
                    id="custom-end"
                    type="text"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    disabled={isRunning}
                    placeholder="2026-12-11T10:20:00Z"
                    className="font-mono"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="incident-desc" className="block type-label text-ink mb-2">
                Incident context (optional)
              </label>
              <Input
                id="incident-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isRunning}
                placeholder="e.g. Elevated 502 error rate reported after traffic spike"
              />
            </div>
          </div>

          {pipelineError && (
            <div className="flex items-start gap-2.5 type-body-small text-[#991B1B] border border-[#B91C1C] bg-canvas rounded-xl p-4">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{pipelineError}</span>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end">
            <PrimaryButton type="submit" loading={isRunning} className="px-7 py-3">
              {!isRunning && <Play className="w-4 h-4" />}
              <span>{isRunning ? 'Investigating incident...' : 'Analyze incident'}</span>
            </PrimaryButton>
          </div>
        </form>

        {/* Right 4 cols: Live SSE Pipeline Progress */}
        <aside className="lg:col-span-4 bg-surface-warm rounded-xl p-7 space-y-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="type-label text-ink">Automated pipeline</h2>
              {isRunning && activeStageIndex >= 0 && (
                <span className="type-mono text-action">
                  Stage {activeStageIndex + 1} of {PIPELINE_STAGES.length}
                </span>
              )}
            </div>
            <p className="type-body-small text-ink-tertiary mt-1.5">
              {stageMessage ||
                'Stages stream sequentially from the server while logs are compressed and analyzed.'}
            </p>
          </div>

          <ol className="space-y-3 border-t border-border-light pt-5">
            {PIPELINE_STAGES.map((stage, index) => {
              const isDone = completedStages.has(stage.key);
              const isActive = currentStage === stage.key && isRunning;
              return (
                <li key={stage.key} className="flex items-start gap-3 type-body-small">
                  <div className="w-5 h-5 flex items-center justify-center shrink-0 mt-0.5">
                    {isDone ? (
                      <CheckCircle2 className="w-4 h-4 text-action" />
                    ) : isActive ? (
                      <Loader2 className="w-4 h-4 text-ink animate-spin" />
                    ) : (
                      <span className="type-mono text-ink-tertiary">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                    )}
                  </div>
                  <span
                    className={
                      isDone
                        ? 'text-ink'
                        : isActive
                          ? 'text-ink font-medium'
                          : 'text-ink-tertiary'
                    }
                  >
                    {stage.label}
                  </span>
                </li>
              );
            })}
          </ol>

          {livePreprocessing && (
            <div className="bg-canvas rounded-xl p-5 space-y-3">
              <p className="type-label text-ink">Pre-LLM compression</p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <span className="type-body-small text-ink-tertiary block">Raw lines</span>
                  <span className="type-mono text-ink">
                    {livePreprocessing.metrics.originalLineCount.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="type-body-small text-ink-tertiary block">Groups</span>
                  <span className="type-mono text-ink">
                    {livePreprocessing.metrics.uniqueErrorPatterns}
                  </span>
                </div>
                <div>
                  <span className="type-body-small text-ink-tertiary block">Reduction</span>
                  <span className="type-mono text-action">
                    {livePreprocessing.metrics.tokenReductionPercent}%
                  </span>
                </div>
                <div>
                  <span className="type-body-small text-ink-tertiary block">Compressed</span>
                  <span className="type-mono text-ink">
                    {livePreprocessing.metrics.compressedTokens.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
