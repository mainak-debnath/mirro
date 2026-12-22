# Design questions and answers

Short, plain answers to the questions people usually ask about Mirro. Each points at the code so
you can check it. For the full picture see [ARCHITECTURE.md](ARCHITECTURE.md).

## How does the CRDT resolve a conflict?

A board is one Yjs document: a map of object id to a small map of that object's fields. Because
each object is its own map, concurrent edits merge **per field**.

- Alice moves a sticky (`x`, `y`) while Bob edits its `text`: both changes are kept.
- Both change the same field at the same moment: Yjs orders the two writes by client id and a
  logical clock, the same way on every replica, so everyone picks the same winner. One value
  loses, but the screens never disagree.
- One person deletes an object while another edits it: the delete wins.
- Two people add objects at once: both exist, since each has its own id.

Every replica that has seen the same set of updates holds the same state, whatever order they
arrived in. That is why a laptop that was offline for ten minutes can just send its updates when
it reconnects: they are merged like any other. The honest limit: text inside one object is
last-writer-wins, not merged character by character.

_Code:_ `packages/shared/src/board-doc.ts`, `apps/web/src/app/canvas/board-store.ts`.

## How are snapshots and updates stored?

Every change is a small binary Yjs update. The server appends each one to `board_updates` (an
ordered log). After 100 updates, when a board goes idle, or when the server stops, it writes the
whole document to `board_snapshots` (one row per board) together with the id of the last log row
it contains, then deletes the older log rows, all in one transaction.

To load a board the server reads the snapshot and replays only the updates after it. That keeps
the log short, so a 2,000-object board opens quickly. Compaction is safe while people are still
typing, because applying an update twice changes nothing in Yjs.

_Code:_ `apps/server/src/realtime/room.ts`, `apps/server/src/repositories/board-documents.ts`,
`apps/server/migrations/004_board_documents.sql`.

## How does the AI edit stay undoable?

The AI never touches the board directly. A Python worker receives plain text, returns JSON, and
the server validates it. The result only becomes board content when the browser that asked for it
applies it, and it does so inside **one Yjs transaction** with the undo history cut before and
after.

That gives three properties:

1. **One undo step.** Ctrl+Z removes everything the AI added, in one go.
2. **It is a normal edit.** It syncs to everyone like anything else and merges with whatever
   others were doing, so there is no special case in the sync code.
3. **There is a way back for everyone.** Undo is per person (each person's undo manager only
   tracks their own edits), so the person who asked undoes it with Ctrl+Z. Others can restore the
   "Before AI" version the server saved when the job was created.

_Code:_ `apps/web/src/app/canvas/ai-apply.ts`, `apps/server/src/services/ai.ts`.

## Why is the AI a separate worker?

Model calls are slow and sometimes fail. Keeping them out of the request path means a slow model
cannot block editing or the websocket. Jobs sit in a table and a worker claims one with
`FOR UPDATE SKIP LOCKED`, so more workers can run in parallel without double-taking a job, stuck
jobs are retried, and progress is reported back for the progress bar. The worker only talks to
the server over HTTP with a shared secret and never sees the database.

If no model key is set, or a model answer fails validation twice, the worker falls back to a
rule-based provider, so the feature still works.

## Why a CRDT and not operational transformation or "last save wins"?

"Last save wins" loses work. Operational transformation needs a central server to order every
operation, which makes offline editing hard. A CRDT merges on its own, so offline editing and
reconnecting come for free, and the server is just another peer that also stores the history.
Yjs is mature, compact and has ready-made websocket and browser-storage providers.

## How are permissions enforced?

On the server, in one place. `BoardAccessService.require(user, board, action)` answers "may this
person do this?" using the role table in `packages/shared/src/permissions.ts`. The REST routes, the
object endpoints and the websocket all call it. On the socket, messages that would change the
document are dropped unless the role may edit, so a viewer who edits the client code still cannot
write. People without access get a 404, so board ids cannot be guessed.

## How did you make big boards fast?

The canvas is a single `<canvas>` drawn from a cached list of objects, and only the objects in view
are drawn. Loading uses snapshot plus a short log. On a 2,000-object board everything was in memory
in about 0.9 s and drawn by about 1.2 s, and a draw pass takes around 5 ms. A test script drove
twelve live editors with conflicting writes and one editor offline, and all of them converged.

## What would you do next, and what are the weak spots?

- Comments are in Postgres and polled, not pushed. Pushing them over the websocket would make them
  instant, and they cannot be edited offline.
- One server process holds each open board. Scaling out needs a shared channel (for example Redis
  pub/sub) between instances so rooms stay in sync.
- The AI result is applied by the browser that asked, so closing that tab before the job ends
  means nothing is placed.
- Per-field last-writer-wins is fine for position and colour, but a collaborative text type would
  be better for long notes.
