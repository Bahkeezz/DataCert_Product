import { NextResponse } from "next/server";
import { sql } from "../../../../lib/db";
import { setSessionCookie, verifyPassword } from "../../../../lib/auth";
import { parseJsonBody } from "../../../../lib/api-guards";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const { body, errorResponse } = await parseJsonBody(request);
    if (errorResponse) {
      return errorResponse;
    }
    const email = String(body?.email || "").trim().toLowerCase();
    const password = String(body?.password || "");
    const remember = body?.remember === true;

    if (!email || !password) {
      return NextResponse.json(
        { error: "Enter both email and password." },
        { status: 400 }
      );
    }

    const rows = await sql`
      SELECT id, name, email, password_hash, role, created_at
      FROM users
      WHERE email = ${email}
      LIMIT 1
    `;
    const record = rows[0];

    if (!record || !(await verifyPassword(password, record.password_hash))) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const user = {
      id: record.id,
      name: record.name,
      email: record.email,
      role: record.role,
      created_at: record.created_at,
    };

    const response = NextResponse.json({ user }, { status: 200 });
    await setSessionCookie(response, user, { remember });
    return response;
  } catch (error) {
    const msg = String(error?.message || "").toLowerCase();
    if (error?.code === "42P01" || msg.includes("users")) {
      return NextResponse.json(
        {
          error:
            "Sign-in isn't available yet because setup isn't finished. Contact your administrator.",
        },
        { status: 400 }
      );
    }
    if (msg.includes("auth_secret")) {
      return NextResponse.json(
        {
          error:
            "Server AUTH_SECRET is missing. Add AUTH_SECRET to .env.local and restart the server.",
        },
        { status: 500 }
      );
    }
    console.error("POST /api/auth/login failed:", error);
    return NextResponse.json(
      { error: "Could not sign in. Please try again." },
      { status: 500 }
    );
  }
}
