# Mirro

A realtime collaborative whiteboard with an AI facilitator.

Many people edit one infinite canvas at the same time without conflicts, offline
edits merge cleanly on reconnect, and an assistant can cluster sticky notes,
turn text into diagrams and summarise the board.

> Status: work in progress.

## Planned services

| Service        | Path              | Responsibility                                         |
| -------------- | ----------------- | ------------------------------------------------------ |
| Web client     | `apps/web`        | Angular shell and canvas engine (pan, zoom, shapes)    |
| Server         | `apps/server`     | Auth, workspaces, roles, realtime sync (Yjs), REST API |
| AI worker      | `apps/worker`     | Async jobs: clustering, text-to-diagram, board summary |
| Shared package | `packages/shared` | Object schema, roles and permissions shared by all     |

## Development

Requirements: Node 22+ and pnpm.

```sh
pnpm install   # installs everything and builds the shared package
pnpm dev       # starts the API (port 4000) and the web app (port 4200)
```

Then open http://localhost:4200, create an account and a board. To try collaboration, open the
board in a second (private) window with another account and join it through **Share**.

In development the server keeps its data in `apps/server/.data/` (an embedded Postgres), so no
database needs installing. Delete that folder to start fresh. Set `DATABASE_URL` to use a real
Postgres instead.

| Command          | What it does                      |
| ---------------- | --------------------------------- |
| `pnpm test`      | Runs every package's tests        |
| `pnpm lint`      | ESLint                            |
| `pnpm typecheck` | TypeScript across all packages    |
| `pnpm build`     | Production build of every package |
| `pnpm format`    | Prettier                          |

On Windows PowerShell, if scripts are blocked, run
`Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` once.

More documentation will live in `docs/` as the system takes shape.

## Deployment

The server also serves the built web app, so the whole product runs as one service on one URL.

```bash
pnpm install
pnpm build
cd apps/server && node dist/index.js
```

Configuration is by environment variable:

| Variable       | Purpose                                                                   |
| -------------- | ------------------------------------------------------------------------- |
| `NODE_ENV`     | Set to `production`.                                                      |
| `JWT_SECRET`   | Signing secret for sessions (16+ characters). Required in production.     |
| `DATABASE_URL` | Postgres connection string. Without it a local embedded database is used. |
| `EVAL_MODE`    | `true` enables the `/api/eval/*` test hooks. Leave off for real use.      |
| `PORT`         | Port to listen on (default 4000).                                         |
| `WEB_DIST`     | Folder of the built web app (default `../web/dist/web/browser`).          |

A `Dockerfile` builds one image that runs everything, and `render.yaml` describes a
[Render](https://render.com) service for it. Database migrations run automatically on start.
