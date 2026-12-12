import type { ParsedLogEntry, StageMetric, TimeWindowOption } from '../../shared/types.ts';

export interface TimeWindowStageResult {
  entries: ParsedLogEntry[];
  excludedCount: number;
  latestTs: number | null;
  cutoffTs: number | null;
  windowOption: TimeWindowOption;
  metrics: StageMetric;
}

const WINDOW_MS: Record<Exclude<TimeWindowOption, 'all' | 'custom'>, number> = {
  '15m': 15 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
};

/**
 * S3 Time-Window Filter: filters entries relative to the LATEST timestamp
 * present in the logs (not wall clock), reporting excluded entry count.
 */
export function filterByTimeWindow(
  entries: ParsedLogEntry[],
  options: {
    windowOption?: TimeWindowOption;
    customStartMs?: number | null;
    customEndMs?: number | null;
  } = {}
): TimeWindowStageResult {
  const started = performance.now();
  const windowOption: TimeWindowOption = options.windowOption ?? 'all';
  const timedEntries = entries.map((e) => e.ts).filter((t): t is number => t !== null);
  const latestTs = timedEntries.length > 0 ? Math.max(...timedEntries) : null;

  if (windowOption === 'all' || latestTs === null) {
    return {
      entries,
      excludedCount: 0,
      latestTs,
      cutoffTs: null,
      windowOption,
      metrics: {
        stage: 'S3_TIME_WINDOW',
        label: 'Time-Window Filter',
        durationMs: Number((performance.now() - started).toFixed(2)),
        inCount: entries.length,
        outCount: entries.length,
      },
    };
  }

  let startMs: number | null = null;
  let endMs: number | null = latestTs;

  if (windowOption === 'custom') {
    startMs = options.customStartMs ?? null;
    endMs = options.customEndMs ?? latestTs;
  } else {
    startMs = latestTs - WINDOW_MS[windowOption];
  }

  const filtered = entries.filter((entry) => {
    // Keep entries with null timestamps so un-timestamped evidence isn't silently dropped
    if (entry.ts === null) return true;
    if (startMs !== null && entry.ts < startMs) return false;
    if (endMs !== null && entry.ts > endMs) return false;
    return true;
  });

  const excludedCount = entries.length - filtered.length;

  return {
    entries: filtered,
    excludedCount,
    latestTs,
    cutoffTs: startMs,
    windowOption,
    metrics: {
      stage: 'S3_TIME_WINDOW',
      label: 'Time-Window Filter',
      durationMs: Number((performance.now() - started).toFixed(2)),
      inCount: entries.length,
      outCount: filtered.length,
    },
  };
}
