# Mirro AI worker

A small Python process (standard library only, no packages to install) that does the
AI facilitator's thinking. It never touches the board. It asks the server for a job
over HTTP, works out an answer from plain text, and posts plain JSON back; the browser
that asked turns the answer into shapes.

```
claim job  ->  build prompt  ->  model  ->  parse JSON  ->  validate  ->  post result
```

## Models

- **No API key:** a built-in deterministic "mock" model answers using simple text
  heuristics (shared keywords, arrows in a description, action verbs). It makes the whole
  feature work offline and in tests.
- **With `LLM_API_KEY`:** requests go to any OpenAI-compatible service: OpenRouter (the
  default), Google Gemini, Groq and others. (`OPENROUTER_API_KEY` still works.)
  The answer is checked against the expected shape; a bad answer is retried once with the
  error spelled out, and if it still fails the worker falls back to the mock model so the
  user still gets a result.

## Configuration (environment variables)

| Variable             | Default                                  | Purpose                                           |
| -------------------- | ---------------------------------------- | ------------------------------------------------- |
| `MIRRO_API_URL`      | `http://127.0.0.1:4000`                  | Where the server is.                              |
| `WORKER_SECRET`      | `dev-only-worker-secret`                 | Must equal the server's `WORKER_SECRET`.          |
| `OPENROUTER_API_KEY` | unset                                    | Enables the real model.                           |
| `OPENROUTER_MODEL`   | `meta-llama/llama-3.3-70b-instruct:free` | Model name on OpenRouter.                         |
| `POLL_SECONDS`       | `1`                                      | How often to look for work.                       |
| `STAGE_DELAY`        | `0.4`                                    | Pause between mock stages so progress is visible. |

Run with `pnpm --filter @mirro/worker dev`, test with `pnpm --filter @mirro/worker test`.
