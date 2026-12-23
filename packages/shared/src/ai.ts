import { z } from 'zod';

/**
 * The contract between the server, the Python worker and the browser for AI jobs.
 *
 * A job goes queued -> running -> done (or failed). The worker only ever sees plain
 * text taken from the board and returns plain JSON; it never touches the board.
 * The browser that asked for the job turns the result into board objects, as one
 * local edit, so the change syncs to everyone and Ctrl+Z reverses it.
 */

export const AI_KINDS = ['cluster', 'diagram', 'summary', 'critique'] as const;
export type AiKind = (typeof AI_KINDS)[number];
export const aiKindSchema = z.enum(AI_KINDS);

export const AI_STATUSES = ['queued', 'running', 'done', 'failed'] as const;
export type AiStatus = (typeof AI_STATUSES)[number];

// ---- what a client may ask for ----------------------------------------------

export const createAiJobSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('cluster'), objectIds: z.array(z.string().max(64)).min(2).max(150) }),
  z.object({ kind: z.literal('diagram'), prompt: z.string().trim().min(3).max(1500) }),
  z.object({ kind: z.literal('summary') }),
  /** Review a diagram. With no ids the whole board is reviewed. */
  z.object({
    kind: z.literal('critique'),
    objectIds: z.array(z.string().max(64)).max(300).optional(),
  }),
]);
export type CreateAiJobInput = z.infer<typeof createAiJobSchema>;

// ---- what the worker receives (built by the server from the live board) -------

export const clusterInputSchema = z.object({
  notes: z.array(z.object({ id: z.string(), text: z.string() })).min(2),
});
export const diagramInputSchema = z.object({ prompt: z.string() });
export const summaryInputSchema = z.object({
  items: z.array(z.object({ type: z.string(), text: z.string() })),
});

export const critiqueInputSchema = z.object({
  nodes: z.array(z.object({ id: z.string(), type: z.string(), text: z.string() })).min(2),
  edges: z.array(z.object({ from: z.string(), to: z.string() })),
});

// ---- what the worker returns -------------------------------------------------

const label = z.string().trim().min(1).max(80);

export const clusterResultSchema = z.object({
  themes: z
    .array(z.object({ label, noteIds: z.array(z.string().max(64)).min(1).max(150) }))
    .min(1)
    .max(20),
});
export type ClusterResult = z.infer<typeof clusterResultSchema>;

export const diagramResultSchema = z.object({
  nodes: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        label,
        shape: z.enum(['rect', 'ellipse']).default('rect'),
      }),
    )
    .min(1)
    .max(40),
  edges: z
    .array(
      z.object({
        from: z.string().min(1).max(40),
        to: z.string().min(1).max(40),
        label: z.string().max(60).optional(),
      }),
    )
    .max(80),
});
export type DiagramResult = z.infer<typeof diagramResultSchema>;

export const summaryResultSchema = z.object({
  summary: z.string().trim().min(1).max(1500),
  actionItems: z.array(z.string().trim().min(1).max(200)).max(12),
});
export type SummaryResult = z.infer<typeof summaryResultSchema>;

/**
 * A design review: short, specific comments. `objectId` ties a comment to one shape;
 * without it the comment is about the design as a whole. The server turns each one into
 * a normal board comment written by the facilitator.
 */
export const critiqueResultSchema = z.object({
  comments: z
    .array(
      z.object({
        objectId: z.string().max(64).nullish(),
        text: z.string().trim().min(1).max(400),
      }),
    )
    .min(1)
    .max(8),
});
export type CritiqueResult = z.infer<typeof critiqueResultSchema>;

export const RESULT_SCHEMAS = {
  cluster: clusterResultSchema,
  diagram: diagramResultSchema,
  summary: summaryResultSchema,
  critique: critiqueResultSchema,
} as const;

export type AiResult = ClusterResult | DiagramResult | SummaryResult | CritiqueResult;

/** A job as the browser sees it. `result` is present once the job is done. */
export interface AiJob {
  id: string;
  boardId: string;
  kind: AiKind;
  status: AiStatus;
  /** 0 to 100. */
  progress: number;
  message: string;
  result: AiResult | null;
  error: string | null;
}
