-- DataCert Pass 2 Migration: 3-Stage Digital Approval Chain (M&E -> Operations -> Finance)
-- Run this SQL in the Neon SQL Editor before using the digital approval links on /clearance.

CREATE TABLE IF NOT EXISTS clearance_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES dqa_runs(id) ON DELETE CASCADE,
  share_token text NOT NULL UNIQUE,
  me_status text NOT NULL DEFAULT 'pending'
    CHECK (me_status IN ('pending', 'approved')),
  me_approved_by text,
  me_approved_at timestamptz,
  ops_status text NOT NULL DEFAULT 'pending'
    CHECK (ops_status IN ('pending', 'approved')),
  ops_approved_by text,
  ops_approved_at timestamptz,
  cleared_agents_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  held_agents_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clearance_approvals_run_id ON clearance_approvals(run_id);
CREATE INDEX IF NOT EXISTS idx_clearance_approvals_share_token ON clearance_approvals(share_token);
