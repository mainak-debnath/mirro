import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import WebSocket from 'ws';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;

/**
 * A stand-in for a browser: a Yjs document kept in sync with the server over a
 * real websocket, speaking the same protocol the web client will use. Tests drive
 * several of these at once to exercise concurrent editing for real.
 */
export class TestSyncClient {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  readonly socket: WebSocket;
  readonly synced: Promise<void>;
  readonly closed: Promise<number>;

  constructor(baseUrl: string, boardId: string, token: string) {
    this.socket = new WebSocket(`${baseUrl}/ws/${boardId}?token=${encodeURIComponent(token)}`);
    this.socket.binaryType = 'arraybuffer';

    this.closed = new Promise((resolve) => this.socket.on('close', (code) => resolve(code)));
    this.synced = new Promise((resolve) => {
      this.socket.on('message', (data: ArrayBuffer) =>
        this.onMessage(new Uint8Array(data), resolve),
      );
    });

    this.socket.on('open', () => {
      const message = encoding.createEncoder();
      encoding.writeVarUint(message, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(message, this.doc);
      this.socket.send(encoding.toUint8Array(message));
    });

    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this) return;
      const message = encoding.createEncoder();
      encoding.writeVarUint(message, MESSAGE_SYNC);
      syncProtocol.writeUpdate(message, update);
      this.send(encoding.toUint8Array(message));
    });

    this.awareness.on('update', ({ added, updated, removed }: AwarenessChange) => {
      const message = encoding.createEncoder();
      encoding.writeVarUint(message, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        message,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed]),
      );
      this.send(encoding.toUint8Array(message));
    });
  }

  private send(data: Uint8Array): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(data);
    else this.socket.once('open', () => this.socket.send(data));
  }

  private onMessage(data: Uint8Array, markSynced: () => void): void {
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);
    if (type === MESSAGE_SYNC) {
      const reply = encoding.createEncoder();
      encoding.writeVarUint(reply, MESSAGE_SYNC);
      const subType = syncProtocol.readSyncMessage(decoder, reply, this.doc, this);
      if (encoding.length(reply) > 1) this.send(encoding.toUint8Array(reply));
      if (subType === syncProtocol.messageYjsSyncStep2) markSynced();
    } else if (type === MESSAGE_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(
        this.awareness,
        decoding.readVarUint8Array(decoder),
        this,
      );
    }
  }

  close(): Promise<number> {
    this.awareness.destroy();
    this.socket.close();
    return this.closed;
  }
}

interface AwarenessChange {
  added: number[];
  updated: number[];
  removed: number[];
}

/** Polls until `check` returns true, so tests wait for network delivery without fixed sleeps. */
export async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
