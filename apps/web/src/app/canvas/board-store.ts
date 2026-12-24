import {
  createObject,
  deleteObject,
  getObjectsMap,
  patchObject,
  type BoardObject,
  type CreateObjectInput,
  type PatchObjectInput,
  canUndoAiRun,
  getAiRunsMap,
  listAiRuns,
  recordAiRun,
  undoAiRun,
  type AiRun,
} from '@mirro/shared';
import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { prefetchBoardState } from './board-state';
import type { Point } from './geometry';

export type ConnectionStatus = 'connecting' | 'connected' | 'offline' | 'denied';

export interface PresenceUser {
  id: string;
  name: string;
  color: string;
}

export interface Presence {
  clientId: number;
  user: PresenceUser;
  cursor: Point | null;
}

export interface BoardStoreOptions {
  boardId: string;
  token: string;
  user: PresenceUser;
  /** Websocket base, e.g. `wss://host/ws`. */
  wsUrl: string;
}

/** Server close codes that mean "do not retry" (see apps/server/src/routes/realtime.ts). */
const DENIED_CODES = new Set([4401, 4404]);

/**
 * The browser's copy of one board.
 *
 * It owns the Yjs document and keeps it in sync three ways: with the server over a
 * websocket, with IndexedDB so edits survive reloads and work offline, and with a
 * plain in-memory cache that the renderer reads. Nothing here knows about Angular
 * or the canvas, which keeps it easy to test and reuse.
 *
 * Every edit made by this user is tagged with `localOrigin`. The undo manager only
 * tracks that origin, so Ctrl+Z reverses your own edits and never anyone else's.
 */
export class BoardStore {
  readonly doc = new Y.Doc();
  /** Tag for this user's edits; the undo manager tracks only this origin. */
  readonly localOrigin = { source: 'local-user' };

  private readonly objectsMap = getObjectsMap(this.doc);
  private readonly cache = new Map<string, BoardObject>();
  private sorted: BoardObject[] = [];
  private sortedStale = true;

  private readonly provider: WebsocketProvider;
  private readonly persistence: IndexeddbPersistence;
  readonly undoManager: Y.UndoManager;

  private readonly listeners = new Set<() => void>();
  private status: ConnectionStatus = 'connecting';
  private synced = false;
  private localLoaded = false;
  private prefetched = false;
  private destroyed = false;
  private readonly onBrowserOnline = () => this.provider.connect();

  constructor(private readonly options: BoardStoreOptions) {
    // `captureTimeout` is huge on purpose: edits merge into one undo step until
    // `stopCapturing()` is called, which the canvas does at the start of each gesture.
    this.undoManager = new Y.UndoManager(this.objectsMap, {
      trackedOrigins: new Set([this.localOrigin]),
      captureTimeout: 1_000_000_000,
    });
    this.undoManager.on('stack-item-added', () => this.emit());
    this.undoManager.on('stack-item-popped', () => this.emit());

    this.objectsMap.observeDeep((events) => this.applyEvents(events));
    getAiRunsMap(this.doc).observe(() => this.emit());

    this.persistence = new IndexeddbPersistence(`mirro-board-${options.boardId}`, this.doc);
    void this.persistence.whenSynced.then(() => {
      this.localLoaded = true;
      this.emit();
    });

    this.provider = new WebsocketProvider(options.wsUrl, options.boardId, this.doc, {
      params: { token: options.token },
    });
    this.provider.on('status', ({ status }: { status: string }) => {
      if (this.status === 'denied') return;
      if (status === 'connected') this.status = 'connected';
      else this.status = this.isReady ? 'offline' : 'connecting';
      this.emit();
    });
    this.provider.on('sync', (isSynced: boolean) => {
      this.synced = isSynced;
      this.emit();
    });
    this.provider.on('connection-close', (event: CloseEvent | null) => {
      if (event && DENIED_CODES.has(event.code)) {
        this.status = 'denied';
        this.provider.disconnect();
        this.emit();
      }
    });
    window.addEventListener('online', this.onBrowserOnline);

    this.provider.awareness.setLocalStateField('user', options.user);
    this.provider.awareness.setLocalStateField('cursor', null);

    // Start downloading the board now, while the websocket is still connecting.
    void prefetchBoardState(
      this.doc,
      { url: `/api/boards/${options.boardId}/state`, token: options.token },
      (...args) => fetch(...args),
      () => this.destroyed,
    ).then((ok) => {
      if (!ok) return;
      this.prefetched = true;
      this.emit();
    });
  }

  // ---- change notification -------------------------------------------------

  /** Subscribes to any change (edits, presence, connection). Returns an unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  // ---- reading -------------------------------------------------------------

  get connectionStatus(): ConnectionStatus {
    return this.status;
  }

  /** True once there is something to show: the server copy (by download or socket), or the one saved on this device. */
  get isReady(): boolean {
    return this.synced || this.localLoaded || this.prefetched;
  }

  get count(): number {
    return this.cache.size;
  }

  get(id: string): BoardObject | undefined {
    return this.cache.get(id);
  }

  /** All objects in drawing order: frames at the back, then oldest to newest. */
  objects(): readonly BoardObject[] {
    if (this.sortedStale) {
      this.sorted = [...this.cache.values()].sort(compareDrawOrder);
      this.sortedStale = false;
    }
    return this.sorted;
  }

  // ---- editing (every method tags the change as this user's) ----------------

  /** Runs several edits as one atomic change, which is also one undo step. */
  transact(fn: () => void): void {
    this.doc.transact(fn, this.localOrigin);
  }

  create(input: CreateObjectInput): BoardObject {
    return createObject(
      this.doc,
      { ...input, z: input.z ?? nextZ() },
      { origin: this.localOrigin },
    );
  }

  patch(id: string, patch: PatchObjectInput): void {
    patchObject(this.doc, id, patch, this.localOrigin);
  }

  /** Deletes objects, plus any connector attached to one of them. */
  remove(ids: Iterable<string>): void {
    const doomed = new Set(ids);
    for (const object of this.cache.values()) {
      if (
        object.type === 'connector' &&
        (doomed.has(object.fromId ?? '') || doomed.has(object.toId ?? ''))
      ) {
        doomed.add(object.id);
      }
    }
    this.transact(() => {
      for (const id of doomed) deleteObject(this.doc, id, this.localOrigin);
    });
  }

  // ---- AI results that anyone can take back ---------------------------------

  /** Notes that an AI result was put on the board, so any editor can undo it. */
  recordAiRun(run: AiRun): void {
    recordAiRun(this.doc, run, this.localOrigin);
  }

  /** Every AI result that is recent and still on the board, newest first. */
  undoableAiRuns(maxAgeMs: number, now = Date.now()): AiRun[] {
    return listAiRuns(this.doc)
      .filter((run) => now - run.at <= maxAgeMs && canUndoAiRun(this.doc, run))
      .reverse();
  }

  /** The newest AI result that is recent and still on the board, if any. */
  latestUndoableAiRun(maxAgeMs: number, now = Date.now()): AiRun | null {
    return this.undoableAiRuns(maxAgeMs, now)[0] ?? null;
  }

  /** Takes an AI result off the board, whoever asked for it. Ctrl+Z brings it back. */
  undoAiRun(run: AiRun): boolean {
    return this.undoAiRuns([run]) > 0;
  }

  /** Takes several AI results off together, newest first. Returns how many came off. */
  undoAiRuns(runs: AiRun[]): number {
    this.undoManager.stopCapturing();
    let done = 0;
    for (const run of [...runs].sort((a, b) => b.at - a.at)) {
      if (undoAiRun(this.doc, run, this.localOrigin)) done++;
    }
    this.undoManager.stopCapturing();
    return done;
  }

  // ---- undo / redo ---------------------------------------------------------

  /** Starts a new undo step; later edits will not merge into earlier ones. */
  stopCapturing(): void {
    this.undoManager.stopCapturing();
  }

  undo(): void {
    this.undoManager.stopCapturing();
    this.undoManager.undo();
  }

  redo(): void {
    this.undoManager.stopCapturing();
    this.undoManager.redo();
  }

  get canUndo(): boolean {
    return this.undoManager.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.undoManager.redoStack.length > 0;
  }

  // ---- presence ------------------------------------------------------------

  setCursor(point: Point | null): void {
    this.provider.awareness.setLocalStateField('cursor', point);
  }

  /** Everyone else on the board, one entry per open tab. */
  presence(): Presence[] {
    const result: Presence[] = [];
    this.provider.awareness.getStates().forEach((state, clientId) => {
      if (clientId === this.doc.clientID || !state['user']) return;
      result.push({
        clientId,
        user: state['user'] as PresenceUser,
        cursor: (state['cursor'] as Point | null) ?? null,
      });
    });
    return result;
  }

  /** Re-renders when anyone's cursor moves or someone joins or leaves. */
  onPresenceChange(listener: () => void): void {
    this.provider.awareness.on('change', listener);
  }

  destroy(): void {
    this.destroyed = true;
    window.removeEventListener('online', this.onBrowserOnline);
    this.listeners.clear();
    this.provider.awareness.setLocalState(null);
    this.provider.destroy();
    void this.persistence.destroy();
    this.undoManager.destroy();
    this.doc.destroy();
  }

  // ---- keeping the cache in step with the document --------------------------

  private applyEvents(events: Y.YEvent<Y.AbstractType<unknown>>[]): void {
    for (const event of events) {
      if (event.target === this.objectsMap) {
        for (const [id, change] of (event as Y.YMapEvent<unknown>).changes.keys) {
          if (change.action === 'delete') this.cache.delete(id);
          else this.refresh(id);
        }
        this.sortedStale = true;
      } else {
        const id = event.path[0];
        if (typeof id === 'string') this.refresh(id);
        const changed = (event as Y.YMapEvent<unknown>).keysChanged;
        if (changed?.has('z') || changed?.has('type')) this.sortedStale = true;
      }
    }
    this.emit();
  }

  private refresh(id: string): void {
    const map = this.objectsMap.get(id);
    if (!map) return;
    const fresh = { ...(map.toJSON() as Omit<BoardObject, 'id'>), id } as BoardObject;
    const existing = this.cache.get(id);
    if (!existing) {
      this.cache.set(id, fresh);
      return;
    }
    // Update in place: the sorted draw list holds the same object, so replacing it
    // would leave the renderer drawing the old position until the next re-sort.
    for (const key of Object.keys(existing)) {
      if (!(key in fresh)) delete (existing as unknown as Record<string, unknown>)[key];
    }
    Object.assign(existing, fresh);
  }
}

/** Frames sit behind everything else; within each group, order by `z` then id. */
function compareDrawOrder(a: BoardObject, b: BoardObject): number {
  const frameDiff = Number(b.type === 'frame') - Number(a.type === 'frame');
  if (frameDiff !== 0) return frameDiff;
  const za = a.z ?? '';
  const zb = b.z ?? '';
  if (za !== zb) return za < zb ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}

let zCounter = 0;

/** A string that sorts after every earlier one, so new objects land on top. */
function nextZ(): string {
  zCounter = (zCounter + 1) % 1296;
  return `${Date.now().toString(36).padStart(9, '0')}${zCounter.toString(36).padStart(2, '0')}`;
}
