import type { ParsedLogEntry, StageMetric } from '../../shared/types.ts';

export interface NormalizeStageResult {
  entries: ParsedLogEntry[];
  metrics: StageMetric;
}

/**
 * S4 Normalize: builds fingerprint templates via ordered regex replacements
 * while preserving diagnostically meaningful tokens and retaining extracted
 * variable stats (hosts, status codes, durations, exception types) on each entry.
 */
export function normalizeMessageTemplate(message: string): string {
  let tmpl = message.trim();

  // 1. Embedded timestamps inside message body
  tmpl = tmpl.replace(
    /\b\d{4}[-/]\d{2}[-/]\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g,
    '<TS>'
  );

  // 2. UUIDs
  tmpl = tmpl.replace(
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    '<UUID>'
  );

  // 3. Emails (before host/IP rules)
  tmpl = tmpl.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '<EMAIL>');

  // 4. Request / trace / correlation / transaction IDs
  tmpl = tmpl.replace(
    /\b(request_id|req_id|trace_id|correlation_id|span_id|session_id|tx_id|job_id)[=:\s]+[A-Za-z0-9._-]+\b/gi,
    '$1=<ID>'
  );
  tmpl = tmpl.replace(/\b(?:req|trace|span|corr|tx|sess)[_-][A-Za-z0-9]{4,}\b/gi, '<REQ_ID>');

  // 5. IPv4 & IPv6 with optional :port
  tmpl = tmpl.replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::(\d{1,5}))?\b/g, (_m, port) =>
    port ? '<IP>:<PORT>' : '<IP>'
  );
  tmpl = tmpl.replace(/\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}\b/gi, '<IP>');

  // 6. Hex IDs / pointers
  tmpl = tmpl.replace(/\b0x[0-9a-f]{3,}\b/gi, '<HEX>');
  tmpl = tmpl.replace(/\b[0-9a-f]{16,}\b/gi, '<HEX>');

  // 7. User/account/customer/order/worker/process IDs
  tmpl = tmpl.replace(
    /\b(user|account|customer|order|tenant|member|worker|pod|client|pid|tid|thread|process|transaction)[_:\s#-]+(\d{1,12}|[a-z0-9]{6,})\b/gi,
    (full, entity, val) => {
      if (!/\d/.test(val) && val.length < 8) return full;
      return `${entity.toLowerCase()} <ID>`;
    }
  );
  tmpl = tmpl.replace(/\b([a-z_]*id)[=:](\d+|"[a-zA-Z0-9_-]+"|'[a-zA-Z0-9_-]+')/gi, '$1=<ID>');

  // 8. Quoted numeric IDs
  tmpl = tmpl.replace(/'\d{2,}'/g, "'<N>'").replace(/"\d{2,}"/g, '"<N>"');

  // 9. Ports in explicit port phrasing
  tmpl = tmpl.replace(/\bport\s+\d{2,5}\b/gi, 'port <PORT>');

  // 10. File path line numbers (keep file path, replace line number)
  tmpl = tmpl.replace(/([a-zA-Z0-9_./-]+\.[a-zA-Z]{1,6}):(\d+)(?::(\d+))?/g, '$1:<N>');
  tmpl = tmpl.replace(/\bline\s+\d+\b/gi, 'line <N>');

  // 11. Nginx connection counters like *48291
  tmpl = tmpl.replace(/\*(\d+)\b/g, '*<N>');

  // 12. Durations and remaining standalone numbers (preserve unit, normalize magnitude)
  tmpl = tmpl.replace(/\b(\d+(?:\.\d+)?)\s*(ms|msec|s|sec|seconds)\b/gi, '<N>$2');
  tmpl = tmpl.replace(/\b\d+(?:\.\d+)?\b/g, (numStr) => {
    // Keep HTTP status codes like 502 / 504 / 503 / 404 / 429 in message templates!
    if (/^(?:200|201|204|301|302|400|401|403|404|408|429|500|502|503|504)$/.test(numStr)) {
      return numStr;
    }
    return '<N>';
  });

  return tmpl.replace(/\s+/g, ' ').trim();
}

export function normalizeEntries(entries: ParsedLogEntry[]): NormalizeStageResult {
  const started = performance.now();

  const normalized = entries.map((entry) => ({
    ...entry,
    normalizedTemplate: normalizeMessageTemplate(entry.message),
  }));

  return {
    entries: normalized,
    metrics: {
      stage: 'S4_NORMALIZE',
      label: 'Normalize Templates',
      durationMs: Number((performance.now() - started).toFixed(2)),
      inCount: entries.length,
      outCount: normalized.length,
    },
  };
}
