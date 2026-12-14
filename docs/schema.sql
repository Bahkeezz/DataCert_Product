-- DataCert MVP PostgreSQL Schema (Neon Serverless Postgres)
-- Covers all 3 PRD Must features across 4 minimal tables:
--   1. form_checks      -> MUST 2: Pre-Deployment Form Checker and Field-Ready Gate
--   2. dqa_runs         -> MUST 1 & MUST 3: Multi-Source Upload, 6-Dimension Readiness Score, and Clearance Summary
--   3. dimension_scores -> MUST 1: Exact 6-Dimension DQA Percentages and Excel-Verifiable Counts
--   4. flagged_rows     -> MUST 3: Itemized Agent Error Reports, Archive and Replace, and Payment Clearance

-- 1. Pre-deployment form readiness checks (MUST 2)
CREATE TABLE IF NOT EXISTS form_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_name text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('kobotoolbox', 'google_forms', 'zoho_forms')),
  agent_type text NOT NULL DEFAULT 'both'
    CHECK (agent_type IN ('internal_farmex', 'external_excel', 'both')),
  has_agent_id_gate boolean NOT NULL DEFAULT false,
  has_tracking_fields boolean NOT NULL DEFAULT false,
  has_constraints boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('certified', 'blocked')),
  blockers jsonb NOT NULL DEFAULT '[]'::jsonb,
  checks_detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Dataset DQA scoring runs (MUST 1 & MUST 3)
CREATE TABLE IF NOT EXISTS dqa_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_check_id uuid REFERENCES form_checks(id) ON DELETE CASCADE,
  project_name text NOT NULL,
  check_purpose text NOT NULL DEFAULT 'field_survey'
    CHECK (check_purpose IN ('field_survey', 'general_dataset')),
  source_type text NOT NULL
    CHECK (source_type IN ('csv_excel', 'kobo_api', 'athena_live', 'live_link')),
  source_platform text NOT NULL DEFAULT 'excel_csv'
    CHECK (source_platform IN ('kobotoolbox_api', 'kobotoolbox_export', 'google_forms', 'google_sheets', 'zoho_forms', 'zoho_sheet', 'athena', 'excel_csv')),
  source_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_synced_at timestamptz,
  scoring_mode text NOT NULL DEFAULT 'equal'
    CHECK (scoring_mode IN ('equal', 'weighted')),
  unique_key_field text NOT NULL
    CHECK (unique_key_field IN ('farmer_phone', 'farmer_id', 'email')),
  column_mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
  agent_summaries jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_rows integer NOT NULL CHECK (total_rows >= 0),
  clean_rows integer NOT NULL CHECK (clean_rows >= 0),
  flagged_rows_count integer NOT NULL DEFAULT 0 CHECK (flagged_rows_count >= 0),
  readiness_score numeric(5, 2) NOT NULL
    CHECK (readiness_score >= 0 AND readiness_score <= 100),
  gate_status text NOT NULL
    CHECK (gate_status IN ('green', 'yellow', 'red')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Per-dimension DQA scores and math proof for each run (MUST 1)
CREATE TABLE IF NOT EXISTS dimension_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES dqa_runs(id) ON DELETE CASCADE,
  dimension_name text NOT NULL
    CHECK (dimension_name IN ('completeness', 'validity', 'consistency', 'integrity', 'timeliness', 'accuracy')),
  is_applicable boolean NOT NULL DEFAULT true,
  passed_count integer NOT NULL DEFAULT 0 CHECK (passed_count >= 0),
  total_count integer NOT NULL DEFAULT 0 CHECK (total_count >= 0),
  score_pct numeric(5, 2)
    CHECK (score_pct IS NULL OR (score_pct >= 0 AND score_pct <= 100)),
  formula_label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, dimension_name)
);

-- 4. Itemized flagged rows per field agent for Error Reports & Archive/Replace Clearance (MUST 3)
CREATE TABLE IF NOT EXISTS flagged_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES dqa_runs(id) ON DELETE CASCADE,
  agent_id text NOT NULL,
  agent_name text,
  row_number integer NOT NULL CHECK (row_number > 0),
  unique_key_value text,
  dimension_name text NOT NULL
    CHECK (dimension_name IN ('completeness', 'validity', 'consistency', 'integrity', 'timeliness', 'accuracy')),
  error_code text NOT NULL,
  error_message text NOT NULL,
  resolution_status text NOT NULL DEFAULT 'open'
    CHECK (resolution_status IN ('open', 'archived_replaced', 'cleared')),
  resolution_note text,
  payout_status text NOT NULL DEFAULT 'paused'
    CHECK (payout_status IN ('paused', 'cleared')),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes on foreign keys and agent lookup for fast joins and ON DELETE CASCADE
CREATE INDEX IF NOT EXISTS idx_dqa_runs_form_check_id ON dqa_runs(form_check_id);
CREATE INDEX IF NOT EXISTS idx_dimension_scores_run_id ON dimension_scores(run_id);
CREATE INDEX IF NOT EXISTS idx_flagged_rows_run_id ON flagged_rows(run_id);
CREATE INDEX IF NOT EXISTS idx_flagged_rows_run_agent ON flagged_rows(run_id, agent_id);
