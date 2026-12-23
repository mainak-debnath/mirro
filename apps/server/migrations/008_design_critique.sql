-- A "critique" job reviews a diagram and answers with comments.
ALTER TABLE ai_jobs DROP CONSTRAINT ai_jobs_kind_check;
ALTER TABLE ai_jobs
  ADD CONSTRAINT ai_jobs_kind_check CHECK (kind IN ('cluster', 'diagram', 'summary', 'critique'));

-- The author of those comments. It has no usable password (the stored value is not a valid
-- hash, so nobody can sign in as it) and is not a member of any workspace.
INSERT INTO users (id, email, password_hash, display_name)
VALUES ('00000000-0000-4000-8000-00000000fac1', 'facilitator@mirro.invalid', '!', 'Mirro facilitator')
ON CONFLICT DO NOTHING;
