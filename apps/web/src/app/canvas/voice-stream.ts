import { describeError, tidyPhrase, type VoiceHandlers } from './voice';

/**
 * Streaming voice notes: the microphone is sent to AssemblyAI over a websocket while you
 * talk, and their text comes back in pieces. This works in every modern browser, because it
 * only needs microphone access, an audio worklet and a websocket (not the browser's own
 * speech-recognition engine, which Firefox does not have).
 *
 * The audio steps are plain functions so they can be tested. The microphone, the socket and
 * the token request are passed in, so tests use fakes.
 */

export const TARGET_RATE = 16000;

/** Shown as the caption while the connection is being set up; not speech. */
export const CONNECTING_TEXT = 'Connecting…';

/** AssemblyAI wants 20 ms to 1000 ms per frame; 100 ms is in the recommended range. */
const FRAME_MS = 100;
const FRAME_SAMPLES = (TARGET_RATE * FRAME_MS) / 1000;

/** Stops listening after this long with nothing heard, and after this long in total. */
const SILENCE_LIMIT_MS = 45_000;
const SESSION_LIMIT_MS = 10 * 60_000;
/** How long to wait for the last words after asking the service to finish. */
const FLUSH_WAIT_MS = 3000;
/** Audio captured before the socket opens is kept, up to this much. */
const MAX_PENDING_FRAMES = 40;

/**
 * Turns microphone audio at any sample rate into 16 kHz. Each output sample is the average
 * of the input samples it covers, which also smooths away frequencies that would otherwise
 * fold back as noise. It keeps its place between calls, so chunk edges do not click.
 */
export class Resampler {
  private carry: Float32Array = new Float32Array(0);
  private position = 0;
  private readonly ratio: number;

  constructor(inputRate: number, outputRate = TARGET_RATE) {
    this.ratio = inputRate / outputRate;
  }

  push(input: Float32Array): Float32Array {
    const data = new Float32Array(this.carry.length + input.length);
    data.set(this.carry);
    data.set(input, this.carry.length);

    const out: number[] = [];
    let pos = this.position;
    while (pos + this.ratio <= data.length) {
      const start = Math.floor(pos);
      const end = Math.min(data.length, Math.ceil(pos + this.ratio));
      let sum = 0;
      for (let i = start; i < end; i++) sum += data[i]!;
      out.push(sum / (end - start));
      pos += this.ratio;
    }
    const keepFrom = Math.floor(pos);
    this.carry = data.slice(keepFrom);
    this.position = pos - keepFrom;
    return Float32Array.from(out);
  }
}

/** Float samples in -1..1 to 16-bit signed integers, little-endian, as the service expects. */
export function floatToPcm16(samples: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

/** Collects samples and hands them back in fixed-size frames. */
export class Framer {
  private pending = new Float32Array(0);

  constructor(private readonly size = FRAME_SAMPLES) {}

  push(samples: Float32Array): Float32Array[] {
    const joined = new Float32Array(this.pending.length + samples.length);
    joined.set(this.pending);
    joined.set(samples, this.pending.length);
    const frames: Float32Array[] = [];
    let at = 0;
    while (joined.length - at >= this.size) {
      frames.push(joined.slice(at, at + this.size));
      at += this.size;
    }
    this.pending = joined.slice(at);
    return frames;
  }

  /** Whatever is left, to send when listening stops. */
  rest(): Float32Array {
    const left = this.pending;
    this.pending = new Float32Array(0);
    return left;
  }
}

// ---- messages from the service ---------------------------------------------------------

export type ServiceMessage =
  | { kind: 'begin' }
  | { kind: 'speech' }
  | { kind: 'partial'; text: string }
  | { kind: 'final'; text: string; turn: number }
  | { kind: 'ended' }
  | { kind: 'error'; message: string }
  | { kind: 'ignore' };

export function parseMessage(raw: unknown): ServiceMessage {
  if (typeof raw !== 'string') return { kind: 'ignore' };
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { kind: 'ignore' };
  }
  switch (m['type']) {
    case 'Begin':
      return { kind: 'begin' };
    case 'SpeechStarted':
      return { kind: 'speech' };
    case 'Turn': {
      const text = typeof m['transcript'] === 'string' ? m['transcript'] : '';
      // A turn is finished only when it is both ended and formatted. Render the latest text, never append.
      if (m['end_of_turn'] === true && m['turn_is_formatted'] === true) {
        return { kind: 'final', text, turn: Number(m['turn_order'] ?? -1) };
      }
      return { kind: 'partial', text };
    }
    case 'Termination':
      return { kind: 'ended' };
    case 'Error':
      return { kind: 'error', message: String(m['error'] ?? 'Transcription failed') };
    default:
      return { kind: 'ignore' };
  }
}

/** Plain-language text for a socket that closed on us. */
export function describeClose(code: number): string | null {
  if (code === 1000 || code === 1005) return null;
  if (code === 1008) return 'Voice notes are busy right now. Wait a few seconds and try again.';
  if (code === 3008) return 'Voice notes stopped at the time limit. Start again to keep going.';
  return 'Voice notes lost their connection. Click the microphone to start again.';
}

// ---- the engine -------------------------------------------------------------------------

export interface StreamToken {
  token: string;
  speechModel: string;
}

export interface SocketLike {
  readyState: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
  send(data: string | ArrayBuffer): void;
  close(): void;
}

export interface MicLike {
  sampleRate: number;
  /** Starts delivering audio; `onSamples` gets mono float samples at `sampleRate`. */
  start(onSamples: (samples: Float32Array) => void): void;
  stop(): void;
}

export interface StreamDeps {
  getToken(): Promise<StreamToken>;
  openMic(): Promise<MicLike>;
  openSocket(url: string): SocketLike;
  /** Run a callback later; tests replace this to control time. */
  later?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
}

export type StartResult = 'started' | 'unavailable' | 'failed';

const OPEN = 1;

export class StreamingVoice {
  private socket: SocketLike | null = null;
  private mic: MicLike | null = null;
  private active = false;
  private stopping = false;
  private lastFinal = -1;
  private pending: ArrayBuffer[] = [];
  private timers: unknown[] = [];

  constructor(
    private readonly deps: StreamDeps,
    private readonly handlers: VoiceHandlers,
  ) {}

  get listening(): boolean {
    return this.active;
  }

  private later(fn: () => void, ms: number): unknown {
    const handle = (this.deps.later ?? ((f, t) => setTimeout(f, t)))(fn, ms);
    this.timers.push(handle);
    return handle;
  }

  private clearTimers(): void {
    const cancel = this.deps.cancel ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.timers.forEach(cancel);
    this.timers = [];
  }

  async start(): Promise<StartResult> {
    if (this.active) return 'started';
    this.active = true;
    this.stopping = false;
    this.lastFinal = -1;
    this.pending = [];
    this.handlers.onListening(true);
    this.handlers.onInterim(CONNECTING_TEXT);

    let token: StreamToken;
    try {
      token = await this.deps.getToken();
    } catch {
      this.teardown();
      return 'unavailable';
    }

    let mic: MicLike;
    try {
      mic = await this.deps.openMic();
    } catch (error) {
      this.teardown();
      const name = (error as { name?: string } | null)?.name;
      const code =
        name === 'NotFoundError' || name === 'OverconstrainedError'
          ? 'audio-capture'
          : 'not-allowed';
      const message = describeError(code);
      if (message) this.handlers.onError(message);
      return 'failed';
    }
    if (!this.active) {
      mic.stop();
      return 'failed';
    }
    this.mic = mic;

    const params = new URLSearchParams({
      token: token.token,
      sample_rate: String(TARGET_RATE),
      encoding: 'pcm_s16le',
      speech_model: token.speechModel,
    });
    const socket = this.deps.openSocket(`wss://streaming.assemblyai.com/v3/ws?${params}`);
    this.socket = socket;
    socket.onopen = () => {
      for (const frame of this.pending) socket.send(frame);
      this.pending = [];
    };
    socket.onmessage = (event) => this.onMessage(parseMessage(event.data));
    socket.onerror = () => undefined; // the close event that follows carries the reason
    socket.onclose = (event) => {
      const message = this.stopping ? null : describeClose(event.code);
      if (message) this.handlers.onError(message);
      this.teardown();
    };

    const resampler = new Resampler(mic.sampleRate);
    const framer = new Framer();
    mic.start((samples) => {
      for (const frame of framer.push(resampler.push(samples))) this.sendAudio(floatToPcm16(frame));
    });

    this.silenceTimer();
    this.later(() => this.stop(), SESSION_LIMIT_MS);
    return 'started';
  }

  private sendAudio(data: ArrayBuffer): void {
    if (!this.active || this.stopping) return;
    if (this.socket && this.socket.readyState === OPEN) {
      this.socket.send(data);
    } else if (this.pending.length < MAX_PENDING_FRAMES) {
      this.pending.push(data);
    }
  }

  private silence: unknown = null;
  private silenceTimer(): void {
    const cancel = this.deps.cancel ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    if (this.silence) cancel(this.silence);
    this.silence = this.later(() => this.stop(), SILENCE_LIMIT_MS);
  }

  private onMessage(message: ServiceMessage): void {
    switch (message.kind) {
      case 'begin':
        this.handlers.onInterim('');
        break;
      case 'speech':
        this.silenceTimer();
        break;
      case 'partial':
        this.silenceTimer();
        this.handlers.onInterim(message.text);
        break;
      case 'final': {
        this.silenceTimer();
        // The same turn must never become two notes.
        if (message.turn >= 0 && message.turn <= this.lastFinal) break;
        this.lastFinal = Math.max(this.lastFinal, message.turn);
        this.handlers.onInterim('');
        const phrase = tidyPhrase(message.text);
        if (phrase) this.handlers.onPhrase(phrase);
        break;
      }
      case 'error':
        if (!this.stopping) this.handlers.onError('Voice notes hit a problem. Try starting again.');
        break;
      case 'ended':
        this.teardown();
        break;
      default:
        break;
    }
  }

  /** Stops the microphone at once, then lets the service deliver the last words before closing. */
  stop(): void {
    if (!this.active || this.stopping) return;
    this.stopping = true;
    this.mic?.stop();
    this.mic = null;
    const socket = this.socket;
    if (socket && socket.readyState === OPEN) {
      socket.send(JSON.stringify({ type: 'Terminate' }));
      this.later(() => this.teardown(), FLUSH_WAIT_MS);
    } else {
      this.teardown();
    }
  }

  private teardown(): void {
    if (!this.active) return;
    this.active = false;
    this.clearTimers();
    this.silence = null;
    this.mic?.stop();
    this.mic = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onclose = null;
      socket.onmessage = null;
      try {
        socket.close();
      } catch {
        /* already closed */
      }
    }
    this.pending = [];
    this.handlers.onInterim('');
    this.handlers.onListening(false);
  }
}

// ---- real browser pieces ----------------------------------------------------------------

/** True when this browser can capture and stream audio. */
export function canStreamAudio(host: object = window): boolean {
  const w = host as {
    AudioContext?: unknown;
    webkitAudioContext?: unknown;
    AudioWorkletNode?: unknown;
    WebSocket?: unknown;
    navigator?: { mediaDevices?: { getUserMedia?: unknown } };
  };
  return Boolean(
    (w.AudioContext ?? w.webkitAudioContext) &&
    w.AudioWorkletNode &&
    w.WebSocket &&
    w.navigator?.mediaDevices?.getUserMedia,
  );
}

const WORKLET_SOURCE = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
}
registerProcessor('mirro-tap', Tap);
`;

/** Opens the real microphone and reads it through an audio worklet. */
export async function openBrowserMic(): Promise<MicLike> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const context = new Ctx();
    // Safari starts contexts suspended until a user gesture; this runs inside the click.
    await context.resume();
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
    try {
      await context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const source = context.createMediaStreamSource(stream);
    const tap = new AudioWorkletNode(context, 'mirro-tap', { numberOfOutputs: 0 });
    source.connect(tap);

    return {
      sampleRate: context.sampleRate,
      start(onSamples) {
        tap.port.onmessage = (event: MessageEvent<Float32Array>) => onSamples(event.data);
      },
      stop() {
        tap.port.onmessage = null;
        source.disconnect();
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
      },
    };
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
}
