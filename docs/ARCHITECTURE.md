# Architecture

Mirro is a pnpm monorepo of three services and one shared package.

```mermaid
flowchart TB
  subgraph browser["Browser"]
    web["Angular app + canvas engine"]
    local[("IndexedDB<br/>offline copy")]
  end

  subgraph server["Node + Fastify server"]
    api["REST API"]
    ws["Websocket<br/>live sync and cursors"]
    access{{"Permission check"}}
    services["Services<br/>boards, comments, history, AI jobs, voice"]
    rooms["Rooms<br/>one live Yjs document per board"]
    internal["Worker API<br/>shared secret"]
  end

  db[("Postgres (Neon)")]
  worker["AI worker (Python)"]
  llm["Gemini"]
  stt["AssemblyAI"]

  web <--> local
  web -- "HTTPS" --> api
  web <-- "Yjs over WSS" --> ws
  api --> access
  ws --> access
  access --> services
  access --> rooms
  services --> db
  rooms <--> db
  internal <-- "jobs and results" --> worker
  services <--> internal
  worker -- "prompt" --> llm
  services -- "voice token" --> stt
  web -- "audio" --> stt
```

The server and the AI worker run in one container on Render, and the server also serves the built
web app. Only the server talks to the database. The worker is a separate process that takes jobs
and returns results over HTTP with a shared secret. For voice notes the server gets a one-minute
token from AssemblyAI, and the browser then sends its audio there directly. Registering and signing
in happen before there is a board, so they do not go through the board permission check.

| Path              | What it is                                                          |
| ----------------- | ------------------------------------------------------------------- |
| `apps/server`     | Node + Fastify: auth, REST API, realtime sync (Yjs), persistence    |
| `apps/web`        | Angular client with a canvas engine                                 |
| `apps/worker`     | Python worker for the slow AI jobs                                  |
| `packages/shared` | Types and schemas used by every service, including the board layout |

The server is layered: **routes** (HTTP only) → **services** (business rules, permission
checks) → **repositories** (SQL only). `buildApp` in `apps/server/src/app.ts` is the one place
that wires them together.

## Data model

Postgres holds everything that outlives a browser. The content of a board is not split into rows:
it is a Yjs document, stored as binary updates and snapshots.

```mermaid
erDiagram
  users ||--o{ workspace_members : joins
  workspaces ||--o{ workspace_members : has
  workspaces ||--o{ boards : contains
  users ||--o{ board_members : "is given a role"
  boards ||--o{ board_members : overrides
  boards ||--o{ share_links : "shared by"
  boards ||--o{ board_updates : logs
  boards ||--o| board_snapshots : "compacts into"
  boards ||--o{ board_versions : "saved as"
  boards ||--o{ comments : discussed
  comments ||--o{ comments : replies
  comments ||--o{ notifications : raises
  users ||--o{ notifications : receives
  boards ||--o{ ai_jobs : queues
```

| Table                              | What a row is                                                       |
| ---------------------------------- | ------------------------------------------------------------------- |
| `users`                            | An account: email (unique, ignoring case), password hash, name      |
| `workspaces`, `workspace_members`  | A group of boards, and each member's default role in it             |
| `boards`, `board_members`          | A board, and roles that override the workspace role on that board   |
| `share_links`                      | A secret token that gives whoever opens it one role; can be revoked |
| `board_updates`, `board_snapshots` | The board's content (see below)                                     |
| `board_versions`                   | A restorable copy of the whole document                             |
| `comments`, `notifications`        | Discussion about a board, and who should hear about it              |
| `ai_jobs`                          | One request to the AI worker, with its progress and result          |

Inside a board's document, each object has `type` (`sticky`, `rect`, `ellipse`, `text`,
`connector` or `frame`), position and size (`x`, `y`, `w`, `h`), `text`, a stacking order `z`, and
optional fields such as `color`, `rotation`, `parentId` (its frame) and `fromId` / `toId` (what a
connector joins). The full definition is in `packages/shared/src/objects.ts`.

## Accounts

Passwords are hashed with scrypt and a random salt. Signing in returns a signed token (JWT, 7
days); the server keeps no sessions and looks roles up again on every request. Ten failed logins
for one email within 10 minutes block further tries for a while.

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

## The web client

`apps/web` is an Angular app of standalone components using signals. The canvas is not made of
DOM elements: one `<canvas>` is redrawn from data, which is what keeps a 2,000-object board
smooth.

| File (in `src/app/canvas`)   | Role                                                           |
| ---------------------------- | -------------------------------------------------------------- |
| `board-store.ts`             | Owns the Yjs document, the websocket, local storage and undo.  |
| `canvas-controller.ts`       | Turns mouse, touch and keyboard input into edits on the store. |
| `renderer.ts`                | Draws the visible objects. Knows nothing about Yjs.            |
| `viewport.ts`, `geometry.ts` | Pan and zoom maths, hit testing, rotation.                     |
| `theme.ts`                   | Light and dark colours for the canvas.                         |

The store keeps a plain-object cache of the document and a sorted list of objects, and updates
them from Yjs change events. The renderer only reads that cache and only draws what is on screen,
so drawing cost follows what you can see, not the board size. Measured on a 2,000-object board:
all objects in memory by about 0.9 s and drawn by about 1.2 s, with a draw pass of roughly 5 ms.

### Opening a big board quickly

Opening a board used to wait for the websocket, which needs a handshake and then sends the whole
document. The live site sits behind Cloudflare, which does not negotiate websocket compression, so a
2,000-object board travelled as about 316 KB. Two things keep it fast:

- On connect, the server looks up the user, the board, the roles and the stored document together instead of
  one after another, and keeps recently used boards in memory for a few minutes.
- The browser also downloads `GET /api/boards/:id/state` (the whole board as one gzipped update, about
  91 KB for 2,000 objects) at the same moment it starts the websocket, and merges it into the document tagged
  as "not an edit", so it never lands on an undo stack. The websocket then only sends what changed in between.
  If the download fails nothing is lost, because Yjs merges the same updates safely any number of times.

Measured on the live site from a laptop in India: a 2,000-object board was fully loaded in about 1.05 s at the
median, against about 2.3 s over the websocket alone. That was timed by a script for the board data only.
Opening the page in a browser takes longer (about 2.5 s when last checked), because it checks the sign-in
and fetches the board's details first. Times from far away or on slow connections will differ.

### Touch and small screens

Up to 900 px wide the board uses a compact layout. On touch, one finger moves the board unless it
starts on a selected item, a tap selects, and two fingers zoom (`Viewport.pinch`). A mouse behaves
as before.

### Offline and reconnecting

`BoardStore` connects the same document to two places:

- `y-indexeddb` saves every change in the browser, so reloading works with no network.
- `y-websocket` syncs with the server and reconnects on its own. The browser's `online` event
  triggers an immediate retry.

Edits made offline are ordinary Yjs updates. On reconnect the two sides exchange what the other
is missing (the sync protocol) and the CRDT merges them. The UI shows the state ("Live", or
"Offline, changes are saved on this device").

### Undo

Each person has their own `Y.UndoManager`, tracking only edits whose origin is that browser.
Ctrl+Z therefore undoes _your_ last action and never someone else's. `captureTimeout` is set
huge and the canvas calls `stopCapturing()` at the start of each gesture, so one drag, one
resize or one paste is exactly one undo step.

## Version history

`board_versions` stores whole-document snapshots, either saved by a person ("manual") or taken
automatically ("auto", for example the "Before AI" point). Restoring (`BoardVersionService`) does
**not** swap the document. It loads the old state into a scratch document, works out the
difference and applies it to the live board as a normal CRDT edit, so open canvases update live
and nothing is lost: the state before the restore is itself saved as a version.

## Comments and mentions

Comments live in Postgres, not in the CRDT (`comments` table, `CommentService`). Each is about
one object (or the board as a whole) and can be resolved. Replies form threads one level deep
(`parent_id`). `@Display Name` mentions are parsed on the server by `findMentions`: the longest
matching member name wins and a name must end at a word boundary. A mention creates a `mention`
notification. People already in the thread (or, for a new thread, commenting on the same object)
get a `reply` notification, never two for the same comment. The client polls for
comments (every 4 s while the panel is open) and for the notification bell (every 10 s).
Polling was chosen over pushing through the websocket to keep the sync channel purely about the
document; it is the first thing to change if comments need to feel instant.

## The AI facilitator

Three jobs: **cluster** selected sticky notes into themes, **diagram** from a sentence, and
**summary** of the board. The design goal is that a slow, unreliable model call can never block
or corrupt the board.

```
browser --POST /api/boards/:id/ai/jobs--> server   saves a "Before AI" version, inserts ai_jobs row
worker  --POST /api/internal/ai/claim---> server   atomically takes one queued job
worker  --progress / complete-----------> server   validates the result with zod
browser --GET  .../ai/jobs/:jobId (poll)-> server  shows progress, then receives the result
browser applies the result as ONE local edit
```

- **Queue.** `ai_jobs` is a table. A worker claims a job with `FOR UPDATE SKIP LOCKED`, so
  several workers can run side by side without taking the same job. A job stuck in `running`
  is picked up again after a timeout and fails for good after a few attempts. Only a few jobs
  may be active per board.
- **Trust.** The worker calls the server over HTTP with the `x-worker-secret` header and never
  sees the database or the board. It receives plain text taken from the board and returns plain
  JSON. The server checks that JSON against a schema (`packages/shared/src/ai.ts`) and, for
  clustering, that every note id really exists, before it is stored.
- **Providers.** `apps/worker/mirro_worker/providers.py` has `MockProvider` (rule-based, no
  network, used when no key is set and in tests) and `OpenAICompatibleProvider`, which talks to
  any OpenAI-style API through `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL`. A model reply that
  fails validation is retried once, then the worker falls back to the mock so the user still gets
  a sensible result.
- **Applying the result.** The browser that asked for the job calls `applyAiResult`
  (`canvas/ai-apply.ts`). It cuts the undo history, applies every new object in a single Yjs
  transaction, and cuts it again. A grouping that puts four or more notes into a single theme is
  rejected by the worker and asked for again. Applying it that way makes it:
  - **one sync message**, so everyone sees the result appear together;
  - **one undo step**, so the asker's Ctrl+Z removes all of it;
  - **an ordinary edit**, so it merges with whatever others were doing meanwhile.

Ctrl+Z is per person (see above), so it undoes the AI result only for the person who asked.
So that anyone else who can edit can take it back too, the same transaction writes a small record
into the board document (`Y.Map "aiRuns"`): what was added, and where each moved note came from.
Every open canvas sees the record and shows an **Undo AI result** bar for 10 minutes. Pressing it
is an ordinary edit (`packages/shared/src/ai-runs.ts`), so it syncs like any other. Version history
is the fallback: the server saves a "Before AI" version when the job is created.

### Design critique

`critique` is a fourth job kind, but its result is not a board edit. The worker looks at the
labelled shapes and the connectors between them and returns a few short comments, each pointing at
a shape or at the board as a whole. The server then posts them through the normal comments
service as the built-in "Mirro facilitator" account (created by migration 008, with a password
nobody can use to sign in). Writing them on the server means the review still lands if the
asker closes the tab, and they appear in the ordinary comments panel, where an owner can resolve
or delete them. Without a model key the worker runs rule-based checks (a shape that everything
depends on, no cache, no queue for slow work, no auth, no monitoring).

### Voice notes

Each finished phrase becomes one sticky note, placed in the free slot nearest the middle of the
screen and created in its own undo step. There are two ways to get the text, and the board page
picks one:

1. **Streaming (preferred, every modern browser).** The server holds `ASSEMBLYAI_API_KEY`. When
   you click the microphone the browser asks `POST /api/boards/:id/voice/token` for a token that
   lasts one minute (editors only, at most 4 per person per minute). It opens a websocket straight
   to AssemblyAI with that token, so the real key never reaches the browser and our server carries
   no audio. `canvas/voice-stream.ts` reads the microphone through an audio worklet, converts it to
   16 kHz 16-bit samples, and sends 100 ms frames. Partial text drives the live caption; a turn
   that is both ended and formatted becomes a note. Stopping sends `Terminate` and waits for the
   last turn, and a silence timeout and a session limit stop forgotten microphones from billing.
2. **The browser's own speech recognition** (`canvas/voice.ts`), used when the server has no key
   or cannot supply a token, in browsers that have it (Chrome, Edge, Safari).

If neither is possible the button is shown disabled with an explanation. Both engines share one
small set of callbacks, so the page does not care which is running, and tests drive them with
fake microphones and sockets.

## Export and templates

- **PNG** reuses the on-screen `Renderer` on an off-screen canvas, always with the light theme
  and no grid, sized to the content plus padding.
- **SVG** is written separately in `canvas/export.ts` (text is escaped and wrapped by hand).
- **PDF** wraps the rendered image as a JPEG in a small hand-written PDF writer
  (`canvas/pdf.ts`), which avoids shipping a PDF library.
- **Templates** (`canvas/templates.ts`) are plain data: lists of frames, notes and shapes with
  positions. Applying one is a single transaction, so one Ctrl+Z removes the whole template.

## Testing

| Layer             | Tool                 | What it covers                                                     |
| ----------------- | -------------------- | ------------------------------------------------------------------ |
| `packages/shared` | Vitest               | Schemas, permissions, the board document helpers                   |
| `apps/server`     | Vitest + embedded DB | Routes, permissions, realtime rooms, compaction, 2,000-object load |
| `apps/web`        | Vitest               | Geometry, rotation, export, PDF, templates, AI layout, route guard |
| `apps/worker`     | unittest             | Heuristics, validation, providers, job runner                      |

CI (`.github/workflows/ci.yml`) runs install, lint, format check, typecheck, build and every
test on each pull request.

## Deployment

A single `Dockerfile` builds the web app, the server and installs the Python worker. `start.sh`
runs the worker in a restart loop next to the server. The server also serves the built web app,
so the product is one service on one URL. Render runs it from `render.yaml` against a hosted
Postgres (Neon). Migrations run on start.

Things worth knowing:

- Render's free plan sleeps the service after about 15 minutes idle; the first request wakes it.
- `EVAL_MODE=true` is set in `render.yaml` because the evaluation needs the `/api/eval/*` hooks.
  Remove it for a real production deployment.
- `WORKER_SECRET` defaults to `JWT_SECRET` in production, so a single secret is enough.
- Static files are registered when the server starts, so restart it after rebuilding the web app.

## Known limits and trade-offs

The main choices, and what each one costs:

| Choice                                | Why                                                  | Cost                                                     |
| ------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------- |
| CRDT (Yjs), not operational transform | Offline edits merge without a server ordering them   | The same field edited twice keeps only one value         |
| Update log plus snapshot              | Cheap writes, and loading stays quick                | Compaction is one more step that has to be correct       |
| One drawn `<canvas>`, not DOM nodes   | Smooth with thousands of objects                     | Hit testing and text editing are written by hand         |
| AI in a separate worker with a queue  | A slow model never blocks editing                    | One more process, and the browser polls for progress     |
| Comments in Postgres, polled          | The sync channel carries only the document           | Comments are not instant and do not work offline         |
| Clear sign-in errors                  | People learn whether the email or password was wrong | Reveals which emails have accounts; attempts are limited |

Limits:

- Text inside one object is last-writer-wins per field, not merged character by character.
- Comments are not part of the CRDT, so they need a connection (they are not edited offline).
- A single server process holds each open board in memory. Running several server instances would
  need a shared pub/sub channel (for example Redis) so rooms on different instances see each
  other's updates; the room layer is isolated in `realtime/` for that reason.
- The AI result is applied by the requesting browser. If that tab closes before the job finishes,
  the job completes but nothing is placed on the board.
- The failed-login count is kept in memory, so a server restart clears it.
- On touch there is no way to drag a box around several items.
