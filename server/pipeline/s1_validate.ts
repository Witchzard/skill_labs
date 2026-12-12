import path from 'node:path';
import type { StageMetric } from '../../shared/types.ts';

export const ALLOWED_LOG_EXTENSIONS = new Set(['.log', '.txt', '.json']);

export function getMaxUploadBytes(): number {
  const mb = Number(process.env.MAX_UPLOAD_MB || 10);
  const safeMb = Number.isFinite(mb) && mb > 0 ? Math.min(mb, 100) : 10;
  return Math.floor(safeMb * 1024 * 1024);
}

export interface ValidationStageResult {
  text: string;
  byteLength: number;
  lineCount: number;
  metrics: StageMetric;
}

/**
 * S1 Validate: checks file extension (if provided), byte size limit,
 * non-empty content, and rejects binary payloads (null bytes) without
 * echoing any raw log content in errors.
 */
export function validateLogInput(
  input: Buffer | string,
  options: { filename?: string; maxBytes?: number } = {}
): ValidationStageResult {
  const started = performance.now();
  const maxBytes = options.maxBytes ?? getMaxUploadBytes();

  if (options.filename) {
    const ext = path.extname(options.filename).toLowerCase();
    if (!ALLOWED_LOG_EXTENSIONS.has(ext)) {
      throw new Error(
        `Unsupported file extension "${ext || 'none'}". Allowed formats: .log, .txt, .json.`
      );
    }
  }

  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  if (buf.byteLength === 0) {
    throw new Error('Log input is empty.');
  }

  if (buf.byteLength > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(1);
    const actualMb = (buf.byteLength / (1024 * 1024)).toFixed(2);
    throw new Error(
      `Log payload size (${actualMb} MB) exceeds the ${maxMb} MB limit.`
    );
  }

  // Reject binary payloads (null byte check)
  if (buf.includes(0)) {
    throw new Error(
      'Binary content detected (null bytes present). Upload UTF-8 plain text or JSON logs only.'
    );
  }

  const text = buf.toString('utf8');
  if (text.trim().length === 0) {
    throw new Error('Log input contains only whitespace.');
  }

  const nonEmptyLines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0).length;

  return {
    text,
    byteLength: buf.byteLength,
    lineCount: nonEmptyLines,
    metrics: {
      stage: 'S1_VALIDATE',
      label: 'Validate Input',
      durationMs: Number((performance.now() - started).toFixed(2)),
      inCount: nonEmptyLines,
      outCount: nonEmptyLines,
    },
  };
}
