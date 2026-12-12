import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE_NAME = "datacert_session";
// "Keep me signed in" keeps the cookie for 30 days. Otherwise it is a browser
// session cookie, gone when the browser closes, and the token itself ends
// after 12 hours as a backstop.
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;
const SHORT_SESSION = "12h";
const LONG_SESSION = "30d";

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
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  };
  if (maxAge !== null) options.maxAge = maxAge;
  return options;
}

export async function signSessionToken(user, { remember = false } = {}) {
  const key = getSecretKey();
  return new SignJWT({
    email: user.email,
    name: user.name,
    role: user.role || "me_officer",
    rem: remember ? 1 : 0,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime(remember ? LONG_SESSION : SHORT_SESSION)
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
