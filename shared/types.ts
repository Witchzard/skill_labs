export type LogSeverity = 'CRITICAL' | 'ERROR' | 'WARN' | 'INFO' | 'DEBUG' | 'UNKNOWN';
export type EnvironmentType = 'Production' | 'Staging' | 'Development';
export type TokenCountMethod = 'gemini_api' | 'estimated';
export type TimeWindowOption = '15m' | '1h' | '6h' | '24h' | 'all' | 'custom';

export interface StageMetric {
  stage: 'S1_VALIDATE' | 'S2_PARSE' | 'S3_TIME_WINDOW' | 'S4_NORMALIZE' | 'S5_GROUP' | 'S6_COMPRESS';
  label: string;
  durationMs: number;
  inCount: number;
  outCount: number;
}

export interface ExtractedIdentifiers {
  ips: string[];
  statusCodes: number[];
  durationsMs: number[];
  hostsPorts: string[];
  traceIds: string[];
}

export interface ParsedLogEntry {
  id: string;
  lineStart: number;
  lineEnd: number;
  rawText: string;
  ts: number | null;
  tsRaw: string | null;
  level: LogSeverity;
  component: string;
  message: string;
  normalizedTemplate: string;
  exceptionType: string | null;
  stack: string | null;
  innermostFrames: string[];
  topStackFrame: string | null;
  extractedIdentifiers: ExtractedIdentifiers;
  format: 'json' | 'nginx' | 'python' | 'database' | 'syslog' | 'unstructured';
  parsed: boolean;
}

export interface DurationStats {
  count: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

export interface GroupVariableStats {
  distinctHosts: { host: string; count: number }[];
  httpStatusHistogram: Record<string, number>;
  durationStats: DurationStats | null;
  distinctExceptionTypes: string[];
}

export interface ErrorGroup {
  groupId: string;
  fingerprint: string;
  normalizedPattern: string;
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
  formats: string[];
  variableStats: GroupVariableStats;
  importanceScore: number;
}

export interface CompressionMetrics {
  originalLineCount: number;
  processedLineCount: number;
  excludedByTimeWindow: number;
  unparsedLineCount: number;
  uniqueErrorPatterns: number;
  topPatternsIncluded: number;
  duplicateEntriesIdentified: number;
  nearDuplicatesMerged: number;
  originalTokens: number;
  compressedTokens: number;
  tokenReductionPercent: number;
  tokenCountMethod: TokenCountMethod;
  tokenCountNote: string;
  processingTimeMs: number;
}

export interface PreprocessingResult {
  topN: number;
  timeWindowOption: TimeWindowOption;
  timezoneAssumedUtc: boolean;
  latestLogTimestamp: string | null;
  windowCutoffTimestamp: string | null;
  stageMetrics: StageMetric[];
  groups: ErrorGroup[];
  allGroupsCount: number;
  chronologicalAnchors: {
    timestamp: string | null;
    groupId: string;
    severity: LogSeverity;
    service: string;
    message: string;
  }[];
  unparsedEvidence: string[];
  compressedLog: string;
  metrics: CompressionMetrics;
  detectedTechnologies: string[];
}

export interface RootCauseHypothesis {
  title: string;
  explanation: string;
  confidence: number;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  evidence: string[];
  related_timestamps: string[];
  affected_components: string[];
  why_likely: string;
  confirming_or_disproving_evidence: string[];
  verification_steps: string[];
  investigation_commands: string[];
  config_areas_to_verify: string[];
  corrective_actions: string[];
}

export interface TimelineEvent {
  timestamp: string;
  service: string;
  severity: 'CRITICAL' | 'ERROR' | 'WARN' | 'INFO';
  description: string;
  error_group_id: string;
  classification: 'initiating_event' | 'contributing_event' | 'downstream_symptom';
  raw_evidence: string;
}

export interface NextStepItem {
  id: string;
  step: string;
  rationale: string;
  component: string;
  command_hint: string;
  priority: 'IMMEDIATE' | 'HIGH' | 'MEDIUM';
}

export interface PreventiveRecommendation {
  title: string;
  description: string;
  area: string;
}

export interface IncidentAnalysisOutput {
  incident_summary: string;
  overall_severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  incident_start: string;
  incident_end: string;
  primary_root_cause: RootCauseHypothesis;
  contributing_causes: RootCauseHypothesis[];
  downstream_symptoms: {
    symptom: string;
    caused_by: string;
    evidence: string[];
  }[];
  incident_timeline: TimelineEvent[];
  suggested_next_steps: NextStepItem[];
  preventive_recommendations: PreventiveRecommendation[];
  missing_information: string[];
  confidence_disclaimer: string;
}

export interface IncidentRecord {
  id: string;
  createdAt: string;
  serviceName: string;
  environment: EnvironmentType;
  timeWindow: string;
  timeWindowOption?: TimeWindowOption;
  description: string;
  topN: number;
  status: 'COMPLETED' | 'AI_FAILED' | 'PREPROCESSED_ONLY';
  preprocessing: PreprocessingResult;
  analysis: IncidentAnalysisOutput | null;
  aiAnalysisTimeMs: number;
  checklistState: Record<string, boolean>;
  errorMessage?: string | null;
  errorCode?: string | null;
}

export type EvaluationOutcome = 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'INCONCLUSIVE' | 'ERROR';

export interface EvaluationScenarioInfo {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  serviceName: string;
  environment: EnvironmentType;
  timeWindow: string;
  expectedRootCause: string;
  expectedCategory: string;
  sampleLineCount: number;
}

export interface EvaluationRunRecord {
  id: string;
  createdAt: string;
  scenarioId: string;
  scenarioName: string;
  expectedRootCause: string;
  identifiedRootCause: string;
  status: EvaluationOutcome;
  matchScore: number;
  matchedConcepts: string[];
  missedConcepts: string[];
  confidence: number;
  originalLines: number;
  compressedLines: number;
  originalTokens: number;
  compressedTokens: number;
  tokenReductionPercent: number;
  tokenCountMethod: TokenCountMethod;
  processingTimeMs: number;
  aiAnalysisTimeMs: number;
  errorMessage?: string | null;
  incidentId?: string | null;
}

export interface AppSettings {
  defaultTopN: number;
  retentionDays: number;
  modelName: string;
  geminiConfigured: boolean;
  startupVerified: boolean;
  maxUploadMb: number;
}

export interface PipelineProgressEvent {
  stage:
    | 'validating'
    | 'parsing'
    | 'filtering'
    | 'normalizing'
    | 'clustering'
    | 'compressing'
    | 'counting_tokens'
    | 'analyzing_ai'
    | 'validating_output'
    | 'saving'
    | 'completed'
    | 'error';
  message: string;
  preprocessing?: PreprocessingResult;
  incident?: IncidentRecord;
  error?: string;
  errorCode?: string;
}
