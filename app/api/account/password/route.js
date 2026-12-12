import { NextResponse } from "next/server";
import { sql } from "../../../../lib/db";
import { parseJsonBody } from "../../../../lib/api-guards";
import {
  getCurrentUser,
  hashPassword,
  unauthorizedResponse,
  verifyPassword,
} from "../../../../lib/auth";

export const dynamic = "force-dynamic";

// Change your password. The current one is needed.
export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return unauthorizedResponse();

  const { body, errorResponse } = await parseJsonBody(request);
  if (errorResponse) return errorResponse;

  const current = String(body?.currentPassword || "");
  const next = String(body?.newPassword || "");
  if (next.length < 8) {
    return NextResponse.json(
      { error: "New password must be at least 8 characters long." },
      { status: 400 }
    );
  }

  try {
    const rows = await sql`
      SELECT password_hash FROM users WHERE id = ${user.id}::uuid LIMIT 1
    `;
    if (!(await verifyPassword(current, rows[0]?.password_hash))) {
      return NextResponse.json({ error: "Your current password is wrong." }, { status: 400 });
    }
    await sql`
      UPDATE users SET password_hash = ${await hashPassword(next)}
      WHERE id = ${user.id}::uuid
    `;
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("POST /api/account/password failed:", error);
    return NextResponse.json({ error: "Couldn't save. Please try again." }, { status: 500 });
  }
}
