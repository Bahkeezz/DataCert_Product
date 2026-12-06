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

export async function fetchLiveLinkDataset({
  platform = "google_sheets",
  url,
  apiToken = "",
  sheetName = "",
}) {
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
        ? "This Google Sheet is private. Set sharing to 'Anyone with the link can view' or provide a valid OAuth Access Token."
        : "Access denied by the remote sheet/form link. Make the export public or provide a valid API token.",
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
        ? "Google returned a login/HTML page instead of spreadsheet data. Make sure the Google Sheet is shared as 'Anyone with the link can view' or provide a Bearer token."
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
