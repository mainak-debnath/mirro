-- A named, restorable copy of a board. `data` is the full Yjs state at that moment.
-- Versions are saved by people ("manual") and by the server when it compacts a
-- board's update log or before a restore ("auto"); old auto versions are pruned.
CREATE TABLE board_versions (
  id           bigserial PRIMARY KEY,
  board_id     uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  label        text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('manual', 'auto')),
  created_by   uuid REFERENCES users (id) ON DELETE SET NULL,
  object_count integer NOT NULL,
  data         bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX board_versions_board_idx ON board_versions (board_id, id DESC);
