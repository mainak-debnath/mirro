import { z } from 'zod';

/**
 * The shape of one object on a board.
 *
 * On the wire (REST) objects are plain JSON. Inside the realtime document each
 * object is a Y.Map holding these same fields, so two people changing different
 * fields of one object (say, one moves it while another edits its text) merge
 * without either change being lost.
 */

export const OBJECT_TYPES = ['sticky', 'rect', 'ellipse', 'text', 'connector', 'frame'] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

const coordinate = z.number().finite();
// Zero is allowed: a straight connector has no height.
const size = z.number().finite().min(0);

export const objectTypeSchema = z.enum(OBJECT_TYPES);

/** Fields every object can carry; optional ones are omitted when unused. */
const objectFields = {
  x: coordinate,
  y: coordinate,
  w: size,
  h: size,
  text: z.string().max(5000),
  color: z.string().max(32).optional(),
  /** Stacking order, a fractional-index string so inserts never reorder others. */
  z: z.string().max(64).optional(),
  /**
   * Connector end point. A connector starts at (x, y) and ends at (x2, y2); width and
   * height cannot be negative, so they only describe its bounding box. When x2/y2 are
   * missing (for example a connector created over REST) the end is (x + w, y + h).
   */
  x2: coordinate.optional(),
  y2: coordinate.optional(),
  /** Connector endpoints: ids of the objects it is attached to. */
  fromId: z.string().max(64).optional(),
  toId: z.string().max(64).optional(),
  /** Frame that contains this object, if any. */
  parentId: z.string().max(64).optional(),
  /** Clockwise rotation in degrees around the object's centre. Missing means 0. */
  rotation: coordinate.optional(),
};

export const boardObjectSchema = z.object({
  id: z.string().min(1).max(64),
  type: objectTypeSchema,
  ...objectFields,
});
export type BoardObject = z.infer<typeof boardObjectSchema>;

/** Body of `POST /api/boards/:id/objects`. Text defaults to empty. */
export const createObjectSchema = z.object({
  type: objectTypeSchema,
  ...objectFields,
  text: objectFields.text.default(''),
});
export type CreateObjectInput = z.infer<typeof createObjectSchema>;

/** Body of `PATCH /api/boards/:id/objects/:objectId`. Type and id are immutable. */
export const patchObjectSchema = z
  .object(objectFields)
  .partial()
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, { message: 'Patch must change something' });
export type PatchObjectInput = z.infer<typeof patchObjectSchema>;
