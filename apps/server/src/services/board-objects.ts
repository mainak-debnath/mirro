import {
  createObject,
  deleteObject,
  getObject,
  listObjects,
  patchObject,
  type BoardObject,
  type CreateObjectInput,
  type PatchObjectInput,
} from '@mirro/shared';
import * as Y from 'yjs';
import { AppError } from '../errors.js';
import type { RoomManager } from '../realtime/room-manager.js';
import type { BoardAccessService } from './board-access.js';

/** Origin tag for edits made through REST; they are forwarded to every connected browser. */
const REST_ORIGIN = Symbol('rest');

/**
 * Reads and edits a board's objects over REST.
 *
 * It does not touch the database directly. It borrows the same live Yjs document
 * the browsers are editing, so a REST edit is a normal CRDT update: it is saved,
 * merged with concurrent edits and pushed to every open canvas like any other.
 */
export class BoardObjectsService {
  constructor(
    private readonly rooms: RoomManager,
    private readonly access: BoardAccessService,
  ) {}

  async list(userId: string, boardId: string): Promise<BoardObject[]> {
    const doc = await this.docFor(userId, boardId, 'board:read');
    return listObjects(doc);
  }

  /**
   * The whole board as one Yjs update, for a browser that is about to open it. Fetching this
   * over plain HTTP lets a proxy compress it and lets it download while the websocket is still
   * connecting; the websocket then only has to send what changed in between.
   */
  async state(userId: string, boardId: string): Promise<Uint8Array> {
    const doc = await this.docFor(userId, boardId, 'board:read');
    return Y.encodeStateAsUpdate(doc);
  }

  async create(userId: string, boardId: string, input: CreateObjectInput): Promise<BoardObject> {
    const doc = await this.docFor(userId, boardId, 'board:edit');
    return createObject(doc, input, { origin: REST_ORIGIN });
  }

  async patch(
    userId: string,
    boardId: string,
    objectId: string,
    patch: PatchObjectInput,
  ): Promise<BoardObject> {
    const doc = await this.docFor(userId, boardId, 'board:edit');
    if (!patchObject(doc, objectId, patch, REST_ORIGIN))
      throw AppError.notFound('Object not found');
    return getObject(doc, objectId)!;
  }

  async remove(userId: string, boardId: string, objectId: string): Promise<void> {
    const doc = await this.docFor(userId, boardId, 'board:edit');
    if (!deleteObject(doc, objectId, REST_ORIGIN)) throw AppError.notFound('Object not found');
  }

  private async docFor(userId: string, boardId: string, action: 'board:read' | 'board:edit') {
    const { board } = await this.access.require(userId, boardId, action);
    const room = await this.rooms.get(board.id);
    // No browser may be connected; let the room be dropped again once it is idle.
    void this.rooms.release(board.id);
    return room.doc;
  }
}
