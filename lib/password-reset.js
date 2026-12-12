import crypto from "node:crypto";
import { sql } from "./db";

const RESET_TTL_MINUTES = 60;
let tableReady = null;

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

async function ensureTable() {
  if (!tableReady) {
    tableReady = sql`
      CREATE TABLE IF NOT EXISTS password_resets (
        token_hash TEXT PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `.catch((err) => {
      tableReady = null;
      throw err;
    });
  }
  return tableReady;
}

/**
 * Make a one-time reset token for this email. Returns null when there is no
 * such account, or when a link was sent in the last 2 minutes.
 * Only the token's hash is stored.
 */
export async function createPasswordReset(email) {
  await ensureTable();
  const users = await sql`
    SELECT id, name, email FROM users WHERE email = ${email} LIMIT 1
  `;
  const user = users[0];
  if (!user) return null;

  const recent = await sql`
    SELECT 1 FROM password_resets
    WHERE user_id = ${user.id}::uuid AND created_at > NOW() - INTERVAL '2 minutes'
    LIMIT 1
  `;
  if (recent.length) return null;

  const token = crypto.randomBytes(32).toString("base64url");
  await sql`
    INSERT INTO password_resets (token_hash, user_id, expires_at)
    VALUES (
      ${hashToken(token)},
      ${user.id}::uuid,
      NOW() + make_interval(mins => ${RESET_TTL_MINUTES})
    )
  `;
  return { user, token };
}

/** Is this token still usable? */
export async function checkPasswordReset(token) {
  if (!token) return false;
  await ensureTable();
  const rows = await sql`
    SELECT 1 FROM password_resets
    WHERE token_hash = ${hashToken(token)} AND used_at IS NULL AND expires_at > NOW()
    LIMIT 1
  `;
  return rows.length > 0;
}

/**
 * Use the token: set the new password hash and close every open link for
 * this account. Returns the user, or null when the token is not usable.
 */
export async function usePasswordReset(token, passwordHash) {
  if (!token) return null;
  await ensureTable();
  const claimed = await sql`
    UPDATE password_resets
    SET used_at = NOW()
    WHERE token_hash = ${hashToken(token)} AND used_at IS NULL AND expires_at > NOW()
    RETURNING user_id
  `;
  const userId = claimed[0]?.user_id;
  if (!userId) return null;

  const users = await sql`
    UPDATE users SET password_hash = ${passwordHash}
    WHERE id = ${userId}::uuid
    RETURNING id, name, email, role, created_at
  `;
  await sql`
    UPDATE password_resets SET used_at = NOW()
    WHERE user_id = ${userId}::uuid AND used_at IS NULL
  `;
  return users[0] || null;
}
