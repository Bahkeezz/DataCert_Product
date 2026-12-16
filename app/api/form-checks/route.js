import { NextResponse } from "next/server";
import { sql } from "../../../lib/db";
import { auditDraftForm } from "../../../lib/form-checker";
import { getCurrentUser, unauthorizedResponse } from "../../../lib/auth";
import { validateUploadedFile } from "../../../lib/api-guards";
import {
  parseDatasetBuffer,
  parseWorkbookNamedSheets,
  SpreadsheetParseError,
} from "../../../lib/spreadsheet";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return unauthorizedResponse();
    }

    const checks = await sql`
      SELECT
        id,
        form_name,
        platform,
        agent_type,
        has_agent_id_gate,
        has_tracking_fields,
        has_constraints,
        status,
        blockers,
        checks_detail,
        created_at
      FROM form_checks
      WHERE user_id = ${user.id}::uuid
      ORDER BY created_at DESC
      LIMIT 100
    `;

    return NextResponse.json({
      activeCheck: checks[0] || null,
      recentChecks: checks,
    });
  } catch (error) {
    console.error("GET /api/form-checks failed:", error);
    return NextResponse.json(
      { error: "We couldn't load your saved form checks. Try again in a moment." },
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
    const formFile = formData.get("formFile");
    const rosterFile = formData.get("rosterFile");
    const formPurpose =
      String(formData.get("formPurpose") || "field_survey").trim() === "general_form"
        ? "general_form"
        : "field_survey";
    const platform = String(formData.get("platform") || "kobotoolbox").trim();
    const agentType =
      formPurpose === "general_form"
        ? "both"
        : String(formData.get("agentType") || "both").trim();
    const formNameInput = String(formData.get("formName") || "").trim();
    if (!formNameInput) {
      return NextResponse.json(
        { error: "Enter a form name before checking your form." },
        { status: 400 }
      );
    }
    // Advanced options arrive as "0" when switched off.
    const options = {
      skipLogic: formData.get("checkSkipLogic") !== "0",
      cascades: formData.get("checkCascades") !== "0",
      required: formData.get("checkRequired") !== "0",
    };

    const formFileError = validateUploadedFile(formFile, "Draft form file", {
      emptyMessage:
        "No draft form file uploaded. Upload an XLSForm (.xlsx, .xls, .csv) or schema (.json) first.",
    });
    if (formFileError) {
      return formFileError;
    }

    const rosterFileError =
      formPurpose === "general_form"
        ? null
        : validateUploadedFile(rosterFile, "Agent roster file", {
            required: false,
          });
    if (rosterFileError) {
      return rosterFileError;
    }

    const formBuffer = await formFile.arrayBuffer();
    const parsedForm = await parseWorkbookNamedSheets(formBuffer, formFile.name);

    let rosterRows = null;
    if (
      formPurpose === "field_survey" &&
      rosterFile &&
      typeof rosterFile !== "string" &&
      typeof rosterFile.arrayBuffer === "function" &&
      rosterFile.size > 0
    ) {
      const rBuf = await rosterFile.arrayBuffer();
      const parsedRoster = await parseDatasetBuffer(rBuf, rosterFile.name);
      rosterRows = parsedRoster.dataRows;
    }

    const resolvedName =
      formNameInput ||
      String(formFile.name || "Draft Survey Form").replace(
        /\.(xlsx|xls|csv|json)$/i,
        ""
      );

    const audit = auditDraftForm({
      parsedForm,
      formName: resolvedName,
      formPurpose,
      platform,
      agentType,
      rosterRows,
      options,
    });

    const inserted = await sql`
      INSERT INTO form_checks (
        user_id,
        form_name,
        platform,
        agent_type,
        has_agent_id_gate,
        has_tracking_fields,
        has_constraints,
        status,
        blockers,
        checks_detail
      ) VALUES (
        ${user.id}::uuid,
        ${audit.form_name},
        ${audit.platform},
        ${audit.agent_type},
        ${audit.has_agent_id_gate},
        ${audit.has_tracking_fields},
        ${audit.has_constraints},
        ${audit.status},
        ${JSON.stringify(audit.blockers)}::jsonb,
        ${JSON.stringify(audit.checks_detail)}::jsonb
      )
      RETURNING
        id,
        form_name,
        platform,
        agent_type,
        has_agent_id_gate,
        has_tracking_fields,
        has_constraints,
        status,
        blockers,
        checks_detail,
        created_at
    `;

    const recentChecks = await sql`
      SELECT
        id,
        form_name,
        platform,
        agent_type,
        has_agent_id_gate,
        has_tracking_fields,
        has_constraints,
        status,
        blockers,
        checks_detail,
        created_at
      FROM form_checks
      WHERE user_id = ${user.id}::uuid
      ORDER BY created_at DESC
      LIMIT 100
    `;

    return NextResponse.json(
      {
        activeCheck: inserted[0],
        recentChecks,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof SpreadsheetParseError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("POST /api/form-checks failed:", error);
    return NextResponse.json(
      { error: "Could not audit the uploaded form file." },
      { status: 500 }
    );
  }
}
