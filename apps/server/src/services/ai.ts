import {
  RESULT_SCHEMAS,
  listObjects,
  type AiJob,
  type BoardObject,
  type CreateAiJobInput,
  type CritiqueResult,
} from '@mirro/shared';
import { AppError } from '../errors.js';
import type { RoomManager } from '../realtime/room-manager.js';
import type { AiJobRecord, AiJobsRepository, ClaimedJob } from '../repositories/ai-jobs.js';
import type { CommentsRepository } from '../repositories/comments.js';
import type { BoardAccessService } from './board-access.js';
import type { BoardVersionService } from './board-versions.js';

/** The account that authors critique comments; created by migration 008. */
export const FACILITATOR_ID = '00000000-0000-4000-8000-00000000fac1';

const MAX_ACTIVE_PER_BOARD = 3;
const MAX_CRITIQUE_NODES = 80;
const MAX_SUMMARY_ITEMS = 300;
const TEXT_TYPES = new Set(['sticky', 'text', 'rect', 'ellipse', 'frame']);

const toJob = (r: AiJobRecord): AiJob => ({
  id: r.id,
  boardId: r.boardId,
  kind: r.kind,
  status: r.status,
  progress: r.progress,
  message: r.message,
  result: r.result,
  error: r.error,
});

/**
 * Creates AI jobs from what is on the board, and takes results back from the worker.
 *
 * The worker only receives text and returns JSON. Turning that JSON into shapes is
 * done by the browser that asked, as one edit of its own, so it is synced to everyone
 * and undoable by that person. Before queuing, the board is saved as a history point,
 * so the whole change can also be rolled back from version history.
 */
export class AiService {
  constructor(
    private readonly jobs: AiJobsRepository,
    private readonly rooms: RoomManager,
    private readonly access: BoardAccessService,
    private readonly versions: BoardVersionService,
    private readonly comments: CommentsRepository,
  ) {}

  // ---- called by signed-in users ------------------------------------------------

  async createJob(userId: string, boardId: string, request: CreateAiJobInput): Promise<AiJob> {
    const { board } = await this.access.require(userId, boardId, 'board:edit');
    if ((await this.jobs.countActive(board.id)) >= MAX_ACTIVE_PER_BOARD) {
      throw AppError.conflict('The facilitator is busy with other requests on this board');
    }

    const objects = await this.boardObjects(board.id);
    const input = this.buildInput(request, objects);

    await this.versions.capture(board.id, `Before AI ${request.kind}`, 'auto', userId);
    const job = await this.jobs.create({
      boardId: board.id,
      userId,
      kind: request.kind,
      input,
    });
    return toJob(job);
  }

  async getJob(userId: string, boardId: string, jobId: string): Promise<AiJob> {
    const { board } = await this.access.require(userId, boardId, 'board:read');
    const job = await this.jobs.find(jobId);
    if (!job || job.boardId !== board.id) throw AppError.notFound('Job not found');
    return toJob(job);
  }

  // ---- called by the worker -----------------------------------------------------

  claim(): Promise<ClaimedJob | null> {
    return this.jobs.claim();
  }

  async progress(jobId: string, progress: number, message: string): Promise<void> {
    if (!(await this.jobs.reportProgress(jobId, progress, message))) {
      throw AppError.conflict('Job is not running');
    }
  }

  async complete(jobId: string, result: unknown): Promise<void> {
    const job = await this.jobs.find(jobId);
    if (!job) throw AppError.notFound('Job not found');
    const parsed = RESULT_SCHEMAS[job.kind].safeParse(result);
    if (!parsed.success) {
      await this.jobs.fail(jobId, 'The facilitator returned an answer in the wrong shape');
      throw AppError.badRequest('Result does not match the expected shape');
    }
    if (job.kind === 'cluster') await this.checkClusterIds(job, parsed.data);
    if (!(await this.jobs.complete(jobId, parsed.data))) {
      throw AppError.conflict('Job is not running');
    }
    if (job.kind === 'critique') await this.postCritique(job, parsed.data as CritiqueResult);
  }

  async fail(jobId: string, error: string): Promise<void> {
    await this.jobs.fail(jobId, error);
  }

  // ---- helpers --------------------------------------------------------------------

  private async boardObjects(boardId: string): Promise<BoardObject[]> {
    const room = await this.rooms.get(boardId);
    try {
      return listObjects(room.doc);
    } finally {
      void this.rooms.release(boardId);
    }
  }

  private buildInput(request: CreateAiJobInput, objects: BoardObject[]): unknown {
    switch (request.kind) {
      case 'cluster': {
        const wanted = new Set(request.objectIds);
        const notes = objects
          .filter((o) => wanted.has(o.id) && o.type === 'sticky' && o.text.trim())
          .map((o) => ({ id: o.id, text: o.text.trim() }));
        if (notes.length < 2) {
          throw AppError.badRequest('Select at least two sticky notes that have text');
        }
        return { notes };
      }
      case 'diagram':
        return { prompt: request.prompt };
      case 'critique': {
        const wanted = request.objectIds?.length ? new Set(request.objectIds) : null;
        const inScope = objects.filter((o) => !wanted || wanted.has(o.id));
        const nodes = inScope
          .filter((o) => o.type !== 'connector' && o.type !== 'frame' && o.text.trim())
          .slice(0, MAX_CRITIQUE_NODES)
          .map((o) => ({ id: o.id, type: o.type, text: o.text.trim().slice(0, 120) }));
        if (nodes.length < 2) {
          throw AppError.badRequest('Add at least two labelled shapes to get a design review');
        }
        const ids = new Set(nodes.map((n) => n.id));
        const edges = inScope
          .filter((o) => o.type === 'connector' && o.fromId && o.toId)
          .filter((o) => ids.has(o.fromId!) && ids.has(o.toId!))
          .map((o) => ({ from: o.fromId!, to: o.toId! }));
        return { nodes, edges };
      }
      case 'summary': {
        const items = objects
          .filter((o) => TEXT_TYPES.has(o.type) && o.text.trim())
          .slice(0, MAX_SUMMARY_ITEMS)
          .map((o) => ({ type: o.type, text: o.text.trim() }));
        if (items.length === 0)
          throw AppError.badRequest('There is nothing on the board to summarise');
        return { items };
      }
    }
  }

  /**
   * Writes a review as ordinary comments from the facilitator account. Comments that point
   * at a shape that no longer exists are kept, but become comments on the whole board.
   */
  private async postCritique(job: AiJobRecord, result: CritiqueResult): Promise<void> {
    const known = new Set((await this.boardObjects(job.boardId)).map((o) => o.id));
    for (const item of result.comments) {
      const objectId = item.objectId && known.has(item.objectId) ? item.objectId : null;
      await this.comments.create({
        boardId: job.boardId,
        objectId,
        authorId: FACILITATOR_ID,
        body: item.text,
      });
    }
  }

  /** Themes may only mention notes that were actually sent; unknown ids are dropped. */
  private async checkClusterIds(job: AiJobRecord, result: unknown): Promise<void> {
    const themes = (result as { themes: { noteIds: string[] }[] }).themes;
    const objects = await this.boardObjects(job.boardId);
    const known = new Set(objects.map((o) => o.id));
    for (const theme of themes) theme.noteIds = theme.noteIds.filter((id) => known.has(id));
  }
}
