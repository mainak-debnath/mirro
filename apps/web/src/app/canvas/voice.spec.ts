import { describe, expect, it } from 'vitest';
import {
  VoiceNotes,
  describeError,
  findRecognition,
  nextNoteSpot,
  tidyPhrase,
  type RecognitionLike,
  type RecognitionResultEvent,
} from './voice';

class FakeRecognition implements RecognitionLike {
  static last: FakeRecognition;
  lang = '';
  continuous = false;
  interimResults = false;
  onresult: RecognitionLike['onresult'] = null;
  onerror: RecognitionLike['onerror'] = null;
  onend: RecognitionLike['onend'] = null;
  started = false;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.onend?.();
  }
  say(parts: { text: string; final: boolean }[], resultIndex = 0) {
    const results = parts.map((p) => Object.assign([{ transcript: p.text }], { isFinal: p.final }));
    this.onresult?.({ resultIndex, results } as unknown as RecognitionResultEvent);
  }
}

function setup() {
  const log = {
    phrases: [] as string[],
    interim: [] as string[],
    listening: [] as boolean[],
    errors: [] as string[],
  };
  const voice = new VoiceNotes(FakeRecognition, {
    onPhrase: (t) => log.phrases.push(t),
    onInterim: (t) => log.interim.push(t),
    onListening: (l) => log.listening.push(l),
    onError: (m) => log.errors.push(m),
  });
  return { voice, log };
}

describe('voice notes', () => {
  it('turns each finished phrase into a note and shows unfinished words as a caption', () => {
    const { voice, log } = setup();
    voice.start();
    expect(FakeRecognition.last.started).toBe(true);
    expect(FakeRecognition.last.continuous).toBe(true);

    FakeRecognition.last.say([{ text: 'add a cache layer', final: false }]);
    expect(log.interim.at(-1)).toBe('add a cache layer');

    FakeRecognition.last.say([{ text: ' add a cache layer ', final: true }]);
    expect(log.phrases).toEqual(['Add a cache layer']);
    expect(log.interim.at(-1)).toBe('');
  });

  it('only reads results from resultIndex on, so earlier phrases are not repeated', () => {
    const { voice, log } = setup();
    voice.start();
    FakeRecognition.last.say(
      [
        { text: 'first idea', final: true },
        { text: 'second idea', final: true },
      ],
      1,
    );
    expect(log.phrases).toEqual(['Second idea']);
  });

  it('reports listening state and stops cleanly', () => {
    const { voice, log } = setup();
    voice.start();
    expect(voice.listening).toBe(true);
    voice.stop();
    expect(voice.listening).toBe(false);
    expect(log.listening).toEqual([true, false]);
  });

  it('explains errors in plain words and ignores a deliberate abort', () => {
    const { voice, log } = setup();
    voice.start();
    FakeRecognition.last.onerror?.({ error: 'not-allowed' });
    FakeRecognition.last.onerror?.({ error: 'aborted' });
    expect(log.errors).toHaveLength(1);
    expect(log.errors[0]).toContain('microphone is blocked');
    expect(describeError('network')).toContain('internet');
  });

  it('tidies phrases', () => {
    expect(tidyPhrase('  ship   the\nbeta ')).toBe('Ship the beta');
    expect(tidyPhrase('x'.repeat(900))).toHaveLength(400);
    expect(tidyPhrase('   ')).toBe('');
  });

  it('finds the browser implementation under either name', () => {
    expect(findRecognition({})).toBeNull();
    expect(findRecognition({ webkitSpeechRecognition: FakeRecognition })).toBe(FakeRecognition);
    expect(findRecognition({ SpeechRecognition: FakeRecognition })).toBe(FakeRecognition);
  });
});

describe('where voice notes go', () => {
  const size = { w: 170, h: 170 };

  it('starts at the middle of the screen when it is empty', () => {
    const spot = nextNoteSpot([], { x: 500, y: 400 }, size);
    expect(spot.x).toBeCloseTo(500 - 85);
    expect(spot.y).toBeCloseTo(400 - 85);
  });

  it('goes next to the centre when the centre is taken, not far across the screen', () => {
    const spot = nextNoteSpot([{ x: 415, y: 315, w: 170, h: 170 }], { x: 500, y: 400 }, size);
    expect(Math.hypot(spot.x - 415, spot.y - 315)).toBeLessThan(250);
  });

  it('never lands on an existing object and fills slots one after another', () => {
    const taken: { x: number; y: number; w: number; h: number }[] = [];
    for (let i = 0; i < 12; i++) {
      const spot = nextNoteSpot(taken, { x: 0, y: 0 }, size);
      const rect = { ...spot, ...size };
      const overlaps = taken.some(
        (t) =>
          rect.x < t.x + t.w &&
          rect.x + rect.w > t.x &&
          rect.y < t.y + t.h &&
          rect.y + rect.h > t.y,
      );
      expect(overlaps).toBe(false);
      taken.push(rect);
    }
  });
});
