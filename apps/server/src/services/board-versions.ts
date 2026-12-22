import { listObjects, replaceObjects } from '@mirro/shared';
import * as Y from 'yjs';
import { AppError } from '../errors.js';
import type { RoomManager } from '../realtime/room-manager.js';
import type { BoardVersionsRepository, VersionSummary } from '../repositories/board-versions.js';
import type { BoardAccessService } from './board-access.js';

/** Origin tag for edits made by a restore; forwarded to every connected browser. */
const RESTORE_ORIGIN = Symbol('restore');

const MAX_LABEL = 80;

/**
 * Version history: save named copies of a board and bring an old one back.
 *
 * A version is the board's whole Yjs state at one moment. Restoring does not
 * swap the document; it applies the difference as a normal CRDT edit, so every
 * open canvas updates live and the history before the restore is kept.
 */
export class BoardVersionService {
  constructor(
    private readonly versions: BoardVersionsRepository,
    private readonly rooms: RoomManager,
    private readonly access: BoardAccessService,
  ) {}

  async list(userId: string, boardId: string): Promise<VersionSummary[]> {
    const { board } = await this.access.require(userId, boardId, 'board:read');
    return this.versions.list(board.id);
  }

  async save(userId: string, boardId: string, label?: string): Promise<{ id: number }> {
    const { board } = await this.access.require(userId, boardId, 'board:edit');
    const name =
      label?.trim() || `Version ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
    const id = await this.capture(board.id, name.slice(0, MAX_LABEL), 'manual', userId);
    return { id };
  }

  /** Records the board as it is now; also used for automatic history points. */
  async capture(
    boardId: string,
    label: string,
    kind: 'manual' | 'auto',
    userId: string | null,
  ): Promise<number> {
    const room = await this.rooms.get(boardId);
    try {
      return await this.record(
        boardId,
        label,
        kind,
        userId,
        Y.encodeStateAsUpdate(room.doc),
        room.doc,
      );
    } finally {
      void this.rooms.release(boardId);
    }
  }

  /** Stores already-encoded state, for callers (like compaction) that hold it. */
  async recordState(boardId: string, label: string, state: Uint8Array): Promise<void> {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    await this.record(boardId, label, 'auto', null, state, doc);
    doc.destroy();
  }

  async restore(userId: string, boardId: string, versionId: number): Promise<void> {
    const { board } = await this.access.require(userId, boardId, 'board:restore');
    const data = await this.versions.getData(board.id, versionId);
    if (!data) throw AppError.notFound('Version not found');

    const old = new Y.Doc();
    Y.applyUpdate(old, data);
    const target = listObjects(old);
    old.destroy();

    const room = await this.rooms.get(board.id);
    try {
      // Keep a way back: the board as it is just before the restore.
      await this.record(
        board.id,
        'Before restore',
        'auto',
        userId,
        Y.encodeStateAsUpdate(room.doc),
        room.doc,
      );
      replaceObjects(room.doc, target, RESTORE_ORIGIN);
    } finally {
      void this.rooms.release(board.id);
    }
  }

  private record(
    boardId: string,
    label: string,
    kind: 'manual' | 'auto',
    userId: string | null,
    state: Uint8Array,
    doc: Y.Doc,
  ): Promise<number> {
    return this.versions.create({
      boardId,
      label,
      kind,
      createdBy: userId,
      objectCount: listObjects(doc).length,
      data: state,
    });
  }
}
