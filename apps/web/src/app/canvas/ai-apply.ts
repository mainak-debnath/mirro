import type {
  AiJob,
  BoardObject,
  ClusterResult,
  DiagramResult,
  SummaryResult,
} from '@mirro/shared';
import type { Rect } from './geometry';
import { freeSpot } from './ai-layout';
import { layoutClusters, layoutDiagram, layoutSummary, type Point } from './ai-layout';
import type { BoardStore } from './board-store';

/**
 * Writes an AI answer onto the board.
 *
 * Everything happens inside one `store.transact`, and the undo history is cut before and
 * after it, so the whole result is a single step: one Ctrl+Z removes it. It is an ordinary
 * edit by the person who asked, so it syncs to everyone like anything they draw.
 *
 * Returns the ids of the objects that were added or moved, so they can be selected.
 */
export function applyAiResult(
  store: BoardStore,
  job: AiJob,
  origin: Point,
  existing: readonly Rect[] = [],
): string[] {
  if (!job.result) return [];
  const touched: string[] = [];

  store.stopCapturing();
  store.transact(() => {
    switch (job.kind) {
      case 'cluster':
        touched.push(...applyClusters(store, job.result as ClusterResult));
        break;
      case 'diagram':
        touched.push(
          ...applyDiagram(
            store,
            job.result as DiagramResult,
            freeSpot(existing, origin, { w: 900, h: 700 }),
          ),
        );
        break;
      case 'critique':
        break; // written as comments by the server, nothing to draw
      case 'summary':
        touched.push(
          ...applySummary(
            store,
            job.result as SummaryResult,
            freeSpot(existing, origin, { w: 700, h: 600 }),
          ),
        );
        break;
    }
  });
  store.stopCapturing();
  return touched;
}

/** Where the notes were, so the new frames appear where the user was already looking. */
function applyClusters(store: BoardStore, result: ClusterResult): string[] {
  const notes = result.themes
    .flatMap((t) => t.noteIds)
    .flatMap((id) => {
      const object = store.get(id);
      return object ? [object] : [];
    });
  if (notes.length === 0) return [];
  const origin: Point = {
    x: Math.min(...notes.map((n) => n.x)),
    y: Math.min(...notes.map((n) => n.y)),
  };

  const touched: string[] = [];
  for (const placed of layoutClusters(notes as BoardObject[], result, origin)) {
    const frame = store.create({
      type: 'frame',
      x: placed.x,
      y: placed.y,
      w: placed.w,
      h: placed.h,
      text: placed.label,
    });
    touched.push(frame.id);
    for (const note of placed.notes) {
      store.patch(note.id, { x: note.x, y: note.y, parentId: frame.id });
      touched.push(note.id);
    }
  }
  return touched;
}

function applyDiagram(store: BoardStore, result: DiagramResult, origin: Point): string[] {
  const { nodes, edges } = layoutDiagram(result, origin);
  const ids = new Map<string, string>();
  const centre = new Map<string, Point>();
  const touched: string[] = [];

  for (const node of nodes) {
    const created = store.create({
      type: node.shape,
      x: node.x,
      y: node.y,
      w: node.w,
      h: node.h,
      text: node.label,
    });
    ids.set(node.key, created.id);
    centre.set(node.key, { x: node.x + node.w / 2, y: node.y + node.h / 2 });
    touched.push(created.id);
  }

  for (const edge of edges) {
    const from = centre.get(edge.from)!;
    const to = centre.get(edge.to)!;
    const connector = store.create({
      type: 'connector',
      x: from.x,
      y: from.y,
      x2: to.x,
      y2: to.y,
      w: Math.abs(to.x - from.x),
      h: Math.abs(to.y - from.y),
      text: edge.label ?? '',
      fromId: ids.get(edge.from)!,
      toId: ids.get(edge.to)!,
    });
    touched.push(connector.id);
  }
  return touched;
}

function applySummary(store: BoardStore, result: SummaryResult, origin: Point): string[] {
  const placed = layoutSummary(result, origin);
  const frame = store.create({
    type: 'frame',
    ...placed.frame,
    text: 'Board summary',
  });
  const text = store.create({
    type: 'text',
    x: placed.text.x,
    y: placed.text.y,
    w: placed.text.w,
    h: placed.text.h,
    text: placed.text.value,
    parentId: frame.id,
  });
  const touched = [frame.id, text.id];
  for (const action of placed.actions) {
    const note = store.create({
      type: 'sticky',
      x: action.x,
      y: action.y,
      w: action.w,
      h: action.h,
      text: action.value,
      color: '#fde68a',
      parentId: frame.id,
    });
    touched.push(note.id);
  }
  return touched;
}
