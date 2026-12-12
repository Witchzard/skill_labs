import type {
  ExtractedIdentifiers,
  LogSeverity,
  ParsedLogEntry,
  StageMetric,
} from '../../shared/types.ts';

export interface ParseStageResult {
  entries: ParsedLogEntry[];
  timezoneAssumedUtc: boolean;
  metrics: StageMetric;
}

const SEVERITY_ORDER: Record<LogSeverity, number> = {
  CRITICAL: 5,
  ERROR: 4,
  WARN: 3,
  INFO: 2,
  DEBUG: 1,
  UNKNOWN: 0,
};

export function normalizeSeverity(raw: string | undefined | null): LogSeverity {
  if (!raw) return 'UNKNOWN';
  const upper = raw.trim().toUpperCase();
  if (
    upper === 'CRITICAL' ||
    upper === 'CRIT' ||
    upper === 'FATAL' ||
    upper === 'PANIC' ||
    upper === 'ALERT' ||
    upper === 'EMERG'
  ) {
    return 'CRITICAL';
  }
  if (upper === 'ERROR' || upper === 'ERR' || upper === 'SEVERE') return 'ERROR';
  if (upper === 'WARN' || upper === 'WARNING') return 'WARN';
  if (upper === 'INFO' || upper === 'NOTICE' || upper === 'LOG') return 'INFO';
  if (upper === 'DEBUG' || upper === 'TRACE') return 'DEBUG';
  return 'UNKNOWN';
}

function parseTimestampEpoch(
  rawTs: string | null,
  lastKnownDate: string | null
): { epochMs: number | null; assumedUtc: boolean; resolvedDate: string | null } {
  if (!rawTs) return { epochMs: null, assumedUtc: false, resolvedDate: lastKnownDate };
  const trimmed = rawTs.trim();

  // Check if explicit timezone is present
  const hasExplicitTz = /(?:Z|[+-]\d{2}:?\d{2}|\s+(?:UTC|GMT|PST|PDT|EST|EDT|CET|CEST))$/i.test(
    trimmed
  );

  // Nginx access log date: 11/Dec/2026:10:14:05 +0000
  const nginxDateMatch = trimmed.match(/^(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}:\d{2}:\d{2})(?:\s+([+-]\d{4}))?$/);
  if (nginxDateMatch) {
    const [, day, mon, yr, time, tz] = nginxDateMatch;
    const ms = Date.parse(`${day} ${mon} ${yr} ${time} ${tz || 'UTC'}`);
    if (!Number.isNaN(ms)) {
      const isoDate = new Date(ms).toISOString().slice(0, 10);
      return { epochMs: ms, assumedUtc: !tz, resolvedDate: isoDate };
    }
  }

  // Syslog date without year: Dec 11 10:14:05
  const syslogMatch = trimmed.match(/^([A-Za-z]{3})\s+(\d{1,2})\s+(\d{2}:\d{2}:\d{2})$/);
  if (syslogMatch) {
    const [, mon, day, time] = syslogMatch;
    const year = lastKnownDate ? lastKnownDate.slice(0, 4) : '2026';
    const ms = Date.parse(`${day} ${mon} ${year} ${time} UTC`);
    if (!Number.isNaN(ms)) {
      const isoDate = new Date(ms).toISOString().slice(0, 10);
      return { epochMs: ms, assumedUtc: true, resolvedDate: isoDate };
    }
  }

  // Time-only timestamp: 10:14:03 or 10:14:03.123
  if (/^\d{2}:\d{2}:\d{2}(?:[.,]\d+)?$/.test(trimmed)) {
    const datePrefix = lastKnownDate || '2026-01-01';
    const iso = `${datePrefix}T${trimmed.replace(',', '.')}Z`;
    const ms = Date.parse(iso);
    return {
      epochMs: Number.isNaN(ms) ? null : ms,
      assumedUtc: true,
      resolvedDate: datePrefix,
    };
  }

  // Full date/time: 2026/12/11 10:14:03 or 2026-12-11 10:14:03,412 or ISO-8601
  let candidate = trimmed
    .replace(/^(\d{4})\/(\d{2})\/(\d{2})/, '$1-$2-$3')
    .replace(',', '.')
    .replace(/\s+UTC$/i, 'Z')
    .replace(/\s+/, 'T');

  if (!hasExplicitTz && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(candidate)) {
    candidate += 'Z';
  } else if (hasExplicitTz && /\s+[+-]\d{4}$/.test(trimmed)) {
    // e.g. 2026-12-11 10:14:03 +0000
    candidate = trimmed.replace(/\s+([+-]\d{2})(\d{2})$/, '$1:$2').replace(/\s+/, 'T');
  }

  const ms = Date.parse(candidate);
  if (Number.isNaN(ms)) {
    return { epochMs: null, assumedUtc: false, resolvedDate: lastKnownDate };
  }
  const isoDate = new Date(ms).toISOString().slice(0, 10);
  return { epochMs: ms, assumedUtc: !hasExplicitTz, resolvedDate: isoDate };
}

export function extractIdentifiersFromText(text: string): ExtractedIdentifiers {
  const ipv4 = text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || [];
  const ipv6 = text.match(/\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}\b/gi) || [];
  const ips = Array.from(new Set([...ipv4, ...ipv6]));

  // HTTP status codes from common patterns
  const statusCodes: number[] = [];
  const statusRegex = /\b(?:HTTP\/\d\.\d"\s+|status[=:\s]+|returned\s+|->\s+HTTP\s+)([1-5]\d{2})\b/gi;
  let sm: RegExpExecArray | null;
  while ((sm = statusRegex.exec(text)) !== null) {
    statusCodes.push(Number(sm[1]));
  }

  // Durations in ms or s
  const durationsMs: number[] = [];
  const durRegex = /\b(?:duration|took|after|time|latency|timeout)[:=\s]+(\d+(?:\.\d+)?)\s*(ms|msec|s|sec|seconds)\b/gi;
  let dm: RegExpExecArray | null;
  while ((dm = durRegex.exec(text)) !== null) {
    const val = Number(dm[1]);
    const unit = dm[2].toLowerCase();
    durationsMs.push(unit.startsWith('s') ? val * 1000 : val);
  }
  // Standalone e.g. "5234.1 ms" or "after 30s"
  if (durationsMs.length === 0) {
    const looseDur = /\b(\d+(?:\.\d+)?)\s*(ms|msec)\b/gi;
    let ldm: RegExpExecArray | null;
    while ((ldm = looseDur.exec(text)) !== null) {
      durationsMs.push(Number(ldm[1]));
    }
  }

  // Host:port or upstream URLs
  const hostsPorts: string[] = [];
  const hpRegex = /\b([a-zA-Z0-9.-]+(?:\.[a-zA-Z]{2,}|internal|local|svc)|(?:\d{1,3}\.){3}\d{1,3}):(\d{2,5})\b/g;
  let hm: RegExpExecArray | null;
  while ((hm = hpRegex.exec(text)) !== null) {
    hostsPorts.push(`${hm[1]}:${hm[2]}`);
  }
  const upstreamMatch = text.match(/upstream:\s*"([^"]+)"/i);
  if (upstreamMatch) {
    hostsPorts.push(upstreamMatch[1]);
  }

  // Trace / Request / UUID identifiers
  const traceIds: string[] = [];
  const uuids = text.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi) || [];
  const reqs = text.match(/\b(?:req|trace|span|corr|tx|sess)[_-][A-Za-z0-9]{4,}\b/gi) || [];
  traceIds.push(...uuids, ...reqs);

  return {
    ips,
    statusCodes: Array.from(new Set(statusCodes)),
    durationsMs,
    hostsPorts: Array.from(new Set(hostsPorts)),
    traceIds: Array.from(new Set(traceIds)).slice(0, 12),
  };
}

function extractExceptionType(text: string): string | null {
  const pyOrJava = text.match(
    /\b([A-Za-z0-9_.]*(?:Error|Exception|Timeout|Failure|Fault|Panic|Deadlock))\b/
  );
  if (pyOrJava) {
    const parts = pyOrJava[1].split('.');
    return parts[parts.length - 1];
  }
  if (/too many connections/i.test(text) || /remaining connection slots/i.test(text)) {
    return 'TooManyConnections';
  }
  if (/deadlock detected/i.test(text)) {
    return 'DeadlockDetected';
  }
  if (/upstream timed out/i.test(text)) {
    return 'UpstreamTimeout';
  }
  if (/connect\(\) failed/i.test(text)) {
    return 'UpstreamConnectFailure';
  }
  if (/no live upstreams/i.test(text)) {
    return 'NoLiveUpstreams';
  }
  return null;
}

function extractInnermostFrames(stackText: string | null): {
  innermostFrames: string[];
  topStackFrame: string | null;
} {
  if (!stackText) return { innermostFrames: [], topStackFrame: null };
  const lines = stackText.split('\n').map((l) => l.trim()).filter(Boolean);

  // Python frames: File "/path/file.py", line 42, in func_name
  const pyFrames: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('File "')) {
      const normalizedFile = lines[i].replace(/line \d+/, 'line <N>');
      const nextCode = lines[i + 1] && !lines[i + 1].startsWith('File "') ? ` -> ${lines[i + 1]}` : '';
      pyFrames.push(`${normalizedFile}${nextCode}`);
    }
  }
  if (pyFrames.length > 0) {
    const innermost = pyFrames.slice(-3);
    return {
      innermostFrames: innermost,
      topStackFrame: innermost[innermost.length - 1] || null,
    };
  }

  // JS / Java frames: at Foo.bar (file.ts:12:4)
  const atFrames = lines
    .filter((l) => l.startsWith('at '))
    .map((l) => l.replace(/:\d+(?::\d+)?/g, ':<N>'));
  if (atFrames.length > 0) {
    const innermost = atFrames.slice(0, 3);
    return {
      innermostFrames: innermost,
      topStackFrame: innermost[0] || null,
    };
  }

  return { innermostFrames: [], topStackFrame: null };
}

function inferComponent(text: string, fallback: string): string {
  const lower = text.toLowerCase();
  if (lower.includes('nginx') || lower.includes('upstream timed out') || lower.includes('no live upstreams')) {
    return 'nginx';
  }
  if (
    lower.includes('postgres') ||
    lower.includes('pgbouncer') ||
    lower.includes('too many connections') ||
    lower.includes('deadlock detected') ||
    lower.includes('remaining connection slots') ||
    lower.includes('mysql')
  ) {
    return 'database';
  }
  if (lower.includes('redis')) return 'redis';
  return fallback || 'application';
}

function isContinuationLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    /^\s+at\s+/.test(line) ||
    /^\s+File\s+"/.test(line) ||
    /^Caused by:/i.test(trimmed) ||
    /^DETAIL:/i.test(trimmed) ||
    /^HINT:/i.test(trimmed) ||
    /^STATEMENT:/i.test(trimmed) ||
    /^CONTEXT:/i.test(trimmed) ||
    (/^\s{2,}/.test(line) && !/^\d{4}[-/]\d{2}[-/]\d{2}/.test(trimmed) && !trimmed.startsWith('{'))
  );
}

/**
 * S2 Parse: streams line by line, auto-detects nginx access/error, Python logging &
 * multi-line tracebacks (innermost 3 frames), PostgreSQL/MySQL, JSON-lines, syslog,
 * ISO-8601/YYYY-MM-DD HH:MM:SS, and preserves unrecognized lines + continuations.
 */
export function parseLogLines(
  text: string,
  options: { defaultComponent?: string } = {}
): ParseStageResult {
  const started = performance.now();
  const defaultComponent = options.defaultComponent?.trim() || 'application';

  let rawLines = text.replace(/\r\n/g, '\n').split('\n');
  const trimmedWhole = text.trim();
  if (trimmedWhole.startsWith('[') && trimmedWhole.endsWith(']')) {
    try {
      const arr = JSON.parse(trimmedWhole);
      if (Array.isArray(arr)) {
        rawLines = arr.map((item) => (typeof item === 'string' ? item : JSON.stringify(item)));
      }
    } catch {
      // Fall back to line-by-line
    }
  }

  const entries: ParsedLogEntry[] = [];
  let lastKnownDate: string | null = null;
  let anyAssumedUtc = false;
  let entrySeq = 0;

  // Python multi-line traceback state
  let inPythonTraceback = false;
  let tracebackStartLine = 0;
  let tracebackLines: string[] = [];

  const nextId = () => `entry_${++entrySeq}`;

  const finalizeTraceback = (endLine: number, finalExceptionLine: string | null) => {
    const fullStack = tracebackLines.join('\n');
    const excLine = finalExceptionLine || tracebackLines[tracebackLines.length - 1] || 'PythonException';
    const excType = extractExceptionType(excLine) || 'PythonException';
    const { innermostFrames, topStackFrame } = extractInnermostFrames(fullStack);
    const ids = extractIdentifiersFromText(fullStack);

    // Attach to preceding Python log entry if it was immediately prior and has no stack yet
    if (entries.length > 0 && entries[entries.length - 1].lineEnd === tracebackStartLine - 1) {
      const prev = entries[entries.length - 1];
      prev.lineEnd = endLine;
      prev.rawText = `${prev.rawText}\n${fullStack}`;
      prev.stack = prev.stack ? `${prev.stack}\n${fullStack}` : fullStack;
      prev.innermostFrames = innermostFrames;
      prev.topStackFrame = topStackFrame;
      if (!prev.exceptionType) prev.exceptionType = excType;
      if (SEVERITY_ORDER[prev.level] < SEVERITY_ORDER.ERROR) {
        prev.level = 'ERROR';
      }
      prev.extractedIdentifiers = {
        ips: Array.from(new Set([...prev.extractedIdentifiers.ips, ...ids.ips])),
        statusCodes: Array.from(new Set([...prev.extractedIdentifiers.statusCodes, ...ids.statusCodes])),
        durationsMs: [...prev.extractedIdentifiers.durationsMs, ...ids.durationsMs],
        hostsPorts: Array.from(new Set([...prev.extractedIdentifiers.hostsPorts, ...ids.hostsPorts])),
        traceIds: Array.from(new Set([...prev.extractedIdentifiers.traceIds, ...ids.traceIds])),
      };
    } else {
      entries.push({
        id: nextId(),
        lineStart: tracebackStartLine,
        lineEnd: endLine,
        rawText: fullStack,
        ts: entries.length > 0 ? entries[entries.length - 1].ts : null,
        tsRaw: entries.length > 0 ? entries[entries.length - 1].tsRaw : null,
        level: 'ERROR',
        component: defaultComponent,
        message: excLine.trim(),
        normalizedTemplate: excLine.trim(),
        exceptionType: excType,
        stack: fullStack,
        innermostFrames,
        topStackFrame,
        extractedIdentifiers: ids,
        format: 'python',
        parsed: true,
      });
    }

    inPythonTraceback = false;
    tracebackLines = [];
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const lineNumber = i + 1;
    if (!line || line.trim().length === 0) continue;
    const trimmed = line.trim();

    if (/^Traceback \(most recent call last\):/i.test(trimmed)) {
      if (inPythonTraceback) {
        finalizeTraceback(lineNumber - 1, null);
      }
      inPythonTraceback = true;
      tracebackStartLine = lineNumber;
      tracebackLines = [line];
      continue;
    }

    if (inPythonTraceback) {
      tracebackLines.push(line);
      // End of Python traceback is the non-indented ExceptionType: message line
      if (!/^\s+/.test(line)) {
        finalizeTraceback(lineNumber, line);
      }
      continue;
    }

    // Continuation lines attach to preceding entry
    if (entries.length > 0 && isContinuationLine(line)) {
      const prev = entries[entries.length - 1];
      prev.lineEnd = lineNumber;
      prev.rawText = `${prev.rawText}\n${line}`;
      prev.stack = prev.stack ? `${prev.stack}\n${line}` : line;
      const frames = extractInnermostFrames(prev.stack);
      if (frames.innermostFrames.length > 0) {
        prev.innermostFrames = frames.innermostFrames;
        prev.topStackFrame = frames.topStackFrame;
      }
      const extraIds = extractIdentifiersFromText(line);
      prev.extractedIdentifiers.durationsMs.push(...extraIds.durationsMs);
      prev.extractedIdentifiers.hostsPorts = Array.from(
        new Set([...prev.extractedIdentifiers.hostsPorts, ...extraIds.hostsPorts])
      );
      continue;
    }

    // 1. JSON-lines
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const obj = JSON.parse(trimmed) as Record<string, unknown>;
        const tsRaw =
          (obj.ts ?? obj.time ?? obj.timestamp ?? obj['@timestamp'] ?? obj.date) as string | undefined;
        const tsParsed = parseTimestampEpoch(tsRaw ? String(tsRaw) : null, lastKnownDate);
        if (tsParsed.resolvedDate) lastKnownDate = tsParsed.resolvedDate;
        if (tsParsed.assumedUtc) anyAssumedUtc = true;

        const lvlRaw = (obj.level ?? obj.severity ?? obj.lvl ?? obj.log_level) as string | undefined;
        const statusNum = typeof obj.status === 'number' ? obj.status : undefined;
        let level = normalizeSeverity(lvlRaw);
        if (level === 'UNKNOWN' && statusNum !== undefined) {
          level = statusNum >= 500 ? 'ERROR' : statusNum >= 400 ? 'WARN' : 'INFO';
        }

        const msg = String(obj.msg ?? obj.message ?? obj.error ?? obj.detail ?? trimmed);
        const component = String(
          obj.service ?? obj.component ?? obj.logger ?? inferComponent(msg, defaultComponent)
        );
        const stack =
          typeof obj.stack === 'string'
            ? obj.stack
            : typeof obj.traceback === 'string'
              ? obj.traceback
              : null;
        const ids = extractIdentifiersFromText(trimmed);
        if (typeof obj.trace_id === 'string') {
          ids.traceIds = Array.from(new Set([...ids.traceIds, obj.trace_id]));
        }
        if (statusNum !== undefined) {
          ids.statusCodes = Array.from(new Set([...ids.statusCodes, statusNum]));
        }
        const frames = extractInnermostFrames(stack);

        entries.push({
          id: nextId(),
          lineStart: lineNumber,
          lineEnd: lineNumber,
          rawText: line,
          ts: tsParsed.epochMs,
          tsRaw: tsRaw ? String(tsRaw) : null,
          level,
          component,
          message: msg,
          normalizedTemplate: msg,
          exceptionType:
            (typeof obj.exception === 'string' ? obj.exception : null) ||
            extractExceptionType(msg),
          stack,
          innermostFrames: frames.innermostFrames,
          topStackFrame: frames.topStackFrame,
          extractedIdentifiers: ids,
          format: 'json',
          parsed: true,
        });
        continue;
      } catch {
        // Fall through to regex parsers
      }
    }

    // 2. Nginx error log
    const nginxErr = trimmed.match(
      /^(\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2}:\d{2})\s+\[(\w+)\]\s+\d+#\d+:\s+(?:\*\d+\s+)?(.+)$/
    );
    if (nginxErr) {
      const [, tsRaw, lvlRaw, msg] = nginxErr;
      const tsParsed = parseTimestampEpoch(tsRaw, lastKnownDate);
      if (tsParsed.resolvedDate) lastKnownDate = tsParsed.resolvedDate;
      if (tsParsed.assumedUtc) anyAssumedUtc = true;

      entries.push({
        id: nextId(),
        lineStart: lineNumber,
        lineEnd: lineNumber,
        rawText: line,
        ts: tsParsed.epochMs,
        tsRaw,
        level: normalizeSeverity(lvlRaw),
        component: 'nginx',
        message: msg,
        normalizedTemplate: msg,
        exceptionType: extractExceptionType(msg),
        stack: null,
        innermostFrames: [],
        topStackFrame: null,
        extractedIdentifiers: extractIdentifiersFromText(msg),
        format: 'nginx',
        parsed: true,
      });
      continue;
    }

    // 3. Nginx combined access log
    const nginxAccess = trimmed.match(
      /^(\S+)\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"([A-Z]+)\s+([^\s"]+)\s+[^"]+"\s+(\d{3})\s+(\d+|-)(.*)$/
    );
    if (nginxAccess) {
      const [, clientIp, tsRaw, method, reqPath, statusStr, bytes, rest] = nginxAccess;
      const status = Number(statusStr);
      const tsParsed = parseTimestampEpoch(tsRaw, lastKnownDate);
      if (tsParsed.resolvedDate) lastKnownDate = tsParsed.resolvedDate;
      if (tsParsed.assumedUtc) anyAssumedUtc = true;

      const level: LogSeverity = status >= 500 ? 'ERROR' : status >= 400 ? 'WARN' : 'INFO';
      const msg = `${method} ${reqPath} -> HTTP ${status} (${bytes}B)${rest.trim() ? ' ' + rest.trim() : ''}`;
      const ids = extractIdentifiersFromText(`${clientIp} ${rest}`);
      ids.statusCodes = Array.from(new Set([...ids.statusCodes, status]));
      if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(clientIp)) {
        ids.ips = Array.from(new Set([clientIp, ...ids.ips]));
      }

      entries.push({
        id: nextId(),
        lineStart: lineNumber,
        lineEnd: lineNumber,
        rawText: line,
        ts: tsParsed.epochMs,
        tsRaw,
        level,
        component: 'nginx',
        message: msg,
        normalizedTemplate: msg,
        exceptionType: status >= 500 ? `HTTP_${status}` : null,
        stack: null,
        innermostFrames: [],
        topStackFrame: null,
        extractedIdentifiers: ids,
        format: 'nginx',
        parsed: true,
      });
      continue;
    }

    // 4. PostgreSQL / MySQL logs
    const dbMatch = trimmed.match(
      /^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:\s+[A-Z]{2,5})?)\s+\[\d+\]\s+(?:(\S+)\s+)?(LOG|ERROR|FATAL|PANIC|WARNING|WARN|NOTICE|INFO|DETAIL|HINT|STATEMENT):\s+(.+)$/i
    );
    if (dbMatch) {
      const [, tsRaw, userDb, lvlRaw, msg] = dbMatch;
      const tsParsed = parseTimestampEpoch(tsRaw, lastKnownDate);
      if (tsParsed.resolvedDate) lastKnownDate = tsParsed.resolvedDate;
      if (tsParsed.assumedUtc) anyAssumedUtc = true;

      // PostgreSQL LOG: duration: 5234.1 ms statement: ... should be surfaced as WARN when slow (>= 1000ms)
      const ids = extractIdentifiersFromText(msg);
      let level = normalizeSeverity(lvlRaw);
      if (
        level === 'INFO' &&
        (ids.durationsMs.some((d) => d >= 1000) || /waiting for .*lock/i.test(msg))
      ) {
        level = 'WARN';
      }

      entries.push({
        id: nextId(),
        lineStart: lineNumber,
        lineEnd: lineNumber,
        rawText: line,
        ts: tsParsed.epochMs,
        tsRaw,
        level,
        component: userDb ? `postgres (${userDb})` : 'database',
        message: msg,
        normalizedTemplate: msg,
        exceptionType: extractExceptionType(msg),
        stack: null,
        innermostFrames: [],
        topStackFrame: null,
        extractedIdentifiers: ids,
        format: 'database',
        parsed: true,
      });
      continue;
    }

    // 5. Python logging format: 2026-12-11 10:14:03,412 - module - LEVEL - message
    const pyLog = trimmed.match(
      /^(\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+-\s+([^\s-]+(?:\.[^\s-]+)*)\s+-\s+(DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL|FATAL)\s+-\s+(.+)$/i
    );
    if (pyLog) {
      const [, tsRaw, loggerName, lvlRaw, msg] = pyLog;
      const tsParsed = parseTimestampEpoch(tsRaw, lastKnownDate);
      if (tsParsed.resolvedDate) lastKnownDate = tsParsed.resolvedDate;
      if (tsParsed.assumedUtc) anyAssumedUtc = true;

      entries.push({
        id: nextId(),
        lineStart: lineNumber,
        lineEnd: lineNumber,
        rawText: line,
        ts: tsParsed.epochMs,
        tsRaw,
        level: normalizeSeverity(lvlRaw),
        component: loggerName,
        message: msg,
        normalizedTemplate: msg,
        exceptionType: extractExceptionType(msg),
        stack: null,
        innermostFrames: [],
        topStackFrame: null,
        extractedIdentifiers: extractIdentifiersFromText(msg),
        format: 'python',
        parsed: true,
      });
      continue;
    }

    // 6. Syslog (Dec 11 10:14:05 host process[pid]: message)
    const syslogMatch = trimmed.match(
      /^([A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+(\S+)\s+([^\s:\[]+)(?:\[\d+\])?:\s+(.+)$/
    );
    if (syslogMatch) {
      const [, tsRaw, _host, proc, msg] = syslogMatch;
      const tsParsed = parseTimestampEpoch(tsRaw, lastKnownDate);
      if (tsParsed.resolvedDate) lastKnownDate = tsParsed.resolvedDate;
      if (tsParsed.assumedUtc) anyAssumedUtc = true;

      const lvlMatch = msg.match(/\b(CRITICAL|FATAL|ERROR|WARNING|WARN|INFO|DEBUG)\b/i);
      entries.push({
        id: nextId(),
        lineStart: lineNumber,
        lineEnd: lineNumber,
        rawText: line,
        ts: tsParsed.epochMs,
        tsRaw,
        level: lvlMatch ? normalizeSeverity(lvlMatch[1]) : 'INFO',
        component: proc,
        message: msg,
        normalizedTemplate: msg,
        exceptionType: extractExceptionType(msg),
        stack: null,
        innermostFrames: [],
        topStackFrame: null,
        extractedIdentifiers: extractIdentifiersFromText(msg),
        format: 'syslog',
        parsed: true,
      });
      continue;
    }

    // 7. Generic ISO-8601 / YYYY-MM-DD HH:MM:SS / HH:MM:SS + Level + optional [component] + message
    const genericTs = trimmed.match(
      /^(\d{4}[-/]\d{2}[-/]\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?|\d{2}:\d{2}:\d{2}(?:[.,]\d+)?)\s+(?:\[?(CRITICAL|CRIT|FATAL|ERROR|ERR|WARNING|WARN|INFO|DEBUG|TRACE)\]?\s+)?(?:\[([^\]]+)\]\s+|([a-zA-Z0-9_.-]+):\s+)?(.+)$/i
    );
    if (genericTs) {
      const [, tsRaw, lvlRaw, bracketComp, colonComp, msg] = genericTs;
      const tsParsed = parseTimestampEpoch(tsRaw, lastKnownDate);
      if (tsParsed.resolvedDate) lastKnownDate = tsParsed.resolvedDate;
      if (tsParsed.assumedUtc) anyAssumedUtc = true;

      let level = normalizeSeverity(lvlRaw);
      if (level === 'UNKNOWN') {
        const inlineLvl = msg.match(/\b(CRITICAL|FATAL|ERROR|WARNING|WARN|INFO|DEBUG)\b/i);
        if (inlineLvl) level = normalizeSeverity(inlineLvl[1]);
      }

      const comp = bracketComp || colonComp || inferComponent(msg, defaultComponent);
      entries.push({
        id: nextId(),
        lineStart: lineNumber,
        lineEnd: lineNumber,
        rawText: line,
        ts: tsParsed.epochMs,
        tsRaw,
        level,
        component: comp,
        message: msg,
        normalizedTemplate: msg,
        exceptionType: extractExceptionType(msg),
        stack: null,
        innermostFrames: [],
        topStackFrame: null,
        extractedIdentifiers: extractIdentifiersFromText(msg),
        format: 'syslog',
        parsed: true,
      });
      continue;
    }

    // 8. Fallback: keep unrecognized line as UNKNOWN with raw text
    entries.push({
      id: nextId(),
      lineStart: lineNumber,
      lineEnd: lineNumber,
      rawText: line,
      ts: null,
      tsRaw: null,
      level: 'UNKNOWN',
      component: inferComponent(trimmed, defaultComponent),
      message: trimmed,
      normalizedTemplate: trimmed,
      exceptionType: extractExceptionType(trimmed),
      stack: null,
      innermostFrames: [],
      topStackFrame: null,
      extractedIdentifiers: extractIdentifiersFromText(trimmed),
      format: 'unstructured',
      parsed: false,
    });
  }

  if (inPythonTraceback) {
    finalizeTraceback(rawLines.length, null);
  }

  const nonEmptyInputCount = rawLines.filter((l) => l.trim().length > 0).length;

  return {
    entries,
    timezoneAssumedUtc: anyAssumedUtc,
    metrics: {
      stage: 'S2_PARSE',
      label: 'Parse Multi-Format Logs',
      durationMs: Number((performance.now() - started).toFixed(2)),
      inCount: nonEmptyInputCount,
      outCount: entries.length,
    },
  };
}
