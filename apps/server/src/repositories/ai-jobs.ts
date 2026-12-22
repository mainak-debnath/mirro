import type { AiKind, AiResult, AiStatus } from '@mirro/shared';
import type { Db } from '../db/index.js';

export interface AiJobRecord {
  id: string;
  boardId: string;
  userId: string;
  kind: AiKind;
  status: AiStatus;
  progress: number;
  message: string;
  result: AiResult | null;
  error: string | null;
}

export interface ClaimedJob {
  id: string;
  kind: AiKind;
  input: unknown;
}

interface Row {
  id: string;
  board_id: string;
  user_id: string;
  kind: AiKind;
  status: AiStatus;
  progress: number;
  message: string;
  result: AiResult | null;
  error: string | null;
}

const COLUMNS = 'id, board_id, user_id, kind, status, progress, message, result, error';

const toRecord = (r: Row): AiJobRecord => ({
  id: r.id,
  boardId: r.board_id,
  userId: r.user_id,
  kind: r.kind,
  status: r.status,
  progress: r.progress,
  message: r.message,
  result: r.result,
  error: r.error,
});

/** A running job that has not reported for this long is assumed to have been abandoned. */
const STALE_SECONDS = 60;
const MAX_ATTEMPTS = 3;

/**
 * The job queue. Claiming uses `FOR UPDATE SKIP LOCKED`, so several workers can poll at
 * once and each job still goes to exactly one of them.
 */
export class AiJobsRepository {
  constructor(private readonly db: Db) {}

  async create(input: {
    boardId: string;
    userId: string;
    kind: AiKind;
    input: unknown;
  }): Promise<AiJobRecord> {
    const rows = await this.db.query<Row>(
      `INSERT INTO ai_jobs (board_id, user_id, kind, input) VALUES ($1, $2, $3, $4::jsonb)
       RETURNING ${COLUMNS}`,
      [input.boardId, input.userId, input.kind, JSON.stringify(input.input)],
    );
    return toRecord(rows[0]!);
  }

  async find(jobId: string): Promise<AiJobRecord | null> {
    const rows = await this.db.query<Row>(`SELECT ${COLUMNS} FROM ai_jobs WHERE id = $1`, [jobId]);
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async countActive(boardId: string): Promise<number> {
    const rows = await this.db.query<{ n: string }>(
      `SELECT count(*) AS n FROM ai_jobs
        WHERE board_id = $1 AND status IN ('queued', 'running')
          AND updated_at > now() - interval '5 minutes'`,
      [boardId],
    );
    return Number(rows[0]!.n);
  }

  /** Hands the oldest waiting job to a worker, or returns null when there is none. */
  async claim(): Promise<ClaimedJob | null> {
    await this.db.query(
      `UPDATE ai_jobs SET status = 'failed', error = 'The facilitator stopped responding',
              updated_at = now()
        WHERE status = 'running' AND attempts >= $2
          AND updated_at < now() - make_interval(secs => $1)`,
      [STALE_SECONDS, MAX_ATTEMPTS],
    );
    const rows = await this.db.query<{ id: string; kind: AiKind; input: unknown }>(
      `UPDATE ai_jobs
          SET status = 'running', attempts = attempts + 1, updated_at = now(),
              message = 'Starting'
        WHERE id = (
          SELECT id FROM ai_jobs
           WHERE attempts < $2
             AND (status = 'queued'
                  OR (status = 'running' AND updated_at < now() - make_interval(secs => $1)))
           ORDER BY created_at
           LIMIT 1
           FOR UPDATE SKIP LOCKED)
        RETURNING id, kind, input`,
      [STALE_SECONDS, MAX_ATTEMPTS],
    );
    return rows[0] ?? null;
  }

  async reportProgress(jobId: string, progress: number, message: string): Promise<boolean> {
    const rows = await this.db.query(
      `UPDATE ai_jobs SET progress = $2, message = $3, updated_at = now()
        WHERE id = $1 AND status = 'running' RETURNING id`,
      [jobId, Math.max(0, Math.min(99, Math.round(progress))), message.slice(0, 200)],
    );
    return rows.length > 0;
  }

  async complete(jobId: string, result: unknown): Promise<boolean> {
    const rows = await this.db.query(
      `UPDATE ai_jobs SET status = 'done', progress = 100, message = 'Done',
              result = $2::jsonb, updated_at = now()
        WHERE id = $1 AND status = 'running' RETURNING id`,
      [jobId, JSON.stringify(result)],
    );
    return rows.length > 0;
  }

  async fail(jobId: string, error: string): Promise<boolean> {
    const rows = await this.db.query(
      `UPDATE ai_jobs SET status = 'failed', error = $2, message = 'Failed', updated_at = now()
        WHERE id = $1 AND status IN ('queued', 'running') RETURNING id`,
      [jobId, error.slice(0, 500)],
    );
    return rows.length > 0;
  }
}
