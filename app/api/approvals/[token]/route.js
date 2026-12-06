import { NextResponse } from "next/server";
import { sql } from "../../../../lib/db";
import { parseJsonBody } from "../../../../lib/api-guards";

export const dynamic = "force-dynamic";

async function loadApprovalByToken(token) {
  const cleanToken = String(token || "").trim();
  if (!/^[a-f0-9]{16,128}$/i.test(cleanToken)) return null;

  const rows = await sql`
    SELECT
      ca.*,
      dr.project_name,
      dr.source_platform,
      dr.check_purpose,
      dr.scoring_mode,
      dr.total_rows,
      dr.clean_rows,
      dr.flagged_rows_count,
      dr.readiness_score,
      dr.gate_status,
      dr.created_at AS run_created_at
    FROM clearance_approvals ca
    JOIN dqa_runs dr ON dr.id = ca.run_id
    WHERE ca.share_token = ${cleanToken}
    LIMIT 1
  `;

  return rows[0] || null;
}

export async function GET(_request, context) {
  try {
    const { token } = await context.params;
    const record = await loadApprovalByToken(token);
    if (!record) {
      return NextResponse.json(
        { error: "Approval link not found or expired." },
        { status: 404 }
      );
    }

    return NextResponse.json({ approval: record });
  } catch (error) {
    const msg = String(error?.message || "").toLowerCase();
    if (error?.code === "42P01" || msg.includes("clearance_approvals")) {
      return NextResponse.json(
        {
          error:
            "Payment approvals aren't set up for this workspace yet. Ask your administrator to finish setup.",
        },
        { status: 400 }
      );
    }
    console.error("GET /api/approvals/[token] failed:", error);
    return NextResponse.json(
      { error: "We couldn't load this approval. Try again in a moment." },
      { status: 500 }
    );
  }
}

export async function POST(request, context) {
  try {
    const { token } = await context.params;
    const { body, errorResponse } = await parseJsonBody(request);
    if (errorResponse) {
      return errorResponse;
    }
    const approverName = String(body?.approverName || "").trim();

    if (approverName.length < 2 || approverName.length > 120) {
      return NextResponse.json(
        {
          error:
            "Enter the Operations Lead's full name (2 to 120 characters) before approving.",
        },
        { status: 400 }
      );
    }

    const existing = await loadApprovalByToken(token);
    if (!existing) {
      return NextResponse.json(
        { error: "Approval link not found." },
        { status: 404 }
      );
    }

    if (existing.me_status !== "approved") {
      return NextResponse.json(
        { error: "M&E Officer must approve before Operations can sign off." },
        { status: 400 }
      );
    }

    if (existing.ops_status !== "approved") {
      await sql`
        UPDATE clearance_approvals
        SET
          ops_status = 'approved',
          ops_approved_by = ${approverName},
          ops_approved_at = now()
        WHERE id = ${existing.id}::uuid
      `;
    }

    const updated = await loadApprovalByToken(token);
    return NextResponse.json({
      message: `Operations approval recorded for ${approverName}. Finance view is now unlocked.`,
      approval: updated,
    });
  } catch (error) {
    console.error("POST /api/approvals/[token] failed:", error);
    return NextResponse.json(
      { error: "We couldn't save your approval. Try again in a moment." },
      { status: 500 }
    );
  }
}
