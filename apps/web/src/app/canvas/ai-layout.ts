import type { BoardObject, ClusterResult, DiagramResult, SummaryResult } from '@mirro/shared';

/**
 * Turns an AI answer into positions on the board. These are pure functions (no
 * canvas, no Yjs), so the arrangement can be tested on its own; `ai-apply.ts`
 * is the part that actually creates the objects.
 */

export interface Point {
  x: number;
  y: number;
}

const FRAME_PADDING = 28;
const FRAME_TITLE = 44;
const GAP = 24;
const FRAME_GAP = 70;
const ROW_LIMIT = 1700;

export interface PlacedFrame {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Notes inside, with their new top-left corner. */
  notes: { id: string; x: number; y: number }[];
}

/** One frame per theme, laid out left to right (wrapping), with its notes in a grid. */
export function layoutClusters(
  notes: readonly BoardObject[],
  result: ClusterResult,
  origin: Point,
): PlacedFrame[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const frames: PlacedFrame[] = [];
  let cursorX = origin.x;
  let cursorY = origin.y;
  let rowHeight = 0;

  for (const theme of result.themes) {
    const members = theme.noteIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    if (members.length === 0) continue;

    const cellW = Math.max(...members.map((n) => n.w));
    const cellH = Math.max(...members.map((n) => n.h));
    const columns = Math.min(4, Math.ceil(Math.sqrt(members.length)));
    const rows = Math.ceil(members.length / columns);
    const w = FRAME_PADDING * 2 + columns * cellW + (columns - 1) * GAP;
    const h = FRAME_TITLE + FRAME_PADDING + rows * cellH + (rows - 1) * GAP;

    if (cursorX > origin.x && cursorX + w - origin.x > ROW_LIMIT) {
      cursorX = origin.x;
      cursorY += rowHeight + FRAME_GAP;
      rowHeight = 0;
    }

    frames.push({
      label: theme.label,
      x: cursorX,
      y: cursorY,
      w,
      h,
      notes: members.map((note, index) => ({
        id: note.id,
        x: cursorX + FRAME_PADDING + (index % columns) * (cellW + GAP),
        y: cursorY + FRAME_TITLE + Math.floor(index / columns) * (cellH + GAP),
      })),
    });
    cursorX += w + FRAME_GAP;
    rowHeight = Math.max(rowHeight, h);
  }
  return frames;
}

export interface PlacedNode {
  key: string;
  label: string;
  shape: 'rect' | 'ellipse';
  x: number;
  y: number;
  w: number;
  h: number;
}

const NODE_W = 190;
const NODE_H = 76;
const NODE_GAP_X = 70;
const NODE_GAP_Y = 100;

/**
 * Lays a diagram out in layers, top to bottom: a node sits one layer below the deepest
 * node that points at it. Cycles are tolerated (the back edge is ignored for layering).
 */
export function layoutDiagram(
  result: DiagramResult,
  origin: Point,
): { nodes: PlacedNode[]; edges: DiagramResult['edges'] } {
  const ids = new Set(result.nodes.map((n) => n.id));
  const edges = result.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);

  const layer = new Map<string, number>(result.nodes.map((n) => [n.id, 0]));
  // Relax edges at most once per node, which settles every acyclic graph.
  for (let pass = 0; pass < result.nodes.length; pass++) {
    let changed = false;
    for (const edge of edges) {
      const next = layer.get(edge.from)! + 1;
      if (next > layer.get(edge.to)! && next < result.nodes.length) {
        layer.set(edge.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const rows = new Map<number, typeof result.nodes>();
  for (const node of result.nodes) {
    const index = layer.get(node.id)!;
    rows.set(index, [...(rows.get(index) ?? []), node]);
  }
  const widest = Math.max(...[...rows.values()].map((r) => r.length));
  const totalWidth = widest * NODE_W + (widest - 1) * NODE_GAP_X;

  const nodes: PlacedNode[] = [];
  for (const [index, row] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    const rowWidth = row.length * NODE_W + (row.length - 1) * NODE_GAP_X;
    const startX = origin.x - totalWidth / 2 + (totalWidth - rowWidth) / 2;
    row.forEach((node, column) => {
      nodes.push({
        key: node.id,
        label: node.label,
        shape: node.shape,
        x: startX + column * (NODE_W + NODE_GAP_X),
        y: origin.y + index * (NODE_H + NODE_GAP_Y),
        w: NODE_W,
        h: NODE_H,
      });
    });
  }
  return { nodes, edges };
}

export interface PlacedSummary {
  frame: { x: number; y: number; w: number; h: number };
  text: { x: number; y: number; w: number; h: number; value: string };
  actions: { x: number; y: number; w: number; h: number; value: string }[];
}

const STICKY = 170;

/** A frame holding the summary text, with one sticky note per action item underneath. */
export function layoutSummary(result: SummaryResult, origin: Point): PlacedSummary {
  const columns = Math.min(4, Math.max(1, result.actionItems.length));
  const rows = Math.ceil(result.actionItems.length / columns);
  const innerW = Math.max(520, columns * STICKY + (columns - 1) * GAP);
  const textH = 40 + Math.ceil(result.summary.length / 70) * 26;
  const actionsTop = FRAME_TITLE + textH + GAP;
  const w = innerW + FRAME_PADDING * 2;
  const h =
    FRAME_TITLE + textH + (rows > 0 ? GAP + rows * STICKY + (rows - 1) * GAP : 0) + FRAME_PADDING;
  const left = origin.x - w / 2;
  const top = origin.y;

  return {
    frame: { x: left, y: top, w, h },
    text: {
      x: left + FRAME_PADDING,
      y: top + FRAME_TITLE,
      w: innerW,
      h: textH,
      value: result.summary,
    },
    actions: result.actionItems.map((value, index) => ({
      x: left + FRAME_PADDING + (index % columns) * (STICKY + GAP),
      y: top + actionsTop + Math.floor(index / columns) * (STICKY + GAP),
      w: STICKY,
      h: STICKY,
      value,
    })),
  };
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where to put new content that is about `size` big, centred on `wanted`. If that spot
 * is already occupied, the content goes just below everything on the board instead, so
 * a result never lands on top of someone's work.
 */
export function freeSpot(
  existing: readonly Box[],
  wanted: Point,
  size: { w: number; h: number },
): Point {
  const area = { x: wanted.x - size.w / 2, y: wanted.y - size.h / 2, w: size.w, h: size.h };
  if (!existing.some((rect) => overlaps(rect, area))) return { x: wanted.x, y: area.y };

  const bottom = Math.max(...existing.map((r) => r.y + r.h));
  const left = Math.min(...existing.map((r) => r.x));
  const right = Math.max(...existing.map((r) => r.x + r.w));
  return { x: (left + right) / 2, y: bottom + 120 };
}
