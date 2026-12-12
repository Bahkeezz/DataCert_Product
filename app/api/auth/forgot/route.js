import { NextResponse } from "next/server";
import { parseJsonBody } from "../../../../lib/api-guards";
import { createPasswordReset } from "../../../../lib/password-reset";
import { sendPasswordResetEmail } from "../../../../lib/email";

export const dynamic = "force-dynamic";

// Same answer whether or not the account exists, so the page can't be used
// to find out who has an account.
const DONE = { ok: true };

function baseUrl(request) {
  const fromEnv = String(process.env.APP_URL || "").trim().replace(/\/+$/, "");
  return fromEnv || new URL(request.url).origin;
}

export async function POST(request) {
  const { body, errorResponse } = await parseJsonBody(request);
  if (errorResponse) return errorResponse;

  const email = String(body?.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }

  try {
    const reset = await createPasswordReset(email);
    if (!reset) return NextResponse.json(DONE);

    const resetUrl = `${baseUrl(request)}/reset-password?token=${encodeURIComponent(reset.token)}`;
    const result = await sendPasswordResetEmail({
      to: reset.user.email,
      name: reset.user.name,
      resetUrl,
    });
    if (!result.sent) {
      if (process.env.NODE_ENV !== "production") {
        console.log(`[dev] Password reset link (email not sent: ${result.reason}): ${resetUrl}`);
      } else {
        console.error("Password reset email not sent:", result.reason);
      }
    }
    return NextResponse.json(DONE);
  } catch (error) {
    console.error("POST /api/auth/forgot failed:", error);
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
