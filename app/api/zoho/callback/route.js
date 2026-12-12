import { NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { getCurrentUser } from "../../../../lib/auth";
import { finishZohoConnect, zohoConfig, zohoRedirectUri } from "../../../../lib/zoho-oauth";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "datacert_zoho_state";

function backTo(request, path, result) {
  const res = NextResponse.redirect(new URL(`${path}${path.includes("?") ? "&" : "?"}zoho=${result}`, request.url));
  res.cookies.set(STATE_COOKIE, "", { path: "/api/zoho", maxAge: 0 });
  return res;
}

export async function GET(request) {
  const url = new URL(request.url);
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (!zohoConfig()) return backTo(request, "/check-data", "not_set_up");

  let state;
  try {
    const { payload } = await jwtVerify(
      String(url.searchParams.get("state") || ""),
      new TextEncoder().encode(process.env.AUTH_SECRET),
      { algorithms: ["HS256"] }
    );
    state = payload;
  } catch {
    return backTo(request, "/check-data", "failed");
  }
  const back = typeof state.r === "string" && state.r.startsWith("/") && !state.r.startsWith("//") ? state.r : "/check-data";
  const cookieNonce = request.cookies.get(STATE_COOKIE)?.value;
  if (state.sub !== String(user.id) || !cookieNonce || cookieNonce !== state.n) {
    return backTo(request, back, "failed");
  }

  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code) return backTo(request, back, "denied");

  try {
    await finishZohoConnect({
      userId: user.id,
      code,
      accountsServer: url.searchParams.get("accounts-server"),
      redirectUri: zohoRedirectUri(request),
    });
  } catch (err) {
    console.error("Zoho connect failed:", err?.message);
    return backTo(request, back, "failed");
  }
  return backTo(request, back, "connected");
}
