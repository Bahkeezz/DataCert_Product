import crypto from "node:crypto";
import { sql } from "./db";
import { LiveLinkError } from "./live-links";

/**
 * "Connect Zoho": people sign in to Zoho once; DataCert keeps an encrypted
 * refresh token per user and turns it into short-lived access tokens.
 *
 * Needs ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET (Zoho API Console, "Server-based
 * application", multi-DC switched on). ZOHO_REDIRECT_URI is optional.
 */

const SCOPES = ["ZohoSheet.dataAPI.READ", "AaaServer.profile.READ"];
const ACCOUNTS_HOST = /^https:\/\/accounts\.zoho\.(com|eu|in|com\.au|jp|ca|sa|com\.cn|uk)$/;

export function zohoConfig() {
  const clientId = String(process.env.ZOHO_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.ZOHO_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    clientSecret,
    accountsUrl: String(process.env.ZOHO_ACCOUNTS_URL || "https://accounts.zoho.com").replace(/\/+$/, ""),
  };
}

export function zohoRedirectUri(request) {
  const fixed = String(process.env.ZOHO_REDIRECT_URI || "").trim();
  if (fixed) return fixed;
  return `${new URL(request.url).origin}/api/zoho/callback`;
}

/** The Accounts server Zoho names in the callback, if it's a real Zoho one. */
export function safeAccountsServer(value, fallback) {
  const v = String(value || "").trim().replace(/\/+$/, "");
  return ACCOUNTS_HOST.test(v) ? v : fallback;
}

/** https://accounts.zoho.eu → https://sheet.zoho.eu */
export function sheetOriginFor(accountsServer) {
  const m = String(accountsServer || "").match(ACCOUNTS_HOST);
  return `https://sheet.zoho.${m ? m[1] : "com"}`;
}

/* ---------- encryption at rest ---------- */

function boxKey() {
  const base = String(process.env.TOKEN_ENCRYPTION_KEY || process.env.AUTH_SECRET || "");
  if (base.length < 16) throw new Error("Set TOKEN_ENCRYPTION_KEY or AUTH_SECRET to store Zoho connections.");
  return crypto.createHash("sha256").update(`datacert-zoho:${base}`).digest();
}

function seal(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", boxKey(), iv);
  const body = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString("base64")).join(".");
}

function open(sealed) {
  const [iv, tag, body] = String(sealed || "").split(".").map((p) => Buffer.from(p, "base64"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", boxKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

/* ---------- storage ---------- */

let tableReady = null;
function ensureTable() {
  if (!tableReady) {
    tableReady = sql`
      CREATE TABLE IF NOT EXISTS zoho_connections (
        user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        refresh_token_enc text NOT NULL,
        accounts_server text NOT NULL,
        email text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `.catch((err) => {
      tableReady = null;
      throw err;
    });
  }
  return tableReady;
}

export async function getZohoConnection(userId) {
  if (!userId) return null;
  await ensureTable();
  const rows = await sql`
    SELECT user_id, accounts_server, email, created_at, refresh_token_enc
    FROM zoho_connections WHERE user_id = ${userId}::uuid LIMIT 1
  `;
  return rows[0] || null;
}

async function saveZohoConnection(userId, { refreshToken, accountsServer, email }) {
  await ensureTable();
  const enc = seal(refreshToken);
  await sql`
    INSERT INTO zoho_connections (user_id, refresh_token_enc, accounts_server, email)
    VALUES (${userId}::uuid, ${enc}, ${accountsServer}, ${email || null})
    ON CONFLICT (user_id) DO UPDATE SET
      refresh_token_enc = EXCLUDED.refresh_token_enc,
      accounts_server = EXCLUDED.accounts_server,
      email = EXCLUDED.email,
      updated_at = now()
  `;
  accessCache.delete(userId);
}

export async function deleteZohoConnection(userId) {
  const conn = await getZohoConnection(userId);
  accessCache.delete(userId);
  if (!conn) return;
  try {
    const token = open(conn.refresh_token_enc);
    await fetch(`${conn.accounts_server}/oauth/v2/token/revoke?token=${encodeURIComponent(token)}`, {
      method: "POST",
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    // Removing it here matters more than telling Zoho
  }
  await sql`DELETE FROM zoho_connections WHERE user_id = ${userId}::uuid`;
}

/* ---------- OAuth ---------- */

export function zohoAuthorizeUrl({ state, redirectUri }) {
  const cfg = zohoConfig();
  const q = new URLSearchParams({
    scope: SCOPES.join(","),
    client_id: cfg.clientId,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    redirect_uri: redirectUri,
    state,
  });
  return `${cfg.accountsUrl}/oauth/v2/auth?${q}`;
}

/** Swap the one-time code for tokens and save the connection. */
export async function finishZohoConnect({ userId, code, accountsServer, redirectUri }) {
  const cfg = zohoConfig();
  const server = safeAccountsServer(accountsServer, cfg.accountsUrl);
  const res = await fetch(`${server}/oauth/v2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: redirectUri,
      code,
    }).toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error || !data.refresh_token) {
    throw new Error(`Zoho token exchange failed: ${data.error || res.status}`);
  }

  let email = null;
  try {
    const me = await fetch(`${server}/oauth/user/info`, {
      headers: { Authorization: `Zoho-oauthtoken ${data.access_token}` },
      signal: AbortSignal.timeout(10000),
    }).then((r) => r.json());
    email = me?.Email || me?.email || null;
  } catch {
    // The email is only a label
  }

  await saveZohoConnection(userId, { refreshToken: data.refresh_token, accountsServer: server, email });
  if (data.access_token) {
    accessCache.set(userId, {
      token: data.access_token,
      expires: Date.now() + (Number(data.expires_in) || 3600) * 1000 - 60000,
    });
  }
}

const accessCache = new Map();

/**
 * A fresh access token for this user, or null when they haven't connected Zoho.
 * Throws a LiveLinkError when the saved connection no longer works.
 */
export async function getZohoAccessToken(userId) {
  const cfg = zohoConfig();
  if (!cfg || !userId) return null;
  const cached = accessCache.get(userId);
  if (cached && cached.expires > Date.now()) return cached.token;

  const conn = await getZohoConnection(userId);
  if (!conn) return null;

  let refreshToken;
  try {
    refreshToken = open(conn.refresh_token_enc);
  } catch {
    throw new LiveLinkError("Your Zoho connection needs to be set up again. Click Connect Zoho.", 401);
  }

  let res;
  try {
    res = await fetch(`${conn.accounts_server}/oauth/v2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        refresh_token: refreshToken,
      }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new LiveLinkError("We couldn't reach Zoho. Check your internet connection and try again.", 502);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error || !data.access_token) {
    if (data.error === "invalid_code" || data.error === "invalid_client" || data.error === "invalid_grant") {
      await sql`DELETE FROM zoho_connections WHERE user_id = ${userId}::uuid`;
      throw new LiveLinkError("Your Zoho connection has stopped working. Click Connect Zoho to connect again.", 401);
    }
    throw new LiveLinkError("Zoho didn't respond as expected. Try again in a minute.", 502);
  }
  accessCache.set(userId, {
    token: data.access_token,
    expires: Date.now() + (Number(data.expires_in) || 3600) * 1000 - 60000,
  });
  return data.access_token;
}

/** The person's workbooks, newest first. */
export async function listZohoWorkbooks(userId) {
  const token = await getZohoAccessToken(userId);
  if (!token) return null;
  const conn = await getZohoConnection(userId);
  const origin = sheetOriginFor(conn?.accounts_server);
  const res = await fetch(`${origin}/api/v2/workbooks`, {
    method: "POST",
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ method: "workbook.list" }).toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.status === "failure") {
    throw new LiveLinkError(
      data?.error_message ? `Zoho said: ${data.error_message}` : "We couldn't list your Zoho sheets.",
      502
    );
  }
  const list = Array.isArray(data.workbooks) ? data.workbooks : Array.isArray(data.data) ? data.data : [];
  return list
    .map((w) => {
      const id = w.resource_id || w.workbook_id || w.id;
      if (!id) return null;
      return {
        id,
        name: w.workbook_name || w.name || id,
        url: w.workbook_url || `${origin}/sheet/open/${id}`,
        modified: w.last_modified_time || w.modified_time || null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => String(b.modified || "").localeCompare(String(a.modified || "")));
}
