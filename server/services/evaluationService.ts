import crypto from 'node:crypto';
import type {
  EnvironmentType,
  EvaluationOutcome,
  EvaluationRunRecord,
  EvaluationScenarioInfo,
  IncidentAnalysisOutput,
  IncidentRecord,
} from '../../shared/types.ts';
import { runPreprocessingPipeline } from '../pipeline/index.ts';
import { analyzeCompressedIncident, countTokensWithGemini } from './geminiAnalyzer.ts';
import { saveEvaluationRun, saveIncident } from '../db/sqlite.ts';

interface ConceptMatcher {
  label: string;
  patterns: string[];
}

interface InternalScenario extends EvaluationScenarioInfo {
  generateLogs: () => string;
  requiredConcepts: ConceptMatcher[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIsoTime(baseSec: number, offsetSec: number): string {
  const total = baseSec + offsetSec;
  const hh = Math.floor(total / 3600) % 24;
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  return `2026-12-11T${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
}

function generateDbPoolExhaustionLogs(): string {
  const lines: string[] = [];
  const startSec = 10 * 3600 + 10 * 60; // 10:10:00

  // Baseline healthy traffic + gradual connection pool leak warnings
  for (let i = 0; i < 20; i++) {
    const ts = formatIsoTime(startSec, i * 3);
    lines.push(`${ts}Z INFO [payment-service] Healthcheck OK active_db_connections=${12 + i} pool_max=50`);
    if (i > 12) {
      lines.push(
        `${ts}Z WARN [payment-service] HikariPool-1 / SQLAlchemy pool utilization high: ${38 + i}/50 connections checked out (>80% threshold), 4 connections held >30s by refund_worker`
      );
    }
  }

  // Initiating root cause in Postgres + Python DB pool
  lines.push(
    `2026-12-11 10:11:02.114 UTC [4821] app_rw@payments_prod FATAL: remaining connection slots are reserved for non-replication superuser connections (max_connections=100 reached)`
  );
  lines.push(
    `2026-12-11 10:11:02,210 - payment_service.db - CRITICAL - Connection pool exhausted: QueuePool limit of size 50 overflow 10 reached, connection timed out, timeout 5.00s`
  );
  lines.push(`Traceback (most recent call last):`);
  lines.push(`  File "/srv/payment_service/db/session.py", line 88, in acquire_connection`);
  lines.push(`    conn = engine.connect()`);
  lines.push(`sqlalchemy.exc.TimeoutError: QueuePool limit of size 50 overflow 10 reached, connection timed out`);

  // Burst of duplicated connection failures across changing user/order IDs + cascading 502s
  for (let i = 0; i < 110; i++) {
    const ts = formatIsoTime(startSec + 63, Math.floor(i / 2));
    const userId = 10400 + i;
    const orderId = 882000 + i;
    const reqId = `req_${(100000 + i * 17).toString(16)}`;
    lines.push(
      `${ts}.120Z ERROR [payment-service] Database connection pool timeout after 5000ms for user ${userId} request_id=${reqId}`
    );
    if (i % 3 === 0) {
      lines.push(
        `{"timestamp":"${ts}.445Z","level":"ERROR","service":"checkout-api","message":"Failed to authorize payment for order ${orderId}: upstream payment-service returned 503 PoolExhausted","request_id":"${reqId}"}`
      );
    }
    if (i % 4 === 0) {
      lines.push(
        `2026/12/11 ${ts.slice(11)} [error] 1421#1421: *${48200 + i} upstream prematurely closed connection while reading response header from upstream, client: 10.24.8.${(i % 40) + 10}, request: "POST /api/v1/checkout HTTP/1.1"`
      );
      lines.push(
        `10.24.8.${(i % 40) + 10} - - [11/Dec/2026:${ts.slice(11)} +0000] "POST /api/v1/checkout HTTP/1.1" 502 157 "-" "CheckoutClient/4.2"`
      );
    }
  }

  return lines.join('\n');
}

function generateNetworkTimeoutLogs(): string {
  const lines: string[] = [];
  const startSec = 14 * 3600 + 22 * 60; // 14:22:00

  for (let i = 0; i < 15; i++) {
    const ts = formatIsoTime(startSec, i * 4);
    lines.push(
      `${ts}Z INFO [api-gateway] Upstream health probe auth-service.us-east-1b.internal:8443 latency=${14 + i * 2}ms`
    );
  }

  // Initiating network partition / cross-AZ packet drop
  lines.push(
    `${formatIsoTime(startSec, 62)}Z WARN [kube-net-agent] High TCP retransmission rate (18.4%) detected on veth0 -> 10.42.19.0/24 (az-1b network link degradation)`
  );
  lines.push(
    `${formatIsoTime(startSec, 65)}Z ERROR [api-gateway] TCP connect ETIMEDOUT 10.42.19.74:8443 (auth-service.us-east-1b.internal) after 3000ms`
  );
  lines.push(
    `${formatIsoTime(startSec, 66)}Z CRITICAL [auth-client] Upstream socket hang up / TLS handshake timeout to auth-service (10.42.19.74:8443) - opening circuit breaker`
  );

  // Cascading timeouts, retry storms, and 504 Gateway Timeouts across services
  for (let i = 0; i < 105; i++) {
    const ts = formatIsoTime(startSec + 67, Math.floor(i / 2));
    const reqId = `trace_${(300000 + i * 29).toString(16)}`;
    lines.push(
      `2026/12/11 ${ts.slice(11)} [error] 892#892: *${91000 + i} upstream timed out (110: Connection timed out) while connecting to upstream, client: 172.16.4.${(i % 20) + 5}, server: api.internal, request: "GET /v2/orders HTTP/1.1", upstream: "https://10.42.19.74:8443/introspect"`
    );
    if (i % 2 === 0) {
      lines.push(
        `{"timestamp":"${ts}.310Z","level":"ERROR","service":"order-service","message":"CircuitBreakerOpenException: auth-service unreachable due to upstream network timeout for user ${500 + i}","request_id":"${reqId}"}`
      );
    }
    if (i % 3 === 0) {
      lines.push(
        `172.16.4.${(i % 20) + 5} - - [11/Dec/2026:${ts.slice(11)} +0000] "GET /v2/orders HTTP/1.1" 504 569 "-" "WebApp/2.8"`
      );
    }
  }

  return lines.join('\n');
}

function generateSlowDbQueriesLogs(): string {
  const lines: string[] = [];
  const startSec = 18 * 3600 + 5 * 60; // 18:05:00

  // Escalating slow query warnings in PostgreSQL
  const durations = [420, 950, 1840, 3410, 6200, 9800, 14500, 19200];
  for (let i = 0; i < durations.length; i++) {
    const ts = formatIsoTime(startSec, i * 10);
    lines.push(
      `${ts.replace('T', ' ')}.110 UTC [9102] analytics@orders_db LOG: duration: ${durations[i]}.42 ms  statement: SELECT o.id, o.total, o.status FROM orders o WHERE o.customer_email = 'user${i}@example.com' ORDER BY o.created_at DESC;`
    );
    if (durations[i] >= 3000) {
      lines.push(
        `${ts.replace('T', ' ')}.115 UTC [9102] analytics@orders_db WARNING: sequential scan detected on table "orders" (48,200,000 rows, missing index on customer_email) - shared buffers read=192840`
      );
    }
  }

  // Lock contention & worker starvation cascade
  lines.push(
    `2026-12-11 18:06:22.400 UTC [9144] analytics@orders_db LOG: process 9144 still waiting for ShareLock on transaction 8849201 after 5001.12 ms`
  );
  lines.push(
    `2026-12-11 18:06:25,004 - reporting_worker.tasks - ERROR - Query execution exceeded statement_timeout (15000ms) on orders table`
  );

  for (let i = 0; i < 95; i++) {
    const ts = formatIsoTime(startSec + 86, Math.floor(i / 2));
    const userId = 7000 + i;
    const dur = 12000 + (i % 7) * 1150;
    lines.push(
      `${ts.replace('T', ' ')}.200 UTC [${9200 + (i % 8)}] analytics@orders_db ERROR: canceling statement due to statement timeout (duration: ${dur}.00 ms) for customer_email query`
    );
    if (i % 2 === 0) {
      lines.push(
        `{"timestamp":"${ts}.500Z","level":"ERROR","service":"orders-api","message":"Request thread pool saturated (128/128 busy workers) waiting on slow database query for user ${userId}","request_id":"req_${(70000 + i).toString(16)}"}`
      );
    }
    if (i % 4 === 0) {
      lines.push(
        `${ts}Z WARN [nginx] upstream response time ${Math.round(dur / 1000)}s exceeded proxy_read_timeout for GET /api/orders/history`
      );
    }
  }

  return lines.join('\n');
}

const SCENARIOS: InternalScenario[] = [
  {
    id: 'db-pool-exhaustion',
    name: 'TEST 1: Database Connection Pool Exhaustion',
    shortLabel: 'DB Pool Exhaustion',
    description:
      'PostgreSQL max_connections and application connection pool exhaustion triggered by unclosed/held connections, cascading into Checkout API 503s and Nginx 502 Bad Gateway responses.',
    serviceName: 'payment-service',
    environment: 'Production',
    timeWindow: '2026-12-11 10:10 UTC – 10:13 UTC',
    expectedRootCause:
      'Database connection pool exhaustion / PostgreSQL max_connections saturation caused by held/leaked connections in payment-service',
    expectedCategory: 'Database / Connection Pool',
    sampleLineCount: generateDbPoolExhaustionLogs().split('\n').length,
    generateLogs: generateDbPoolExhaustionLogs,
    requiredConcepts: [
      {
        label: 'Connection pool / slots exhausted',
        patterns: ['pool', 'max_connections', 'connection slots', 'queuepool', 'exhausted'],
      },
      {
        label: 'Database / PostgreSQL connection failure',
        patterns: ['database', 'postgres', 'payments_prod', 'db', 'sqlalchemy'],
      },
      {
        label: 'Held/leaked connections or timeout',
        patterns: ['held', 'leak', 'timeout', 'refund_worker', 'unclosed', 'overflow'],
      },
    ],
  },
  {
    id: 'network-timeout',
    name: 'TEST 2: Upstream Network Timeout & Cascade',
    shortLabel: 'Network Timeout',
    description:
      'Cross-AZ TCP packet drop and connection timeout to auth-service causing TLS handshake stalls, circuit breaker trips, and downstream Nginx 504 Gateway Timeouts.',
    serviceName: 'api-gateway',
    environment: 'Production',
    timeWindow: '2026-12-11 14:22 UTC – 14:25 UTC',
    expectedRootCause:
      'Network connectivity degradation / TCP connection timeout to auth-service across availability zone link',
    expectedCategory: 'Networking / Upstream Timeout',
    sampleLineCount: generateNetworkTimeoutLogs().split('\n').length,
    generateLogs: generateNetworkTimeoutLogs,
    requiredConcepts: [
      {
        label: 'Network / TCP degradation or packet drop',
        patterns: ['network', 'tcp', 'retransmission', 'etimedout', 'az-1b', 'packet', 'connectivity'],
      },
      {
        label: 'Upstream timeout',
        patterns: ['timeout', 'timed out', 'hang up', 'unreachable'],
      },
      {
        label: 'Auth-service target & cascading 504/circuit breaker',
        patterns: ['auth-service', '10.42.19.74', 'circuit breaker', '504'],
      },
    ],
  },
  {
    id: 'slow-db-queries',
    name: 'TEST 3: Slow Database Queries & Missing Index',
    shortLabel: 'Slow DB Queries',
    description:
      'Sequential table scans on an unindexed orders.customer_email column causing escalating query durations (400ms to 19s+), lock contention, statement timeouts, and API worker starvation.',
    serviceName: 'orders-api',
    environment: 'Production',
    timeWindow: '2026-12-11 18:05 UTC – 18:08 UTC',
    expectedRootCause:
      'Slow database queries caused by sequential scans / missing index on orders.customer_email leading to statement timeouts and worker starvation',
    expectedCategory: 'Database Performance / Query Latency',
    sampleLineCount: generateSlowDbQueriesLogs().split('\n').length,
    generateLogs: generateSlowDbQueriesLogs,
    requiredConcepts: [
      {
        label: 'Slow query / escalating latency',
        patterns: ['slow', 'query', 'duration', 'statement timeout', 'statement_timeout'],
      },
      {
        label: 'Missing index / sequential scan on orders',
        patterns: ['sequential scan', 'missing index', 'index', 'customer_email', 'orders'],
      },
      {
        label: 'Worker thread starvation / lock contention',
        patterns: ['worker', 'thread pool', 'saturated', 'lock', 'sharelock'],
      },
    ],
  },
];

export function getEvaluationScenarios(): EvaluationScenarioInfo[] {
  return SCENARIOS.map(({ generateLogs: _g, requiredConcepts: _r, ...info }) => info);
}

export function getScenarioLogs(scenarioId: string): {
  info: EvaluationScenarioInfo;
  rawLogs: string;
} | null {
  const scenario = SCENARIOS.find((s) => s.id === scenarioId);
  if (!scenario) return null;
  const { generateLogs, requiredConcepts: _r, ...info } = scenario;
  return { info, rawLogs: generateLogs() };
}

function evaluateAnalysisAgainstPlantedRootCause(
  scenario: InternalScenario,
  analysis: IncidentAnalysisOutput
): {
  status: EvaluationOutcome;
  matchScore: number;
  matchedConcepts: string[];
  missedConcepts: string[];
} {
  // Check primary root cause + top contributing cause text (weighted toward primary)
  const primaryText = [
    analysis.primary_root_cause.title,
    analysis.primary_root_cause.explanation,
    analysis.primary_root_cause.why_likely,
    ...analysis.primary_root_cause.affected_components,
    ...analysis.primary_root_cause.corrective_actions,
  ]
    .join(' ')
    .toLowerCase();

  const lowerTitle = analysis.primary_root_cause.title.toLowerCase();
  if (lowerTitle.includes('inconclusive') || analysis.primary_root_cause.confidence < 25) {
    return {
      status: 'INCONCLUSIVE',
      matchScore: 0,
      matchedConcepts: [],
      missedConcepts: scenario.requiredConcepts.map((c) => c.label),
    };
  }

  const matchedConcepts: string[] = [];
  const missedConcepts: string[] = [];

  for (const concept of scenario.requiredConcepts) {
    const hit = concept.patterns.some((pat) => primaryText.includes(pat));
    if (hit) {
      matchedConcepts.push(concept.label);
    } else {
      missedConcepts.push(concept.label);
    }
  }

  const total = scenario.requiredConcepts.length;
  const matchScore = Math.round((matchedConcepts.length / total) * 100);

  let status: EvaluationOutcome;
  if (matchedConcepts.length === total) {
    status = 'SUCCESS';
  } else if (matchedConcepts.length >= 2) {
    status = 'SUCCESS';
  } else if (matchedConcepts.length === 1) {
    status = 'PARTIAL';
  } else {
    status = 'FAILED';
  }

  return { status, matchScore, matchedConcepts, missedConcepts };
}

export async function runEvaluationScenario(scenarioId: string): Promise<EvaluationRunRecord> {
  const scenario = SCENARIOS.find((s) => s.id === scenarioId);
  if (!scenario) {
    throw new Error(`Unknown evaluation scenario: ${scenarioId}`);
  }

  const rawLogs = scenario.generateLogs();

  // Step 1: Real deterministic preprocessing (strictly blind — NO expectedRootCause passed!)
  const preprocessing = runPreprocessingPipeline(rawLogs, {
    defaultService: scenario.serviceName,
    topN: 10,
    windowOption: 'all',
  });

  // Step 2: Exact Gemini token count when available
  const tokenStats = await countTokensWithGemini(rawLogs, preprocessing.compressedLog);
  preprocessing.metrics.originalTokens = tokenStats.originalTokens;
  preprocessing.metrics.compressedTokens = tokenStats.compressedTokens;
  preprocessing.metrics.tokenReductionPercent = tokenStats.tokenReductionPercent;
  preprocessing.metrics.tokenCountMethod = tokenStats.method;
  preprocessing.metrics.tokenCountNote = tokenStats.note;

  // Step 3: Blind Gemini root-cause analysis (NO expected answer sent!)
  const aiRes = await analyzeCompressedIncident({
    preprocessing,
    serviceName: scenario.serviceName,
    environment: scenario.environment as EnvironmentType,
    timeWindow: scenario.timeWindow,
  });

  const runId = `eval_${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();

  if (!aiRes.ok) {
    const failedRun: EvaluationRunRecord = {
      id: runId,
      createdAt,
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      expectedRootCause: scenario.expectedRootCause,
      identifiedRootCause: 'Analysis failed before completion',
      status: 'ERROR',
      matchScore: 0,
      matchedConcepts: [],
      missedConcepts: scenario.requiredConcepts.map((c) => c.label),
      confidence: 0,
      originalLines: preprocessing.metrics.originalLineCount,
      compressedLines: preprocessing.compressedLog.split('\n').length,
      originalTokens: preprocessing.metrics.originalTokens,
      compressedTokens: preprocessing.metrics.compressedTokens,
      tokenReductionPercent: preprocessing.metrics.tokenReductionPercent,
      tokenCountMethod: preprocessing.metrics.tokenCountMethod,
      processingTimeMs: preprocessing.metrics.processingTimeMs,
      aiAnalysisTimeMs: aiRes.aiAnalysisTimeMs,
      errorMessage: aiRes.errorMessage,
      incidentId: null,
    };
    saveEvaluationRun(failedRun);
    return failedRun;
  }

  // Save full incident record so engineers can inspect the benchmark's actual compressed logs & AI output
  const incidentId = `inc_${crypto.randomUUID().slice(0, 8)}`;
  const incidentRecord: IncidentRecord = {
    id: incidentId,
    createdAt,
    serviceName: `${scenario.serviceName} (Benchmark)`,
    environment: scenario.environment,
    timeWindow: scenario.timeWindow,
    description: `Automated benchmark execution for ${scenario.name}`,
    topN: preprocessing.topN,
    status: 'COMPLETED',
    preprocessing,
    analysis: aiRes.analysis,
    aiAnalysisTimeMs: aiRes.aiAnalysisTimeMs,
    checklistState: {},
  };
  saveIncident(incidentRecord);

  // Step 4: Independent comparison against planted root cause
  const evalResult = evaluateAnalysisAgainstPlantedRootCause(scenario, aiRes.analysis);

  const runRecord: EvaluationRunRecord = {
    id: runId,
    createdAt,
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    expectedRootCause: scenario.expectedRootCause,
    identifiedRootCause: aiRes.analysis.primary_root_cause.title,
    status: evalResult.status,
    matchScore: evalResult.matchScore,
    matchedConcepts: evalResult.matchedConcepts,
    missedConcepts: evalResult.missedConcepts,
    confidence: aiRes.analysis.primary_root_cause.confidence,
    originalLines: preprocessing.metrics.originalLineCount,
    compressedLines: preprocessing.compressedLog.split('\n').length,
    originalTokens: preprocessing.metrics.originalTokens,
    compressedTokens: preprocessing.metrics.compressedTokens,
    tokenReductionPercent: preprocessing.metrics.tokenReductionPercent,
    tokenCountMethod: preprocessing.metrics.tokenCountMethod,
    processingTimeMs: preprocessing.metrics.processingTimeMs,
    aiAnalysisTimeMs: aiRes.aiAnalysisTimeMs,
    errorMessage: null,
    incidentId,
  };

  saveEvaluationRun(runRecord);
  return runRecord;
}
