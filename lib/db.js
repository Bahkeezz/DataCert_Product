import http from "node:http";
import https from "node:https";
import { neon, neonConfig } from "@neondatabase/serverless";

if (typeof window !== "undefined") {
  throw new Error(
    "lib/db.js is server-only and must never be imported in browser code."
  );
}

/**
 * Forces HTTP/1.1 TLS via node:https instead of Node undici HTTP/2 so
 * Neon responses do not fail with UND_ERR_RES_CONTENT_LENGTH_MISMATCH (http2ErrorCode: 2).
 */
function neonHttp1Fetch(url, init = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const transport = parsed.protocol === "http:" ? http : https;
    const req = transport.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === "http:" ? 80 : 443),
        path: parsed.pathname + parsed.search,
        method: init.method || "POST",
        headers: init.headers || {},
        timeout: 15000,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const bodyBuffer = Buffer.concat(chunks);
          resolve(
            new Response(bodyBuffer, {
              status: res.statusCode || 500,
              statusText: res.statusMessage || "",
              headers: res.headers,
            })
          );
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("Neon HTTP/1.1 request timed out after 15s"));
    });
    req.on("error", reject);

    if (init.body) {
      req.write(init.body);
    }
    req.end();
  });
}

neonConfig.fetchFunction = neonHttp1Fetch;

let cachedUrl = null;
let cachedClient = null;

export function getDb() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error(
      "Missing DATABASE_URL environment variable. Set DATABASE_URL in .env or .env.local on the server (never use NEXT_PUBLIC_DATABASE_URL)."
    );
  }

  if (!cachedClient || cachedUrl !== databaseUrl) {
    cachedClient = neon(databaseUrl);
    cachedUrl = databaseUrl;
  }

  return cachedClient;
}

function isTransientNetworkError(error) {
  const msg = String(error?.message || "").toLowerCase();
  const code = String(error?.code || error?.cause?.code || "").toUpperCase();
  return (
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "ECONNREFUSED" ||
    code.startsWith("UND_ERR_") ||
    msg.includes("terminated") ||
    msg.includes("socket hang up") ||
    msg.includes("timed out") ||
    msg.includes("fetch failed")
  );
}

export async function sql(strings, ...values) {
  const client = getDb();
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await client(strings, ...values);
    } catch (error) {
      lastError = error;
      if (!isTransientNetworkError(error) || attempt === 3) {
        throw error;
      }
      await new Promise((r) => setTimeout(r, attempt * 250));
    }
  }
  throw lastError;
}
