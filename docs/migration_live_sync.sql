-- DataCert Live Connectors Migration (Forms, Online Sheets, Athena Live Sync)
-- Run this SQL in the Neon SQL Editor before saving live_link or google_sheets runs.

DO $$
DECLARE
  constraint_rec record;
BEGIN
  FOR constraint_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'dqa_runs'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%source_type%'
        OR pg_get_constraintdef(oid) ILIKE '%source_platform%'
      )
  LOOP
    EXECUTE format('ALTER TABLE dqa_runs DROP CONSTRAINT %I', constraint_rec.conname);
  END LOOP;
END $$;

ALTER TABLE dqa_runs
  ADD CONSTRAINT dqa_runs_source_type_check
  CHECK (source_type IN ('csv_excel', 'kobo_api', 'athena_live', 'live_link'));

ALTER TABLE dqa_runs
  ADD CONSTRAINT dqa_runs_source_platform_check
  CHECK (
    source_platform IN (
      'kobotoolbox_api',
      'kobotoolbox_export',
      'google_forms',
      'google_sheets',
      'zoho_forms',
      'zoho_sheet',
      'athena',
      'excel_csv'
    )
  );

ALTER TABLE dqa_runs
  ADD COLUMN IF NOT EXISTS source_config jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE dqa_runs
  ADD COLUMN IF NOT EXISTS last_synced_at timestamptz;
