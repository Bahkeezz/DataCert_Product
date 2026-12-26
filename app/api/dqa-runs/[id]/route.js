import { NextResponse } from "next/server";
import { sql } from "../../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../../lib/auth";
import { isValidUuid } from "../../../../lib/api-guards";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/dqa-runs/:id
 * Permanently deletes a closed DQA run that has no saved Finance approval record.
 */
export async function DELETE(_request, context) {
  try {
    const user = await getCurrentUser();
    if (!user) return unauthorizedResponse();

    const { id } = await context.params;
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: "Invalid check ID." }, { status: 400 });
    }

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
    if (!run.column_mapping?.is_closed) {
      return NextResponse.json(
        { error: "Close this dataset before deleting it permanently." },
        { status: 400 }
      );
    }

    try {
      const approvals = await sql`
        SELECT id FROM clearance_approvals WHERE run_id = ${id}::uuid LIMIT 1
      `;
      if (approvals.length > 0) {
        return NextResponse.json(
          {
            error:
              "Cannot delete a dataset with a saved Finance approval record. Reopen it if you need to review it.",
          },
          { status: 409 }
        );
      }
    } catch {
      /* clearance_approvals migration may not be present on older DBs */
    }

    await sql`
      DELETE FROM dqa_runs
      WHERE id = ${id}::uuid
        AND user_id = ${user.id}::uuid
    `;

    return NextResponse.json({
      ok: true,
      message: `"${run.project_name}" was permanently deleted.`,
    });
  } catch (error) {
    console.error("DELETE /api/dqa-runs/[id] failed:", error);
    return NextResponse.json(
      { error: "Could not delete that dataset. Try again." },
      { status: 500 }
    );
  }
}
