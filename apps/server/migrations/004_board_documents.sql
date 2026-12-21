-- Every change to a board's Yjs document is appended here as a small binary update.
CREATE TABLE board_updates (
  id         bigserial PRIMARY KEY,
  board_id   uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX board_updates_board_idx ON board_updates (board_id, id);

-- Compaction folds many updates into one full-state snapshot. `up_to_id` is the
-- last update the snapshot already contains, so loading a board means:
--   snapshot + every update with id > up_to_id.
CREATE TABLE board_snapshots (
  board_id   uuid PRIMARY KEY REFERENCES boards (id) ON DELETE CASCADE,
  data       bytea NOT NULL,
  up_to_id   bigint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
