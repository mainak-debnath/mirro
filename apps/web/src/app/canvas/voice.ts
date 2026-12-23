import type { Rect } from './geometry';

/**
 * Voice notes: speak, and each phrase becomes a sticky note.
 *
 * Browsers that support it (Chrome, Edge, Safari) expose `SpeechRecognition`; Firefox does not.
 * Everything is kept behind a tiny interface so it can be tested without a microphone.
 */

/** The parts of the browser's speech recognition object that we use. */
export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

export type RecognitionCtor = new () => RecognitionLike;

export function findRecognition(host: object = window): RecognitionCtor | null {
  const w = host as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const MAX_NOTE_LENGTH = 400;

/** Tidies a spoken phrase for a note: trimmed, first letter capital, not absurdly long. */
export function tidyPhrase(raw: string): string {
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_LENGTH);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Explains a recognition error in words a person can act on. */
export function describeError(code: string): string | null {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'The microphone is blocked. Allow it from the lock icon in the address bar, then try again.';
    case 'audio-capture':
      return 'No microphone was found.';
    case 'network':
      return 'Voice notes need an internet connection.';
    case 'no-speech':
      return 'No speech heard. Click the microphone and try again.';
    case 'aborted':
      return null;
    default:
      return 'Voice notes stopped unexpectedly.';
  }
}

export interface VoiceHandlers {
  /** A finished phrase. */
  onPhrase(text: string): void;
  /** Words still being recognised, for a live caption. Empty when there are none. */
  onInterim(text: string): void;
  onListening(listening: boolean): void;
  onError(message: string): void;
}

export class VoiceNotes {
  private recognition: RecognitionLike | null = null;
  private wantListening = false;

  constructor(
    private readonly Ctor: RecognitionCtor,
    private readonly handlers: VoiceHandlers,
    private readonly lang = 'en-US',
  ) {}

  get listening(): boolean {
    return this.wantListening;
  }

  start(): void {
    if (this.wantListening) return;
    const recognition = new this.Ctor();
    recognition.lang = this.lang;
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]!;
        const text = result[0].transcript;
        if (result.isFinal) {
          const phrase = tidyPhrase(text);
          if (phrase) this.handlers.onPhrase(phrase);
        } else {
          interim += text;
        }
      }
      this.handlers.onInterim(interim.trim());
    };
    recognition.onerror = (event) => {
      const message = describeError(event.error);
      if (message) this.handlers.onError(message);
    };
    recognition.onend = () => {
      this.wantListening = false;
      this.recognition = null;
      this.handlers.onInterim('');
      this.handlers.onListening(false);
    };

    this.recognition = recognition;
    this.wantListening = true;
    this.handlers.onListening(true);
    try {
      recognition.start();
    } catch {
      this.wantListening = false;
      this.recognition = null;
      this.handlers.onListening(false);
      this.handlers.onError('Voice notes could not start. Try again in a moment.');
    }
  }

  stop(): void {
    this.recognition?.stop();
  }
}

/**
 * Where the next voice note goes: the free slot nearest the middle of the screen, on a grid,
 * so a run of phrases spreads outward without covering anything.
 */
export function nextNoteSpot(
  existing: readonly Rect[],
  centre: { x: number; y: number },
  size: { w: number; h: number },
  gap = 24,
): { x: number; y: number } {
  const stepX = size.w + gap;
  const stepY = size.h + gap;
  const free = (x: number, y: number) =>
    !existing.some(
      (r) =>
        x < r.x + r.w + gap / 2 &&
        x + size.w + gap / 2 > r.x &&
        y < r.y + r.h + gap / 2 &&
        y + size.h + gap / 2 > r.y,
    );

  // Candidate slots on a grid around the middle, nearest first (rows before columns on ties).
  const slots: { col: number; row: number }[] = [];
  for (let row = -4; row <= 4; row++) for (let col = -4; col <= 4; col++) slots.push({ col, row });
  slots.sort(
    (a, b) => a.col ** 2 + a.row ** 2 - (b.col ** 2 + b.row ** 2) || a.row - b.row || a.col - b.col,
  );
  for (const { col, row } of slots) {
    const x = centre.x - size.w / 2 + col * stepX;
    const y = centre.y - size.h / 2 + row * stepY;
    if (free(x, y)) return { x, y };
  }
  return { x: centre.x - size.w / 2, y: centre.y - size.h / 2 };
}
