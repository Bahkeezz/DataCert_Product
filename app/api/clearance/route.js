import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { sql } from "../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../lib/auth";
import { sendOperationsApprovalEmail } from "../../../lib/email";
import {
  isValidUuid,
  parseJsonBody,
  validateUploadedFile,
} from "../../../lib/api-guards";
import { evaluateDatasetDqa, savedRunOptions } from "../../../lib/dqa-engine";
import {
  loadClearancePayload,
  recalculateRunState,
} from "../../../lib/clearance-state";
import {
  parseDatasetBuffer,
  SpreadsheetParseError,
} from "../../../lib/spreadsheet";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return unauthorizedResponse();
    }

    const { searchParams } = new URL(request.url);
    const runId = searchParams.get("runId");
    if (runId && !isValidUuid(runId)) {
      return NextResponse.json(
        { error: "Invalid runId parameter." },
        { status: 400 }
      );
    }
    const payload = await loadClearancePayload(runId, user.id);
    return NextResponse.json(payload);
  } catch (error) {
    console.error("GET /api/clearance failed:", error);
    return NextResponse.json(
      { error: "We couldn't load your payment approvals. Try again in a moment." },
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

    const contentType = request.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const action = String(formData.get("action") || "archive_replace").trim();
      const runId = String(formData.get("runId") || "").trim();
      const agentId = String(formData.get("agentId") || "").trim();
      const file = formData.get("file");

      if (!runId || !agentId) {
        return NextResponse.json(
          { error: "Missing runId or agentId for Archive and Replace." },
          { status: 400 }
        );
      }
      if (!isValidUuid(runId)) {
        return NextResponse.json(
          { error: "Invalid runId parameter." },
          { status: 400 }
        );
      }

      const fileError = validateUploadedFile(file, "Replacement dataset file", {
        emptyMessage:
          "Upload the agent's corrected replacement CSV or Excel file before clicking Approve Replacement.",
      });
      if (fileError) {
        return fileError;
      }

      const runs = await sql`
        SELECT *
        FROM dqa_runs
        WHERE id = ${runId}::uuid
          AND user_id = ${user.id}::uuid
        LIMIT 1
      `;
      if (runs.length === 0) {
        return NextResponse.json({ error: "DQA run not found." }, { status: 404 });
      }
      const run = runs[0];

      const buf = await file.arrayBuffer();
      const parsed = await parseDatasetBuffer(
        buf,
        file.name,
        run.column_mapping?.sheet_name || ""
      );
      const uniqueKeyCol =
        run.column_mapping?.unique_key_column || run.unique_key_field;

      const check = evaluateDatasetDqa({
        rawHeaders: parsed.rawHeaders,
        dataRows: parsed.dataRows,
        fileName: file.name,
        projectName: run.project_name,
        sourcePlatform: run.source_platform || "excel_csv",
        checkPurpose: run.check_purpose,
        scoringMode: run.scoring_mode || "equal",
        uniqueKey: uniqueKeyCol,
        mappingOverrides: run.column_mapping || {},
        ...savedRunOptions(run.column_mapping || {}),
      });

      if (check.flaggedRows.length > 0) {
        const previewErr = check.flaggedRows
          .slice(0, 3)
          .map((f) => `Row ${f.row_number} (${f.dimension_name}): ${f.error_message}`)
          .join(" | ");
        return NextResponse.json(
          {
            error: `Replacement file still contains ${check.flaggedRows.length} DQA error(s) and cannot be approved yet: ${previewErr}`,
          },
          { status: 400 }
        );
      }

      if (action === "archive_replace") {
        const note = `Archived and replaced via verified clean file "${file.name}" (${check.run.total_rows} clean replacement rows, no double counting).`;
        await sql`
          UPDATE flagged_rows
          SET
            resolution_status = 'archived_replaced',
            payout_status = 'cleared',
            archived_at = now(),
            resolution_note = ${note}
          WHERE run_id = ${runId}::uuid
            AND agent_id = ${agentId}
            AND resolution_status = 'open'
        `;
      }

      const updatedPayload = await recalculateRunState(runId, user.id);
      return NextResponse.json({
        message: `Replacement verified for ${agentId}. Old rejected rows were archived without double counting.`,
        ...updatedPayload,
      });
    }

    // JSON actions: Overlook / Approved Exception or M&E Stage 1 Approval
    const { body, errorResponse } = await parseJsonBody(request);
    if (errorResponse) {
      return errorResponse;
    }
    const {
      action,
      runId,
      rowId,
      agentId,
      agentIds,
      reason,
      approverName,
      operationsEmail,
      recipientEmail,
      note,
      passThreshold,
    } = body;

    if (!runId) {
      return NextResponse.json({ error: "Missing runId." }, { status: 400 });
    }
    if (!isValidUuid(runId)) {
      return NextResponse.json({ error: "Invalid runId." }, { status: 400 });
    }
    if (rowId && !isValidUuid(rowId)) {
      return NextResponse.json({ error: "Invalid rowId." }, { status: 400 });
    }

    if (action === "me_approve" || action === "send_payment_report") {
      const cleanName = String(approverName || "").trim();
      const cleanRecipient = String(recipientEmail || operationsEmail || "").trim();
      const cleanNote = String(note || "").trim();
      if (cleanName.length < 2) {
        return NextResponse.json(
          { error: "Enter the approver's name before sharing or saving." },
          { status: 400 }
        );
      }
      if (cleanRecipient && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRecipient)) {
        return NextResponse.json(
          {
            error:
              "Enter a valid recipient email address or leave it blank.",
          },
          { status: 400 }
        );
      }

      const runs = await sql`
        SELECT *
        FROM dqa_runs
        WHERE id = ${runId}::uuid
          AND user_id = ${user.id}::uuid
        LIMIT 1
      `;
      if (runs.length === 0) {
        return NextResponse.json({ error: "DQA run not found." }, { status: 404 });
      }
      const run = runs[0];
      const agents = Array.isArray(run.agent_summaries) ? run.agent_summaries : [];
      if (agents.length === 0) {
        return NextResponse.json(
          { error: "Cannot generate agent clearance when no agent columns are mapped." },
          { status: 400 }
        );
      }

      const flags = await sql`
        SELECT agent_id, dimension_name, error_message, resolution_status, resolution_note
        FROM flagged_rows
        WHERE run_id = ${runId}::uuid
      `;

      // Use the pass mark saved with the check; fall back to the request for older checks
      const threshold =
        Number(run.column_mapping?.pass_mark) === 98 ||
        (run.column_mapping?.pass_mark == null && Number(passThreshold) === 98)
          ? 98
          : 95;
      const clearedSnapshot = [];
      const heldSnapshot = [];

      for (const ag of agents) {
        const agFlags = flags.filter((f) => f.agent_id === ag.agent_id);
        const openFlags = agFlags.filter((f) => f.resolution_status === "open");
        const resolvedFlags = agFlags.filter((f) => f.resolution_status !== "open");
        const openCount = openFlags.length;
        const resolvedCount = resolvedFlags.length;
        const scorePct = Number(ag.score_pct || 0);
        const isCleared = openCount === 0 && scorePct >= threshold;

        const exceptionNotes = Array.from(
          new Set(resolvedFlags.map((f) => f.resolution_note).filter(Boolean))
        ).slice(0, 3);
        const holdAreas = Array.from(
          new Set(openFlags.map((f) => f.dimension_name).filter(Boolean))
        );
        const holdSummary = openFlags
          .slice(0, 3)
          .map((f) => f.error_message)
          .filter(Boolean)
          .join(" | ");

        const snapItem = {
          agent_id: ag.agent_id,
          agent_name: ag.agent_name || null,
          agent_contact: ag.agent_contact || null,
          total_rows: Number(ag.total_rows || 0),
          clean_rows: Number(ag.clean_rows || 0),
          flagged_rows: openCount > 0 ? Number(ag.flagged_rows || openCount) : 0,
          open_issue_count: openCount,
          resolved_count: resolvedCount,
          score_pct: scorePct,
          exception_notes: exceptionNotes,
          hold_areas: holdAreas,
          hold_summary: holdSummary,
          status_label: isCleared
            ? resolvedCount > 0
              ? "Passed (Exception)"
              : "Passed (Clean)"
            : scorePct >= 80 && !ag.has_integrity_flag
              ? "Needs review"
              : "Return to field",
        };

        if (isCleared) {
          clearedSnapshot.push(snapItem);
        } else {
          heldSnapshot.push(snapItem);
        }
      }

      if (clearedSnapshot.length === 0 && heldSnapshot.length === 0) {
        return NextResponse.json(
          { error: "No agent rows found to include in the payment clearance report." },
          { status: 400 }
        );
      }

      const shareToken = crypto.randomBytes(16).toString("hex");
      try {
        await sql`
          INSERT INTO clearance_approvals (
            run_id,
            share_token,
            me_status,
            me_approved_by,
            me_approved_at,
            ops_status,
            ops_approved_by,
            ops_approved_at,
            cleared_agents_snapshot,
            held_agents_snapshot
          ) VALUES (
            ${runId}::uuid,
            ${shareToken},
            'approved',
            ${cleanName},
            now(),
            'approved',
            ${cleanName},
            now(),
            ${JSON.stringify(clearedSnapshot)}::jsonb,
            ${JSON.stringify(heldSnapshot)}::jsonb
          )
        `;
      } catch (err) {
        const msg = String(err?.message || "").toLowerCase();
        if (err?.code === "42P01" || msg.includes("clearance_approvals")) {
          return NextResponse.json(
            {
              error:
                "Payment approvals aren't set up for this workspace yet. Ask your administrator to finish setup.",
            },
            { status: 400 }
          );
        }
        throw err;
      }

      let emailSent = false;
      let emailError = null;

      if (cleanRecipient) {
        const originHeader = request.headers.get("origin");
        let baseUrl = originHeader || process.env.NEXT_PUBLIC_APP_URL || "";
        if (!baseUrl) {
          try {
            baseUrl = new URL(request.url).origin;
          } catch {
            baseUrl = "http://localhost:3000";
          }
        }
        const approvalUrl = `${baseUrl.replace(/\/$/, "")}/approval/${shareToken}?stage=finance`;
        const emailResult = await sendOperationsApprovalEmail({
          to: cleanRecipient,
          projectName: run.project_name,
          meName: cleanName,
          clearedCount: clearedSnapshot.length,
          heldCount: heldSnapshot.length,
          approvalUrl,
          note: cleanNote,
        });
        emailSent = Boolean(emailResult?.sent);
        emailError = emailSent
          ? null
          : emailResult?.reason || "Could not send email notification.";
      }

      const updatedPayload = await loadClearancePayload(runId, user.id);
      const responseMessage = cleanRecipient
        ? emailSent
          ? `Payment clearance report saved and sent to ${cleanRecipient}.`
          : `Saved by ${cleanName}. Share link ready, but email could not be sent (${emailError}).`
        : `Payment clearance summary saved by ${cleanName}. Share link ready.`;

      return NextResponse.json(
        {
          message: responseMessage,
          emailSent,
          emailError,
          ...updatedPayload,
        },
        { status: 201 }
      );
    }

    if (action === "overlook_row") {
      const ownedRuns = await sql`
        SELECT id
        FROM dqa_runs
        WHERE id = ${runId}::uuid
          AND user_id = ${user.id}::uuid
        LIMIT 1
      `;
      if (ownedRuns.length === 0) {
        return NextResponse.json({ error: "DQA run not found." }, { status: 404 });
      }

      const cleanReason = String(reason || "").trim();
      if (cleanReason.length < 4) {
        return NextResponse.json(
          {
            error:
              "Enter a brief audit reason (at least 4 characters) to log an Approved Exception.",
          },
          { status: 400 }
        );
      }
      if (rowId) {
        await sql`
          UPDATE flagged_rows
          SET
            resolution_status = 'cleared',
            payout_status = 'cleared',
            resolution_note = ${"Approved Exception: " + cleanReason}
          WHERE id = ${rowId}::uuid AND run_id = ${runId}::uuid
        `;
      } else if (Array.isArray(agentIds) && agentIds.length > 0) {
        const cleanIds = agentIds
          .map((id) => String(id || "").trim())
          .filter(Boolean)
          .slice(0, 500);
        if (cleanIds.length > 0) {
          await sql`
            UPDATE flagged_rows
            SET
              resolution_status = 'cleared',
              payout_status = 'cleared',
              resolution_note = ${"Approved Exception: " + cleanReason}
            WHERE run_id = ${runId}::uuid
              AND agent_id = ANY(${cleanIds}::text[])
              AND resolution_status = 'open'
          `;
        }
      } else if (agentId) {
        await sql`
          UPDATE flagged_rows
          SET
            resolution_status = 'cleared',
            payout_status = 'cleared',
            resolution_note = ${"Approved Exception: " + cleanReason}
          WHERE run_id = ${runId}::uuid
            AND agent_id = ${agentId}
            AND resolution_status = 'open'
        `;
      }
      const updatedPayload = await recalculateRunState(runId, user.id);
      return NextResponse.json({
        message: "Approved Exception logged and scores updated.",
        ...updatedPayload,
      });
    }

    return NextResponse.json({ error: "Unknown clearance action." }, { status: 400 });
  } catch (error) {
    if (error instanceof SpreadsheetParseError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("POST /api/clearance failed:", error);
    return NextResponse.json(
      { error: "We couldn't save that change. Try again in a moment." },
      { status: 500 }
    );
  }
}
