import type * as Y from 'yjs';
import { getObjectsMap } from './board-doc.js';

/**
 * A note book kept inside the board document: one entry per AI result that was put on
 * the board, saying what it added and where it moved things from.
 *
 * Ctrl+Z only undoes what you did yourself, so on its own it cannot undo a result that
 * somebody else asked for. Because this record travels with the board, every open
 * canvas knows what the AI changed and anyone who can edit can take it back.
 */
export const AI_RUNS_KEY = 'aiRuns';

/** A note the AI moved, with where it was before. No `parentId` means it was not in a frame. */
export interface AiRunMove {
  id: string;
  x: number;
  y: number;
  parentId?: string;
}

export interface AiRun {
  /** The id of the AI job, so recording the same result twice changes nothing. */
  id: string;
  kind: string;
  /** Display name of the person who asked. */
  by: string;
  /** Milliseconds since 1970, from the asker's clock. */
  at: number;
  /** Objects the AI added. */
  created: string[];
  moved: AiRunMove[];
}

export const getAiRunsMap = (doc: Y.Doc): Y.Map<AiRun> => doc.getMap<AiRun>(AI_RUNS_KEY);

export function recordAiRun(doc: Y.Doc, run: AiRun, origin?: unknown): void {
  doc.transact(() => getAiRunsMap(doc).set(run.id, run), origin);
}

/** Every recorded run, oldest first. */
export function listAiRuns(doc: Y.Doc): AiRun[] {
  return [...getAiRunsMap(doc).values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/** True while something the run added is still on the board. */
export function canUndoAiRun(doc: Y.Doc, run: AiRun): boolean {
  const objects = getObjectsMap(doc);
  return run.created.some((id) => objects.has(id));
}

/**
 * Takes an AI result back off the board: removes what it added (and any arrow attached to
 * those objects) and puts moved notes where they were. Things that are already gone are
 * skipped. Returns false when there was nothing left to undo.
 *
 * It is an ordinary edit, so it merges with whatever people are doing right now, and the
 * person who pressed the button can undo it again with Ctrl+Z.
 */
export function undoAiRun(doc: Y.Doc, run: AiRun, origin?: unknown): boolean {
  const objects = getObjectsMap(doc);
  const doomed = new Set(run.created.filter((id) => objects.has(id)));
  if (doomed.size === 0) return false;

  doc.transact(() => {
    objects.forEach((map, id) => {
      if (map.get('type') !== 'connector') return;
      if (doomed.has(map.get('fromId') as string) || doomed.has(map.get('toId') as string)) {
        doomed.add(id);
      }
    });
    for (const id of doomed) objects.delete(id);
    for (const move of run.moved) {
      const map = objects.get(move.id);
      if (!map) continue;
      map.set('x', move.x);
      map.set('y', move.y);
      if (move.parentId === undefined) map.delete('parentId');
      else map.set('parentId', move.parentId);
    }
  }, origin);
  return true;
}
