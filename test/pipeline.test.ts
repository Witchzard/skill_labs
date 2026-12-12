import assert from 'node:assert/strict';
import { validateLogInput } from '../server/pipeline/s1_validate.ts';
import { parseLogLines } from '../server/pipeline/s2_parse.ts';
import { filterByTimeWindow } from '../server/pipeline/s3_timeWindow.ts';
import { normalizeEntries, normalizeMessageTemplate } from '../server/pipeline/s4_normalize.ts';
import { groupEntries, jaccardSimilarity } from '../server/pipeline/s5_group.ts';
import { runPreprocessingPipeline } from '../server/pipeline/index.ts';

// S1 Validate tests
assert.throws(
  () => validateLogInput(Buffer.from([0x41, 0x00, 0x42]), { filename: 'app.log' }),
  /Binary content detected/i,
  'S1 must reject binary null bytes'
);
assert.throws(
  () => validateLogInput('SECRET_RAW_PAYLOAD', { filename: 'malware.exe' }),
  (err: Error) => err.message.includes('Unsupported file extension') && !err.message.includes('SECRET_RAW_PAYLOAD'),
  'S1 must reject invalid extensions without echoing log contents'
);
assert.throws(
  () => validateLogInput('12345678901', { maxBytes: 10 }),
  /exceeds/i,
  'S1 must enforce max byte size limit'
);

// S2 Parse tests: multi-line Python traceback (innermost 3 frames), date inheritance, UTC note, nginx, DB, JSON
const sampleLogs = [
  '2026-12-11 10:00:00,100 - worker - INFO - Starting batch job',
  '10:00:05 ERROR [worker] Transient error on 10.0.1.25:5432',
  '2026-12-11 10:15:00,200 - payment_service.db - ERROR - Connection pool timeout after 5000ms for user 101',
  'Traceback (most recent call last):',
  '  File "/app/main.py", line 10, in handle_request',
  '    process_payment()',
  '  File "/app/payments.py", line 42, in process_payment',
  '    conn = get_db()',
  '  File "/app/db/pool.py", line 88, in get_db',
  '    return engine.connect()',
  '  File "/app/sqlalchemy/pool.py", line 142, in connect',
  '    raise TimeoutError("QueuePool limit reached")',
  'sqlalchemy.exc.TimeoutError: QueuePool limit of size 50 reached',
  '2026-12-11 10:15:01,300 - payment_service.db - ERROR - Connection pool timeout after 12000ms for user 102',
  '2026/12/11 10:15:02 [error] 1421#1421: *48291 upstream timed out (110: Connection timed out) while reading response header from upstream, upstream: "http://10.0.2.15:8080/pay"',
  '10.24.8.10 - - [11/Dec/2026:10:15:03 +0000] "POST /api/pay HTTP/1.1" 502 157 "-" "curl/8.0"',
  '10.24.8.11 - - [11/Dec/2026:10:15:04 +0000] "POST /api/pay HTTP/1.1" 504 569 "-" "curl/8.0"',
  '2026-12-11 10:15:05.110 UTC [4821] app@prod FATAL: too many connections for role "app"',
  '{"ts":"2026-12-11T10:15:06Z","level":"ERROR","service":"checkout","msg":"Failed request","trace_id":"trace_abc123"}',
  'UNPARSEABLE_CORRUPT_EVENT raw diagnostic marker',
].join('\n');

const s2 = parseLogLines(sampleLogs, { defaultComponent: 'app' });
assert.equal(s2.timezoneAssumedUtc, true, 'Missing TZ on python/nginx error lines must set timezoneAssumedUtc');
assert.equal(s2.metrics.stage, 'S2_PARSE');
// Verify time-only line 2 inherited 2026-12-11
const timeOnlyEntry = s2.entries.find((e) => e.tsRaw === '10:00:05');
assert.ok(timeOnlyEntry && timeOnlyEntry.ts !== null, 'Time-only line must inherit previous date');
assert.equal(new Date(timeOnlyEntry.ts!).toISOString().slice(0, 10), '2026-12-11');

// Verify Python traceback collapsed into 1 entry with innermost 3 frames
const tbEntry = s2.entries.find((e) => e.exceptionType === 'TimeoutError');
assert.ok(tbEntry, 'Python traceback must attach to preceding entry or create TimeoutError entry');
assert.equal(tbEntry.innermostFrames.length, 3, 'Must extract innermost 3 stack frames');
assert.ok(!tbEntry.innermostFrames[0].includes('main.py'), 'Outermost 4th frame should not be in innermost 3');
assert.ok(tbEntry.innermostFrames[2].includes('sqlalchemy/pool.py'), 'Innermost frame must be preserved');

// Verify unrecognized line preserved as UNKNOWN
const unkEntry = s2.entries.find((e) => e.level === 'UNKNOWN');
assert.ok(unkEntry && unkEntry.rawText.includes('UNPARSEABLE_CORRUPT_EVENT'));

// S3 Time-window filter tests (relative to latest log timestamp 10:15:06, NOT wall clock!)
const s3 = filterByTimeWindow(s2.entries, { windowOption: '15m' });
// 10:00:00 and 10:00:05 are > 15m older than 10:15:06 -> excludedCount === 2!
assert.equal(s3.excludedCount, 2, 'Entries >15m before latest log timestamp must be excluded');
assert.equal(s3.metrics.inCount - s3.metrics.outCount, 2);

// S4 Normalize + Variable stats preservation
const s4 = normalizeEntries(s3.entries);
const t1 = normalizeMessageTemplate('Connection failed for user 101 at 10.0.1.5:5432 in 450ms');
const t2 = normalizeMessageTemplate('Connection failed for user 202 at 10.0.1.9:5432 in 1200ms');
assert.equal(t1, t2, 'Normalized template must collapse user ID, IP, port, and duration');

// S5 Group + Jaccard >= 0.85 near-duplicate merging
const jaccardMergeInput = [
  '2026-12-11T10:15:00Z ERROR [api] Upstream service auth gateway connection pool returned unexpected timeout error during token introspection for user 101',
  '2026-12-11T10:15:01Z ERROR [api] Upstream service auth gateway connection pool returned unexpected timeout failure during token introspection for user 102',
].join('\n');
const jParsed = normalizeEntries(parseLogLines(jaccardMergeInput).entries);
const jGrouped = groupEntries(jParsed.entries);
assert.equal(jGrouped.groups.length, 1, 'Near-duplicate templates with Jaccard >= 0.85 must merge into 1 group');
assert.equal(jGrouped.nearDuplicatesMerged, 1);

const jaccardSeparateInput = [
  '2026-12-11T10:15:00Z ERROR [api] Database connection pool timeout for user 101',
  '2026-12-11T10:15:01Z ERROR [api] Redis cluster failover slot migration error for user 102',
].join('\n');
const jSepGrouped = groupEntries(normalizeEntries(parseLogLines(jaccardSeparateInput).entries).entries);
assert.equal(jSepGrouped.groups.length, 2, 'Distinct templates with Jaccard < 0.85 must stay separate');

// Verify Jaccard similarity helper directly
const sim = jaccardSimilarity(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g']), new Set(['a', 'b', 'c', 'd', 'e', 'f', 'h']));
assert.ok(sim < 0.85);

// Full S1-S6 pipeline check including variable stats (duration min/p50/p95/max + HTTP status histogram + hosts)
const full = runPreprocessingPipeline(sampleLogs, {
  defaultService: 'payment-service',
  topN: 10,
  windowOption: '15m',
});
assert.equal(full.stageMetrics.length, 6, 'Pipeline must return S1-S6 stage metrics');
assert.equal(full.metrics.excludedByTimeWindow, 2);
const payGroup = full.groups.find((g) => g.service === 'payment_service.db');
assert.ok(payGroup?.variableStats.durationStats, 'Duration stats must be collected per group');
assert.equal(payGroup!.variableStats.durationStats!.minMs, 5000);
assert.equal(payGroup!.variableStats.durationStats!.maxMs, 12000);

console.log('All S1-S6 pipeline unit tests passed!', {
  stages: full.stageMetrics.map((m) => `${m.stage}:${m.inCount}->${m.outCount}(${m.durationMs}ms)`),
  excludedByWindow: full.metrics.excludedByTimeWindow,
  uniqueGroups: full.metrics.uniqueErrorPatterns,
});
