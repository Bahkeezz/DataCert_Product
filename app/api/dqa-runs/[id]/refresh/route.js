import { NextResponse } from "next/server";
import { sql } from "../../../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../../../lib/auth";
import { isValidUuid, parseJsonBody } from "../../../../../lib/api-guards";
import { DqaValidationError } from "../../../../../lib/dqa-engine";
import { SpreadsheetParseError } from "../../../../../lib/spreadsheet";
import { AthenaConnectorError } from "../../../../../lib/athena";
import { LiveLinkError } from "../../../../../lib/live-links";
import {
  evaluateRunRows,
  isLiveSource,
  loadRunRows,
  saveRescoredRun,
  SourceNeedsInput,
} from "../../../../../lib/run-rescore";

export const dynamic = "force-dynamic";

function buildOverrides(payload, existingMapping = {}) {
  const overrides = {};
  if (payload.projectName !== undefined) {
    overrides.projectName = String(payload.projectName || "").trim();
  }
  if (payload.checkPurpose && ["field_survey", "general_dataset"].includes(payload.checkPurpose)) {
    overrides.checkPurpose = payload.checkPurpose;
  }
  if (payload.scoringMode && ["weighted", "equal"].includes(payload.scoringMode)) {
    overrides.scoringMode = payload.scoringMode;
  }
  if (payload.uniqueKey !== undefined && payload.uniqueKey !== "") {
    overrides.uniqueKey = String(payload.uniqueKey);
  }
  if (payload.entityScope) {
    overrides.entityScope = String(payload.entityScope);
  }
  if (payload.sheetName !== undefined) {
    overrides.sheetName = String(payload.sheetName || "");
  }
  if (payload.templateName !== undefined) {
    overrides.templateName = String(payload.templateName || "").trim();
  }
  if (Number(payload.passMark) === 98 || Number(payload.passMark) === 95) {
    overrides.passMark = Number(payload.passMark);
  }
  if (payload.columnMapping && typeof payload.columnMapping === "object") {
    overrides.mappingOverrides = {
      ...existingMapping,
      ...payload.columnMapping,
    };
  }
  if (payload.minInterviewMinutes !== undefined) {
    const mins = Number(payload.minInterviewMinutes);
    overrides.minInterviewSeconds =
      Number.isFinite(mins) && mins > 0 ? Math.round(mins * 60) : null;
  }
  return overrides;
}

/**
 * POST /api/dqa-runs/:id/refresh
 * Pulls the latest data (or accepts an updated file) and re-scores the check in place,
 * optionally applying updated settings overrides.
 */
export async function POST(request, context) {
  try {
    const user = await getCurrentUser();
    if (!user) return unauthorizedResponse();

    const { id } = await context.params;
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: "Invalid check ID." }, { status: 400 });
    }

    const contentType = String(request.headers.get("content-type") || "").toLowerCase();
    let body = {};
    let uploadedFile = null;

    if (contentType.includes("multipart/form-data")) {
      const fd = await request.formData();
      const rawFile = fd.get("file");
      if (rawFile && typeof rawFile === "object" && typeof rawFile.arrayBuffer === "function") {
        uploadedFile = rawFile;
      }
      let parsedMapping = null;
      const rawMap = String(fd.get("columnMapping") || "").trim();
      if (rawMap) {
        try {
          parsedMapping = JSON.parse(rawMap);
        } catch {
          parsedMapping = null;
        }
      }
      body = {
        projectName: fd.has("projectName") ? fd.get("projectName") : undefined,
        checkPurpose: fd.has("checkPurpose") ? fd.get("checkPurpose") : undefined,
        scoringMode: fd.has("scoringMode") ? fd.get("scoringMode") : undefined,
        uniqueKey: fd.has("uniqueKey") ? fd.get("uniqueKey") : undefined,
        entityScope: fd.has("entityScope") ? fd.get("entityScope") : undefined,
        passMark: fd.has("passMark") ? fd.get("passMark") : undefined,
        minInterviewMinutes: fd.has("minInterviewMinutes")
          ? fd.get("minInterviewMinutes")
          : undefined,
        sheetName: fd.has("sheetName") ? fd.get("sheetName") : undefined,
        templateName: fd.has("templateName") ? fd.get("templateName") : undefined,
        columnMapping: parsedMapping,
        koboApiToken: fd.get("koboApiToken") || "",
        liveToken: fd.get("liveToken") || "",
        athenaAccessKeyId: fd.get("athenaAccessKeyId") || "",
        athenaSecretAccessKey: fd.get("athenaSecretAccessKey") || "",
      };
    } else {
      const parsed = await parseJsonBody(request);
      if (parsed.errorResponse) return parsed.errorResponse;
      body = parsed.body || {};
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

    if (!isLiveSource(run) && !uploadedFile) {
      return NextResponse.json(
        {
          error:
            "This check came from an uploaded file. Attach the CSV or Excel file to update its settings.",
          needs: "file",
        },
        { status: 400 }
      );
    }

    const overrides = buildOverrides(body, run.column_mapping || {});
    const source = await loadRunRows(run, {
      secrets: body,
      file: uploadedFile,
      userId: user.id,
      sheetNameOverride: overrides.sheetName || "",
    });
    const result = evaluateRunRows(run, source, overrides);

    if (overrides.sheetName && run.source_config) {
      const nextCfg = { ...run.source_config, sheetName: overrides.sheetName };
      await sql`
        UPDATE dqa_runs
        SET source_config = ${JSON.stringify(nextCfg)}::jsonb
        WHERE id = ${id}::uuid AND user_id = ${user.id}::uuid
      `;
    }

    const { keptDecisions } = await saveRescoredRun(run, user.id, result, {
      touchSync: isLiveSource(run),
    });

    return NextResponse.json({
      ok: true,
      activeRun: { id: run.id },
      keptDecisions,
      message: `Updated and re-scored. ${result.run.total_rows} rows checked.`,
    });
  } catch (error) {
    if (error instanceof SourceNeedsInput) {
      return NextResponse.json({ error: error.message, needs: error.needs }, { status: 400 });
    }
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
