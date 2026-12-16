import { sql } from "./db";
import { evaluateDatasetDqa, savedRunOptions } from "./dqa-engine";
import { fetchKoboSubmissions, parseDatasetBuffer } from "./spreadsheet";
import { fetchAthenaTableRows, validateAthenaConfig } from "./athena";
import { fetchLiveLinkDataset } from "./live-links";
import { getZohoAccessToken } from "./zoho-oauth";
import { recalculateRunState } from "./clearance-state";

export const LIVE_PLATFORMS = [
  "kobotoolbox_api",
  "google_sheets",
  "google_forms",
  "zoho_sheet",
  "zoho_forms",
  "athena",
];

export class SourceNeedsInput extends Error {
  constructor(message, needs) {
    super(message);
    this.name = "SourceNeedsInput";
    this.needs = needs; // "kobo" | "athena" | "file"
  }
}

export function isLiveSource(run) {
  const platform = run?.source_config?.platform;
  return Boolean(platform && LIVE_PLATFORMS.includes(platform));
}

/**
 * Get the rows for a check again: from its live source, or from the file the person picked.
 * Secrets are used for this call only and never stored.
 */
export async function loadRunRows(
  run,
  { secrets = {}, file = null, userId = null, sheetNameOverride = "" } = {}
) {
  const config = run.source_config || {};
  const platform = config.platform || run.source_platform;
  let sheetName = sheetNameOverride || run.column_mapping?.sheet_name || "";

  if (file) {
    const buf = await file.arrayBuffer();
    const parsed = await parseDatasetBuffer(buf, file.name || "upload.csv", sheetName);
    return {
      rawHeaders: parsed.rawHeaders,
      dataRows: parsed.dataRows,
      sheetName: parsed.sheetName || sheetName,
      fileName: file.name || run.column_mapping?.file_name,
    };
  }

  if (!isLiveSource(run)) {
    throw new SourceNeedsInput("Choose the original file to continue.", "file");
  }

  if (platform === "kobotoolbox_api") {
    const apiToken = String(secrets.koboApiToken || "").trim();
    if (!apiToken) {
      throw new SourceNeedsInput("Enter your KoboToolbox API token to refresh.", "kobo");
    }
    const kobo = await fetchKoboSubmissions({
      serverUrl: config.serverUrl || "https://kf.kobotoolbox.org",
      assetUid: config.assetUid,
      apiToken,
    });
    return { rawHeaders: kobo.rawHeaders, dataRows: kobo.dataRows, sheetName };
  }

  if (platform === "athena") {
    const accessKeyId = String(secrets.athenaAccessKeyId || "").trim();
    const secretAccessKey = String(secrets.athenaSecretAccessKey || "").trim();
    if (!accessKeyId || !secretAccessKey) {
      throw new SourceNeedsInput("Enter your AWS access keys to refresh.", "athena");
    }
    const validConfig = validateAthenaConfig(
      {
        region: config.region,
        outputLocation: config.outputLocation,
        accessKeyId,
        secretAccessKey,
      },
      { requireOutputLocation: true }
    );
    const athena = await fetchAthenaTableRows(validConfig, config.database, config.table, 5000);
    return { rawHeaders: athena.rawHeaders, dataRows: athena.dataRows, sheetName };
  }

  const live = await fetchLiveLinkDataset({
    platform,
    url: config.url,
    apiToken: String(secrets.liveToken || "").trim(),
    sheetName: config.sheetName || sheetName,
    getZohoToken: () => getZohoAccessToken(userId || run.user_id),
  });
  return {
    rawHeaders: live.rawHeaders,
    dataRows: live.dataRows,
    sheetName: live.activeSheet || sheetName,
  };
}

/** Score the rows again with the check's saved settings. `overrides` replaces saved options. */
export function evaluateRunRows(run, source, overrides = {}) {
  const mapping = run.column_mapping || {};
  const nextMappingOverrides = overrides.mappingOverrides || mapping;
  const res = evaluateDatasetDqa({
    rawHeaders: source.rawHeaders,
    dataRows: source.dataRows,
    fileName: mapping.file_name || source.fileName || "live.csv",
    sheetName: overrides.sheetName || source.sheetName || mapping.sheet_name || "",
    projectName: overrides.projectName !== undefined ? overrides.projectName : run.project_name,
    sourcePlatform: run.source_platform,
    sourceTypeOverride: run.source_type,
    checkPurpose: overrides.checkPurpose || run.check_purpose,
    scoringMode: overrides.scoringMode || run.scoring_mode || "equal",
    uniqueKey:
      overrides.uniqueKey !== undefined
        ? overrides.uniqueKey
        : mapping.unique_key_mode === "full_row"
          ? "__all_rows__"
          : mapping.unique_key_column || run.unique_key_field,
    entityScope: overrides.entityScope || mapping.entity_scope || "field_survey_both",
    mappingOverrides: nextMappingOverrides,
    templateName: overrides.templateName !== undefined ? overrides.templateName : mapping.template_name || "",
    ...savedRunOptions(mapping),
    ...overrides,
  });
  if (mapping.is_closed) {
    res.run.column_mapping = {
      ...res.run.column_mapping,
      is_closed: true,
      closed_at: mapping.closed_at || null,
    };
  }
  return res;
}

// Decisions made by a person (Mark as OK, corrected file accepted) survive a re-score
// when the same issue comes back for the same response.
function decisionKey(flag) {
  return `${flag.unique_key_value}|${flag.dimension_name}|${flag.error_code}`;
}

/** Save a new score for the same check, keeping people's decisions. */
export async function saveRescoredRun(run, userId, result, { touchSync = false } = {}) {
  const id = run.id;
  const previous = await sql`
    SELECT unique_key_value, dimension_name, error_code, resolution_status,
           resolution_note, payout_status, archived_at
    FROM flagged_rows
    WHERE run_id = ${id}::uuid
      AND resolution_status <> 'open'
  `;
  const decisions = new Map();
  for (const f of previous) {
    if (!f.unique_key_value || f.unique_key_value === "(blank)") continue;
    decisions.set(decisionKey(f), f);
  }

  const newFlags = result.flaggedRows.map((f) => {
    const kept = decisions.get(decisionKey(f));
    return {
      ...f,
      resolution_status: kept ? kept.resolution_status : "open",
      resolution_note: kept ? kept.resolution_note : null,
      payout_status: kept ? kept.payout_status : null,
      archived_at: kept ? kept.archived_at : null,
    };
  });

  await sql`DELETE FROM dimension_scores WHERE run_id = ${id}::uuid`;
  await sql`DELETE FROM flagged_rows WHERE run_id = ${id}::uuid`;

  await sql`
    INSERT INTO dimension_scores (
      run_id, dimension_name, is_applicable, passed_count, total_count, score_pct, formula_label
    )
    SELECT
      ${id}::uuid, d.dimension_name, d.is_applicable, d.passed_count,
      d.total_count, d.score_pct, d.formula_label
    FROM jsonb_to_recordset(${JSON.stringify(result.dimensions)}::jsonb) AS d(
      dimension_name text,
      is_applicable boolean,
      passed_count integer,
      total_count integer,
      score_pct numeric(5, 2),
      formula_label text
    )
  `;

  const openFlags = newFlags.filter((f) => f.resolution_status === "open");
  const keptFlags = newFlags.filter((f) => f.resolution_status !== "open");

  if (openFlags.length > 0) {
    await sql`
      INSERT INTO flagged_rows (
        run_id, agent_id, agent_name, row_number, unique_key_value,
        dimension_name, error_code, error_message
      )
      SELECT
        ${id}::uuid, f.agent_id, f.agent_name, f.row_number, f.unique_key_value,
        f.dimension_name, f.error_code, f.error_message
      FROM jsonb_to_recordset(${JSON.stringify(openFlags)}::jsonb) AS f(
        agent_id text,
        agent_name text,
        row_number integer,
        unique_key_value text,
        dimension_name text,
        error_code text,
        error_message text
      )
    `;
  }

  if (keptFlags.length > 0) {
    await sql`
      INSERT INTO flagged_rows (
        run_id, agent_id, agent_name, row_number, unique_key_value,
        dimension_name, error_code, error_message,
        resolution_status, resolution_note, payout_status, archived_at
      )
      SELECT
        ${id}::uuid, f.agent_id, f.agent_name, f.row_number, f.unique_key_value,
        f.dimension_name, f.error_code, f.error_message,
        f.resolution_status, f.resolution_note, f.payout_status, f.archived_at
      FROM jsonb_to_recordset(${JSON.stringify(keptFlags)}::jsonb) AS f(
        agent_id text,
        agent_name text,
        row_number integer,
        unique_key_value text,
        dimension_name text,
        error_code text,
        error_message text,
        resolution_status text,
        resolution_note text,
        payout_status text,
        archived_at timestamptz
      )
    `;
  }

  if (touchSync) {
    await sql`
      UPDATE dqa_runs
      SET
        project_name = ${result.run.project_name},
        check_purpose = ${result.run.check_purpose},
        scoring_mode = ${result.run.scoring_mode},
        unique_key_field = ${result.run.unique_key_field},
        total_rows = ${result.run.total_rows},
        clean_rows = ${result.run.clean_rows},
        flagged_rows_count = ${result.run.flagged_rows_count},
        readiness_score = ${result.run.readiness_score},
        gate_status = ${result.run.gate_status},
        column_mapping = ${JSON.stringify(result.run.column_mapping)}::jsonb,
        agent_summaries = ${JSON.stringify(result.run.agent_summaries)}::jsonb,
        last_synced_at = now()
      WHERE id = ${id}::uuid
        AND user_id = ${userId}::uuid
    `;
  } else {
    await sql`
      UPDATE dqa_runs
      SET
        project_name = ${result.run.project_name},
        check_purpose = ${result.run.check_purpose},
        scoring_mode = ${result.run.scoring_mode},
        unique_key_field = ${result.run.unique_key_field},
        total_rows = ${result.run.total_rows},
        clean_rows = ${result.run.clean_rows},
        flagged_rows_count = ${result.run.flagged_rows_count},
        readiness_score = ${result.run.readiness_score},
        gate_status = ${result.run.gate_status},
        column_mapping = ${JSON.stringify(result.run.column_mapping)}::jsonb,
        agent_summaries = ${JSON.stringify(result.run.agent_summaries)}::jsonb
      WHERE id = ${id}::uuid
        AND user_id = ${userId}::uuid
    `;
  }

  if (keptFlags.length > 0) {
    await recalculateRunState(id, userId);
  }
  return { keptDecisions: keptFlags.length };
}
