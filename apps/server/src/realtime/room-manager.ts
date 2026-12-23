import type { BoardDocumentsRepository } from '../repositories/board-documents.js';
import { Room, type RoomOptions } from './room.js';

export interface RoomManagerOptions extends Partial<RoomOptions> {
  /** How long an unused room stays in memory before it is compacted and dropped. */
  idleMs?: number;
  /** At most this many unused rooms stay in memory; the longest-idle one is dropped first. */
  maxIdleRooms?: number;
}

/**
 * Keeps at most one live Room per board. Rooms are created on first use, loaded
 * from the database, and dropped after they have sat unused for `idleMs`.
 */
export class RoomManager {
  private readonly rooms = new Map<string, Promise<Room>>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly idleMs: number;
  private readonly maxIdleRooms: number;
  private readonly roomOptions: RoomOptions;

  constructor(
    private readonly repo: BoardDocumentsRepository,
    options: RoomManagerOptions = {},
  ) {
    this.idleMs = options.idleMs ?? 5 * 60_000;
    this.maxIdleRooms = options.maxIdleRooms ?? 10;
    this.roomOptions = {
      compactEvery: options.compactEvery ?? 100,
      onError: options.onError ?? ((error) => console.error('room persistence failed', error)),
      onCompact: options.onCompact,
    };
  }

  /** Returns the live room for a board, loading it if needed. */
  get(boardId: string): Promise<Room> {
    this.cancelIdleTimer(boardId);
    let room = this.rooms.get(boardId);
    if (!room) {
      const created = new Room(boardId, this.repo, this.roomOptions);
      room = created.load().then(() => created);
      this.rooms.set(boardId, room);
      // A failed load must not poison the cache.
      room.catch(() => this.rooms.delete(boardId));
    }
    return room;
  }

  /** Call when a user of the room goes away; drops the room if nobody is left. */
  async release(boardId: string): Promise<void> {
    const room = await this.rooms.get(boardId);
    if (!room || room.clients.size > 0) return;
    this.cancelIdleTimer(boardId);
    const timer = setTimeout(() => void this.evict(boardId), this.idleMs);
    timer.unref();
    this.timers.set(boardId, timer);
    // A warm room opens instantly, but memory is limited: keep only the most recently used ones.
    if (this.timers.size > this.maxIdleRooms) {
      const oldest = this.timers.keys().next().value;
      if (oldest !== undefined) {
        clearTimeout(this.timers.get(oldest));
        void this.evict(oldest);
      }
    }
  }

  private async evict(boardId: string): Promise<void> {
    this.timers.delete(boardId);
    const room = await this.rooms.get(boardId);
    if (!room || room.clients.size > 0) return;
    this.rooms.delete(boardId);
    await room.flushAndCompact();
    room.destroy();
  }

  private cancelIdleTimer(boardId: string): void {
    const timer = this.timers.get(boardId);
    if (timer) clearTimeout(timer);
    this.timers.delete(boardId);
  }

  /** Saves and compacts every live room. Called when the server shuts down. */
  async shutdown(): Promise<void> {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    const rooms = await Promise.all(this.rooms.values());
    this.rooms.clear();
    await Promise.all(rooms.map((room) => room.flushAndCompact()));
    rooms.forEach((room) => room.destroy());
  }
}
