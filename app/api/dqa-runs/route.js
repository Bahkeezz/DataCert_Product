import { NextResponse } from "next/server";
import { sql } from "../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../lib/auth";
import { isValidUuid, validateUploadedFile } from "../../../lib/api-guards";
import {
  DqaValidationError,
  evaluateDatasetDqa,
  SOURCE_PLATFORM_META,
} from "../../../lib/dqa-engine";
import {
  fetchKoboSubmissions,
  parseDatasetBuffer,
  SpreadsheetParseError,
} from "../../../lib/spreadsheet";
import {
  AthenaConnectorError,
  fetchAthenaTableRows,
  validateAthenaConfig,
  validateAthenaIdentifier,
} from "../../../lib/athena";
import {
  fetchLiveLinkDataset,
  LiveLinkError,
} from "../../../lib/live-links";
import { getZohoAccessToken } from "../../../lib/zoho-oauth";

export const dynamic = "force-dynamic";

const DIMENSION_ORDER = [
  "completeness",
  "validity",
  "consistency",
  "integrity",
  "timeliness",
  "accuracy",
];

function sortDimensions(dimensions) {
  return [...dimensions].sort(
    (a, b) =>
      DIMENSION_ORDER.indexOf(a.dimension_name) -
      DIMENSION_ORDER.indexOf(b.dimension_name)
  );
}

const RUN_SELECT_FIELDS = `
  id,
  project_name,
  check_purpose,
  source_type,
  source_platform,
  scoring_mode,
  unique_key_field,
  column_mapping,
  agent_summaries,
  total_rows,
  clean_rows,
  flagged_rows_count,
  readiness_score,
  gate_status,
  created_at
`;

function extractSavedMappings(runs) {
  const seen = new Set();
  const mappings = [];
  for (const r of runs) {
    const tName = r?.column_mapping?.template_name;
    if (tName && !seen.has(tName)) {
      seen.add(tName);
      mappings.push({
        template_name: tName,
        source_platform: r.source_platform || "excel_csv",
        mapping: r.column_mapping,
      });
    }
  }
  return mappings;
}

export async function GET(request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return unauthorizedResponse();
    }

    const { searchParams } = new URL(request.url);
    const requestedRunId = searchParams.get("runId");
    const settingsOnly = searchParams.get("settingsOnly") === "1";
    const historyMode = searchParams.get("history") === "1";
    if (requestedRunId && !isValidUuid(requestedRunId)) {
      return NextResponse.json(
        { error: "Invalid runId parameter." },
        { status: 400 }
      );
    }

    if (historyMode) {
      const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
      const pageSize = Math.min(
        100,
        Math.max(1, Number.parseInt(searchParams.get("pageSize") || "25", 10) || 25)
      );
      const offset = (page - 1) * pageSize;
      const modeParam = String(searchParams.get("mode") || "all");
      const statusParam = String(searchParams.get("status") || "all");
      const q = String(searchParams.get("q") || "").trim();
      const likeQ = q ? `%${q}%` : "";

      const modeFilter =
        modeParam === "field_survey" || modeParam === "general_dataset"
          ? modeParam
          : null;
      const closedFilter =
        statusParam === "closed" ? true : statusParam === "active" ? false : null;

      let approvalSupport = true;
      try {
        await sql`SELECT 1 FROM clearance_approvals LIMIT 1`;
      } catch {
        approvalSupport = false;
      }

      const [countsRows, filteredCountRows, rows] = await Promise.all([
        sql`
          SELECT
            COUNT(*)::int AS all_count,
            COUNT(*) FILTER (WHERE check_purpose = 'field_survey')::int AS field_count,
            COUNT(*) FILTER (WHERE check_purpose = 'general_dataset')::int AS general_count,
            COUNT(*) FILTER (WHERE COALESCE((column_mapping->>'is_closed')::boolean, false) = false)::int AS active_count,
            COUNT(*) FILTER (WHERE COALESCE((column_mapping->>'is_closed')::boolean, false) = true)::int AS closed_count
          FROM dqa_runs
          WHERE user_id = ${user.id}::uuid
        `,
        sql`
          SELECT COUNT(*)::int AS total
          FROM dqa_runs
          WHERE user_id = ${user.id}::uuid
            AND (${modeFilter}::text IS NULL OR check_purpose = ${modeFilter})
            AND (${closedFilter}::boolean IS NULL OR COALESCE((column_mapping->>'is_closed')::boolean, false) = ${closedFilter})
            AND (
              ${likeQ} = ''
              OR project_name ILIKE ${likeQ}
              OR source_platform ILIKE ${likeQ}
              OR COALESCE(column_mapping->>'unique_key_column', unique_key_field) ILIKE ${likeQ}
            )
        `,
        approvalSupport
          ? sql`
              SELECT
                r.id,
                r.project_name,
                r.check_purpose,
                r.source_type,
                r.source_platform,
                r.scoring_mode,
                r.unique_key_field,
                (r.column_mapping - 'field_points' - 'row_areas' - 'cleanup') AS column_mapping,
                r.total_rows,
                r.clean_rows,
                r.flagged_rows_count,
                r.readiness_score,
                r.gate_status,
                r.last_synced_at,
                r.created_at,
                EXISTS (
                  SELECT 1 FROM clearance_approvals ca WHERE ca.run_id = r.id
                ) AS has_approval
              FROM dqa_runs r
              WHERE r.user_id = ${user.id}::uuid
                AND (${modeFilter}::text IS NULL OR r.check_purpose = ${modeFilter})
                AND (${closedFilter}::boolean IS NULL OR COALESCE((r.column_mapping->>'is_closed')::boolean, false) = ${closedFilter})
                AND (
                  ${likeQ} = ''
                  OR r.project_name ILIKE ${likeQ}
                  OR r.source_platform ILIKE ${likeQ}
                  OR COALESCE(r.column_mapping->>'unique_key_column', r.unique_key_field) ILIKE ${likeQ}
                )
              ORDER BY r.created_at DESC
              LIMIT ${pageSize} OFFSET ${offset}
            `
          : sql`
              SELECT
                id,
                project_name,
                check_purpose,
                source_type,
                source_platform,
                scoring_mode,
                unique_key_field,
                (column_mapping - 'field_points' - 'row_areas' - 'cleanup') AS column_mapping,
                total_rows,
                clean_rows,
                flagged_rows_count,
                readiness_score,
                gate_status,
                last_synced_at,
                created_at,
                false AS has_approval
              FROM dqa_runs
              WHERE user_id = ${user.id}::uuid
                AND (${modeFilter}::text IS NULL OR check_purpose = ${modeFilter})
                AND (${closedFilter}::boolean IS NULL OR COALESCE((column_mapping->>'is_closed')::boolean, false) = ${closedFilter})
                AND (
                  ${likeQ} = ''
                  OR project_name ILIKE ${likeQ}
                  OR source_platform ILIKE ${likeQ}
                  OR COALESCE(column_mapping->>'unique_key_column', unique_key_field) ILIKE ${likeQ}
                )
              ORDER BY created_at DESC
              LIMIT ${pageSize} OFFSET ${offset}
            `,
      ]);

      const c = countsRows[0] || {};
      return NextResponse.json({
        runs: rows,
        totalFiltered: filteredCountRows[0]?.total || 0,
        page,
        pageSize,
        counts: {
          all: c.all_count || 0,
          field_survey: c.field_count || 0,
          general_dataset: c.general_count || 0,
          active: c.active_count || 0,
          closed: c.closed_count || 0,
        },
      });
    }

    if (settingsOnly) {
      const [runRows, templateRows] = await Promise.all([
        requestedRunId
          ? sql`
              SELECT
                id,
                project_name,
                check_purpose,
                source_type,
                source_platform,
                source_config,
                scoring_mode,
                unique_key_field,
                (column_mapping - 'field_points' - 'row_areas' - 'cleanup') AS column_mapping,
                last_synced_at,
                created_at
              FROM dqa_runs
              WHERE id = ${requestedRunId}::uuid AND user_id = ${user.id}::uuid
              LIMIT 1
            `
          : Promise.resolve([]),
        sql`
          SELECT
            source_platform,
            (column_mapping - 'field_points' - 'row_areas' - 'cleanup') AS column_mapping,
            created_at
          FROM dqa_runs
          WHERE user_id = ${user.id}::uuid
            AND COALESCE(column_mapping->>'template_name', '') <> ''
          ORDER BY created_at DESC
          LIMIT 40
        `,
      ]);
      return NextResponse.json({
        activeRun: runRows[0] || null,
        savedMappings: extractSavedMappings(templateRows),
      });
    }

    // The list leaves out heavy map points and agent arrays; the open check is loaded in full below.
    const recentRuns = await sql`
      SELECT
        id,
        project_name,
        check_purpose,
        source_type,
        source_platform,
        scoring_mode,
        unique_key_field,
        (column_mapping - 'field_points' - 'row_areas' - 'cleanup') AS column_mapping,
        total_rows,
        clean_rows,
        flagged_rows_count,
        readiness_score,
        gate_status,
        created_at
      FROM dqa_runs
      WHERE user_id = ${user.id}::uuid
      ORDER BY created_at DESC
      LIMIT 100
    `;

    if (recentRuns.length === 0) {
      return NextResponse.json({
        activeRun: null,
        dimensions: [],
        flaggedRows: [],
        recentRuns: [],
        savedMappings: [],
      });
    }

    const activeId =
      (requestedRunId && recentRuns.find((r) => r.id === requestedRunId)?.id) ||
      recentRuns[0].id;
    const activeRows = await sql`
      SELECT * FROM dqa_runs WHERE id = ${activeId}::uuid AND user_id = ${user.id}::uuid LIMIT 1
    `;
    const activeRun = activeRows[0];

    const [dimensions, flaggedRows] = await Promise.all([
      sql`
        SELECT
          id,
          run_id,
          dimension_name,
          is_applicable,
          passed_count,
          total_count,
          score_pct,
          formula_label
        FROM dimension_scores
        WHERE run_id = ${activeRun.id}::uuid
      `,
      sql`
        SELECT
          id,
          run_id,
          agent_id,
          agent_name,
          row_number,
          unique_key_value,
          dimension_name,
          error_code,
          error_message,
          resolution_status,
          resolution_note,
          payout_status,
          archived_at
        FROM flagged_rows
        WHERE run_id = ${activeRun.id}::uuid
        ORDER BY row_number ASC, dimension_name ASC
      `,
    ]);

    return NextResponse.json({
      activeRun,
      dimensions: sortDimensions(dimensions),
      flaggedRows,
      recentRuns,
      savedMappings: extractSavedMappings(recentRuns),
    });
  } catch (error) {
    console.error("GET /api/dqa-runs failed:", error);
    return NextResponse.json(
      {
        error:
          "Could not load saved DQA runs from the database. Check your database connection and try again.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return unauthorizedResponse();
    }

    const formData = await request.formData();
    const projectName = String(formData.get("projectName") || "").trim();
    const checkPurpose = String(
      formData.get("checkPurpose") || "field_survey"
    ).trim();
    const scoringMode = String(formData.get("scoringMode") || "equal").trim();
    const uniqueKey = String(
      formData.get("uniqueKey") || "farmer_phone"
    ).trim();
    const rawPlatform = String(
      formData.get("sourcePlatform") || "excel_csv"
    ).trim();
    const sourcePlatform = SOURCE_PLATFORM_META[rawPlatform]
      ? rawPlatform
      : "excel_csv";
    const sheetName = String(formData.get("sheetName") || "").trim();
    const requestedSourceType = String(formData.get("sourceType") || "").trim();
    const entityScope = String(
      formData.get("entityScope") || "field_survey_both"
    ).trim();

    let mappingOverrides = {};
    const rawMappingJson = String(formData.get("columnMapping") || "").trim();
    if (rawMappingJson) {
      try {
        mappingOverrides = JSON.parse(rawMappingJson);
      } catch {
        mappingOverrides = {};
      }
    }

    let rawHeaders;
    let dataRows;
    let fileName = "survey.csv";
    let effectiveSheetName = sheetName;
    let sourceConfig = null;
    const isAthenaLive =
      sourcePlatform === "athena" && requestedSourceType === "athena_live";
    const isLiveLink =
      requestedSourceType === "live_link" ||
      (["google_forms", "google_sheets", "zoho_forms", "zoho_sheet"].includes(
        sourcePlatform
      ) &&
        !formData.get("file"));
    const isKoboLive = sourcePlatform === "kobotoolbox_api";
    const isRemoteSync = isAthenaLive || isLiveLink || isKoboLive;

    if (isKoboLive) {
      const serverUrl = String(
        formData.get("koboServerUrl") || "https://kf.kobotoolbox.org"
      ).trim();
      const assetUid = String(formData.get("koboAssetUid") || "").trim();
      const apiToken = String(formData.get("koboApiToken") || "").trim();

      const koboData = await fetchKoboSubmissions({
        serverUrl,
        assetUid,
        apiToken,
      });
      rawHeaders = koboData.rawHeaders;
      dataRows = koboData.dataRows;
      fileName = `kobo_${assetUid}.json`;
      sourceConfig = {
        platform: "kobotoolbox_api",
        serverUrl,
        assetUid,
      };
    } else if (isLiveLink) {
      const liveUrl = String(formData.get("liveUrl") || "").trim();
      const liveToken = String(formData.get("liveToken") || "").trim();
      const liveData = await fetchLiveLinkDataset({
        platform: sourcePlatform,
        url: liveUrl,
        apiToken: liveToken,
        sheetName,
        getZohoToken: () => getZohoAccessToken(user.id),
      });
      rawHeaders = liveData.rawHeaders;
      dataRows = liveData.dataRows;
      effectiveSheetName = liveData.activeSheet || sheetName;
      fileName = `${sourcePlatform}_live.${
        liveData.sheets?.length ? "xlsx" : "csv"
      }`;
      sourceConfig = {
        platform: sourcePlatform,
        url: liveData.sanitizedUrl,
        sheetName: effectiveSheetName || null,
      };
    } else if (isAthenaLive) {
      const validConfig = validateAthenaConfig(
        {
          region: formData.get("athenaRegion"),
          outputLocation: formData.get("athenaOutputLocation"),
          accessKeyId: formData.get("athenaAccessKeyId"),
          secretAccessKey: formData.get("athenaSecretAccessKey"),
        },
        { requireOutputLocation: true }
      );
      const cleanDb = validateAthenaIdentifier(
        formData.get("athenaDatabase"),
        "Database"
      );
      const cleanTable = validateAthenaIdentifier(
        formData.get("athenaTable"),
        "Table"
      );

      const athenaData = await fetchAthenaTableRows(
        validConfig,
        cleanDb,
        cleanTable,
        5000
      );
      rawHeaders = athenaData.rawHeaders;
      dataRows = athenaData.dataRows;
      fileName = `athena_${cleanDb}_${cleanTable}.json`;
      sourceConfig = {
        platform: "athena",
        region: validConfig.region,
        database: cleanDb,
        table: cleanTable,
        outputLocation: validConfig.outputLocation,
      };
    } else {
      const file = formData.get("file");
      const fileError = validateUploadedFile(file, "Dataset file", {
        emptyMessage:
          "No dataset file was uploaded. Choose a .csv or .xlsx file before clicking Run DQA Check.",
      });
      if (fileError) {
        return fileError;
      }

      fileName = String(file.name || "").trim();
      const lowerName = fileName.toLowerCase();
      if (
        !lowerName.endsWith(".csv") &&
        !lowerName.endsWith(".xlsx")
      ) {
        return NextResponse.json(
          {
            error: `File "${fileName || "uploaded file"}" is not a supported CSV or Excel file. Upload a .csv or .xlsx file.`,
          },
          { status: 400 }
        );
      }

      const buf = await file.arrayBuffer();
      const parsed = await parseDatasetBuffer(buf, fileName, sheetName);
      rawHeaders = parsed.rawHeaders;
      dataRows = parsed.dataRows;
      effectiveSheetName = parsed.sheetName || sheetName;
    }

    const result = evaluateDatasetDqa({
      rawHeaders,
      dataRows,
      fileName,
      sheetName: effectiveSheetName,
      projectName,
      sourcePlatform,
      sourceTypeOverride: isAthenaLive
        ? "athena_live"
        : isLiveLink
          ? "live_link"
          : isKoboLive
            ? "kobo_api"
            : "csv_excel",
      checkPurpose,
      scoringMode,
      uniqueKey,
      entityScope,
      mappingOverrides,
      templateName: String(formData.get("templateName") || "").trim(),
      passMark: Number(formData.get("passMark")) === 98 ? 98 : 95,
      minInterviewSeconds:
        Number(formData.get("minInterviewMinutes")) > 0
          ? Math.round(Number(formData.get("minInterviewMinutes")) * 60)
          : null,
      fallbackCountries: Array.isArray(mappingOverrides.fallback_countries)
        ? mappingOverrides.fallback_countries
        : [],
    });

    let insertedRuns;
    if (isRemoteSync) {
      try {
        insertedRuns = await sql`
          INSERT INTO dqa_runs (
            user_id,
            project_name,
            check_purpose,
            source_type,
            source_platform,
            source_config,
            last_synced_at,
            scoring_mode,
            unique_key_field,
            column_mapping,
            agent_summaries,
            total_rows,
            clean_rows,
            flagged_rows_count,
            readiness_score,
            gate_status
          ) VALUES (
            ${user.id}::uuid,
            ${result.run.project_name},
            ${result.run.check_purpose},
            ${result.run.source_type},
            ${result.run.source_platform},
            ${JSON.stringify(sourceConfig || {})}::jsonb,
            now(),
            ${result.run.scoring_mode},
            ${result.run.unique_key_field},
            ${JSON.stringify(result.run.column_mapping)}::jsonb,
            ${JSON.stringify(result.run.agent_summaries)}::jsonb,
            ${result.run.total_rows},
            ${result.run.clean_rows},
            ${result.run.flagged_rows_count},
            ${result.run.readiness_score},
            ${result.run.gate_status}
          )
          RETURNING
            id,
            project_name,
            check_purpose,
            source_type,
            source_platform,
            source_config,
            last_synced_at,
            scoring_mode,
            unique_key_field,
            column_mapping,
            agent_summaries,
            total_rows,
            clean_rows,
            flagged_rows_count,
            readiness_score,
            gate_status,
            created_at
        `;
      } catch (err) {
        const msg = String(err?.message || "").toLowerCase();
        if (
          err?.code === "42703" ||
          err?.code === "23514" ||
          msg.includes("source_config") ||
          msg.includes("source_type") ||
          msg.includes("source_platform")
        ) {
          return NextResponse.json(
            {
              error:
                "Live connections aren't set up for this workspace yet. Upload a CSV or Excel file instead, or ask your administrator to finish setup.",
            },
            { status: 400 }
          );
        }
        throw err;
      }
    } else {
      insertedRuns = await sql`
        INSERT INTO dqa_runs (
          user_id,
          project_name,
          check_purpose,
          source_type,
          source_platform,
          scoring_mode,
          unique_key_field,
          column_mapping,
          agent_summaries,
          total_rows,
          clean_rows,
          flagged_rows_count,
          readiness_score,
          gate_status
        ) VALUES (
          ${user.id}::uuid,
          ${result.run.project_name},
          ${result.run.check_purpose},
          ${result.run.source_type},
          ${result.run.source_platform},
          ${result.run.scoring_mode},
          ${result.run.unique_key_field},
          ${JSON.stringify(result.run.column_mapping)}::jsonb,
          ${JSON.stringify(result.run.agent_summaries)}::jsonb,
          ${result.run.total_rows},
          ${result.run.clean_rows},
          ${result.run.flagged_rows_count},
          ${result.run.readiness_score},
          ${result.run.gate_status}
        )
        RETURNING
          id,
          project_name,
          check_purpose,
          source_type,
          source_platform,
          scoring_mode,
          unique_key_field,
          column_mapping,
          agent_summaries,
          total_rows,
          clean_rows,
          flagged_rows_count,
          readiness_score,
          gate_status,
          created_at
      `;
    }

    const savedRun = insertedRuns[0];

    const savedDimensions = await sql`
      INSERT INTO dimension_scores (
        run_id,
        dimension_name,
        is_applicable,
        passed_count,
        total_count,
        score_pct,
        formula_label
      )
      SELECT
        ${savedRun.id}::uuid,
        d.dimension_name,
        d.is_applicable,
        d.passed_count,
        d.total_count,
        d.score_pct,
        d.formula_label
      FROM jsonb_to_recordset(${JSON.stringify(result.dimensions)}::jsonb) AS d(
        dimension_name text,
        is_applicable boolean,
        passed_count integer,
        total_count integer,
        score_pct numeric(5, 2),
        formula_label text
      )
      RETURNING
        id,
        run_id,
        dimension_name,
        is_applicable,
        passed_count,
        total_count,
        score_pct,
        formula_label
    `;

    let savedFlaggedRows = [];
    if (result.flaggedRows.length > 0) {
      savedFlaggedRows = await sql`
        INSERT INTO flagged_rows (
          run_id,
          agent_id,
          agent_name,
          row_number,
          unique_key_value,
          dimension_name,
          error_code,
          error_message
        )
        SELECT
          ${savedRun.id}::uuid,
          f.agent_id,
          f.agent_name,
          f.row_number,
          f.unique_key_value,
          f.dimension_name,
          f.error_code,
          f.error_message
        FROM jsonb_to_recordset(${JSON.stringify(result.flaggedRows)}::jsonb) AS f(
          agent_id text,
          agent_name text,
          row_number integer,
          unique_key_value text,
          dimension_name text,
          error_code text,
          error_message text
        )
        RETURNING
          id,
          run_id,
          agent_id,
          agent_name,
          row_number,
          unique_key_value,
          dimension_name,
          error_code,
          error_message,
          resolution_status,
          resolution_note,
          payout_status,
          archived_at
      `;
    }

    const recentRuns = await sql`
      SELECT
        id,
        project_name,
        check_purpose,
        source_type,
        source_platform,
        scoring_mode,
        unique_key_field,
        (column_mapping - 'field_points' - 'row_areas' - 'cleanup') AS column_mapping,
        agent_summaries,
        total_rows,
        clean_rows,
        flagged_rows_count,
        readiness_score,
        gate_status,
        created_at
      FROM dqa_runs
      WHERE user_id = ${user.id}::uuid
      ORDER BY created_at DESC
      LIMIT 100
    `;

    return NextResponse.json(
      {
        activeRun: savedRun,
        dimensions: sortDimensions(savedDimensions),
        flaggedRows: savedFlaggedRows,
        recentRuns,
        savedMappings: extractSavedMappings(recentRuns),
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof AthenaConnectorError || error instanceof LiveLinkError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode || 400 }
      );
    }
    if (
      error instanceof DqaValidationError ||
      error instanceof SpreadsheetParseError
    ) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("POST /api/dqa-runs failed:", error);
    return NextResponse.json(
      {
        error:
          "Could not complete DQA scoring run. Verify your file format and database connection.",
      },
      { status: 500 }
    );
  }
}
