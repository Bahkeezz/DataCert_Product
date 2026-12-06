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
import {
  classifyAgentClearance,
  computeOverallScore,
  evaluateDatasetDqa,
  gateFromScore,
} from "../../../lib/dqa-engine";
import {
  parseDatasetBuffer,
  SpreadsheetParseError,
} from "../../../lib/spreadsheet";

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

async function loadClearancePayload(requestedRunId, userId) {
  const recentRuns = await sql`
    SELECT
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
    FROM dqa_runs
    WHERE user_id = ${userId}::uuid
    ORDER BY created_at DESC
    LIMIT 15
  `;

  if (recentRuns.length === 0) {
    return {
      activeRun: null,
      dimensions: [],
      flaggedRows: [],
      recentRuns: [],
      approval: null,
      migrationPending: false,
    };
  }

  const activeRun =
    (requestedRunId && recentRuns.find((r) => r.id === requestedRunId)) ||
    recentRuns[0];

  const [dimensions, flaggedRows] = await Promise.all([
    sql`
      SELECT *
      FROM dimension_scores
      WHERE run_id = ${activeRun.id}::uuid
    `,
    sql`
      SELECT *
      FROM flagged_rows
      WHERE run_id = ${activeRun.id}::uuid
      ORDER BY agent_id ASC, row_number ASC, dimension_name ASC
    `,
  ]);

  let approval = null;
  let migrationPending = false;
  try {
    const approvalRows = await sql`
      SELECT *
      FROM clearance_approvals
      WHERE run_id = ${activeRun.id}::uuid
      ORDER BY created_at DESC
      LIMIT 1
    `;
    approval = approvalRows[0] || null;
  } catch (err) {
    const msg = String(err?.message || "").toLowerCase();
    if (err?.code === "42P01" || msg.includes("clearance_approvals")) {
      migrationPending = true;
    } else {
      throw err;
    }
  }

  return {
    activeRun,
    dimensions: sortDimensions(dimensions),
    flaggedRows,
    recentRuns,
    approval,
    migrationPending,
  };
}

async function recalculateRunState(runId, userId) {
  const runs = await sql`
    SELECT *
    FROM dqa_runs
    WHERE id = ${runId}::uuid
      AND user_id = ${userId}::uuid
    LIMIT 1
  `;
  if (runs.length === 0) return null;
  const run = runs[0];

  const [dimensions, allFlags] = await Promise.all([
    sql`SELECT * FROM dimension_scores WHERE run_id = ${runId}::uuid`,
    sql`SELECT * FROM flagged_rows WHERE run_id = ${runId}::uuid`,
  ]);

  const openFlags = allFlags.filter((f) => f.resolution_status === "open");
  const openRowSet = new Set(openFlags.map((f) => f.row_number));
  const newFlaggedRowsCount = openRowSet.size;
  const newCleanRows = Math.max(0, Number(run.total_rows) - newFlaggedRowsCount);

  // Recalculate agent summaries without double counting
  const existingAgents = Array.isArray(run.agent_summaries)
    ? run.agent_summaries
    : [];
  const hasMappedAgents = existingAgents.length > 0;

  let updatedAgents = [];
  if (hasMappedAgents) {
    const agentMap = new Map();
    for (const a of existingAgents) {
      agentMap.set(a.agent_id, {
        ...a,
        open_row_nums: new Set(),
        issue_count: 0,
        resolved_count: 0,
        has_integrity_flag: false,
      });
    }
    for (const f of allFlags) {
      if (!agentMap.has(f.agent_id)) {
        agentMap.set(f.agent_id, {
          agent_id: f.agent_id,
          agent_name: f.agent_name,
          total_rows: 1,
          open_row_nums: new Set(),
          issue_count: 0,
          resolved_count: 0,
          has_integrity_flag: false,
        });
      }
      const rec = agentMap.get(f.agent_id);
      if (f.resolution_status === "open") {
        rec.open_row_nums.add(f.row_number);
        rec.issue_count += 1;
        if (f.dimension_name === "integrity") {
          rec.has_integrity_flag = true;
        }
      } else {
        rec.resolved_count += 1;
      }
    }

    updatedAgents = Array.from(agentMap.values())
      .map((a) => {
        const flaggedCount = a.open_row_nums.size;
        const cleanCount = Math.max(0, Number(a.total_rows) - flaggedCount);
        const scorePct =
          Number(a.total_rows) > 0
            ? Number(((cleanCount / Number(a.total_rows)) * 100).toFixed(2))
            : 100;
        const category = classifyAgentClearance({
          scorePct,
          openFlags: flaggedCount,
          resolvedFlags: a.resolved_count,
          hasIntegrityFlag: a.has_integrity_flag,
          thresholdPct: 95,
        });
        return {
          agent_id: a.agent_id,
          agent_name: a.agent_name || null,
          total_rows: Number(a.total_rows),
          clean_rows: cleanCount,
          flagged_rows: flaggedCount,
          issue_count: a.issue_count,
          resolved_count: a.resolved_count,
          has_integrity_flag: a.has_integrity_flag,
          score_pct: scorePct,
          clearance_category: category,
          payout_status: category.startsWith("cleared") ? "cleared" : "paused",
        };
      })
      .sort((a, b) => a.score_pct - b.score_pct);
  }

  // Update each applicable dimension_score based on remaining open flags per dimension
  const updatedDims = [];
  for (const d of dimensions) {
    if (!d.is_applicable) {
      updatedDims.push(d);
      continue;
    }
    const openDimFlags = openFlags.filter(
      (f) => f.dimension_name === d.dimension_name
    );
    const openDimRows = new Set(openDimFlags.map((f) => f.row_number)).size;

    let newPassed = Number(d.total_count);
    if (d.dimension_name === "completeness") {
      // Keep proportional improvement when open completeness flags are resolved
      newPassed = openDimRows === 0 ? Number(d.total_count) : Number(d.passed_count);
    } else {
      newPassed = Math.max(0, Number(d.total_count) - openDimRows);
    }

    const newPct =
      Number(d.total_count) > 0
        ? Number(((newPassed / Number(d.total_count)) * 100).toFixed(2))
        : 100;

    await sql`
      UPDATE dimension_scores
      SET passed_count = ${newPassed}, score_pct = ${newPct}
      WHERE id = ${d.id}::uuid
    `;
    updatedDims.push({ ...d, passed_count: newPassed, score_pct: newPct });
  }

  const newReadiness = computeOverallScore(
    updatedDims,
    run.scoring_mode || "equal"
  );
  const newGate = gateFromScore(newReadiness);

  await sql`
    UPDATE dqa_runs
    SET
      clean_rows = ${newCleanRows},
      flagged_rows_count = ${newFlaggedRowsCount},
      readiness_score = ${newReadiness},
      gate_status = ${newGate},
      agent_summaries = ${JSON.stringify(updatedAgents)}::jsonb
    WHERE id = ${runId}::uuid
      AND user_id = ${userId}::uuid
  `;

  return loadClearancePayload(runId, userId);
}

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
      { error: "Could not load clearance data from Neon." },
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
      reason,
      approverName,
      operationsEmail,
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

    if (action === "me_approve") {
      const cleanName = String(approverName || "").trim();
      const cleanOpsEmail = String(operationsEmail || "").trim();
      if (cleanName.length < 2) {
        return NextResponse.json(
          { error: "Enter the M&E Officer's full name before approving." },
          { status: 400 }
        );
      }
      if (cleanOpsEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanOpsEmail)) {
        return NextResponse.json(
          {
            error:
              "Enter a valid Operations Lead email address or leave it blank.",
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
          { error: "Cannot generate agent clearance when no Agent/FBA columns are mapped." },
          { status: 400 }
        );
      }

      const flags = await sql`
        SELECT agent_id, resolution_status
        FROM flagged_rows
        WHERE run_id = ${runId}::uuid
      `;

      const threshold = Number(passThreshold) === 98 ? 98 : 95;
      const clearedSnapshot = [];
      const heldSnapshot = [];

      for (const ag of agents) {
        const agFlags = flags.filter((f) => f.agent_id === ag.agent_id);
        const openCount = agFlags.filter((f) => f.resolution_status === "open").length;
        const resolvedCount = agFlags.filter((f) => f.resolution_status !== "open").length;
        const scorePct = Number(ag.score_pct || 0);
        const isCleared = openCount === 0 && scorePct >= threshold;

        const snapItem = {
          agent_id: ag.agent_id,
          agent_name: ag.agent_name || null,
          total_rows: Number(ag.total_rows || 0),
          clean_rows: Number(ag.clean_rows || 0),
          flagged_rows: openCount > 0 ? Number(ag.flagged_rows || openCount) : 0,
          open_issue_count: openCount,
          resolved_count: resolvedCount,
          score_pct: scorePct,
          status_label: isCleared
            ? resolvedCount > 0
              ? "Cleared with Exception"
              : "Cleared"
            : scorePct >= 80 && !ag.has_integrity_flag
              ? "Pending Review"
              : "Return to Field",
        };

        if (isCleared) {
          clearedSnapshot.push(snapItem);
        } else {
          heldSnapshot.push(snapItem);
        }
      }

      if (clearedSnapshot.length === 0) {
        return NextResponse.json(
          {
            error:
              "At least one cleared agent is required before sending to Operations.",
          },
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
            cleared_agents_snapshot,
            held_agents_snapshot
          ) VALUES (
            ${runId}::uuid,
            ${shareToken},
            'approved',
            ${cleanName},
            now(),
            'pending',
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
                "Table clearance_approvals does not exist yet. Run docs/migration_approvals.sql in your Neon SQL Editor first.",
            },
            { status: 400 }
          );
        }
        throw err;
      }

      let emailSent = false;
      let emailError = null;

      if (cleanOpsEmail) {
        const originHeader = request.headers.get("origin");
        let baseUrl = originHeader || process.env.NEXT_PUBLIC_APP_URL || "";
        if (!baseUrl) {
          try {
            baseUrl = new URL(request.url).origin;
          } catch {
            baseUrl = "http://localhost:3000";
          }
        }
        const approvalUrl = `${baseUrl.replace(/\/$/, "")}/approval/${shareToken}?stage=ops`;
        const emailResult = await sendOperationsApprovalEmail({
          to: cleanOpsEmail,
          projectName: run.project_name,
          meName: cleanName,
          clearedCount: clearedSnapshot.length,
          heldCount: heldSnapshot.length,
          approvalUrl,
        });
        emailSent = Boolean(emailResult?.sent);
        emailError = emailSent
          ? null
          : emailResult?.reason || "Could not send email notification.";
      }

      const updatedPayload = await loadClearancePayload(runId, user.id);
      const responseMessage = cleanOpsEmail
        ? emailSent
          ? `Approval saved and email sent to ${cleanOpsEmail}.`
          : `Approved by ${cleanName}. Operations approval link generated, but email could not be sent (${emailError}).`
        : `Approved by ${cleanName}. Operations approval link generated.`;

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
      { error: "Could not update clearance status in Neon." },
      { status: 500 }
    );
  }
}
