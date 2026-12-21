import { can, type Role } from '@mirro/shared';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import type { WebSocket } from 'ws';
import { MESSAGE_AWARENESS, MESSAGE_SYNC, type Room, type RoomClient } from './room.js';

/** Sub-types inside a sync message (y-protocols). Only step 1 is a pure read request. */
const SYNC_STEP_1 = 0;

/**
 * One browser's websocket attached to one room.
 *
 * This is where roles are enforced for realtime: the browser may always ask for
 * the document (sync step 1) and share its cursor (awareness), but any message
 * that would change the document is silently dropped unless the user's role
 * allows editing. A viewer who tampers with the client still cannot write.
 */
export class Connection implements RoomClient {
  private readonly awarenessIds = new Set<number>();

  constructor(
    private readonly socket: WebSocket,
    private readonly room: Room,
    private role: Role,
  ) {
    room.clients.add(this);

    // Remember which cursors this socket owns so they vanish when it leaves.
    room.awareness.on(
      'update',
      ({ added, removed }: { added: number[]; removed: number[] }, origin: unknown) => {
        if (origin !== this) return;
        added.forEach((id) => this.awarenessIds.add(id));
        removed.forEach((id) => this.awarenessIds.delete(id));
      },
    );

    this.sendSyncStep1();
    this.sendAwarenessSnapshot();
  }

  setRole(role: Role): void {
    this.role = role;
  }

  send(data: Uint8Array): void {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(data);
  }

  /** Handles one incoming message. Malformed messages are ignored, never fatal. */
  handleMessage(raw: Uint8Array): void {
    try {
      const decoder = decoding.createDecoder(raw);
      const type = decoding.readVarUint(decoder);

      if (type === MESSAGE_SYNC) this.handleSync(decoder);
      else if (type === MESSAGE_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(
          this.room.awareness,
          decoding.readVarUint8Array(decoder),
          this,
        );
      }
    } catch {
      // A garbled message from one client must not take the room down.
    }
  }

  private handleSync(decoder: decoding.Decoder): void {
    const subType = decoding.peekVarUint(decoder);
    if (subType !== SYNC_STEP_1 && !can(this.role, 'board:edit')) return;

    const reply = encoding.createEncoder();
    encoding.writeVarUint(reply, MESSAGE_SYNC);
    // Applies the update to the doc with this connection as origin, so the room
    // forwards it to everyone else but not back to the sender.
    syncProtocol.readSyncMessage(decoder, reply, this.room.doc, this);
    if (encoding.length(reply) > 1) this.send(encoding.toUint8Array(reply));
  }

  private sendSyncStep1(): void {
    const message = encoding.createEncoder();
    encoding.writeVarUint(message, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(message, this.room.doc);
    this.send(encoding.toUint8Array(message));
  }

  private sendAwarenessSnapshot(): void {
    const ids = [...this.room.awareness.getStates().keys()];
    if (ids.length === 0) return;
    const message = encoding.createEncoder();
    encoding.writeVarUint(message, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(
      message,
      awarenessProtocol.encodeAwarenessUpdate(this.room.awareness, ids),
    );
    this.send(encoding.toUint8Array(message));
  }

  /** Detaches from the room and removes this socket's cursors for everyone else. */
  dispose(): void {
    this.room.clients.delete(this);
    awarenessProtocol.removeAwarenessStates(this.room.awareness, [...this.awarenessIds], null);
  }
}
