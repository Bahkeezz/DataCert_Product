import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE_NAME = "datacert_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

function getSecretKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || String(secret).trim().length < 16) {
    throw new Error(
      "Missing or too-short AUTH_SECRET environment variable. Set AUTH_SECRET in .env.local (at least 16 characters)."
    );
  }
  return new TextEncoder().encode(secret);
}

export function buildCookieOptions(maxAge = SESSION_MAX_AGE) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
  };
}

export async function signSessionToken(user) {
  const key = getSecretKey();
  return new SignJWT({
    email: user.email,
    name: user.name,
    role: user.role || "me_officer",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(key);
}

export async function verifySessionToken(token) {
  if (!token) return null;
  try {
    const key = getSecretKey();
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
    });
    if (!payload?.sub) return null;
    return payload;
  } catch {
    return null;
  }
}
