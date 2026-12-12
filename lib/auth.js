import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { sql } from "./db";
import {
  buildCookieOptions,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE,
  signSessionToken,
  verifySessionToken,
} from "./session-token";

export async function hashPassword(plainPassword) {
  return bcrypt.hash(String(plainPassword), 10);
}

export async function verifyPassword(plainPassword, passwordHash) {
  if (!passwordHash) return false;
  return bcrypt.compare(String(plainPassword), String(passwordHash));
}

export async function setSessionCookie(response, user, { remember = false } = {}) {
  const token = await signSessionToken(user, { remember });
  response.cookies.set(
    SESSION_COOKIE_NAME,
    token,
    buildCookieOptions(remember ? SESSION_MAX_AGE : null)
  );
  return response;
}

// Was this session started with "Keep me signed in"?
export async function sessionIsRemembered() {
  try {
    const cookieStore = await cookies();
    const payload = await verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
    return payload?.rem === 1;
  } catch {
    return false;
  }
}

export function clearSessionCookie(response) {
  response.cookies.set(SESSION_COOKIE_NAME, "", buildCookieOptions(0));
  return response;
}

export function unauthorizedResponse(
  message = "Unauthorized. Sign in to access this resource."
) {
  return NextResponse.json({ error: message }, { status: 401 });
}

export async function getCurrentUser() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;

    const payload = await verifySessionToken(token);
    if (!payload?.sub) return null;

    const rows = await sql`
      SELECT id, name, email, role, created_at
      FROM users
      WHERE id = ${payload.sub}::uuid
      LIMIT 1
    `;
    return rows[0] || null;
  } catch (error) {
    const msg = String(error?.message || "").toLowerCase();
    if (error?.code === "42P01" || msg.includes("users")) {
      return null;
    }
    return null;
  }
}
