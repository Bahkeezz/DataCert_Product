import {
  inspectWorkbookBuffer,
  parseCsvText,
  parseDatasetBuffer,
  SpreadsheetParseError,
} from "./spreadsheet.js";

const MAX_LIVE_BYTES = 10 * 1024 * 1024;

export class LiveLinkError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "LiveLinkError";
    this.statusCode = statusCode;
  }
}

function isBlockedHostname(hostname) {
  const host = String(hostname || "").trim().toLowerCase();
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    host === "[::1]"
  ) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

export function normalizeLiveLinkUrl(rawUrl, platform = "google_sheets") {
  const cleaned = String(rawUrl || "").trim();
  if (!cleaned) {
    throw new LiveLinkError("Paste a valid live sheet or form link first.");
  }

  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new LiveLinkError("Enter a complete URL starting with https://.");
  }

  if (!["https:", "http:"].includes(parsed.protocol)) {
    throw new LiveLinkError("Live links must use https:// or http://.");
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new LiveLinkError(
      "Localhost and private network URLs are not allowed for live connections."
    );
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname || "";

  if (host === "docs.google.com" && pathname.includes("/forms/")) {
    throw new LiveLinkError(
      "Paste the linked Google Sheet response URL (docs.google.com/spreadsheets/d/...), not the public form responder link."
    );
  }

  if (host === "docs.google.com" && pathname.includes("/spreadsheets/d/")) {
    const match = pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (!match?.[1]) {
      throw new LiveLinkError(
        "Could not find the Google Spreadsheet ID in this URL."
      );
    }
    const exportUrl = `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=xlsx`;
    return {
      fetchUrl: exportUrl,
      sanitizedUrl: `https://docs.google.com/spreadsheets/d/${match[1]}`,
      isGoogleSheet: true,
      isZoho: false,
    };
  }

  const isZoho =
    host.includes("zoho.") ||
    platform === "zoho_forms" ||
    platform === "zoho_sheet";

  return {
    fetchUrl: parsed.toString(),
    sanitizedUrl: `${parsed.origin}${parsed.pathname}`,
    isGoogleSheet: false,
    isZoho,
  };
}

function flattenJsonRecords(records) {
  const headerSet = new Set();
  const normalized = records.map((rec) => {
    const flat = {};
    if (rec && typeof rec === "object" && !Array.isArray(rec)) {
      for (const [k, v] of Object.entries(rec)) {
        const cleanKey = String(k).trim();
        if (!cleanKey) continue;
        flat[cleanKey] =
          v !== null && v !== undefined && typeof v === "object"
            ? JSON.stringify(v)
            : String(v ?? "").trim();
        headerSet.add(cleanKey);
      }
    }
    return flat;
  });

  const rawHeaders = Array.from(headerSet);
  const dataRows = normalized.map((obj) =>
    rawHeaders.map((h) => String(obj[h] ?? "").trim())
  );

  if (rawHeaders.length === 0 || dataRows.length === 0) {
    throw new LiveLinkError(
      "The JSON endpoint returned zero tabular rows or columns."
    );
  }

  return { rawHeaders, dataRows };
}

/**
 * Zoho Sheet links people copy from the browser look like
 *   https://sheet.zoho.com/sheet/open/<id>  (editor)
 *   https://sheet.zohopublic.com/sheet/published/<id>  (published to anyone)
 * Return the ID, the region and both Zoho origins, or null.
 */
export function parseZohoSheetLink(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const m = host.match(/^sheet\.zoho(public)?\.(com|eu|in|com\.au|jp|ca|sa|com\.cn)$/);
  if (!m) return null;
  const id = parsed.pathname.match(
    /\/(?:sheet\/(?:open|published|publishedsheet|storage|view)|api\/v2|api\/(?:public|private)\/[a-z]+\/download)\/([A-Za-z0-9_-]{8,})/
  );
  if (!id) return null;
  return {
    id: id[1],
    published: Boolean(m[1]) || /\/sheet\/published/.test(parsed.pathname),
    origin: `https://sheet.zoho.${m[2]}`,
    publicOrigin: `https://sheet.zohopublic.${m[2]}`,
    link: parsed.toString(),
  };
}

const ZOHO_PRIVATE_MESSAGE =
  "This Zoho Sheet is private. In Zoho Sheet, click Share and set the link so anyone can view it, then try again. Or choose File → Download as → Excel and upload the file.";

function zohoCsvResult(text, sanitizedUrl) {
  try {
    const parsedCsv = parseCsvText(text);
    if (!parsedCsv.rawHeaders.filter(Boolean).length) return null;
    return {
      sheets: [],
      activeSheet: null,
      headers: parsedCsv.rawHeaders.filter(Boolean),
      rawHeaders: parsedCsv.rawHeaders,
      dataRows: parsedCsv.dataRows,
      rowCount: parsedCsv.dataRows.length,
      sanitizedUrl,
    };
  } catch {
    return null;
  }
}

async function getText(url) {
  try {
    const res = await fetch(url, { redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(20000) });
    const type = String(res.headers.get("content-type") || "").toLowerCase();
    const text = res.ok ? await res.text() : "";
    return { ok: res.ok, html: type.includes("text/html") || /^\s*<(!doctype|html)/i.test(text), text };
  } catch {
    return { ok: false, html: false, text: "", offline: true };
  }
}

/** Try Zoho's public download routes; return rows or null. */
async function fetchZohoPublic(link) {
  const { id, origin, publicOrigin } = link;
  const tries = [`${publicOrigin}/api/public/csv/download/${id}`, `${origin}/api/public/csv/download/${id}`];
  let offline = true;
  for (const u of tries) {
    const got = await getText(u);
    if (!got.offline) offline = false;
    if (got.ok && !got.html && got.text.trim()) {
      const result = zohoCsvResult(got.text, link.link);
      if (result) return result;
    }
  }
  if (offline) {
    throw new LiveLinkError("We couldn't reach Zoho. Check your internet connection and try again.", 502);
  }
  return null;
}

async function zohoApi(origin, id, token, params) {
  let res;
  try {
    res = await fetch(`${origin}/api/v2/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams(params).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new LiveLinkError("We couldn't reach Zoho. Check your internet connection and try again.", 502);
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 || data?.error_code === 2401) {
    throw new LiveLinkError(
      "Zoho didn't accept the access token. It may have expired (Zoho tokens last 1 hour). Create a new one and try again.",
      403
    );
  }
  if (!res.ok || !data || data.status === "failure") {
    throw new LiveLinkError(
      data?.error_message
        ? `Zoho said: ${data.error_message}`
        : `Zoho returned an error (${res.status}). Check the link and that the token can read this sheet.`,
      400
    );
  }
  return data;
}

async function fetchZohoSheet(link, token, sheetName, viaConnection = false) {
  const sanitizedUrl = link.link;

  // Zoho's published pages don't offer the data to other apps (checked Dec 2026),
  // and their IDs aren't the sheet's own ID, so the API can't read them either
  if (link.published) {
    throw new LiveLinkError(
      viaConnection
        ? "This is a published link. Pick the sheet from the list instead."
        : "This is a published Zoho link, which other apps can't read. Open the sheet, click Share, copy the sheet's own link and paste it here. Or choose File → Download as → Excel and upload the file.",
      400
    );
  }

  if (token) {
    let list;
    try {
      list = await zohoApi(link.origin, link.id, token, { method: "worksheet.list" });
    } catch (err) {
      if (viaConnection && err instanceof LiveLinkError && err.statusCode !== 502) {
        throw new LiveLinkError(
          "Your Zoho account can't open this sheet. Check it opens for you in Zoho, or pick it from the list.",
          403
        );
      }
      throw err;
    }
    const sheets = (Array.isArray(list.worksheet_names) ? list.worksheet_names : [])
      .map((w) => (typeof w === "string" ? w : w?.worksheet_name))
      .filter(Boolean);
    const active = sheetName && sheets.includes(sheetName) ? sheetName : sheets[0];
    if (!active) throw new LiveLinkError("This Zoho Sheet has no worksheets.");
    const data = await zohoApi(link.origin, link.id, token, {
      method: "worksheet.records.fetch",
      worksheet_name: active,
    });
    const records = (Array.isArray(data.records) ? data.records : Array.isArray(data.data) ? data.data : []).map(
      (rec) => {
        const { row_index, ...rest } = rec || {};
        return rest;
      }
    );
    const { rawHeaders, dataRows } = flattenJsonRecords(records);
    return {
      sheets,
      activeSheet: active,
      headers: rawHeaders.filter(Boolean),
      rawHeaders,
      dataRows,
      rowCount: dataRows.length,
      sanitizedUrl,
    };
  }

  // No token: works only when the sheet is published for anyone
  const open = await fetchZohoPublic(link);
  if (open) return open;
  throw new LiveLinkError(ZOHO_PRIVATE_MESSAGE, 403);
}

export async function fetchLiveLinkDataset({
  platform = "google_sheets",
  url,
  apiToken = "",
  sheetName = "",
  getZohoToken = null,
}) {
  const zohoSheet = parseZohoSheetLink(url);
  if (zohoSheet) {
    const pasted = String(apiToken || "").trim().replace(/^(zoho-oauthtoken|bearer)\s+/i, "");
    if (pasted) return fetchZohoSheet(zohoSheet, pasted, sheetName);
    const saved = typeof getZohoToken === "function" ? await getZohoToken() : null;
    return fetchZohoSheet(zohoSheet, saved || "", sheetName, Boolean(saved));
  }

  const { fetchUrl, sanitizedUrl, isGoogleSheet, isZoho } =
    normalizeLiveLinkUrl(url, platform);
  const cleanToken = String(apiToken || "").trim();

  const headers = {
    Accept:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv, application/json, */*",
  };

  if (cleanToken) {
    if (cleanToken.includes(" ")) {
      headers.Authorization = cleanToken;
    } else if (isZoho) {
      headers.Authorization = `Zoho-oauthtoken ${cleanToken}`;
    } else {
      headers.Authorization = `Bearer ${cleanToken}`;
    }
  }

  let response;
  try {
    response = await fetch(fetchUrl, {
      headers,
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new LiveLinkError(
      `Could not reach ${sanitizedUrl}. Verify the link and internet connection.`,
      502
    );
  }

  const finalUrl = String(response.url || "").toLowerCase();
  const contentType = String(
    response.headers.get("content-type") || ""
  ).toLowerCase();

  if (
    response.status === 401 ||
    response.status === 403 ||
    finalUrl.includes("accounts.google.com") ||
    finalUrl.includes("accounts.zoho.")
  ) {
    throw new LiveLinkError(
      isGoogleSheet
        ? "This Google Sheet is private. Click Share and set it to 'Anyone with the link can view', then try again."
        : "This link is private. Share it so anyone with the link can view it, then try again.",
      403
    );
  }

  if (!response.ok) {
    throw new LiveLinkError(
      `Remote link returned HTTP ${response.status}. Verify the URL and sharing permissions.`,
      400
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength === 0) {
    throw new LiveLinkError("The live link returned an empty response (0 bytes).");
  }
  if (arrayBuffer.byteLength > MAX_LIVE_BYTES) {
    throw new LiveLinkError(
      "The remote file exceeds the 10 MB size limit for live sync.",
      413
    );
  }

  const bytes = new Uint8Array(arrayBuffer);
  const looksLikeZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;

  if (looksLikeZip || contentType.includes("spreadsheetml")) {
    try {
      const inspected = await inspectWorkbookBuffer(
        arrayBuffer,
        "live-workbook.xlsx",
        sheetName
      );
      const parsed = await parseDatasetBuffer(
        arrayBuffer,
        "live-workbook.xlsx",
        inspected.selectedSheet || sheetName
      );
      return {
        sheets: inspected.worksheetNames || [],
        activeSheet: parsed.sheetName || inspected.selectedSheet || null,
        headers: inspected.headers,
        rawHeaders: parsed.rawHeaders,
        dataRows: parsed.dataRows,
        rowCount: parsed.dataRows.length,
        sanitizedUrl,
      };
    } catch (err) {
      if (err instanceof SpreadsheetParseError) {
        throw new LiveLinkError(err.message, 400);
      }
      throw err;
    }
  }

  const text = new TextDecoder("utf-8").decode(arrayBuffer);
  const trimmed = text.trim();

  if (
    contentType.includes("text/html") ||
    trimmed.toLowerCase().startsWith("<!doctype html") ||
    trimmed.toLowerCase().startsWith("<html")
  ) {
    throw new LiveLinkError(
      isGoogleSheet
        ? "Google returned a login/HTML page instead of spreadsheet data. Make sure the Google Sheet is shared as 'Anyone with the link can view'."
        : "This URL returned an HTML page instead of CSV, Excel, or JSON data. Paste a direct export or API URL."
    );
  }

  if (
    contentType.includes("application/json") ||
    trimmed.startsWith("{") ||
    trimmed.startsWith("[")
  ) {
    let parsedJson;
    try {
      parsedJson = JSON.parse(trimmed);
    } catch {
      throw new LiveLinkError("Remote endpoint returned invalid JSON.");
    }
    const records = Array.isArray(parsedJson)
      ? parsedJson
      : Array.isArray(parsedJson?.results)
        ? parsedJson.results
        : Array.isArray(parsedJson?.data)
          ? parsedJson.data
          : Array.isArray(parsedJson?.records)
            ? parsedJson.records
            : Array.isArray(parsedJson?.rows)
              ? parsedJson.rows
              : [];
    const { rawHeaders, dataRows } = flattenJsonRecords(records);
    return {
      sheets: [],
      activeSheet: null,
      headers: rawHeaders.filter(Boolean),
      rawHeaders,
      dataRows,
      rowCount: dataRows.length,
      sanitizedUrl,
    };
  }

  // Fallback: treat as CSV text
  try {
    const parsedCsv = parseCsvText(text);
    return {
      sheets: [],
      activeSheet: null,
      headers: parsedCsv.rawHeaders.filter(Boolean),
      rawHeaders: parsedCsv.rawHeaders,
      dataRows: parsedCsv.dataRows,
      rowCount: parsedCsv.dataRows.length,
      sanitizedUrl,
    };
  } catch (err) {
    if (err instanceof SpreadsheetParseError) {
      throw new LiveLinkError(err.message, 400);
    }
    throw err;
  }
}
