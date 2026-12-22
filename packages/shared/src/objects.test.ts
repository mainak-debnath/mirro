import { describe, expect, it } from 'vitest';
import { createObjectSchema, patchObjectSchema } from './objects.js';

describe('createObjectSchema', () => {
  it('accepts a minimal sticky and defaults the text', () => {
    const parsed = createObjectSchema.parse({ type: 'sticky', x: 10, y: 20, w: 120, h: 120 });
    expect(parsed.text).toBe('');
  });

  it('rejects unknown types', () => {
    const result = createObjectSchema.safeParse({ type: 'star', x: 0, y: 0, w: 1, h: 1 });
    expect(result.success).toBe(false);
  });

  it('rejects negative sizes and non-finite coordinates', () => {
    expect(createObjectSchema.safeParse({ type: 'rect', x: 0, y: 0, w: -1, h: 5 }).success).toBe(
      false,
    );
    expect(
      createObjectSchema.safeParse({ type: 'rect', x: Infinity, y: 0, w: 5, h: 5 }).success,
    ).toBe(false);
  });
});

describe('patchObjectSchema', () => {
  it('accepts a partial update', () => {
    expect(patchObjectSchema.parse({ x: 5, text: 'hello' })).toEqual({ x: 5, text: 'hello' });
  });

  it('rejects an empty patch', () => {
    expect(patchObjectSchema.safeParse({}).success).toBe(false);
  });

  it('accepts a rotation in degrees', () => {
    expect(patchObjectSchema.parse({ rotation: 45 })).toEqual({ rotation: 45 });
    expect(patchObjectSchema.safeParse({ rotation: Infinity }).success).toBe(false);
  });

  it('refuses to change immutable fields', () => {
    expect(patchObjectSchema.safeParse({ id: 'other' }).success).toBe(false);
    expect(patchObjectSchema.safeParse({ type: 'rect' }).success).toBe(false);
  });
});
