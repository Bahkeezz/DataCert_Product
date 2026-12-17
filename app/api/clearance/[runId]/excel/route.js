import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { sql } from "../../../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../../../lib/auth";
import { isValidUuid } from "../../../../../lib/api-guards";
import { agentStatus } from "../../../../../lib/agent-status";

export const dynamic = "force-dynamic";

const DIMENSION_LABELS = {
  completeness: "Completeness",
  validity: "Validity",
  consistency: "Consistency",
  integrity: "Integrity",
  timeliness: "Timeliness",
  accuracy: "Accuracy",
};

const LEGACY_REMOVED_CODES = new Set(["BACK_TO_BACK", "IMPOSSIBLE_TRAVEL"]);

export async function GET(_request, context) {
  try {
    const user = await getCurrentUser();
    if (!user) return unauthorizedResponse();

    const { runId } = await context.params;
    if (!isValidUuid(runId)) {
      return NextResponse.json({ error: "Invalid DQA run ID." }, { status: 400 });
    }

    const runs = await sql`
      SELECT id, project_name, column_mapping, agent_summaries, readiness_score, created_at
      FROM dqa_runs
      WHERE id = ${runId}::uuid
        AND user_id = ${user.id}::uuid
      LIMIT 1
    `;
    if (runs.length === 0) {
      return NextResponse.json({ error: "DQA run not found." }, { status: 404 });
    }
    const run = runs[0];

    const flags = await sql`
      SELECT agent_id, dimension_name, error_code, error_message, resolution_status, resolution_note
      FROM flagged_rows
      WHERE run_id = ${runId}::uuid
      ORDER BY agent_id ASC, row_number ASC
    `;

    const passMark = Number(run.column_mapping?.pass_mark) === 98 ? 98 : 95;
    const agents = Array.isArray(run.agent_summaries) ? run.agent_summaries : [];

    const approved = [];
    const held = [];

    for (const ag of agents) {
      const agFlags = flags.filter(
        (f) => f.agent_id === ag.agent_id && !LEGACY_REMOVED_CODES.has(f.error_code)
      );
      const openFlags = agFlags.filter((f) => f.resolution_status === "open");
      const resolvedFlags = agFlags.filter((f) => f.resolution_status !== "open");
      const hasIntegrity =
        Boolean(ag.has_integrity_flag) ||
        openFlags.some((f) => f.dimension_name === "integrity");
      const scorePct = Number(ag.score_pct || 0);
      const bucket = agentStatus({
        scorePct,
        openCount: openFlags.length,
        hasIntegrity,
        passMark,
      });

      const resolvedNotes = Array.from(
        new Set(resolvedFlags.map((f) => f.resolution_note).filter(Boolean))
      ).join("; ");

      const rowBase = {
        agent_id: ag.agent_id,
        agent_name: ag.agent_name || "Unlisted",
        agent_contact: ag.agent_contact || "",
        clean_rows: Number(ag.clean_rows || 0),
        total_rows: Number(ag.total_rows || 0),
        score_pct: scorePct,
      };

      if (bucket === "ready") {
        approved.push({
          ...rowBase,
          status: resolvedFlags.length > 0 ? "Passed (Exception)" : "Passed (Clean)",
          exception_notes: resolvedNotes || "-",
        });
      } else {
        const areas = Array.from(
          new Set(
            openFlags.map((f) => DIMENSION_LABELS[f.dimension_name] || f.dimension_name)
          )
        ).join(", ");
        const sampleIssues = openFlags
          .slice(0, 5)
          .map((f) => f.error_message)
          .join(" | ");
        held.push({
          ...rowBase,
          status: bucket === "review" ? "Needs review" : "Return to field",
          open_issues: openFlags.length,
          areas: areas || "-",
          issues: sampleIssues || `Score ${scorePct.toFixed(1)}% below ${passMark}% pass mark`,
        });
      }
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = "DataCert";
    wb.created = new Date();

    const wsApproved = wb.addWorksheet("Approved for Payment");
    wsApproved.columns = [
      { width: 6 },
      { width: 18 },
      { width: 24 },
      { width: 18 },
      { width: 14 },
      { width: 14 },
      { width: 14 },
      { width: 20 },
      { width: 48 },
    ];
    wsApproved.addRow([
      "#",
      "Agent ID",
      "Name",
      "Phone / Contact",
      "Passed Rows",
      "Total Rows",
      "Score (%)",
      "Status",
      "Exception Reason",
    ]);
    wsApproved.getRow(1).font = { bold: true };
    approved.forEach((a, idx) => {
      wsApproved.addRow([
        idx + 1,
        a.agent_id,
        a.agent_name,
        a.agent_contact,
        a.clean_rows,
        a.total_rows,
        Number(a.score_pct.toFixed(1)),
        a.status,
        a.exception_notes,
      ]);
    });

    const wsHeld = wb.addWorksheet("Return to Field (Held)");
    wsHeld.columns = [
      { width: 6 },
      { width: 18 },
      { width: 24 },
      { width: 18 },
      { width: 14 },
      { width: 14 },
      { width: 14 },
      { width: 18 },
      { width: 14 },
      { width: 26 },
      { width: 58 },
    ];
    wsHeld.addRow([
      "#",
      "Agent ID",
      "Name",
      "Phone / Contact",
      "Passed Rows",
      "Total Rows",
      "Score (%)",
      "Status",
      "Open Issues",
      "Problem Areas",
      "What to Fix in Field",
    ]);
    wsHeld.getRow(1).font = { bold: true };
    held.forEach((h, idx) => {
      wsHeld.addRow([
        idx + 1,
        h.agent_id,
        h.agent_name,
        h.agent_contact,
        h.clean_rows,
        h.total_rows,
        Number(h.score_pct.toFixed(1)),
        h.status,
        h.open_issues,
        h.areas,
        h.issues,
      ]);
    });

    const cleanCount = approved.filter((a) => a.status === "Passed (Clean)").length;
    const exceptionCount = approved.length - cleanCount;
    const wsSummary = wb.addWorksheet("Summary");
    wsSummary.columns = [{ width: 28 }, { width: 42 }];
    wsSummary.addRow(["DataCert Payment Clearance Report"]);
    wsSummary.getRow(1).font = { bold: true, size: 13 };
    wsSummary.addRow(["Dataset", run.project_name]);
    wsSummary.addRow(["Approver", user.name || user.email || "DataCert User"]);
    wsSummary.addRow(["Pass Mark (%)", passMark]);
    wsSummary.addRow(["Dataset Quality Score (%)", Number(run.readiness_score)]);
    wsSummary.addRow(["Total Agents", agents.length]);
    wsSummary.addRow(["Approved for Payment (Total)", approved.length]);
    wsSummary.addRow(["Approved (100% Clean)", cleanCount]);
    wsSummary.addRow(["Approved (Exception)", exceptionCount]);
    wsSummary.addRow(["Held / Return to Field", held.length]);
    wsSummary.addRow(["Generated At (UTC)", new Date().toISOString()]);

    const buffer = await wb.xlsx.writeBuffer();
    const safeSlug = String(run.project_name || "payment-clearance")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    return new NextResponse(Buffer.from(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safeSlug}-payment-clearance.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/clearance/[runId]/excel failed:", error);
    return NextResponse.json(
      { error: "Could not export payment clearance Excel workbook." },
      { status: 500 }
    );
  }
}
