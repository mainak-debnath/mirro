# Architecture

Mirro is a pnpm monorepo of three services and one shared package.

| Path              | What it is                                                          |
| ----------------- | ------------------------------------------------------------------- |
| `apps/server`     | Node + Fastify: auth, REST API, realtime sync (Yjs), persistence    |
| `apps/web`        | Angular client with a canvas engine                                 |
| `apps/worker`     | Python worker for the slow AI jobs                                  |
| `packages/shared` | Types and schemas used by every service, including the board layout |

The server is layered: **routes** (HTTP only) → **services** (business rules, permission
checks) → **repositories** (SQL only). `buildApp` in `apps/server/src/app.ts` is the one place
that wires them together.

## Roles and permissions

There are four roles: owner, editor, commenter, viewer. `packages/shared/src/permissions.ts`
defines what each may do (`can(role, action)`). A user's role on a board is their explicit board
role if they have one, otherwise their role in the board's workspace.

`BoardAccessService.require` is the only function that answers "may this user do this on this
board?". REST routes, the object endpoints and the websocket all call it, so there is one rule
set to audit. Users with no access get 404, so board ids cannot be probed.

## How the CRDT resolves a conflict

A board is a Yjs document. `packages/shared/src/board-doc.ts` defines its layout:

```
doc
└── Y.Map "objects"            object id -> Y.Map of that object's fields
      ├── "abc" -> Y.Map { type, x, y, w, h, text, ... }
      └── "def" -> Y.Map { ... }
```

Each object is its own map, so edits merge **field by field**:

- Alice drags a sticky (changes `x`, `y`) while Bob edits its `text`: both changes survive.
- Alice and Bob both change `x` of the same sticky at the same moment: Yjs orders the two
  writes deterministically (by client id and logical clock), so every replica picks the same
  winner. Nothing diverges, though one of the two values is overwritten.
- One person deletes an object while another edits it: the delete wins and the edit is dropped.
- Two people create objects at the same time: both exist, because each gets its own id.

Every replica applies the same set of updates and ends in the same state, in any order. That
property (convergence) is what makes offline editing safe: edits made offline are just updates
that arrive late.

Text is stored as a plain string per object, so two people typing into the _same_ sticky at the
same instant is last-writer-wins on that field, not character-level merging.

## How snapshots and updates are stored

Every change to a document is a small binary Yjs update. Two tables hold them
(`migrations/004_board_documents.sql`):

- `board_updates`: an append-only log, one row per update.
- `board_snapshots`: at most one row per board, the full document state plus `up_to_id`, the
  id of the last log row it contains.

**Writing.** All changes, whether from a browser, a REST call or the AI worker, pass through
one `update` handler in `Room` (`apps/server/src/realtime/room.ts`). It appends the update to
the log and forwards it to the other connected browsers. Appends are queued so the log keeps the
order of edits.

**Compaction.** After 100 updates (and when a room goes idle or the server shuts down) the room
writes `Y.encodeStateAsUpdate(doc)` as the new snapshot with `up_to_id = last saved id`, and
deletes log rows up to that id, in one transaction. Updates saved after that point stay in the
log. Re-applying an update that a snapshot already contains is harmless, because Yjs updates are
idempotent, so compaction never needs to pause writers.

**Loading.** A board is loaded as `snapshot + every update with id > up_to_id`. The log stays
short, which keeps a 2,000-object board loading in well under two seconds (see
`apps/server/src/routes/concurrency.test.ts`).

## Realtime protocol

`GET /ws/:boardId?token=...` upgrades to a websocket speaking the standard y-websocket protocol
(sync messages plus awareness for cursors). Browsers cannot set headers on a websocket, so the
access token is sent in the query string.

On connect the server checks the token, then `board:read`. For every incoming message:

- sync step 1 (a request for the document) and awareness (cursor and name) are always allowed;
- any message that would change the document is dropped unless the user's role has
  `board:edit`.

So a viewer who tampers with the client still cannot write. Roles are re-checked every 15
seconds, so revoking access closes the socket.

## REST test hooks

`GET/POST/PATCH/DELETE /api/boards/:id/objects` read and edit the **same live document** the
browsers use (`BoardObjectsService`), so a REST edit is saved, merged and pushed to every open
canvas like any other change. `POST /api/eval/session` creates a board with one user per role;
it only exists when `EVAL_MODE=true`.
