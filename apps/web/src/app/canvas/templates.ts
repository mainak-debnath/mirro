import type { BoardObject } from '@mirro/shared';
import type { BoardStore } from './board-store';
import type { Point } from './ai-layout';

type Kind = Extract<BoardObject['type'], 'sticky' | 'rect' | 'ellipse' | 'text' | 'frame'>;

/** One piece of a template. `key` names it so frames and connectors can refer to it. */
export interface TemplatePiece {
  key: string;
  type: Kind;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color?: string;
  /** Key of the frame this piece sits inside. */
  parent?: string;
}

export interface TemplateLink {
  from: string;
  to: string;
  label?: string;
}

export interface BoardTemplate {
  id: string;
  name: string;
  description: string;
  pieces: TemplatePiece[];
  links: TemplateLink[];
}

const YELLOW = '#fde68a';
const GREEN = '#86efac';
const PINK = '#f9a8d4';
const BLUE = '#93c5fd';
const PURPLE = '#c4b5fd';

const frame = (key: string, x: number, y: number, w: number, h: number, text: string) =>
  ({ key, type: 'frame', x, y, w, h, text }) satisfies TemplatePiece;

const note = (
  key: string,
  parent: string,
  x: number,
  y: number,
  text: string,
  color = YELLOW,
): TemplatePiece => ({ key, type: 'sticky', x, y, w: 170, h: 170, text, color, parent });

/** Three columns of a team retrospective, each with a prompt to get people writing. */
const retrospective: BoardTemplate = {
  id: 'retro',
  name: 'Retrospective',
  description: 'What went well, what to improve, and what to do next.',
  pieces: [
    frame('well', 0, 0, 420, 560, 'Went well'),
    frame('improve', 460, 0, 420, 560, 'To improve'),
    frame('actions', 920, 0, 420, 560, 'Action items'),
    note('w1', 'well', 40, 70, 'Add what worked for the team', GREEN),
    note('i1', 'improve', 500, 70, 'Add what slowed us down', PINK),
    note('a1', 'actions', 960, 70, 'Turn ideas into owners and dates', YELLOW),
  ],
  links: [],
};

/** Four columns for tracking work from idea to finished. */
const kanban: BoardTemplate = {
  id: 'kanban',
  name: 'Kanban board',
  description: 'Backlog, to do, doing and done, with example cards.',
  pieces: [
    frame('backlog', 0, 0, 340, 640, 'Backlog'),
    frame('todo', 380, 0, 340, 640, 'To do'),
    frame('doing', 760, 0, 340, 640, 'Doing'),
    frame('done', 1140, 0, 340, 640, 'Done'),
    note('b1', 'backlog', 85, 70, 'Idea we might build', PURPLE),
    note('t1', 'todo', 465, 70, 'Next task to pick up', BLUE),
    note('d1', 'doing', 845, 70, 'Work in progress', YELLOW),
    note('x1', 'done', 1225, 70, 'Finished and shipped', GREEN),
  ],
  links: [],
};

/** The classic two-by-two for strengths, weaknesses, opportunities and threats. */
const swot: BoardTemplate = {
  id: 'swot',
  name: 'SWOT analysis',
  description: 'Strengths, weaknesses, opportunities and threats.',
  pieces: [
    frame('s', 0, 0, 520, 400, 'Strengths'),
    frame('w', 560, 0, 520, 400, 'Weaknesses'),
    frame('o', 0, 440, 520, 400, 'Opportunities'),
    frame('t', 560, 440, 520, 400, 'Threats'),
    note('s1', 's', 40, 70, 'What do we do well?', GREEN),
    note('w1', 'w', 600, 70, 'Where do we fall short?', PINK),
    note('o1', 'o', 40, 510, 'What could we take advantage of?', BLUE),
    note('t1', 't', 600, 510, 'What could hurt us?', YELLOW),
  ],
  links: [],
};

/** A topic in the middle with ideas branching off it. */
const brainstorm: BoardTemplate = {
  id: 'brainstorm',
  name: 'Brainstorm',
  description: 'A central topic with branches for ideas.',
  pieces: [
    { key: 'topic', type: 'ellipse', x: 260, y: 230, w: 260, h: 150, text: 'Our topic' },
    { key: 'n', type: 'sticky', x: 305, y: 0, w: 170, h: 170, text: 'Idea', color: YELLOW },
    { key: 'e', type: 'sticky', x: 620, y: 220, w: 170, h: 170, text: 'Idea', color: GREEN },
    { key: 's', type: 'sticky', x: 305, y: 450, w: 170, h: 170, text: 'Idea', color: PINK },
    { key: 'w', type: 'sticky', x: -10, y: 220, w: 170, h: 170, text: 'Idea', color: BLUE },
  ],
  links: [
    { from: 'topic', to: 'n' },
    { from: 'topic', to: 'e' },
    { from: 'topic', to: 's' },
    { from: 'topic', to: 'w' },
  ],
};

/** A small flowchart to edit: start, steps, a decision and an end. */
const userFlow: BoardTemplate = {
  id: 'flow',
  name: 'User flow',
  description: 'Start, steps, a decision and an end, already connected.',
  pieces: [
    { key: 'start', type: 'ellipse', x: 0, y: 0, w: 200, h: 90, text: 'Start' },
    { key: 'step', type: 'rect', x: 0, y: 150, w: 200, h: 90, text: 'First step' },
    { key: 'check', type: 'rect', x: 0, y: 300, w: 200, h: 90, text: 'Is it ok?' },
    { key: 'fix', type: 'rect', x: 300, y: 300, w: 200, h: 90, text: 'Fix it' },
    { key: 'end', type: 'ellipse', x: 0, y: 450, w: 200, h: 90, text: 'Done' },
  ],
  links: [
    { from: 'start', to: 'step' },
    { from: 'step', to: 'check' },
    { from: 'check', to: 'end', label: 'Yes' },
    { from: 'check', to: 'fix', label: 'No' },
    { from: 'fix', to: 'step' },
  ],
};

/** Five stages across, with what the person does, thinks and feels at each one. */
const userJourney: BoardTemplate = (() => {
  const stages = ['Discover', 'Sign up', 'First use', 'Getting value', 'Come back'];
  const rows = [
    { id: 'does', label: 'Doing', color: YELLOW, hint: 'What does the person do?' },
    { id: 'thinks', label: 'Thinking', color: BLUE, hint: 'What are they asking themselves?' },
    { id: 'feels', label: 'Feeling', color: PINK, hint: 'Happy, stuck, annoyed?' },
  ];
  const colW = 240;
  const pieces: TemplatePiece[] = [];
  stages.forEach((stage, c) => {
    pieces.push(frame(`stage${c}`, c * colW, 0, colW - 20, 700, stage));
    rows.forEach((row, r) => {
      pieces.push(
        note(
          `${row.id}${c}`,
          `stage${c}`,
          c * colW + 25,
          60 + r * 210,
          c === 0 ? row.hint : '',
          row.color,
        ),
      );
    });
  });
  const links = stages.slice(1).map((_, c) => ({ from: `stage${c}`, to: `stage${c + 1}` }));
  return {
    id: 'journey',
    name: 'User journey',
    description: 'Stages from discovery to coming back, with doing, thinking and feeling rows.',
    pieces,
    links,
  };
})();

export const TEMPLATES: readonly BoardTemplate[] = [
  retrospective,
  kanban,
  swot,
  brainstorm,
  userFlow,
  userJourney,
];

export const templateById = (id: string | null | undefined): BoardTemplate | undefined =>
  TEMPLATES.find((t) => t.id === id);

/** Width and height of everything in the template. */
export function templateSize(template: BoardTemplate): { w: number; h: number } {
  const right = Math.max(...template.pieces.map((p) => p.x + p.w));
  const bottom = Math.max(...template.pieces.map((p) => p.y + p.h));
  const left = Math.min(...template.pieces.map((p) => p.x));
  const top = Math.min(...template.pieces.map((p) => p.y));
  return { w: right - left, h: bottom - top };
}

/**
 * Puts a template on the board, centred on `centre`, as one undoable step.
 * Returns the ids of everything that was added.
 */
export function applyTemplate(store: BoardStore, template: BoardTemplate, centre: Point): string[] {
  const left = Math.min(...template.pieces.map((p) => p.x));
  const top = Math.min(...template.pieces.map((p) => p.y));
  const size = templateSize(template);
  const dx = centre.x - size.w / 2 - left;
  const dy = centre.y - size.h / 2 - top;

  const ids = new Map<string, string>();
  const middles = new Map<string, Point>();
  const added: string[] = [];

  store.stopCapturing();
  store.transact(() => {
    // Frames first, so notes drawn later sit on top of them.
    const ordered = [...template.pieces].sort(
      (a, b) => Number(b.type === 'frame') - Number(a.type === 'frame'),
    );
    for (const piece of ordered) {
      const created = store.create({
        type: piece.type,
        x: piece.x + dx,
        y: piece.y + dy,
        w: piece.w,
        h: piece.h,
        text: piece.text,
        ...(piece.color ? { color: piece.color } : {}),
        ...(piece.parent ? { parentId: ids.get(piece.parent) } : {}),
      });
      ids.set(piece.key, created.id);
      middles.set(piece.key, { x: piece.x + dx + piece.w / 2, y: piece.y + dy + piece.h / 2 });
      added.push(created.id);
    }
    for (const link of template.links) {
      const from = middles.get(link.from)!;
      const to = middles.get(link.to)!;
      const connector = store.create({
        type: 'connector',
        x: from.x,
        y: from.y,
        x2: to.x,
        y2: to.y,
        w: Math.abs(to.x - from.x),
        h: Math.abs(to.y - from.y),
        text: link.label ?? '',
        fromId: ids.get(link.from)!,
        toId: ids.get(link.to)!,
      });
      added.push(connector.id);
    }
  });
  store.stopCapturing();
  return added;
}
