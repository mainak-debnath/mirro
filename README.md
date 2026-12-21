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

Requirements: Node 22+, pnpm.

```sh
pnpm install
pnpm lint
pnpm test
```

More documentation will live in `docs/` as the system takes shape.
