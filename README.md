# Mirro

A realtime collaborative whiteboard with an AI facilitator.

Many people edit one infinite canvas at the same time without conflicts, edits made offline merge
cleanly on reconnect, and an assistant can group sticky notes, turn a sentence into a diagram and
summarise the board.

**Live demo:** https://mirro-1rmq.onrender.com (free hosting: the first visit after a quiet period
takes about a minute to wake up).

## What it does

- **Canvas:** sticky notes, rectangles, ellipses, text, connectors and frames. Pan, zoom, rotate,
  resize, multi-select, copy and paste, minimap. Smooth with 2,000 objects.
- **Realtime:** live cursors and names, ten or more editors at once, built on a CRDT (Yjs) so
  simultaneous edits merge instead of overwriting.
- **Offline:** work without a connection; changes are saved in the browser and merge on reconnect.
- **Access:** workspaces and boards with owner, editor, commenter and viewer roles, enforced on the
  server, plus share links per role.
- **History:** save named versions, restore any of them without losing the way forward.
- **Comments:** comment on an object, mention people with `@name`, get notifications.
- **AI facilitator:** group notes into themes, draw a diagram from text, summarise the board. Runs
  in the background with progress, and the result is a normal edit you can undo.
- **Critique my design:** the facilitator reviews a system diagram (or just the selected shapes) and
  leaves comments on the weak spots, such as a single point of failure or a missing cache.
- **Voice notes:** click the microphone in the tool dock and speak; each phrase becomes a sticky
  note. Works in every modern browser when a transcription key is configured (audio then goes to
  AssemblyAI); otherwise it uses the browser's own speech recognition where it exists.
- **Export and templates:** PNG, SVG and PDF export; Retrospective, Kanban, SWOT, Brainstorm,
  User flow and User journey starters.
- Light and dark themes.
- **Phones and tablets:** a compact layout; pinch to zoom, drag to move the board, tap to select.

## Feature status

| Requirement                                                 | Status    | Notes                                                                          |
| ----------------------------------------------------------- | --------- | ------------------------------------------------------------------------------ |
| Workspaces, four roles enforced on the server, share links  | Done      |                                                                                |
| Canvas: pan, zoom, shapes, notes, text, connectors, frames  | Done      | Includes select, move, resize and rotate                                       |
| Undo and redo for each person                               | Done      |                                                                                |
| Realtime sync, live cursors and names, many editors         | Done      | Automated test: 6 editors plus REST writes                                     |
| Reconnect and offline merge                                 | Done      |                                                                                |
| Snapshot compaction, version history with restore           | Done      |                                                                                |
| A 2,000-object board loads in under 2 seconds               | Done      | Automated test on a local server; over the internet it depends on the distance |
| Comments, replies, mentions and notifications               | Done      |                                                                                |
| AI: group notes, text to diagram, summary with action items | Done      | Runs in the background with progress; anyone who can edit can undo the result  |
| Test hooks behind `EVAL_MODE`                               | Done      | See [Test hooks](#test-hooks)                                                  |
| Export to PNG, SVG and PDF; templates                       | Done      | Includes Retrospective and User journey                                        |
| Bonus: critique my design                                   | Done      |                                                                                |
| Bonus: voice to sticky notes                                | Done      | Needs microphone permission                                                    |
| Bonus: Redis pub/sub across two server instances            | Not built | One server process holds each open board                                       |

## How it is built

| Service        | Path              | Responsibility                                         |
| -------------- | ----------------- | ------------------------------------------------------ |
| Web client     | `apps/web`        | Angular app and a canvas engine (pan, zoom, drawing)   |
| Server         | `apps/server`     | Auth, workspaces, roles, realtime sync (Yjs), REST API |
| AI worker      | `apps/worker`     | Async jobs: clustering, text-to-diagram, board summary |
| Shared package | `packages/shared` | Object schema, roles and AI contracts used by all      |

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit, how conflicts are
resolved, how data is stored and how the AI edit stays undoable.

## Run it locally

Requirements: Node 22+, pnpm and Python 3.12+ (for the AI worker).

```sh
pnpm install   # installs everything and builds the shared package
pnpm dev       # starts the API (4000), the web app (4200) and the AI worker
```

Open http://localhost:4200, create an account and a board. To try collaboration, open the board
in a second (private) window with another account and join it through **Share**.

In development the server keeps its data in `apps/server/.data/` (an embedded Postgres), so
nothing needs installing. Delete that folder to start fresh. Set `DATABASE_URL` to use a real
Postgres instead.

`pnpm dev` also starts the AI worker. Without a model key it uses a built-in rule-based provider, so the AI menu works offline too.

| Command          | What it does                      |
| ---------------- | --------------------------------- |
| `pnpm test`      | Runs every package's tests        |
| `pnpm lint`      | ESLint                            |
| `pnpm typecheck` | TypeScript across all packages    |
| `pnpm build`     | Production build of every package |
| `pnpm format`    | Prettier                          |

`pnpm test` includes the worker's Python tests (`python -m unittest`).

On Windows PowerShell, if scripts are blocked, run
`Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` once.

## Configuration

Everything is set by environment variable.

| Variable             | Used by | Purpose                                                                                                                                  |
| -------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`           | server  | Set to `production` when deployed.                                                                                                       |
| `JWT_SECRET`         | server  | Signs sessions (16+ characters). Required in production.                                                                                 |
| `DATABASE_URL`       | server  | Postgres connection string. Without it an embedded local database is used.                                                               |
| `PORT`               | server  | Port to listen on (default 4000).                                                                                                        |
| `WEB_DIST`           | server  | Folder of the built web app (default `../web/dist/web/browser`).                                                                         |
| `EVAL_MODE`          | server  | `true` enables the `/api/eval/*` test hooks. Leave off for real use.                                                                     |
| `WORKER_SECRET`      | both    | Shared secret between server and worker. Defaults to `JWT_SECRET` in production.                                                         |
| `MIRRO_API_URL`      | worker  | Where the server is (default `http://127.0.0.1:4000`).                                                                                   |
| `ASSEMBLYAI_API_KEY` | server  | Key for streaming voice notes in every browser. Without it, voice notes use the browser's own speech recognition (Chrome, Edge, Safari). |
| `LLM_API_KEY`        | worker  | Key for an OpenAI-compatible model. Without it the rule-based provider is used.                                                          |
| `LLM_BASE_URL`       | worker  | Base URL of that API (for example `https://generativelanguage.googleapis.com/v1beta/openai`).                                            |
| `LLM_MODEL`          | worker  | Model name to request.                                                                                                                   |

Never commit keys. Set them in your host's dashboard. `.env.example` lists every variable with a
safe placeholder; copy it to `apps/server/.env` for local work.

## Test logins

There are no shared passwords. Sign-up is open: create an account at `/register` with any email,
create a workspace, then a board, and invite others from the Share button.

To look at the same board as four people with different roles, use the test hooks below. On a
server with `EVAL_MODE=true`, `POST /api/eval/session` makes a board and four users
(owner, editor, commenter and viewer) and returns a token for each. To open that board in a
browser as one of them, open the site's console and run:

    localStorage.setItem('mirro.token', '<one of the tokens>')

then visit `/boards/<board_id>`. Use a separate browser profile, or a different address such as
`localhost` next to `127.0.0.1`, for each person, because the token is stored per site.

## Test hooks

When `EVAL_MODE=true` the server exposes a small API for automated checks. All of it goes through
the same Yjs document the canvas uses, so changes made through it appear live on open boards.

- `POST /api/eval/session` returns `{ board_id, owner_token, editor_token, commenter_token, viewer_token }`.
- `GET /api/boards/{id}/objects` returns `{ "objects": [...] }`.
- `POST /api/boards/{id}/objects` creates an object and returns `{ "id" }`
  (types: `sticky`, `rect`, `ellipse`, `text`, `connector`, `frame`).
- `PATCH /api/boards/{id}/objects/{objectId}` updates fields.
- Authenticate with `Authorization: Bearer <token>`.

## Deployment

The server also serves the built web app, so the whole product runs as one service on one URL.

```bash
pnpm install
pnpm build
cd apps/server && node dist/index.js
```

A `Dockerfile` builds one image that runs the server and the AI worker (`start.sh`), and
`render.yaml` describes a [Render](https://render.com) service for it. Database migrations run
automatically on start. See the deployment notes in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## AI usage log

**Building this project.** Mirro was built with an AI coding assistant (Claude Code) working in
this repository, directed by me. Most of the code, tests and documentation was written by the
assistant from my instructions.

What I did myself:

- Discussed the architecture with the assistant. It laid out the options and their trade-offs, I
  asked questions and weighed them, decided which architecture suited the project (Fastify server,
  Angular client, Python AI worker, Yjs for realtime sync, Postgres), and had it built to that
  design.
- Decided what to build and in what order, and set the process rules: small commits, feature
  branches, pull requests, and CI that must pass before merging.
- Created and configured the accounts and keys (GitHub, Render, Neon, Gemini, AssemblyAI) and ran
  every deployment.
- Tested the product, reported problems and asked for changes, for example the UI redesign, access
  to the home page when signed in, the voice note behaviour and comment replies.

How the work was checked: every change goes through automated checks (lint, types and tests in
CI), and features were exercised in a real browser against a running copy, including a two-person
check of the shared AI undo. The commit history is the real order of the work.

**AI inside the product.**

| Feature                                          | Model or service                                                   | Notes                                                                                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Cluster notes, diagram, summary, design critique | Gemini (`gemini-3.5-flash-lite`) through its OpenAI-compatible API | The answer is checked against a strict schema, retried once if invalid, then falls back to a built-in rule-based facilitator. |
| Voice to sticky notes                            | AssemblyAI streaming speech-to-text                                | The browser's own speech recognition is used when no key is set.                                                              |

Keys are set as environment variables on the host and are never committed.

## Contributing

Work on a branch named `type/short-description`, keep commits small and focused, and open a pull
request. CI runs lint, format check, typecheck, build and all tests.
