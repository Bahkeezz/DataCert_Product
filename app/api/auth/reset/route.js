import { NextResponse } from "next/server";
import { parseJsonBody } from "../../../../lib/api-guards";
import { hashPassword, setSessionCookie } from "../../../../lib/auth";
import { checkPasswordReset, usePasswordReset } from "../../../../lib/password-reset";

export const dynamic = "force-dynamic";

const EXPIRED = "This link has expired or was already used. Ask for a new one.";

// Lets the page say early that a link is no longer valid.
export async function GET(request) {
  const token = new URL(request.url).searchParams.get("token") || "";
  try {
    return NextResponse.json({ valid: await checkPasswordReset(token) });
  } catch {
    return NextResponse.json({ valid: false });
  }
}

export async function POST(request) {
  const { body, errorResponse } = await parseJsonBody(request);
  if (errorResponse) return errorResponse;

  const token = String(body?.token || "");
  const password = String(body?.password || "");
  if (password.length < 8) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters long." },
      { status: 400 }
    );
  }

  try {
    const user = await usePasswordReset(token, await hashPassword(password));
    if (!user) return NextResponse.json({ error: EXPIRED }, { status: 400 });

    const response = NextResponse.json({ ok: true });
    await setSessionCookie(response, user);
    return response;
  } catch (error) {
    console.error("POST /api/auth/reset failed:", error);
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
