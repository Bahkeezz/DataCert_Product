import { NextResponse } from "next/server";
import { sql } from "../../../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../../../lib/auth";
import { isValidUuid, parseJsonBody } from "../../../../../lib/api-guards";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/dqa-runs/:id/status
 * Marks a check as closed (moved out of Live datasets into Past Checks) or reopens it.
 */
export async function PATCH(request, context) {
  try {
    const user = await getCurrentUser();
    if (!user) return unauthorizedResponse();

    const { id } = await context.params;
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: "Invalid check ID." }, { status: 400 });
    }

    const { body, errorResponse } = await parseJsonBody(request);
    if (errorResponse) return errorResponse;

    const closed = Boolean(body?.closed);
    const rows = await sql`
      SELECT id, project_name, column_mapping
      FROM dqa_runs
      WHERE id = ${id}::uuid
        AND user_id = ${user.id}::uuid
      LIMIT 1
    `;
    if (rows.length === 0) {
      return NextResponse.json({ error: "Check not found." }, { status: 404 });
    }

    const run = rows[0];
    const nextClosedAt = closed ? new Date().toISOString() : null;
    const nextMapping = {
      ...(run.column_mapping || {}),
      is_closed: closed,
      closed_at: nextClosedAt,
    };

    await sql`
      UPDATE dqa_runs
      SET column_mapping = ${JSON.stringify(nextMapping)}::jsonb
      WHERE id = ${id}::uuid
        AND user_id = ${user.id}::uuid
    `;

    return NextResponse.json({
      ok: true,
      is_closed: closed,
      closed_at: nextClosedAt,
      message: closed
        ? `"${run.project_name}" closed and moved to Past Checks.`
        : `"${run.project_name}" reopened and restored to Live datasets.`,
    });
  } catch (error) {
    console.error("PATCH /api/dqa-runs/[id]/status failed:", error);
    return NextResponse.json(
      { error: "Could not update dataset status. Try again." },
      { status: 500 }
    );
  }
}
