import { NextResponse } from "next/server";
import { sql } from "../../../../lib/db";
import { hashPassword, setSessionCookie } from "../../../../lib/auth";
import { parseJsonBody } from "../../../../lib/api-guards";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const { body, errorResponse } = await parseJsonBody(request);
    if (errorResponse) {
      return errorResponse;
    }
    const name = String(body?.name || "").trim();
    const email = String(body?.email || "").trim().toLowerCase();
    const password = String(body?.password || "");

    if (name.length < 2) {
      return NextResponse.json(
        { error: "Enter your full name (at least 2 characters)." },
        { status: 400 }
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: "Enter a valid work email address." },
        { status: 400 }
      );
    }
    if (password.length < 8) {
      return NextResponse.json(
        { error: "Password must be at least 8 characters long." },
        { status: 400 }
      );
    }

    const existing = await sql`
      SELECT id
      FROM users
      WHERE email = ${email}
      LIMIT 1
    `;
    if (existing.length > 0) {
      return NextResponse.json(
        { error: "An account with this email already exists. Sign in instead." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);
    const inserted = await sql`
      INSERT INTO users (name, email, password_hash, role)
      VALUES (${name}, ${email}, ${passwordHash}, 'me_officer')
      RETURNING id, name, email, role, created_at
    `;

    const user = inserted[0];
    const response = NextResponse.json({ user }, { status: 201 });
    await setSessionCookie(response, user);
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
    console.error("POST /api/auth/register failed:", error);
    return NextResponse.json(
      { error: "Could not create account. Please try again." },
      { status: 500 }
    );
  }
}
