import { describe, expect, it } from 'vitest';
import {
  Framer,
  Resampler,
  StreamingVoice,
  canStreamAudio,
  describeClose,
  floatToPcm16,
  parseMessage,
  type MicLike,
  type SocketLike,
  type StreamDeps,
} from './voice-stream';

describe('audio conversion', () => {
  it('turns 48 kHz into 16 kHz, one output for every three inputs', () => {
    const out = new Resampler(48000).push(new Float32Array(4800).fill(0.5));
    expect(out).toHaveLength(1600);
    expect(out[10]).toBeCloseTo(0.5);
  });

  it('keeps its place across chunks, so odd chunk sizes give the same total as one big chunk', () => {
    const whole = new Resampler(44100).push(new Float32Array(44100).fill(0.25));
    const parts = new Resampler(44100);
    let count = 0;
    for (const size of [128, 128, 1000, 333, 44100 - 128 - 128 - 1000 - 333]) {
      count += parts.push(new Float32Array(size).fill(0.25)).length;
    }
    expect(Math.abs(count - whole.length)).toBeLessThanOrEqual(1);
  });

  it('averages, so a very fast wobble is smoothed away instead of folding into noise', () => {
    const wobble = new Float32Array(480).map((_, i) => (i % 2 === 0 ? 1 : -1));
    const out = new Resampler(48000).push(wobble);
    for (const v of out) expect(Math.abs(v)).toBeLessThan(0.4);
  });

  it('writes 16-bit little-endian samples and clips loud input', () => {
    const view = new DataView(floatToPcm16(Float32Array.from([0, 1, -1, 2, -2, 0.5])));
    expect(view.getInt16(0, true)).toBe(0);
    expect(view.getInt16(2, true)).toBe(0x7fff);
    expect(view.getInt16(4, true)).toBe(-0x8000);
    expect(view.getInt16(6, true)).toBe(0x7fff);
    expect(view.getInt16(8, true)).toBe(-0x8000);
    expect(view.getInt16(10, true)).toBe(Math.trunc(0.5 * 0x7fff));
  });

  it('cuts audio into frames of exactly the asked size and keeps the remainder', () => {
    const framer = new Framer(1600);
    expect(framer.push(new Float32Array(1000))).toHaveLength(0);
    const frames = framer.push(new Float32Array(2500));
    expect(frames).toHaveLength(2);
    expect(frames.every((f) => f.length === 1600)).toBe(true);
    expect(framer.rest()).toHaveLength(300);
  });
});

describe('messages from the service', () => {
  it('tells partial text from a finished turn', () => {
    expect(
      parseMessage(
        JSON.stringify({
          type: 'Turn',
          transcript: 'add a ca',
          end_of_turn: false,
          turn_is_formatted: true,
        }),
      ),
    ).toEqual({ kind: 'partial', text: 'add a ca' });
    expect(
      parseMessage(
        JSON.stringify({
          type: 'Turn',
          transcript: 'Add a cache.',
          end_of_turn: true,
          turn_is_formatted: true,
          turn_order: 2,
        }),
      ),
    ).toEqual({ kind: 'final', text: 'Add a cache.', turn: 2 });
    expect(
      parseMessage(
        JSON.stringify({
          type: 'Turn',
          transcript: 'add a cache',
          end_of_turn: true,
          turn_is_formatted: false,
        }),
      ),
    ).toMatchObject({ kind: 'partial' });
  });

  it('understands the other messages and ignores rubbish', () => {
    expect(parseMessage('{"type":"Begin"}')).toEqual({ kind: 'begin' });
    expect(parseMessage('{"type":"Termination"}')).toEqual({ kind: 'ended' });
    expect(parseMessage('{"type":"Error","error":"bad"}')).toEqual({
      kind: 'error',
      message: 'bad',
    });
    expect(parseMessage('not json')).toEqual({ kind: 'ignore' });
    expect(parseMessage(new ArrayBuffer(2))).toEqual({ kind: 'ignore' });
  });

  it('explains closes in words', () => {
    expect(describeClose(1000)).toBeNull();
    expect(describeClose(1008)).toContain('busy');
    expect(describeClose(3008)).toContain('time limit');
    expect(describeClose(1006)).toContain('connection');
  });
});

// ---- the engine, with a fake microphone, socket and clock ----

class FakeSocket implements SocketLike {
  readyState = 0;
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  sent: (string | ArrayBuffer)[] = [];
  closed = false;
  constructor(readonly url: string) {}
  send(data: string | ArrayBuffer) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  say(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

function setup(options: { token?: 'fail'; mic?: 'denied' | 'missing' } = {}) {
  const log = {
    phrases: [] as string[],
    interim: [] as string[],
    listening: [] as boolean[],
    errors: [] as string[],
  };
  let feed: (s: Float32Array) => void = () => undefined;
  const mic: MicLike & { stopped: boolean } = {
    sampleRate: 48000,
    stopped: false,
    start: (cb) => (feed = cb),
    stop() {
      this.stopped = true;
    },
  };
  const sockets: FakeSocket[] = [];
  const timers: { fn: () => void; ms: number; live: boolean }[] = [];
  const deps: StreamDeps = {
    getToken: async () => {
      if (options.token === 'fail') throw new Error('503');
      return { token: 'tok', speechModel: 'assemblyai-stt-3-7-realtime' };
    },
    openMic: async () => {
      if (options.mic)
        throw Object.assign(new Error('x'), {
          name: options.mic === 'denied' ? 'NotAllowedError' : 'NotFoundError',
        });
      return mic;
    },
    openSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
    later: (fn, ms) => {
      const t = { fn, ms, live: true };
      timers.push(t);
      return t;
    },
    cancel: (h) => {
      (h as { live: boolean }).live = false;
    },
  };
  const voice = new StreamingVoice(deps, {
    onPhrase: (t) => log.phrases.push(t),
    onInterim: (t) => log.interim.push(t),
    onListening: (l) => log.listening.push(l),
    onError: (m) => log.errors.push(m),
  });
  const fire = (ms: number) =>
    timers.filter((t) => t.live && t.ms === ms).forEach((t) => ((t.live = false), t.fn()));
  return { voice, log, mic, sockets, feed: (s: Float32Array) => feed(s), fire };
}

describe('streaming voice', () => {
  it('connects with the token, streams 100 ms frames, and turns finished turns into phrases', async () => {
    const { voice, log, sockets, feed } = setup();
    expect(await voice.start()).toBe('started');
    const socket = sockets[0]!;
    expect(socket.url).toContain('wss://streaming.assemblyai.com/v3/ws?');
    expect(socket.url).toContain('token=tok');
    expect(socket.url).toContain('encoding=pcm_s16le');
    expect(socket.url).toContain('sample_rate=16000');

    // Audio spoken before the socket opens is kept and sent once it is open.
    feed(new Float32Array(4800 * 2).fill(0.1)); // 200 ms at 48 kHz
    expect(socket.sent).toHaveLength(0);
    socket.open();
    expect(socket.sent).toHaveLength(2);
    expect((socket.sent[0] as ArrayBuffer).byteLength).toBe(3200); // 1600 samples x 2 bytes

    feed(new Float32Array(4800).fill(0.1));
    expect(socket.sent).toHaveLength(3);

    socket.say({ type: 'Begin' });
    socket.say({
      type: 'Turn',
      transcript: 'add a cache',
      end_of_turn: false,
      turn_is_formatted: true,
      turn_order: 0,
    });
    expect(log.interim.at(-1)).toBe('add a cache');
    socket.say({
      type: 'Turn',
      transcript: 'add a cache.',
      end_of_turn: true,
      turn_is_formatted: true,
      turn_order: 0,
    });
    socket.say({
      type: 'Turn',
      transcript: 'add a cache.',
      end_of_turn: true,
      turn_is_formatted: true,
      turn_order: 0,
    });
    expect(log.phrases).toEqual(['Add a cache.']); // the repeat did not make a second note
  });

  it('stops the microphone at once, asks the service to finish, and still delivers the last words', async () => {
    const { voice, log, mic, sockets } = setup();
    await voice.start();
    const socket = sockets[0]!;
    socket.open();
    voice.stop();
    expect(mic.stopped).toBe(true);
    expect(socket.sent.at(-1)).toBe(JSON.stringify({ type: 'Terminate' }));
    expect(voice.listening).toBe(true); // still waiting for the last turn

    socket.say({
      type: 'Turn',
      transcript: 'one more thing',
      end_of_turn: true,
      turn_is_formatted: true,
      turn_order: 3,
    });
    socket.say({ type: 'Termination' });
    expect(log.phrases).toEqual(['One more thing']);
    expect(voice.listening).toBe(false);
    expect(socket.closed).toBe(true);
    expect(log.listening).toEqual([true, false]);
  });

  it('does not wait forever for the service', async () => {
    const { voice, sockets, fire } = setup();
    await voice.start();
    sockets[0]!.open();
    voice.stop();
    fire(3000);
    expect(voice.listening).toBe(false);
  });

  it('stops by itself after a long silence', async () => {
    const { voice, sockets, fire } = setup();
    await voice.start();
    sockets[0]!.open();
    fire(45_000);
    expect(sockets[0]!.sent.at(-1)).toBe(JSON.stringify({ type: 'Terminate' }));
  });

  it('says "unavailable" when no token can be had, so the page can use the browser engine instead', async () => {
    const { voice, log, sockets } = setup({ token: 'fail' });
    expect(await voice.start()).toBe('unavailable');
    expect(sockets).toHaveLength(0);
    expect(voice.listening).toBe(false);
    expect(log.errors).toEqual([]);
  });

  it('explains a blocked or missing microphone', async () => {
    const denied = setup({ mic: 'denied' });
    expect(await denied.voice.start()).toBe('failed');
    expect(denied.log.errors[0]).toContain('microphone is blocked');
    const missing = setup({ mic: 'missing' });
    await missing.voice.start();
    expect(missing.log.errors[0]).toContain('No microphone');
  });

  it('reports a dropped connection once, in plain words', async () => {
    const { voice, log, sockets } = setup();
    await voice.start();
    sockets[0]!.open();
    sockets[0]!.onclose?.({ code: 1006 });
    expect(log.errors).toHaveLength(1);
    expect(voice.listening).toBe(false);
  });
});

describe('browser support check', () => {
  it('needs the microphone, an audio worklet and a websocket', () => {
    const full = {
      AudioContext: class {},
      AudioWorkletNode: class {},
      WebSocket: class {},
      navigator: { mediaDevices: { getUserMedia: () => null } },
    };
    expect(canStreamAudio(full)).toBe(true);
    expect(canStreamAudio({ ...full, AudioWorkletNode: undefined })).toBe(false);
    expect(canStreamAudio({ ...full, navigator: {} })).toBe(false);
    expect(canStreamAudio({ ...full, AudioContext: undefined, webkitAudioContext: class {} })).toBe(
      true,
    );
  });
});
