import crypto from 'node:crypto';
import type {
  DurationStats,
  ErrorGroup,
  GroupVariableStats,
  LogSeverity,
  ParsedLogEntry,
  StageMetric,
} from '../../shared/types.ts';

export interface GroupStageResult {
  groups: ErrorGroup[];
  entryGroupFingerprints: string[];
  exactDuplicatesMerged: number;
  nearDuplicatesMerged: number;
  metrics: StageMetric;
}

const SEVERITY_WEIGHT: Record<LogSeverity, number> = {
  CRITICAL: 100,
  ERROR: 70,
  WARN: 35,
  INFO: 8,
  DEBUG: 2,
  UNKNOWN: 25,
};

function levelClass(level: LogSeverity): string {
  if (level === 'CRITICAL' || level === 'ERROR') return 'ERR';
  if (level === 'WARN') return 'WARN';
  if (level === 'INFO' || level === 'DEBUG') return 'INFO';
  return 'UNK';
}

function maxSeverity(a: LogSeverity, b: LogSeverity): LogSeverity {
  return SEVERITY_WEIGHT[a] >= SEVERITY_WEIGHT[b] ? a : b;
}

function tokenizeTemplate(template: string): Set<string> {
  const tokens = template
    .toLowerCase()
    .split(/[^a-z0-9<>_.-]+/)
    .filter((t) => t.length > 0);
  return new Set(tokens);
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function computeDurationStats(durations: number[]): DurationStats | null {
  if (durations.length === 0) return null;
  const sorted = [...durations].sort((a, b) => a - b);
  const quantile = (q: number) => {
    const idx = Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)));
    return Number(sorted[idx].toFixed(1));
  };
  return {
    count: sorted.length,
    minMs: Number(sorted[0].toFixed(1)),
    p50Ms: quantile(0.5),
    p95Ms: quantile(0.95),
    maxMs: Number(sorted[sorted.length - 1].toFixed(1)),
  };
}

function getGroupPrefix(service: string, normalizedMsg: string): string {
  const combined = `${service} ${normalizedMsg}`.toLowerCase();
  if (
    combined.includes('postgres') ||
    combined.includes('mysql') ||
    combined.includes('sql') ||
    combined.includes('database') ||
    combined.includes('connection pool') ||
    combined.includes('hikari') ||
    combined.includes('query') ||
    combined.includes('deadlock')
  ) {
    return 'DB';
  }
  if (
    combined.includes('timeout') ||
    combined.includes('econnrefused') ||
    combined.includes('etimedout') ||
    combined.includes('dns') ||
    combined.includes('socket') ||
    combined.includes('network') ||
    combined.includes('upstream') ||
    combined.includes('502') ||
    combined.includes('504')
  ) {
    return 'NET';
  }
  if (combined.includes('nginx') || combined.includes('ingress') || combined.includes('gateway')) {
    return 'GW';
  }
  if (combined.includes('redis') || combined.includes('cache')) {
    return 'CACHE';
  }
  return 'APP';
}

interface GroupAccumulator {
  fingerprint: string;
  levelClass: string;
  normalizedPattern: string;
  templateTokens: Set<string>;
  representativeMessage: string;
  severity: LogSeverity;
  service: string;
  exceptionType: string | null;
  occurrences: number;
  nearDuplicatesMerged: number;
  firstSeen: string | null;
  lastSeen: string | null;
  firstSeenMs: number | null;
  lastSeenMs: number | null;
  firstLineNumber: number;
  stackTrace: string | null;
  innermostFrames: string[];
  sampleRawLines: string[];
  formats: Set<string>;
  hostCounts: Map<string, number>;
  statusHistogram: Map<string, number>;
  durationsMs: number[];
  exceptionTypes: Set<string>;
}

/**
 * S5 Group: computes fingerprint hash(levelClass + exceptionType + normalizedTemplate +
 * component + topStackFrame), then merges near-duplicates with Jaccard token similarity >= 0.85
 * within the same component, aggregating per-group variable statistics.
 */
export function groupEntries(entries: ParsedLogEntry[]): GroupStageResult {
  const started = performance.now();

  const exactMap = new Map<string, GroupAccumulator>();
  const entryRawFingerprints: string[] = [];

  for (const entry of entries) {
    const lClass = levelClass(entry.level);
    const comp = entry.component.toLowerCase();
    const exc = entry.exceptionType || '';
    const topFrame = entry.topStackFrame || '';
    const fpSource = `${lClass}|${exc}|${entry.normalizedTemplate}|${comp}|${topFrame}`;
    const fingerprint = crypto.createHash('sha1').update(fpSource).digest('hex').slice(0, 12);

    entryRawFingerprints.push(fingerprint);

    let acc = exactMap.get(fingerprint);
    if (!acc) {
      acc = {
        fingerprint,
        levelClass: lClass,
        normalizedPattern: entry.normalizedTemplate,
        templateTokens: tokenizeTemplate(entry.normalizedTemplate),
        representativeMessage: entry.message,
        severity: entry.level,
        service: entry.component,
        exceptionType: entry.exceptionType,
        occurrences: 0,
        nearDuplicatesMerged: 0,
        firstSeen: entry.tsRaw,
        lastSeen: entry.tsRaw,
        firstSeenMs: entry.ts,
        lastSeenMs: entry.ts,
        firstLineNumber: entry.lineStart,
        stackTrace: entry.stack,
        innermostFrames: [...entry.innermostFrames],
        sampleRawLines: [entry.rawText],
        formats: new Set([entry.format]),
        hostCounts: new Map(),
        statusHistogram: new Map(),
        durationsMs: [],
        exceptionTypes: new Set(entry.exceptionType ? [entry.exceptionType] : []),
      };
      exactMap.set(fingerprint, acc);
    }

    acc.occurrences += 1;
    acc.severity = maxSeverity(acc.severity, entry.level);
    if (!acc.stackTrace && entry.stack) {
      acc.stackTrace = entry.stack;
      acc.innermostFrames = [...entry.innermostFrames];
    }
    acc.formats.add(entry.format);
    if (entry.exceptionType) acc.exceptionTypes.add(entry.exceptionType);
    if (acc.sampleRawLines.length < 3 && !acc.sampleRawLines.includes(entry.rawText)) {
      acc.sampleRawLines.push(entry.rawText);
    }

    // Collect variable stats
    for (const h of entry.extractedIdentifiers.hostsPorts) {
      acc.hostCounts.set(h, (acc.hostCounts.get(h) || 0) + 1);
    }
    for (const sc of entry.extractedIdentifiers.statusCodes) {
      const k = String(sc);
      acc.statusHistogram.set(k, (acc.statusHistogram.get(k) || 0) + 1);
    }
    acc.durationsMs.push(...entry.extractedIdentifiers.durationsMs);

    if (entry.tsRaw) {
      if (!acc.firstSeen) {
        acc.firstSeen = entry.tsRaw;
        acc.firstSeenMs = entry.ts;
      } else if (entry.ts !== null && acc.firstSeenMs !== null && entry.ts < acc.firstSeenMs) {
        acc.firstSeen = entry.tsRaw;
        acc.firstSeenMs = entry.ts;
      }

      if (!acc.lastSeen) {
        acc.lastSeen = entry.tsRaw;
        acc.lastSeenMs = entry.ts;
      } else if (entry.ts !== null && acc.lastSeenMs !== null && entry.ts >= acc.lastSeenMs) {
        acc.lastSeen = entry.tsRaw;
        acc.lastSeenMs = entry.ts;
      } else if (acc.lastSeenMs === null) {
        acc.lastSeen = entry.tsRaw;
      }
    }
  }

  const exactDuplicatesMerged = Math.max(0, entries.length - exactMap.size);

  // Near-duplicate merge: Jaccard >= 0.85 on normalized templates within same component
  const mergedList: GroupAccumulator[] = [];
  const rawToMergedFingerprint = new Map<string, string>();
  let nearDuplicatesMerged = 0;

  for (const candidate of exactMap.values()) {
    let target: GroupAccumulator | null = null;

    for (const existing of mergedList) {
      if (existing.service.toLowerCase() !== candidate.service.toLowerCase()) continue;
      if (existing.levelClass !== candidate.levelClass) continue;
      const sim = jaccardSimilarity(existing.templateTokens, candidate.templateTokens);
      if (sim >= 0.85) {
        target = existing;
        break;
      }
    }

    if (!target) {
      mergedList.push(candidate);
      rawToMergedFingerprint.set(candidate.fingerprint, candidate.fingerprint);
    } else {
      nearDuplicatesMerged += 1;
      target.nearDuplicatesMerged += 1;
      target.occurrences += candidate.occurrences;
      target.severity = maxSeverity(target.severity, candidate.severity);
      if (!target.stackTrace && candidate.stackTrace) {
        target.stackTrace = candidate.stackTrace;
        target.innermostFrames = [...candidate.innermostFrames];
      }
      for (const f of candidate.formats) target.formats.add(f);
      for (const e of candidate.exceptionTypes) target.exceptionTypes.add(e);
      for (const s of candidate.sampleRawLines) {
        if (target.sampleRawLines.length < 3 && !target.sampleRawLines.includes(s)) {
          target.sampleRawLines.push(s);
        }
      }
      for (const [h, c] of candidate.hostCounts.entries()) {
        target.hostCounts.set(h, (target.hostCounts.get(h) || 0) + c);
      }
      for (const [k, c] of candidate.statusHistogram.entries()) {
        target.statusHistogram.set(k, (target.statusHistogram.get(k) || 0) + c);
      }
      target.durationsMs.push(...candidate.durationsMs);

      if (
        candidate.firstSeenMs !== null &&
        (target.firstSeenMs === null || candidate.firstSeenMs < target.firstSeenMs)
      ) {
        target.firstSeenMs = candidate.firstSeenMs;
        target.firstSeen = candidate.firstSeen;
      }
      if (
        candidate.lastSeenMs !== null &&
        (target.lastSeenMs === null || candidate.lastSeenMs > target.lastSeenMs)
      ) {
        target.lastSeenMs = candidate.lastSeenMs;
        target.lastSeen = candidate.lastSeen;
      }
      rawToMergedFingerprint.set(candidate.fingerprint, target.fingerprint);
    }
  }

  const allTimedMs = entries.map((e) => e.ts).filter((t): t is number => t !== null);
  const earliestMs = allTimedMs.length > 0 ? Math.min(...allTimedMs) : 0;
  const latestMs = allTimedMs.length > 0 ? Math.max(...allTimedMs) : 1;
  const spanMs = Math.max(latestMs - earliestMs, 1);

  const prefixCounters: Record<string, number> = {};
  const groups: ErrorGroup[] = mergedList
    .sort((a, b) => a.firstLineNumber - b.firstLineNumber)
    .map((g) => {
      const prefix = getGroupPrefix(g.service, g.normalizedPattern);
      prefixCounters[prefix] = (prefixCounters[prefix] || 0) + 1;
      const groupId = `${prefix}-${String(prefixCounters[prefix]).padStart(3, '0')}`;

      const sevScore = SEVERITY_WEIGHT[g.severity];
      const freqScore = Math.log2(g.occurrences + 1) * 14;
      const stackBonus = g.stackTrace ? 12 : 0;
      let temporalBonus = 0;
      if (
        g.firstSeenMs !== null &&
        (g.severity === 'CRITICAL' || g.severity === 'ERROR' || g.severity === 'WARN')
      ) {
        const offset = (g.firstSeenMs - earliestMs) / spanMs;
        temporalBonus = Math.max(0, 20 * (1 - offset));
      }

      const distinctHosts = Array.from(g.hostCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([host, count]) => ({ host, count }));

      const httpStatusHistogram: Record<string, number> = {};
      for (const [k, v] of g.statusHistogram.entries()) {
        httpStatusHistogram[k] = v;
      }

      const variableStats: GroupVariableStats = {
        distinctHosts,
        httpStatusHistogram,
        durationStats: computeDurationStats(g.durationsMs),
        distinctExceptionTypes: Array.from(g.exceptionTypes),
      };

      return {
        groupId,
        fingerprint: g.fingerprint,
        normalizedPattern: g.normalizedPattern,
        representativeMessage: g.representativeMessage,
        severity: g.severity,
        service: g.service,
        exceptionType: g.exceptionType,
        occurrences: g.occurrences,
        nearDuplicatesMerged: g.nearDuplicatesMerged,
        firstSeen: g.firstSeen,
        lastSeen: g.lastSeen,
        firstSeenMs: g.firstSeenMs,
        lastSeenMs: g.lastSeenMs,
        firstLineNumber: g.firstLineNumber,
        stackTrace: g.stackTrace,
        innermostFrames: g.innermostFrames,
        sampleRawLines: g.sampleRawLines,
        formats: Array.from(g.formats),
        variableStats,
        importanceScore: Number((sevScore + freqScore + stackBonus + temporalBonus).toFixed(2)),
      };
    });

  const entryGroupFingerprints = entryRawFingerprints.map(
    (fp) => rawToMergedFingerprint.get(fp) || fp
  );

  return {
    groups,
    entryGroupFingerprints,
    exactDuplicatesMerged,
    nearDuplicatesMerged,
    metrics: {
      stage: 'S5_GROUP',
      label: 'Fingerprint & Jaccard Merge',
      durationMs: Number((performance.now() - started).toFixed(2)),
      inCount: entries.length,
      outCount: groups.length,
    },
  };
}
