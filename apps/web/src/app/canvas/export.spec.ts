import type { BoardObject } from '@mirro/shared';
import { describe, expect, it } from 'vitest';
import { boardToSvg, contentBounds, escapeXml, fileNameFor, wrapText } from './export';

const make = (o: Partial<BoardObject> & Pick<BoardObject, 'id' | 'type'>): BoardObject =>
  ({ x: 0, y: 0, w: 100, h: 100, text: '', ...o }) as BoardObject;

describe('contentBounds', () => {
  it('is null for an empty board', () => {
    expect(contentBounds([])).toBeNull();
  });

  it('surrounds every object with a margin', () => {
    const bounds = contentBounds([
      make({ id: 'a', type: 'sticky', x: 0, y: 0, w: 100, h: 100 }),
      make({ id: 'b', type: 'rect', x: 400, y: 300, w: 100, h: 50 }),
    ])!;
    expect(bounds.x).toBeLessThan(0);
    expect(bounds.y).toBeLessThan(0);
    expect(bounds.x + bounds.w).toBeGreaterThan(500);
    expect(bounds.y + bounds.h).toBeGreaterThan(350);
  });

  it('includes a connector that reaches beyond the shapes', () => {
    const bounds = contentBounds([
      make({ id: 'c', type: 'connector', x: 0, y: 0, w: 0, h: 0, x2: 900, y2: 10 }),
    ])!;
    expect(bounds.x + bounds.w).toBeGreaterThan(900);
  });
});

describe('boardToSvg', () => {
  it('returns null when there is nothing to draw', () => {
    expect(boardToSvg([])).toBeNull();
  });

  it('draws each kind of object', () => {
    const svg = boardToSvg([
      make({ id: '1', type: 'sticky', text: 'Hello', color: '#fde68a' }),
      make({ id: '2', type: 'rect', x: 200 }),
      make({ id: '3', type: 'ellipse', x: 400 }),
      make({ id: '4', type: 'text', x: 600, text: 'Label' }),
      make({ id: '5', type: 'frame', x: 800, text: 'Theme' }),
      make({ id: '6', type: 'connector', fromId: '1', toId: '2' }),
    ])!;
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('#fde68a');
    expect(svg).toContain('<ellipse');
    expect(svg).toContain('Hello');
    expect(svg).toContain('Theme');
    expect(svg).toContain('<polygon');
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  it('escapes text so a note cannot break out of the document', () => {
    const svg = boardToSvg([make({ id: '1', type: 'sticky', text: '<script>"&"</script>' })])!;
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('&amp;');
  });

  it('turns rotated objects around their centre', () => {
    const svg = boardToSvg([make({ id: '1', type: 'rect', rotation: 45 })])!;
    expect(svg).toContain('rotate(45 50 50)');
  });

  it('draws connectors above shapes', () => {
    const svg = boardToSvg([
      make({ id: 'c', type: 'connector', x: 0, y: 0, w: 50, h: 50 }),
      make({ id: 's', type: 'sticky' }),
    ])!;
    expect(svg.indexOf('<rect x="0"')).toBeLessThan(svg.indexOf('<line'));
  });
});

describe('text helpers', () => {
  it('escapes the characters XML cares about', () => {
    expect(escapeXml(`<a href="x">&</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });

  it('wraps long text and keeps explicit line breaks', () => {
    const lines = wrapText('one two three four five six seven', 80, 16);
    expect(lines.length).toBeGreaterThan(1);
    expect(wrapText('a\nb', 500, 16)).toEqual(['a', 'b']);
  });

  it('makes safe file names', () => {
    expect(fileNameFor('Sprint retro / Q4?', 'png')).toBe('Sprint-retro-Q4.png');
    expect(fileNameFor('   ', 'svg')).toBe('board.svg');
  });
});
