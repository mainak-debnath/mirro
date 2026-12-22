import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import type { BoardDocumentsRepository } from '../repositories/board-documents.js';

/** First byte of every websocket message: which sub-protocol it belongs to. */
export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;

/** Origin tag for updates replayed from storage, which must not be saved again. */
export const LOAD_ORIGIN = Symbol('load');

/** Something a room can push bytes to (one connected browser). */
export interface RoomClient {
  send(data: Uint8Array): void;
}

export interface RoomOptions {
  /** Fold the update log into a snapshot after this many updates. */
  compactEvery: number;
  onError: (error: unknown) => void;
  /** Called after each compaction with the full state, e.g. to keep a history point. */
  onCompact?: (boardId: string, state: Uint8Array) => Promise<void>;
}

/**
 * One live board: its Yjs document in memory, the browsers connected to it, and
 * the bookkeeping that keeps the database copy up to date.
 *
 * Every change to the document, whether it came from a browser, a REST call or
 * the AI worker, passes through the single `update` handler below. That handler
 * (1) saves the change and (2) forwards it to every other connected browser, so
 * all paths behave identically.
 */
export class Room {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  readonly clients = new Set<RoomClient>();

  private updatesSinceSnapshot = 0;
  private lastSavedId = 0;
  /** Saves run strictly one after another so the log keeps the order of edits. */
  private queue: Promise<void> = Promise.resolve();

  constructor(
    readonly boardId: string,
    private readonly repo: BoardDocumentsRepository,
    private readonly options: RoomOptions,
  ) {
    // The server never shows itself in the presence list.
    this.awareness.setLocalState(null);

    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === LOAD_ORIGIN) return;
      this.enqueue(() => this.save(update));
      this.broadcastUpdate(update, origin);
    });

    this.awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const changed = [...added, ...updated, ...removed];
        const message = encoding.createEncoder();
        encoding.writeVarUint(message, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          message,
          awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed),
        );
        this.broadcast(encoding.toUint8Array(message), origin);
      },
    );
  }

  /** Rebuilds the document from storage. Call once, before anyone connects. */
  async load(): Promise<void> {
    const stored = await this.repo.load(this.boardId);
    this.doc.transact(() => {
      if (stored.snapshot) Y.applyUpdate(this.doc, stored.snapshot, LOAD_ORIGIN);
      for (const update of stored.updates) Y.applyUpdate(this.doc, update, LOAD_ORIGIN);
    }, LOAD_ORIGIN);
    this.lastSavedId = stored.lastUpdateId;
    this.updatesSinceSnapshot = stored.updates.length;
  }

  /** Sends bytes to every client except the one that caused the change. */
  private broadcast(message: Uint8Array, except?: unknown): void {
    for (const client of this.clients) {
      if (client !== except) client.send(message);
    }
  }

  private broadcastUpdate(update: Uint8Array, origin: unknown): void {
    const message = encoding.createEncoder();
    encoding.writeVarUint(message, MESSAGE_SYNC);
    syncProtocol.writeUpdate(message, update);
    this.broadcast(encoding.toUint8Array(message), origin);
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue.then(task).catch(this.options.onError);
  }

  private async save(update: Uint8Array): Promise<void> {
    this.lastSavedId = await this.repo.appendUpdate(this.boardId, update);
    this.updatesSinceSnapshot += 1;
    if (this.updatesSinceSnapshot >= this.options.compactEvery) await this.writeSnapshot();
  }

  /**
   * Replaces the update log with one snapshot of the current document. The
   * snapshot is recorded as covering updates up to `lastSavedId`; any update
   * saved after that stays in the log, and re-applying an update the snapshot
   * already contains is harmless because Yjs updates are idempotent.
   */
  private async writeSnapshot(): Promise<void> {
    const state = Y.encodeStateAsUpdate(this.doc);
    await this.repo.saveSnapshot(this.boardId, state, this.lastSavedId);
    this.updatesSinceSnapshot = 0;
    await this.options.onCompact?.(this.boardId, state);
  }

  /** Waits for pending saves, then compacts. Used when a room goes idle and on shutdown. */
  async flushAndCompact(): Promise<void> {
    this.enqueue(async () => {
      if (this.updatesSinceSnapshot > 0) await this.writeSnapshot();
    });
    await this.queue;
  }

  /** Waits until every edit made so far has been written to the database. */
  flush(): Promise<void> {
    return this.queue;
  }

  destroy(): void {
    this.awareness.destroy();
    this.doc.destroy();
    this.clients.clear();
  }
}
