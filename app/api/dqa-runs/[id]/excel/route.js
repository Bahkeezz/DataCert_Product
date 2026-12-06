import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { sql } from "../../../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../../../lib/auth";
import { isValidUuid } from "../../../../../lib/api-guards";

export const dynamic = "force-dynamic";

const DIMENSION_ORDER = [
  "completeness",
  "validity",
  "consistency",
  "integrity",
  "timeliness",
  "accuracy",
];

const WEIGHT_MAP = {
  integrity: 0.25,
  completeness: 0.2,
  validity: 0.2,
  consistency: 0.15,
  accuracy: 0.15,
  timeliness: 0.05,
};

export async function GET(_request, context) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return unauthorizedResponse();
    }
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: "Invalid DQA run ID." }, { status: 400 });
    }
    const runs = await sql`
      SELECT *
      FROM dqa_runs
      WHERE id = ${id}::uuid
        AND user_id = ${user.id}::uuid
      LIMIT 1
    `;
    if (runs.length === 0) {
      return NextResponse.json({ error: "DQA run not found." }, { status: 404 });
    }
    const run = runs[0];

    const [dimensions, flaggedRows] = await Promise.all([
      sql`
        SELECT *
        FROM dimension_scores
        WHERE run_id = ${id}::uuid
      `,
      sql`
        SELECT *
        FROM flagged_rows
        WHERE run_id = ${id}::uuid
        ORDER BY row_number ASC, dimension_name ASC
      `,
    ]);

    const sortedDims = [...dimensions].sort(
      (a, b) =>
        DIMENSION_ORDER.indexOf(a.dimension_name) -
        DIMENSION_ORDER.indexOf(b.dimension_name)
    );

    const wb = new ExcelJS.Workbook();
    wb.creator = "DataCert";
    wb.created = new Date();

    // Sheet 1: Summary
    const wsSummary = wb.addWorksheet("Summary");
    wsSummary.columns = [{ width: 30 }, { width: 44 }];
    const summaryRows = [
      ["DataCert DQA Readiness & Excel Parity Workbook"],
      ["Project / Survey Wave", run.project_name],
      ["Source Platform", run.source_platform || run.source_type],
      [
        "Check Purpose",
        run.check_purpose === "field_survey" ? "Field Survey" : "Pre-Analysis",
      ],
      [
        "Scoring Mode",
        run.scoring_mode === "weighted"
          ? "Option B (Weighted)"
          : "Option A (Equal Weight)",
      ],
      [
        "Unique Key Column",
        run.column_mapping?.unique_key_column || run.unique_key_field,
      ],
      ["Total Rows Checked", Number(run.total_rows)],
      ["Clean Rows", Number(run.clean_rows)],
      ["Rows With Flags", Number(run.flagged_rows_count)],
      [
        "Overall Readiness Score (%)",
        {
          formula: "'6-Dimension Math'!E10",
          result: Number(run.readiness_score),
        },
      ],
      ["Gate Status", String(run.gate_status || "").toUpperCase()],
      ["Generated At (UTC)", new Date(run.created_at).toISOString()],
    ];
    summaryRows.forEach((r) => wsSummary.addRow(r));
    wsSummary.getRow(1).font = { bold: true, size: 13 };

    // Sheet 2: 6-Dimension Math with live Excel formulas
    const wsMath = wb.addWorksheet("6-Dimension Math");
    wsMath.columns = [
      { width: 16 },
      { width: 12 },
      { width: 24 },
      { width: 24 },
      { width: 24 },
      { width: 16 },
      { width: 20 },
      { width: 52 },
    ];

    wsMath.addRow([
      "Dimension",
      "Applicable",
      "Passed Count (Numerator)",
      "Total Count (Denominator)",
      "Score (%) [Excel Formula]",
      "Effective Weight",
      "Weighted Contribution",
      "Formula Explanation",
    ]);
    wsMath.getRow(1).font = { bold: true };

    const activeDims = sortedDims.filter((d) => d.is_applicable);
    const totalWeight = activeDims.reduce(
      (sum, d) => sum + (WEIGHT_MAP[d.dimension_name] || 0),
      0
    );

    sortedDims.forEach((d, idx) => {
      const excelRow = idx + 2;
      const effWeight =
        !d.is_applicable
          ? 0
          : run.scoring_mode === "weighted" && totalWeight > 0
            ? Number(((WEIGHT_MAP[d.dimension_name] || 0) / totalWeight).toFixed(4))
            : Number((1 / Math.max(1, activeDims.length)).toFixed(4));

      const scorePctVal = d.is_applicable ? Number(d.score_pct || 0) : 0;
      const contribVal = d.is_applicable
        ? Number((scorePctVal * effWeight).toFixed(4))
        : 0;

      wsMath.addRow([
        d.dimension_name,
        d.is_applicable ? "Yes" : "N/A",
        Number(d.passed_count),
        Number(d.total_count),
        d.is_applicable
          ? {
              formula: `IF(D${excelRow}>0,ROUND((C${excelRow}/D${excelRow})*100,2),0)`,
              result: scorePctVal,
            }
          : "N/A",
        effWeight,
        d.is_applicable
          ? {
              formula: `ROUND(E${excelRow}*F${excelRow},4)`,
              result: contribVal,
            }
          : 0,
        d.formula_label,
      ]);
    });

    // Row 8 spacer, Row 9 spacer, Row 10 overall formula matching Summary!'6-Dimension Math'!E10
    wsMath.addRow([]);
    wsMath.addRow([]);
    wsMath.addRow([
      "OVERALL READINESS SCORE (%)",
      "",
      "",
      "",
      {
        formula: "ROUND(SUM(G2:G7),2)",
        result: Number(run.readiness_score),
      },
      {
        formula: "ROUND(SUM(F2:F7),2)",
        result: 1,
      },
      "",
      "Matches DataCert dashboard within +/- 0.01 percentage points",
    ]);
    wsMath.getRow(10).font = { bold: true };

    // Sheet 3: Flagged Rows
    const wsFlags = wb.addWorksheet("Flagged Rows");
    wsFlags.columns = [
      { width: 10 },
      { width: 14 },
      { width: 18 },
      { width: 18 },
      { width: 14 },
      { width: 20 },
      { width: 54 },
      { width: 18 },
      { width: 14 },
      { width: 28 },
    ];
    wsFlags.addRow([
      "Row #",
      "Agent ID",
      "Agent Name",
      "Unique Key Value",
      "Dimension",
      "Error Code",
      "Issue Details",
      "Resolution Status",
      "Payout Status",
      "Resolution Note",
    ]);
    wsFlags.getRow(1).font = { bold: true };

    flaggedRows.forEach((r) => {
      wsFlags.addRow([
        Number(r.row_number),
        r.agent_id,
        r.agent_name || "",
        r.unique_key_value || "",
        r.dimension_name,
        r.error_code,
        r.error_message,
        r.resolution_status,
        r.payout_status,
        r.resolution_note || "",
      ]);
    });

    const outBuffer = Buffer.from(await wb.xlsx.writeBuffer());
    const safeFilename = String(run.project_name || "datacert")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

    return new NextResponse(outBuffer, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safeFilename || "datacert"}-dqa-math.xlsx"`,
      },
    });
  } catch (error) {
    console.error("GET /api/dqa-runs/[id]/excel failed:", error);
    return NextResponse.json(
      { error: "Could not generate Excel parity workbook." },
      { status: 500 }
    );
  }
}
