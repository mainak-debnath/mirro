-- Work for the AI worker. The server writes a job, the worker claims it over HTTP,
-- reports progress and posts a result; the browser that asked applies the result.
CREATE TABLE ai_jobs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id   uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('cluster', 'diagram', 'summary')),
  status     text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  progress   integer NOT NULL DEFAULT 0,
  message    text NOT NULL DEFAULT 'Waiting for the facilitator',
  input      jsonb NOT NULL,
  result     jsonb,
  error      text,
  attempts   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ai_jobs_queue_idx ON ai_jobs (status, created_at);
CREATE INDEX ai_jobs_board_idx ON ai_jobs (board_id, created_at DESC);
