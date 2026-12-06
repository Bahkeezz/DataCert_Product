import { NextResponse } from "next/server";
import { sql } from "../../../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../../../lib/auth";
import { isValidUuid, parseJsonBody } from "../../../../../lib/api-guards";
import {
  DqaValidationError,
  evaluateDatasetDqa,
} from "../../../../../lib/dqa-engine";
import {
  fetchKoboSubmissions,
  SpreadsheetParseError,
} from "../../../../../lib/spreadsheet";
import {
  AthenaConnectorError,
  fetchAthenaTableRows,
  validateAthenaConfig,
} from "../../../../../lib/athena";
import { fetchLiveLinkDataset, LiveLinkError } from "../../../../../lib/live-links";
import { recalculateRunState } from "../../../../../lib/clearance-state";

export const dynamic = "force-dynamic";

const LIVE_PLATFORMS = [
  "kobotoolbox_api",
  "google_sheets",
  "google_forms",
  "zoho_sheet",
  "zoho_forms",
  "athena",
];

// Decisions made by a person (Mark as OK, corrected file accepted) survive a refresh
// when the same issue comes back for the same response.
function decisionKey(flag) {
  return `${flag.unique_key_value}|${flag.dimension_name}|${flag.error_code}`;
}

/**
 * POST /api/dqa-runs/:id/refresh
 * Pulls the latest data from the check's live source and re-scores the same check.
 * Secrets (Kobo token, Athena keys, Zoho token) are sent with the request and never stored.
 */
export async function POST(request, context) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return unauthorizedResponse();
    }
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: "Invalid check ID." }, { status: 400 });
    }

    const { body, errorResponse } = await parseJsonBody(request);
    if (errorResponse) {
      return errorResponse;
    }

    const runs = await sql`
      SELECT *
      FROM dqa_runs
      WHERE id = ${id}::uuid
        AND user_id = ${user.id}::uuid
      LIMIT 1
    `;
    if (runs.length === 0) {
      return NextResponse.json({ error: "Check not found." }, { status: 404 });
    }
    const run = runs[0];
    const config = run.source_config || {};
    const platform = config.platform || run.source_platform;

    if (!LIVE_PLATFORMS.includes(platform) || !config.platform) {
      return NextResponse.json(
        {
          error:
            "This check came from an uploaded file, so there's nothing to refresh. Upload the new file instead.",
        },
        { status: 400 }
      );
    }

    let rawHeaders;
    let dataRows;
    let fileName = run.column_mapping?.file_name || "live.csv";
    let sheetName = run.column_mapping?.sheet_name || "";

    if (platform === "kobotoolbox_api") {
      const apiToken = String(body.koboApiToken || "").trim();
      if (!apiToken) {
        return NextResponse.json(
          { error: "Enter your KoboToolbox API token to refresh.", needs: "kobo" },
          { status: 400 }
        );
      }
      const kobo = await fetchKoboSubmissions({
        serverUrl: config.serverUrl || "https://kf.kobotoolbox.org",
        assetUid: config.assetUid,
        apiToken,
      });
      rawHeaders = kobo.rawHeaders;
      dataRows = kobo.dataRows;
    } else if (platform === "athena") {
      const accessKeyId = String(body.athenaAccessKeyId || "").trim();
      const secretAccessKey = String(body.athenaSecretAccessKey || "").trim();
      if (!accessKeyId || !secretAccessKey) {
        return NextResponse.json(
          { error: "Enter your AWS access keys to refresh.", needs: "athena" },
          { status: 400 }
        );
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
      const athena = await fetchAthenaTableRows(
        validConfig,
        config.database,
        config.table,
        5000
      );
      rawHeaders = athena.rawHeaders;
      dataRows = athena.dataRows;
    } else {
      const live = await fetchLiveLinkDataset({
        platform,
        url: config.url,
        apiToken: String(body.liveToken || "").trim(),
        sheetName: config.sheetName || sheetName,
      });
      rawHeaders = live.rawHeaders;
      dataRows = live.dataRows;
      sheetName = live.activeSheet || sheetName;
    }

    const mapping = run.column_mapping || {};
    const result = evaluateDatasetDqa({
      rawHeaders,
      dataRows,
      fileName,
      sheetName,
      projectName: run.project_name,
      sourcePlatform: run.source_platform,
      sourceTypeOverride: run.source_type,
      checkPurpose: run.check_purpose,
      scoringMode: run.scoring_mode || "equal",
      uniqueKey: mapping.unique_key_column || run.unique_key_field,
      entityScope: mapping.entity_scope || "field_survey_both",
      mappingOverrides: mapping,
      templateName: mapping.template_name || "",
      passMark: Number(mapping.pass_mark) === 98 ? 98 : 95,
    });

    // Remember what people already decided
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

    await sql`
      UPDATE dqa_runs
      SET
        total_rows = ${result.run.total_rows},
        clean_rows = ${result.run.clean_rows},
        flagged_rows_count = ${result.run.flagged_rows_count},
        readiness_score = ${result.run.readiness_score},
        gate_status = ${result.run.gate_status},
        column_mapping = ${JSON.stringify(result.run.column_mapping)}::jsonb,
        agent_summaries = ${JSON.stringify(result.run.agent_summaries)}::jsonb,
        last_synced_at = now()
      WHERE id = ${id}::uuid
        AND user_id = ${user.id}::uuid
    `;

    // Re-apply kept decisions to scores and agent statuses
    if (keptFlags.length > 0) {
      await recalculateRunState(id, user.id);
    }

    return NextResponse.json({
      ok: true,
      keptDecisions: keptFlags.length,
      message: `Refreshed. ${result.run.total_rows} rows checked.`,
    });
  } catch (error) {
    if (error instanceof AthenaConnectorError || error instanceof LiveLinkError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode || 400 }
      );
    }
    if (error instanceof DqaValidationError || error instanceof SpreadsheetParseError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("POST /api/dqa-runs/[id]/refresh failed:", error);
    return NextResponse.json(
      { error: "We couldn't refresh this check. Try again in a moment." },
      { status: 500 }
    );
  }
}
