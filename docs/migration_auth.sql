-- DataCert Assignment 8 Task 1 Migration: Users & Per-User Data Isolation
-- Run this SQL in the Neon SQL Editor before signing up or signing in.

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'me_officer',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE dqa_runs
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE form_checks
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_dqa_runs_user_id ON dqa_runs(user_id);
CREATE INDEX IF NOT EXISTS idx_form_checks_user_id ON form_checks(user_id);
