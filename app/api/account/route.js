import { NextResponse } from "next/server";
import { sql } from "../../../lib/db";
import { parseJsonBody } from "../../../lib/api-guards";
import {
  getCurrentUser,
  sessionIsRemembered,
  setSessionCookie,
  unauthorizedResponse,
} from "../../../lib/auth";

export const dynamic = "force-dynamic";

// Change your name.
export async function PATCH(request) {
  const user = await getCurrentUser();
  if (!user) return unauthorizedResponse();

  const { body, errorResponse } = await parseJsonBody(request);
  if (errorResponse) return errorResponse;

  const name = String(body?.name || "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 120) {
    return NextResponse.json({ error: "Enter your full name." }, { status: 400 });
  }

  try {
    const rows = await sql`
      UPDATE users SET name = ${name}
      WHERE id = ${user.id}::uuid
      RETURNING id, name, email, role, created_at
    `;
    const response = NextResponse.json({ user: rows[0] });
    await setSessionCookie(response, rows[0], { remember: await sessionIsRemembered() });
    return response;
  } catch (error) {
    console.error("PATCH /api/account failed:", error);
    return NextResponse.json({ error: "Couldn't save. Please try again." }, { status: 500 });
  }
}
