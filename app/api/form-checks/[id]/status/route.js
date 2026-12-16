import { NextResponse } from "next/server";
import { sql } from "../../../../../lib/db";
import { getCurrentUser, unauthorizedResponse } from "../../../../../lib/auth";
import { isValidUuid, parseJsonBody } from "../../../../../lib/api-guards";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/form-checks/:id/status
 * Marks a checked form as closed (removed from pending count) or reopens it.
 */
export async function PATCH(request, context) {
  try {
    const user = await getCurrentUser();
    if (!user) return unauthorizedResponse();

    const { id } = await context.params;
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: "Invalid form check ID." }, { status: 400 });
    }

    const { body, errorResponse } = await parseJsonBody(request);
    if (errorResponse) return errorResponse;

    const closed = Boolean(body?.closed);
    const rows = await sql`
      SELECT id, form_name, checks_detail
      FROM form_checks
      WHERE id = ${id}::uuid
        AND user_id = ${user.id}::uuid
      LIMIT 1
    `;
    if (rows.length === 0) {
      return NextResponse.json({ error: "Form check not found." }, { status: 404 });
    }

    const fc = rows[0];
    const nextClosedAt = closed ? new Date().toISOString() : null;
    const nextDetail = {
      ...(fc.checks_detail || {}),
      is_closed: closed,
      closed_at: nextClosedAt,
    };

    await sql`
      UPDATE form_checks
      SET checks_detail = ${JSON.stringify(nextDetail)}::jsonb
      WHERE id = ${id}::uuid
        AND user_id = ${user.id}::uuid
    `;

    return NextResponse.json({
      ok: true,
      is_closed: closed,
      closed_at: nextClosedAt,
      message: closed
        ? `"${fc.form_name}" closed.`
        : `"${fc.form_name}" reopened.`,
    });
  } catch (error) {
    console.error("PATCH /api/form-checks/[id]/status failed:", error);
    return NextResponse.json(
      { error: "Could not update form check status. Try again." },
      { status: 500 }
    );
  }
}
