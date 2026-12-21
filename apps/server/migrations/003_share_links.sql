-- A share link grants whoever opens it a fixed role on one board.
CREATE TABLE share_links (
  token      text PRIMARY KEY,
  board_id   uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('editor', 'commenter', 'viewer')),
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE INDEX share_links_board_idx ON share_links (board_id);
