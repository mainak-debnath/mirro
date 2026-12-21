/** Fill colours offered for sticky notes and shapes. */
export const FILL_COLORS = [
  '#fde68a', // yellow
  '#fdba74', // orange
  '#fca5a5', // red
  '#f9a8d4', // pink
  '#c4b5fd', // purple
  '#93c5fd', // blue
  '#86efac', // green
  '#e5e7eb', // grey
] as const;

export const DEFAULT_STICKY_COLOR = FILL_COLORS[0];
export const DEFAULT_SHAPE_COLOR = '#ffffff';

/** Distinct colours handed out to collaborators for their cursors. */
export const CURSOR_COLORS = [
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
] as const;

/** The same user always gets the same colour, so people recognise each other. */
export function colorForUser(userId: string): string {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return CURSOR_COLORS[hash % CURSOR_COLORS.length]!;
}
