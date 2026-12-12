import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import type {
  EnvironmentType,
  IncidentRecord,
  PipelineProgressEvent,
  TimeWindowOption,
} from './shared/types.ts';
import {
  clearAllIncidents,
  clearEvaluationRuns,
  deleteIncident,
  getIncidentById,
  getSettings,
  listEvaluationRuns,
  listIncidents,
  purgeExpiredIncidents,
  saveIncident,
  setStartupModelVerified,
  updateIncidentChecklist,
  updateSettings,
} from './server/db/sqlite.ts';
import {
  getEvaluationScenarios,
  getScenarioLogs,
  runEvaluationScenario,
} from './server/services/evaluationService.ts';
import {
  analyzeCompressedIncident,
  countTokensWithGemini,
  verifyGeminiStartup,
} from './server/services/geminiAnalyzer.ts';
import { runPreprocessingPipeline } from './server/pipeline/index.ts';
import { ALLOWED_LOG_EXTENSIONS, getMaxUploadBytes } from './server/pipeline/s1_validate.ts';

const PORT = Number(process.env.PORT || 3000);
const MAX_UPLOAD_BYTES = getMaxUploadBytes();
const UPLOAD_DIR = path.resolve(os.tmpdir(), 'incident-log-analyzer-uploads');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = ALLOWED_LOG_EXTENSIONS.has(ext) ? ext : '.log';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  }),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_LOG_EXTENSIONS.has(ext)) {
      cb(new Error('Unsupported file type. Only .log, .txt, and .json files are accepted.'));
      return;
    }
    cb(null, true);
  },
});

const AnalyzeMetadataSchema = z.object({
  serviceName: z.string().trim().min(1).max(120).default('application'),
  environment: z.enum(['Production', 'Staging', 'Development']).default('Production'),
  timeWindow: z.string().trim().max(120).default('All logs'),
  timeWindowOption: z.enum(['15m', '1h', '6h', '24h', 'all', 'custom']).default('all'),
  customStartMs: z.coerce.number().optional().nullable(),
  customEndMs: z.coerce.number().optional().nullable(),
  description: z.string().trim().max(1000).default(''),
  topN: z.coerce.number().int().min(1).max(50).optional(),
});

function readUploadedBufferSafely(filePath: string): Buffer {
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  return fs.readFileSync(resolved);
}

function cleanupTempFile(filePath?: string): void {
  if (!filePath) return;
  try {
    const resolved = path.resolve(filePath);
    if (resolved.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Best-effort temp cleanup
  }
}

async function runFullInvestigationPipeline(
  input: {
    rawBufferOrText: Buffer | string;
    filename?: string;
    serviceName: string;
    environment: EnvironmentType;
    timeWindow: string;
    timeWindowOption: TimeWindowOption;
    customStartMs?: number | null;
    customEndMs?: number | null;
    description: string;
    topN: number;
  },
  emit?: (ev: PipelineProgressEvent) => void
): Promise<IncidentRecord> {
  emit?.({ stage: 'parsing', message: 'S2 Parse: Detecting nginx, Python, DB, JSON, and syslog lines...' });
  await new Promise((r) => setImmediate(r));

  emit?.({ stage: 'filtering', message: `S3 Time-Window: Filtering entries (${input.timeWindowOption})...` });
  await new Promise((r) => setImmediate(r));

  emit?.({ stage: 'normalizing', message: 'S4 Normalize: Templating dynamic tokens while preserving variable stats...' });
  await new Promise((r) => setImmediate(r));

  emit?.({ stage: 'clustering', message: 'S5 Group: Fingerprinting and merging near-duplicates (Jaccard >= 0.85)...' });
  const preprocessing = runPreprocessingPipeline(input.rawBufferOrText, {
    filename: input.filename,
    defaultService: input.serviceName,
    topN: input.topN,
    windowOption: input.timeWindowOption,
    customStartMs: input.customStartMs ?? null,
    customEndMs: input.customEndMs ?? null,
  });

  if (preprocessing.metrics.processedLineCount === 0) {
    throw new Error(
      `All ${preprocessing.metrics.originalLineCount} log entries were excluded by the selected time window (${input.timeWindowOption}). Try widening the time window.`
    );
  }

  emit?.({ stage: 'compressing', message: 'S6 Compress: Building compact structured diagnostic payload...' });
  await new Promise((r) => setImmediate(r));

  emit?.({
    stage: 'counting_tokens',
    message: 'Measuring original vs compressed token footprint...',
  });

  const rawTextForTokens =
    typeof input.rawBufferOrText === 'string'
      ? input.rawBufferOrText
      : input.rawBufferOrText.toString('utf8');

  const settings = getSettings();
  const tokenStats = await countTokensWithGemini(
    rawTextForTokens,
    preprocessing.compressedLog,
    settings.modelName
  );
  preprocessing.metrics.originalTokens = tokenStats.originalTokens;
  preprocessing.metrics.compressedTokens = tokenStats.compressedTokens;
  preprocessing.metrics.tokenReductionPercent = tokenStats.tokenReductionPercent;
  preprocessing.metrics.tokenCountMethod = tokenStats.method;
  preprocessing.metrics.tokenCountNote = tokenStats.note;

  emit?.({
    stage: 'analyzing_ai',
    message: `Sending ${preprocessing.metrics.compressedTokens.toLocaleString()} compressed tokens to Gemini (${settings.modelName})...`,
    preprocessing,
  });

  const aiResult = await analyzeCompressedIncident({
    preprocessing,
    serviceName: input.serviceName,
    environment: input.environment,
    timeWindow: input.timeWindow,
    description: input.description,
    modelName: settings.modelName,
  });

  emit?.({
    stage: 'validating_output',
    message: aiResult.ok
      ? 'Validating structured JSON schema and ranking root causes...'
      : 'Recording preprocessing results and API failure details...',
  });

  const incidentId = `inc_${crypto.randomUUID().slice(0, 8)}`;
  const record: IncidentRecord = {
    id: incidentId,
    createdAt: new Date().toISOString(),
    serviceName: input.serviceName,
    environment: input.environment,
    timeWindow: input.timeWindow,
    timeWindowOption: input.timeWindowOption,
    description: input.description,
    topN: input.topN,
    status: aiResult.ok ? 'COMPLETED' : 'AI_FAILED',
    preprocessing,
    analysis: aiResult.ok ? aiResult.analysis : null,
    aiAnalysisTimeMs: aiResult.aiAnalysisTimeMs,
    checklistState: {},
    errorMessage: aiResult.ok ? null : aiResult.errorMessage,
    errorCode: aiResult.ok ? null : aiResult.errorCode,
  };

  emit?.({ stage: 'saving', message: 'Saving investigation record to SQLite history...' });
  saveIncident(record);
  purgeExpiredIncidents(settings.retentionDays);

  emit?.({
    stage: 'completed',
    message: aiResult.ok
      ? 'Investigation complete.'
      : 'Preprocessing completed, but AI analysis failed.',
    preprocessing,
    incident: record,
  });

  return record;
}

async function startServer() {
  const startupCheck = await verifyGeminiStartup();
  setStartupModelVerified(startupCheck.verified);
  console.log(`[Startup] ${startupCheck.message}`);

  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/overview', (_req, res) => {
    const incidents = listIncidents(200);
    const evalRuns = listEvaluationRuns(100);
    const settings = getSettings();

    const completedIncidents = incidents.filter((i) => i.status === 'COMPLETED');
    const avgProcessingMs =
      incidents.length > 0
        ? Number(
            (
              incidents.reduce((sum, i) => sum + i.preprocessing.metrics.processingTimeMs, 0) /
              incidents.length
            ).toFixed(1)
          )
        : 0;
    const avgAiMs =
      completedIncidents.length > 0
        ? Number(
            (
              completedIncidents.reduce((sum, i) => sum + i.aiAnalysisTimeMs, 0) /
              completedIncidents.length
            ).toFixed(0)
          )
        : 0;
    const avgTokenReduction =
      incidents.length > 0
        ? Number(
            (
              incidents.reduce(
                (sum, i) => sum + i.preprocessing.metrics.tokenReductionPercent,
                0
              ) / incidents.length
            ).toFixed(1)
          )
        : 0;

    // Latest run per scenario for Y-of-Z headline metric
    const latestPerScenario = new Map<string, typeof evalRuns[number]>();
    for (const run of evalRuns) {
      if (!latestPerScenario.has(run.scenarioId)) {
        latestPerScenario.set(run.scenarioId, run);
      }
    }
    const latestRuns = Array.from(latestPerScenario.values()).filter((r) => r.status !== 'ERROR');
    const latestPassed = latestRuns.filter((r) => r.status === 'SUCCESS').length;

    const nonErrorEvals = evalRuns.filter((r) => r.status !== 'ERROR');
    const successfulEvals = nonErrorEvals.filter((r) => r.status === 'SUCCESS');
    const benchmarkSuccessRate =
      nonErrorEvals.length > 0
        ? Number(((successfulEvals.length / nonErrorEvals.length) * 100).toFixed(1))
        : null;

    res.json({
      totalIncidents: incidents.length,
      completedAnalyses: completedIncidents.length,
      avgProcessingMs,
      avgAiMs,
      avgTokenReduction,
      benchmarkRunsCount: evalRuns.length,
      benchmarkSuccessRate,
      headlineSolvedCount: latestPassed,
      headlineTotalCount: latestRuns.length,
      recentIncidents: incidents.slice(0, 8),
      recentEvaluations: evalRuns.slice(0, 6),
      geminiConfigured: settings.geminiConfigured,
      modelName: settings.modelName,
      startupVerified: settings.startupVerified,
    });
  });

  // Streaming analysis endpoint (JSON body OR multipart file upload)
  app.post('/api/incidents/analyze-stream', upload.single('logFile'), async (req, res) => {
    const tempFilePath = req.file?.path;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (ev: PipelineProgressEvent) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    };

    try {
      sendEvent({ stage: 'validating', message: 'S1 Validate: Checking size, type, and binary safety...' });

      const rawBufferOrText: Buffer | string = tempFilePath
        ? readUploadedBufferSafely(tempFilePath)
        : String(req.body?.rawLogs ?? '');

      const settings = getSettings();
      const parsedMeta = AnalyzeMetadataSchema.safeParse({
        serviceName: req.body?.serviceName || 'application',
        environment: req.body?.environment || 'Production',
        timeWindow: req.body?.timeWindow || 'All logs',
        timeWindowOption: req.body?.timeWindowOption || 'all',
        customStartMs: req.body?.customStartMs ?? null,
        customEndMs: req.body?.customEndMs ?? null,
        description: req.body?.description || '',
        topN: req.body?.topN || settings.defaultTopN,
      });

      if (!parsedMeta.success) {
        sendEvent({
          stage: 'error',
          message: parsedMeta.error.issues[0]?.message || 'Invalid incident analysis request.',
          error: parsedMeta.error.issues[0]?.message || 'Validation failed',
          errorCode: 'VALIDATION_ERROR',
        });
        res.end();
        return;
      }

      await runFullInvestigationPipeline(
        {
          rawBufferOrText,
          filename: req.file?.originalname,
          serviceName: parsedMeta.data.serviceName,
          environment: parsedMeta.data.environment,
          timeWindow: parsedMeta.data.timeWindow,
          timeWindowOption: parsedMeta.data.timeWindowOption,
          customStartMs: parsedMeta.data.customStartMs,
          customEndMs: parsedMeta.data.customEndMs,
          description: parsedMeta.data.description,
          topN: parsedMeta.data.topN ?? settings.defaultTopN,
        },
        sendEvent
      );
      res.end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Investigation failed.';
      sendEvent({
        stage: 'error',
        message: msg,
        error: msg,
        errorCode: 'PIPELINE_ERROR',
      });
      res.end();
    } finally {
      cleanupTempFile(tempFilePath);
    }
  });

  // Non-streaming analysis endpoint
  app.post('/api/incidents/analyze', upload.single('logFile'), async (req, res) => {
    const tempFilePath = req.file?.path;
    try {
      const rawBufferOrText: Buffer | string = tempFilePath
        ? readUploadedBufferSafely(tempFilePath)
        : String(req.body?.rawLogs ?? '');

      const settings = getSettings();
      const parsedMeta = AnalyzeMetadataSchema.safeParse({
        serviceName: req.body?.serviceName || 'application',
        environment: req.body?.environment || 'Production',
        timeWindow: req.body?.timeWindow || 'All logs',
        timeWindowOption: req.body?.timeWindowOption || 'all',
        customStartMs: req.body?.customStartMs ?? null,
        customEndMs: req.body?.customEndMs ?? null,
        description: req.body?.description || '',
        topN: req.body?.topN || settings.defaultTopN,
      });

      if (!parsedMeta.success) {
        res.status(400).json({ error: parsedMeta.error.issues[0]?.message || 'Invalid request' });
        return;
      }

      const record = await runFullInvestigationPipeline({
        rawBufferOrText,
        filename: req.file?.originalname,
        serviceName: parsedMeta.data.serviceName,
        environment: parsedMeta.data.environment,
        timeWindow: parsedMeta.data.timeWindow,
        timeWindowOption: parsedMeta.data.timeWindowOption,
        customStartMs: parsedMeta.data.customStartMs,
        customEndMs: parsedMeta.data.customEndMs,
        description: parsedMeta.data.description,
        topN: parsedMeta.data.topN ?? settings.defaultTopN,
      });
      res.json(record);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to analyze logs.';
      res.status(400).json({ error: msg });
    } finally {
      cleanupTempFile(tempFilePath);
    }
  });

  app.post('/api/incidents/:id/retry-ai', async (req, res) => {
    const existing = getIncidentById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }

    const settings = getSettings();
    const aiResult = await analyzeCompressedIncident({
      preprocessing: existing.preprocessing,
      serviceName: existing.serviceName,
      environment: existing.environment,
      timeWindow: existing.timeWindow,
      description: existing.description,
      modelName: settings.modelName,
    });

    const updated: IncidentRecord = {
      ...existing,
      status: aiResult.ok ? 'COMPLETED' : 'AI_FAILED',
      analysis: aiResult.ok ? aiResult.analysis : null,
      aiAnalysisTimeMs: aiResult.aiAnalysisTimeMs,
      errorMessage: aiResult.ok ? null : aiResult.errorMessage,
      errorCode: aiResult.ok ? null : aiResult.errorCode,
    };
    saveIncident(updated);
    res.json(updated);
  });

  app.get('/api/incidents', (_req, res) => {
    res.json(listIncidents(100));
  });

  app.get('/api/incidents/:id', (req, res) => {
    const inc = getIncidentById(req.params.id);
    if (!inc) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    res.json(inc);
  });

  app.patch('/api/incidents/:id/checklist', (req, res) => {
    const schema = z.object({ checklistState: z.record(z.string(), z.boolean()) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid checklist payload.' });
      return;
    }
    const ok = updateIncidentChecklist(req.params.id, parsed.data.checklistState);
    if (!ok) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    res.json({ ok: true, checklistState: parsed.data.checklistState });
  });

  app.delete('/api/incidents/:id', (req, res) => {
    const ok = deleteIncident(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/incidents', (_req, res) => {
    const deletedCount = clearAllIncidents();
    res.json({ ok: true, deletedCount });
  });

  app.get('/api/evaluation/scenarios', (_req, res) => {
    res.json(getEvaluationScenarios());
  });

  app.get('/api/evaluation/scenarios/:id/sample', (req, res) => {
    const data = getScenarioLogs(req.params.id);
    if (!data) {
      res.status(404).json({ error: 'Scenario not found.' });
      return;
    }
    res.json(data);
  });

  app.get('/api/evaluation/runs', (_req, res) => {
    res.json(listEvaluationRuns(50));
  });

  app.post('/api/evaluation/run/:id', async (req, res) => {
    try {
      const run = await runEvaluationScenario(req.params.id);
      res.json(run);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to run evaluation scenario.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/evaluation/run-all', async (_req, res) => {
    const scenarios = getEvaluationScenarios();
    const runs = [];
    for (const s of scenarios) {
      runs.push(await runEvaluationScenario(s.id));
    }
    res.json(runs);
  });

  app.delete('/api/evaluation/runs', (_req, res) => {
    const deletedCount = clearEvaluationRuns();
    res.json({ ok: true, deletedCount });
  });

  app.get('/api/settings', (_req, res) => {
    res.json(getSettings());
  });

  app.put('/api/settings', (req, res) => {
    const schema = z.object({
      defaultTopN: z.coerce.number().int().min(3).max(30).optional(),
      retentionDays: z.coerce.number().int().min(1).max(365).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings values.' });
      return;
    }
    const updated = updateSettings(parsed.data);
    purgeExpiredIncidents(updated.retentionDays);
    res.json(updated);
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!req.path.startsWith('/api')) {
      next(err);
      return;
    }
    const msg = err instanceof Error ? err.message : 'Unexpected server error.';
    res.status(400).json({ error: msg });
  });

  const isProdMode =
    process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start';

  if (isProdMode) {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Incident Log Analyzer (${isProdMode ? 'production static' : 'dev vite'}) listening on http://0.0.0.0:${PORT}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
