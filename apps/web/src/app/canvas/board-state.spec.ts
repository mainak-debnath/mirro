import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createObject, listObjects } from '@mirro/shared';
import { prefetchBoardState, PREFETCH_ORIGIN } from './board-state';

function serverCopy(texts: string[]): Uint8Array {
  const doc = new Y.Doc();
  for (const text of texts) createObject(doc, { type: 'sticky', x: 0, y: 0, w: 100, h: 100, text });
  return Y.encodeStateAsUpdate(doc);
}

const respond = (body: Uint8Array, status = 200) =>
  (async () => new Response(body as BodyInit, { status })) as unknown as typeof fetch;

describe('prefetchBoardState', () => {
  it('merges the downloaded board into the document, tagged as not a user edit', async () => {
    const doc = new Y.Doc();
    const origins: unknown[] = [];
    doc.on('update', (_u: Uint8Array, origin: unknown) => origins.push(origin));

    const ok = await prefetchBoardState(
      doc,
      { url: '/state', token: 't' },
      respond(serverCopy(['a', 'b'])),
    );

    expect(ok).toBe(true);
    expect(
      listObjects(doc)
        .map((o) => o.text)
        .sort(),
    ).toEqual(['a', 'b']);
    expect(origins).toEqual([PREFETCH_ORIGIN]);
  });

  it('sends the token and asks for the right address', async () => {
    let seen: { url: string; auth: string | null } | null = null;
    const spy = (async (url: string, init: RequestInit) => {
      seen = { url, auth: new Headers(init.headers).get('authorization') };
      return new Response(serverCopy([]) as BodyInit);
    }) as unknown as typeof fetch;
    await prefetchBoardState(new Y.Doc(), { url: '/api/boards/b1/state', token: 'abc' }, spy);
    expect(seen).toEqual({ url: '/api/boards/b1/state', auth: 'Bearer abc' });
  });

  it('does nothing, without throwing, when the download fails', async () => {
    const doc = new Y.Doc();
    expect(
      await prefetchBoardState(doc, { url: '/s', token: 't' }, respond(new Uint8Array(), 404)),
    ).toBe(false);
    const broken = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await prefetchBoardState(doc, { url: '/s', token: 't' }, broken)).toBe(false);
    expect(listObjects(doc)).toHaveLength(0);
  });

  it('keeps edits made while it downloaded: both sides merge', async () => {
    const doc = new Y.Doc();
    const download = respond(serverCopy(['from server']));
    createObject(doc, { type: 'sticky', x: 5, y: 5, w: 50, h: 50, text: 'typed meanwhile' });
    await prefetchBoardState(doc, { url: '/s', token: 't' }, download);
    expect(
      listObjects(doc)
        .map((o) => o.text)
        .sort(),
    ).toEqual(['from server', 'typed meanwhile']);
  });

  it('is harmless to apply twice, as when the websocket delivers the same board', async () => {
    const doc = new Y.Doc();
    const state = serverCopy(['x', 'y', 'z']);
    await prefetchBoardState(doc, { url: '/s', token: 't' }, respond(state));
    await prefetchBoardState(doc, { url: '/s', token: 't' }, respond(state));
    expect(listObjects(doc)).toHaveLength(3);
  });

  it('ignores an answer that arrives after the board was closed', async () => {
    const doc = new Y.Doc();
    const ok = await prefetchBoardState(
      doc,
      { url: '/s', token: 't' },
      respond(serverCopy(['late'])),
      () => true,
    );
    expect(ok).toBe(false);
    expect(listObjects(doc)).toHaveLength(0);
  });
});
