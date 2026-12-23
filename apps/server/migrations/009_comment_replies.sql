-- A reply points at the first comment of its thread. Threads are one level deep, so
-- replying to a reply attaches to the same first comment. Deleting that comment removes
-- the replies with it.
ALTER TABLE comments ADD COLUMN parent_id uuid REFERENCES comments (id) ON DELETE CASCADE;

CREATE INDEX comments_parent_idx ON comments (parent_id);
