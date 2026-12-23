import * as Y from 'yjs';

/** Origin tag for state that arrived by download rather than by anyone's edit. */
export const PREFETCH_ORIGIN = Symbol('prefetch');

/**
 * Downloads the board's current state over plain HTTP and merges it into `doc`.
 *
 * The websocket does the same job, but it has to connect first and some proxies (Cloudflare,
 * in front of the live site) will not compress it. A normal download is compressed and can run
 * at the same time as the websocket handshake, so a big board is already on screen by the time
 * the socket is ready, and the socket then only sends what changed in between.
 *
 * This is purely a head start. It is safe to lose (returns false on any failure, and the
 * websocket still delivers everything), and safe to repeat, because Yjs updates merge
 * idempotently. The browser unzips the response itself (`Content-Encoding: gzip`).
 */
export async function prefetchBoardState(
  doc: Y.Doc,
  request: { url: string; token: string },
  fetchImpl: typeof fetch = fetch,
  isCancelled: () => boolean = () => false,
): Promise<boolean> {
  try {
    const response = await fetchImpl(request.url, {
      headers: { authorization: `Bearer ${request.token}` },
    });
    if (!response.ok || isCancelled()) return false;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (isCancelled()) return false;
    Y.applyUpdate(doc, bytes, PREFETCH_ORIGIN);
    return true;
  } catch {
    return false;
  }
}
