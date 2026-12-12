import type {
  ErrorGroup,
  ParsedLogEntry,
  PreprocessingResult,
  StageMetric,
  TimeWindowOption,
} from '../../shared/types.ts';
import { validateLogInput } from './s1_validate.ts';
import { parseLogLines } from './s2_parse.ts';
import { filterByTimeWindow } from './s3_timeWindow.ts';
import { normalizeEntries } from './s4_normalize.ts';
import { groupEntries } from './s5_group.ts';

function detectTechnologies(entries: ParsedLogEntry[]): string[] {
  const corpus = entries
    .map((e) => `${e.component} ${e.rawText} ${e.stack ?? ''} ${e.format}`)
    .join('\n')
    .toLowerCase();
  const techs: string[] = [];
  if (corpus.includes('postgres') || corpus.includes('pgbouncer') || corpus.includes('sqlstate')) {
    techs.push('PostgreSQL');
  }
  if (corpus.includes('mysql') || corpus.includes('innodb')) techs.push('MySQL');
  if (corpus.includes('nginx')) techs.push('Nginx');
  if (
    corpus.includes('python') ||
    corpus.includes('traceback') ||
    corpus.includes('psycopg') ||
    corpus.includes('sqlalchemy') ||
    corpus.includes('uvicorn')
  ) {
    techs.push('Python');
  }
  if (corpus.includes('hikari') || corpus.includes('java.sql') || corpus.includes('spring')) {
    techs.push('Java / JVM');
  }
  if (corpus.includes('econnrefused') || corpus.includes('etimedout') || corpus.includes('node')) {
    techs.push('Node.js');
  }
  if (corpus.includes('redis')) techs.push('Redis');
  if (corpus.includes('kubernetes') || corpus.includes('pod') || corpus.includes('ingress')) {
    techs.push('Kubernetes');
  }
  return techs;
}

export function compressRankedGroups(params: {
  groups: ErrorGroup[];
  entries: ParsedLogEntry[];
  entryGroupFingerprints: string[];
  topN: number;
  originalLineCount: number;
  excludedByTimeWindow: number;
  timezoneAssumedUtc: boolean;
  latestTs: number | null;
  cutoffTs: number | null;
  windowOption: TimeWindowOption;
  nearDuplicatesMerged: number;
  rawTextForTokenEstimate: string;
}): {
  topGroups: ErrorGroup[];
  chronologicalAnchors: PreprocessingResult['chronologicalAnchors'];
  unparsedEvidence: string[];
  compressedLog: string;
  metric: StageMetric;
} {
  const started = performance.now();
  const ranked = [...params.groups].sort((a, b) => b.importanceScore - a.importanceScore);
  const topGroups = ranked.slice(0, params.topN);

  const fpToId = new Map<string, string>();
  for (const g of params.groups) {
    fpToId.set(g.fingerprint, g.groupId);
  }

  const seenAnchorIds = new Set<string>();
  const chronologicalAnchors: PreprocessingResult['chronologicalAnchors'] = [];
  for (let i = 0; i < params.entries.length; i++) {
    const entry = params.entries[i];
    const gid = fpToId.get(params.entryGroupFingerprints[i]);
    if (!gid) continue;
    if (!seenAnchorIds.has(gid) && (entry.level !== 'DEBUG' || params.groups.length <= params.topN)) {
      seenAnchorIds.add(gid);
      chronologicalAnchors.push({
        timestamp: entry.tsRaw,
        groupId: gid,
        severity: entry.level,
        service: entry.component,
        message: entry.message.slice(0, 220),
      });
    }
  }

  const unparsedEvidence = Array.from(
    new Set(
      params.entries
        .filter((e) => !e.parsed)
        .map((e) => `L${e.lineStart}: ${e.rawText.trim().slice(0, 240)}`)
    )
  ).slice(0, 15);

  const lines: string[] = [];
  lines.push(`=== COMPRESSED INCIDENT LOG SUMMARY ===`);
  lines.push(
    `Raw Lines: ${params.originalLineCount} | In-Window Entries: ${params.entries.length} | Excluded By Window (${params.windowOption}): ${params.excludedByTimeWindow} | Unique Groups: ${params.groups.length} | Near-Duplicates Merged: ${params.nearDuplicatesMerged}`
  );
  if (params.timezoneAssumedUtc) {
    lines.push(`Timestamp Note: Timestamps without explicit offset were interpreted as UTC.`);
  }
  lines.push('');

  lines.push(`=== TOP ${topGroups.length} RANKED ERROR PATTERNS ===`);
  for (const g of topGroups) {
    lines.push(`Error Group: ${g.groupId}`);
    lines.push(`Pattern: ${g.normalizedPattern}`);
    lines.push(`Sample: ${g.representativeMessage}`);
    lines.push(`Severity: ${g.severity}`);
    lines.push(`Occurrences: ${g.occurrences}`);
    lines.push(`First Seen: ${g.firstSeen ?? `Line ${g.firstLineNumber}`}`);
    lines.push(`Last Seen: ${g.lastSeen ?? `Line ${g.firstLineNumber}`}`);
    lines.push(`Service: ${g.service}`);

    if (g.variableStats.distinctExceptionTypes.length > 0) {
      lines.push(`Exception Types: ${g.variableStats.distinctExceptionTypes.join(', ')}`);
    }
    if (g.variableStats.distinctHosts.length > 0) {
      lines.push(
        `Top Hosts/Upstreams: ${g.variableStats.distinctHosts
          .map((h) => `${h.host} (${h.count}x)`)
          .join(', ')}`
      );
    }
    const statusEntries = Object.entries(g.variableStats.httpStatusHistogram);
    if (statusEntries.length > 0) {
      lines.push(
        `HTTP Status Histogram: ${statusEntries.map(([k, v]) => `${k}:${v}`).join(', ')}`
      );
    }
    if (g.variableStats.durationStats) {
      const ds = g.variableStats.durationStats;
      lines.push(
        `Duration Stats (ms): min=${ds.minMs}, p50=${ds.p50Ms}, p95=${ds.p95Ms}, max=${ds.maxMs} (n=${ds.count})`
      );
    }
    if (g.innermostFrames.length > 0) {
      lines.push(`Innermost Stack Frames:\n${g.innermostFrames.join('\n')}`);
    } else if (g.stackTrace) {
      lines.push(`Stack/Detail:\n${g.stackTrace.split('\n').slice(0, 8).join('\n')}`);
    }
    lines.push('');
  }

  lines.push(`=== CHRONOLOGICAL EVENT SEQUENCE (FIRST OCCURRENCE PER PATTERN) ===`);
  for (const anchor of chronologicalAnchors.slice(0, 35)) {
    lines.push(
      `[${anchor.timestamp ?? 'no-ts'}] ${anchor.severity} (${anchor.service}) [${anchor.groupId}] ${anchor.message}`
    );
  }

  if (unparsedEvidence.length > 0) {
    lines.push('', `=== PRESERVED UNSTRUCTURED EVIDENCE ===`);
    lines.push(...unparsedEvidence);
  }

  const compressedLog = lines.join('\n');

  return {
    topGroups,
    chronologicalAnchors: chronologicalAnchors.slice(0, 50),
    unparsedEvidence,
    compressedLog,
    metric: {
      stage: 'S6_COMPRESS',
      label: 'Rank Top-N & Compress',
      durationMs: Number((performance.now() - started).toFixed(2)),
      inCount: params.groups.length,
      outCount: topGroups.length,
    },
  };
}

export function runPreprocessingPipeline(
  rawInput: Buffer | string,
  options: {
    filename?: string;
    defaultService?: string;
    topN?: number;
    windowOption?: TimeWindowOption;
    customStartMs?: number | null;
    customEndMs?: number | null;
  } = {}
): PreprocessingResult {
  const totalStart = performance.now();
  const topN = Math.min(Math.max(options.topN ?? 10, 1), 50);

  // S1 Validate
  const s1 = validateLogInput(rawInput, { filename: options.filename });

  // S2 Parse
  const s2 = parseLogLines(s1.text, { defaultComponent: options.defaultService });

  // S3 Time-Window Filter
  const s3 = filterByTimeWindow(s2.entries, {
    windowOption: options.windowOption ?? 'all',
    customStartMs: options.customStartMs,
    customEndMs: options.customEndMs,
  });

  // S4 Normalize
  const s4 = normalizeEntries(s3.entries);

  // S5 Group & Jaccard near-duplicate merge
  const s5 = groupEntries(s4.entries);

  // S6 Rank Top-N & Compress
  const s6 = compressRankedGroups({
    groups: s5.groups,
    entries: s4.entries,
    entryGroupFingerprints: s5.entryGroupFingerprints,
    topN,
    originalLineCount: s1.lineCount,
    excludedByTimeWindow: s3.excludedCount,
    timezoneAssumedUtc: s2.timezoneAssumedUtc,
    latestTs: s3.latestTs,
    cutoffTs: s3.cutoffTs,
    windowOption: s3.windowOption,
    nearDuplicatesMerged: s5.nearDuplicatesMerged,
    rawTextForTokenEstimate: s1.text,
  });

  const originalTokens = Math.max(1, Math.ceil(s1.text.length / 3.8));
  const compressedTokens = Math.max(1, Math.ceil(s6.compressedLog.length / 3.8));
  const tokenReductionPercent = Number(
    (((originalTokens - compressedTokens) / originalTokens) * 100).toFixed(2)
  );

  return {
    topN,
    timeWindowOption: s3.windowOption,
    timezoneAssumedUtc: s2.timezoneAssumedUtc,
    latestLogTimestamp: s3.latestTs ? new Date(s3.latestTs).toISOString() : null,
    windowCutoffTimestamp: s3.cutoffTs ? new Date(s3.cutoffTs).toISOString() : null,
    stageMetrics: [
      s1.metrics,
      s2.metrics,
      s3.metrics,
      s4.metrics,
      s5.metrics,
      s6.metric,
    ],
    groups: s6.topGroups,
    allGroupsCount: s5.groups.length,
    chronologicalAnchors: s6.chronologicalAnchors,
    unparsedEvidence: s6.unparsedEvidence,
    compressedLog: s6.compressedLog,
    detectedTechnologies: detectTechnologies(s4.entries),
    metrics: {
      originalLineCount: s1.lineCount,
      processedLineCount: s4.entries.length,
      excludedByTimeWindow: s3.excludedCount,
      unparsedLineCount: s4.entries.filter((e) => !e.parsed).length,
      uniqueErrorPatterns: s5.groups.length,
      topPatternsIncluded: s6.topGroups.length,
      duplicateEntriesIdentified: Math.max(0, s4.entries.length - s5.groups.length),
      nearDuplicatesMerged: s5.nearDuplicatesMerged,
      originalTokens,
      compressedTokens,
      tokenReductionPercent,
      tokenCountMethod: 'estimated',
      tokenCountNote: 'Estimated (~3.8 chars/token heuristic) prior to Gemini countTokens API.',
      processingTimeMs: Number((performance.now() - totalStart).toFixed(2)),
    },
  };
}
