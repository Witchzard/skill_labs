import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type {
  AppSettings,
  EvaluationRunRecord,
  IncidentRecord,
} from '../../shared/types.ts';
import { DEFAULT_GEMINI_MODEL, isGeminiConfigured } from '../services/geminiAnalyzer.ts';
import { getMaxUploadBytes } from '../pipeline/s1_validate.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'incidents.db');

let dbInstance: Database.Database | null = null;
let startupModelVerified = false;

export function setStartupModelVerified(verified: boolean): void {
  startupModelVerified = verified;
}

function getDb(): Database.Database {
  if (dbInstance) return dbInstance;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      service_name TEXT NOT NULL,
      environment TEXT NOT NULL,
      time_window TEXT NOT NULL,
      description TEXT NOT NULL,
      top_n INTEGER NOT NULL,
      status TEXT NOT NULL,
      raw_line_count INTEGER NOT NULL,
      processed_line_count INTEGER NOT NULL,
      unique_patterns INTEGER NOT NULL,
      duplicates_removed INTEGER NOT NULL,
      original_tokens INTEGER NOT NULL,
      compressed_tokens INTEGER NOT NULL,
      token_reduction_pct REAL NOT NULL,
      token_count_method TEXT NOT NULL,
      processing_time_ms REAL NOT NULL,
      ai_analysis_time_ms REAL NOT NULL,
      preprocessing_json TEXT NOT NULL,
      analysis_json TEXT,
      checklist_state_json TEXT NOT NULL,
      error_message TEXT,
      error_code TEXT
    );

    CREATE TABLE IF NOT EXISTS evaluation_runs (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      scenario_id TEXT NOT NULL,
      scenario_name TEXT NOT NULL,
      expected_root_cause TEXT NOT NULL,
      identified_root_cause TEXT NOT NULL,
      status TEXT NOT NULL,
      match_score REAL NOT NULL,
      matched_concepts_json TEXT NOT NULL,
      missed_concepts_json TEXT NOT NULL,
      confidence REAL NOT NULL,
      original_lines INTEGER NOT NULL,
      compressed_lines INTEGER NOT NULL,
      original_tokens INTEGER NOT NULL,
      compressed_tokens INTEGER NOT NULL,
      token_reduction_pct REAL NOT NULL,
      token_count_method TEXT NOT NULL,
      processing_time_ms REAL NOT NULL,
      ai_analysis_time_ms REAL NOT NULL,
      error_message TEXT,
      incident_id TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  dbInstance = db;
  return db;
}

export function saveIncident(record: IncidentRecord): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO incidents (
      id, created_at, service_name, environment, time_window, description,
      top_n, status, raw_line_count, processed_line_count, unique_patterns,
      duplicates_removed, original_tokens, compressed_tokens, token_reduction_pct,
      token_count_method, processing_time_ms, ai_analysis_time_ms,
      preprocessing_json, analysis_json, checklist_state_json, error_message, error_code
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    record.id,
    record.createdAt,
    record.serviceName,
    record.environment,
    record.timeWindow,
    record.description,
    record.topN,
    record.status,
    record.preprocessing.metrics.originalLineCount,
    record.preprocessing.metrics.processedLineCount,
    record.preprocessing.metrics.uniqueErrorPatterns,
    record.preprocessing.metrics.duplicateEntriesIdentified,
    record.preprocessing.metrics.originalTokens,
    record.preprocessing.metrics.compressedTokens,
    record.preprocessing.metrics.tokenReductionPercent,
    record.preprocessing.metrics.tokenCountMethod,
    record.preprocessing.metrics.processingTimeMs,
    record.aiAnalysisTimeMs,
    JSON.stringify(record.preprocessing),
    record.analysis ? JSON.stringify(record.analysis) : null,
    JSON.stringify(record.checklistState || {}),
    record.errorMessage ?? null,
    record.errorCode ?? null
  );
}

interface RawIncidentRow {
  id: string;
  created_at: string;
  service_name: string;
  environment: IncidentRecord['environment'];
  time_window: string;
  description: string;
  top_n: number;
  status: IncidentRecord['status'];
  ai_analysis_time_ms: number;
  preprocessing_json: string;
  analysis_json: string | null;
  checklist_state_json: string;
  error_message: string | null;
  error_code: string | null;
}

function mapIncidentRow(row: RawIncidentRow): IncidentRecord {
  return {
    id: row.id,
    createdAt: row.created_at,
    serviceName: row.service_name,
    environment: row.environment,
    timeWindow: row.time_window,
    description: row.description,
    topN: row.top_n,
    status: row.status,
    preprocessing: JSON.parse(row.preprocessing_json),
    analysis: row.analysis_json ? JSON.parse(row.analysis_json) : null,
    aiAnalysisTimeMs: row.ai_analysis_time_ms,
    checklistState: JSON.parse(row.checklist_state_json || '{}'),
    errorMessage: row.error_message,
    errorCode: row.error_code,
  };
}

export function listIncidents(limit = 100): IncidentRecord[] {
  const db = getDb();
  const stmt = db.prepare(`
    SELECT id, created_at, service_name, environment, time_window, description,
           top_n, status, ai_analysis_time_ms, preprocessing_json, analysis_json,
           checklist_state_json, error_message, error_code
    FROM incidents
    ORDER BY created_at DESC
    LIMIT ?
  `);
  const rows = stmt.all(limit) as RawIncidentRow[];
  return rows.map(mapIncidentRow);
}

export function getIncidentById(id: string): IncidentRecord | null {
  const db = getDb();
  const stmt = db.prepare(`
    SELECT id, created_at, service_name, environment, time_window, description,
           top_n, status, ai_analysis_time_ms, preprocessing_json, analysis_json,
           checklist_state_json, error_message, error_code
    FROM incidents
    WHERE id = ?
  `);
  const row = stmt.get(id) as RawIncidentRow | undefined;
  return row ? mapIncidentRow(row) : null;
}

export function updateIncidentChecklist(
  id: string,
  checklistState: Record<string, boolean>
): boolean {
  const db = getDb();
  const stmt = db.prepare(`UPDATE incidents SET checklist_state_json = ? WHERE id = ?`);
  const res = stmt.run(JSON.stringify(checklistState), id);
  return res.changes > 0;
}

export function deleteIncident(id: string): boolean {
  const db = getDb();
  const stmt = db.prepare(`DELETE FROM incidents WHERE id = ?`);
  const res = stmt.run(id);
  return res.changes > 0;
}

export function clearAllIncidents(): number {
  const db = getDb();
  const res = db.prepare(`DELETE FROM incidents`).run();
  return res.changes;
}

export function purgeExpiredIncidents(retentionDays: number): number {
  if (retentionDays <= 0) return 0;
  const db = getDb();
  const cutoffIso = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
  const res = db.prepare(`DELETE FROM incidents WHERE created_at < ?`).run(cutoffIso);
  return res.changes;
}

export function saveEvaluationRun(run: EvaluationRunRecord): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO evaluation_runs (
      id, created_at, scenario_id, scenario_name, expected_root_cause,
      identified_root_cause, status, match_score, matched_concepts_json,
      missed_concepts_json, confidence, original_lines, compressed_lines,
      original_tokens, compressed_tokens, token_reduction_pct, token_count_method,
      processing_time_ms, ai_analysis_time_ms, error_message, incident_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    run.id,
    run.createdAt,
    run.scenarioId,
    run.scenarioName,
    run.expectedRootCause,
    run.identifiedRootCause,
    run.status,
    run.matchScore,
    JSON.stringify(run.matchedConcepts),
    JSON.stringify(run.missedConcepts),
    run.confidence,
    run.originalLines,
    run.compressedLines,
    run.originalTokens,
    run.compressedTokens,
    run.tokenReductionPercent,
    run.tokenCountMethod,
    run.processingTimeMs,
    run.aiAnalysisTimeMs,
    run.errorMessage ?? null,
    run.incidentId ?? null
  );
}

interface RawEvalRow {
  id: string;
  created_at: string;
  scenario_id: string;
  scenario_name: string;
  expected_root_cause: string;
  identified_root_cause: string;
  status: EvaluationRunRecord['status'];
  match_score: number;
  matched_concepts_json: string;
  missed_concepts_json: string;
  confidence: number;
  original_lines: number;
  compressed_lines: number;
  original_tokens: number;
  compressed_tokens: number;
  token_reduction_pct: number;
  token_count_method: EvaluationRunRecord['tokenCountMethod'];
  processing_time_ms: number;
  ai_analysis_time_ms: number;
  error_message: string | null;
  incident_id: string | null;
}

export function listEvaluationRuns(limit = 50): EvaluationRunRecord[] {
  const db = getDb();
  const stmt = db.prepare(`SELECT * FROM evaluation_runs ORDER BY created_at DESC LIMIT ?`);
  const rows = stmt.all(limit) as RawEvalRow[];
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    scenarioId: r.scenario_id,
    scenarioName: r.scenario_name,
    expectedRootCause: r.expected_root_cause,
    identifiedRootCause: r.identified_root_cause,
    status: r.status,
    matchScore: r.match_score,
    matchedConcepts: JSON.parse(r.matched_concepts_json || '[]'),
    missedConcepts: JSON.parse(r.missed_concepts_json || '[]'),
    confidence: r.confidence,
    originalLines: r.original_lines,
    compressedLines: r.compressed_lines,
    originalTokens: r.original_tokens,
    compressedTokens: r.compressed_tokens,
    tokenReductionPercent: r.token_reduction_pct,
    tokenCountMethod: r.token_count_method,
    processingTimeMs: r.processing_time_ms,
    aiAnalysisTimeMs: r.ai_analysis_time_ms,
    errorMessage: r.error_message,
    incidentId: r.incident_id,
  }));
}

export function clearEvaluationRuns(): number {
  const db = getDb();
  const res = db.prepare(`DELETE FROM evaluation_runs`).run();
  return res.changes;
}

export function getSettings(): AppSettings {
  const db = getDb();
  const rows = db.prepare(`SELECT key, value FROM settings`).all() as {
    key: string;
    value: string;
  }[];
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    defaultTopN: Number(map.get('defaultTopN') || 10),
    retentionDays: Number(map.get('retentionDays') || 30),
    modelName: DEFAULT_GEMINI_MODEL,
    geminiConfigured: isGeminiConfigured(),
    startupVerified: startupModelVerified,
    maxUploadMb: Math.round(getMaxUploadBytes() / (1024 * 1024)),
  };
}

export function updateSettings(
  partial: Partial<Pick<AppSettings, 'defaultTopN' | 'retentionDays'>>
): AppSettings {
  const db = getDb();
  const upsert = db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`);
  if (typeof partial.defaultTopN === 'number') {
    const clamped = Math.min(Math.max(Math.round(partial.defaultTopN), 3), 30);
    upsert.run('defaultTopN', String(clamped));
  }
  if (typeof partial.retentionDays === 'number') {
    const clamped = Math.min(Math.max(Math.round(partial.retentionDays), 1), 365);
    upsert.run('retentionDays', String(clamped));
  }
  return getSettings();
}
