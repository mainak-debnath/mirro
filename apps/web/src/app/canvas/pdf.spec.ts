import { describe, expect, it } from 'vitest';
import { jpegToPdf } from './pdf';

const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

describe('jpegToPdf', () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
  const pdf = jpegToPdf(jpeg, 800, 600);
  const source = text(pdf);

  it('has the PDF header and end marker', () => {
    expect(source.startsWith('%PDF-1.4')).toBe(true);
    expect(source.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('keeps the picture bytes untouched', () => {
    const at = source.indexOf('stream\n\xff\xd8');
    expect(at).toBeGreaterThan(0);
    expect(Array.from(pdf.slice(at + 7, at + 7 + jpeg.length))).toEqual(Array.from(jpeg));
  });

  it('sizes the page from the picture', () => {
    expect(source).toContain('/MediaBox [0 0 600 450]');
    expect(source).toContain('/Width 800 /Height 600');
  });

  it('points every index entry at the start of its object', () => {
    const startxref = Number(/startxref\n(\d+)/.exec(source)![1]);
    expect(source.slice(startxref, startxref + 4)).toBe('xref');
    const entries = source.slice(startxref).split('\n').slice(3, 8);
    entries.forEach((entry, i) => {
      const offset = Number(entry.slice(0, 10));
      expect(source.slice(offset, offset + 7)).toBe(`${i + 1} 0 obj`);
    });
  });
});
