import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { SignJWT } from "jose";
import { getCurrentUser } from "../../../../lib/auth";
import { zohoAuthorizeUrl, zohoConfig, zohoRedirectUri } from "../../../../lib/zoho-oauth";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "datacert_zoho_state";

function safeReturn(value) {
  const v = String(value || "");
  return v.startsWith("/") && !v.startsWith("//") ? v : "/check-data";
}

export async function GET(request) {
  const url = new URL(request.url);
  const back = safeReturn(url.searchParams.get("return"));
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (!zohoConfig()) {
    return NextResponse.redirect(new URL(`${back}${back.includes("?") ? "&" : "?"}zoho=not_set_up`, request.url));
  }

  const nonce = crypto.randomBytes(16).toString("hex");
  const state = await new SignJWT({ n: nonce, r: back })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.AUTH_SECRET));

  const res = NextResponse.redirect(zohoAuthorizeUrl({ state, redirectUri: zohoRedirectUri(request) }));
  res.cookies.set(STATE_COOKIE, nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/zoho",
    maxAge: 600,
  });
  return res;
}
