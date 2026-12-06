import ExcelJS from "exceljs";

export class SpreadsheetParseError extends Error {
  constructor(message) {
    super(message);
    this.name = "SpreadsheetParseError";
  }
}

function cellValueToString(val) {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) {
    const iso = val.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
  }
  if (typeof val === "object") {
    if ("result" in val) {
      return cellValueToString(val.result);
    }
    if (Array.isArray(val.richText)) {
      return val.richText.map((part) => String(part.text || "")).join("").trim();
    }
    if ("text" in val) {
      return String(val.text || "").trim();
    }
    if ("hyperlink" in val) {
      return String(val.text || val.hyperlink || "").trim();
    }
  }
  return String(val).trim();
}

function worksheetToMatrix(worksheet) {
  const rows = [];
  let maxCols = 0;

  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
    const mapped = vals.map(cellValueToString);
    if (mapped.some((v) => v !== "")) {
      maxCols = Math.max(maxCols, mapped.length);
      rows.push({ rowNumber: row.number, cells: mapped });
    }
  });

  if (rows.length === 0) return { rawHeaders: [], dataRows: [] };

  const headerRow = rows[0].cells;
  const colCount = Math.max(maxCols, headerRow.length);
  const rawHeaders = Array.from({ length: colCount }, (_, i) =>
    String(headerRow[i] || "").trim()
  );

  // Trim trailing empty header columns when no data sits beneath them
  while (
    rawHeaders.length > 0 &&
    rawHeaders[rawHeaders.length - 1] === "" &&
    rows.slice(1).every((r) => !r.cells[rawHeaders.length - 1])
  ) {
    rawHeaders.pop();
  }

  const dataRows = rows
    .slice(1)
    .map((r) => rawHeaders.map((_, idx) => String(r.cells[idx] ?? "").trim()));

  return { rawHeaders, dataRows };
}

function matrixToObjects(rawHeaders, dataRows) {
  return dataRows.map((row) => {
    const obj = {};
    rawHeaders.forEach((h, i) => {
      if (h) obj[h] = String(row[i] ?? "").trim();
    });
    return obj;
  });
}

export function parseCsvText(rawText) {
  if (typeof rawText !== "string") {
    throw new SpreadsheetParseError("Uploaded file could not be read as CSV text.");
  }

  if (rawText.startsWith("PK\u0003\u0004") || rawText.includes("\u0000")) {
    throw new SpreadsheetParseError(
      "This file is a binary Excel workbook, not plain CSV. Upload it with an .xlsx extension."
    );
  }

  const text = rawText.replace(/^\uFEFF/, "");
  if (!text.trim()) {
    throw new SpreadsheetParseError(
      "The uploaded CSV file is empty. Upload a file with a header row and at least one data row."
    );
  }

  const records = [];
  let currentRow = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i += 1;
      }
      currentRow.push(currentField);
      records.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new SpreadsheetParseError(
      "The uploaded file is not a valid CSV (unclosed quotation mark detected)."
    );
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    records.push(currentRow);
  }

  const nonEmptyRecords = records.filter((row) =>
    row.some((cell) => String(cell).trim() !== "")
  );

  if (nonEmptyRecords.length === 0) {
    throw new SpreadsheetParseError(
      "The uploaded file is empty. Add column headers and survey rows before running DQA."
    );
  }

  const rawHeaders = nonEmptyRecords[0].map((h) => String(h).trim());
  if (rawHeaders.every((h) => h === "")) {
    throw new SpreadsheetParseError(
      "The header row is blank. Make sure row 1 contains column names."
    );
  }

  const dataRows = nonEmptyRecords.slice(1);
  if (dataRows.length === 0) {
    throw new SpreadsheetParseError(
      "The file has column headers but zero data rows. Add at least one survey row."
    );
  }

  return { rawHeaders, dataRows };
}

async function loadExcelWorkbook(arrayBuffer, fileName) {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Buffer.from(arrayBuffer));
  } catch {
    throw new SpreadsheetParseError(
      `Could not read Excel workbook "${fileName}". Make sure it is a valid .xlsx file.`
    );
  }
  if (!workbook.worksheets || workbook.worksheets.length === 0) {
    throw new SpreadsheetParseError(
      `Excel workbook "${fileName}" contains no worksheets.`
    );
  }
  return workbook;
}

export async function inspectWorkbookBuffer(
  arrayBuffer,
  fileName,
  requestedSheetName = ""
) {
  const lower = String(fileName || "").toLowerCase();

  if (lower.endsWith(".csv")) {
    const text = new TextDecoder("utf-8").decode(arrayBuffer);
    const { rawHeaders, dataRows } = parseCsvText(text);
    return {
      fileKind: "csv",
      worksheetNames: [],
      selectedSheet: null,
      headers: rawHeaders.filter(Boolean),
      rowCount: dataRows.length,
    };
  }

  if (lower.endsWith(".xlsx")) {
    const workbook = await loadExcelWorkbook(arrayBuffer, fileName);
    const worksheetNames = workbook.worksheets.map((ws) => ws.name);
    const targetName =
      requestedSheetName && worksheetNames.includes(requestedSheetName)
        ? requestedSheetName
        : worksheetNames[0];
    const sheet = workbook.getWorksheet(targetName);
    const { rawHeaders, dataRows } = sheet
      ? worksheetToMatrix(sheet)
      : { rawHeaders: [], dataRows: [] };

    const cleanHeaders = rawHeaders.filter(Boolean);
    if (cleanHeaders.length === 0) {
      throw new SpreadsheetParseError(
        `Worksheet "${targetName}" in "${fileName}" has no column headers in row 1.`
      );
    }

    return {
      fileKind: "xlsx",
      worksheetNames,
      selectedSheet: targetName,
      headers: cleanHeaders,
      rowCount: dataRows.length,
    };
  }

  throw new SpreadsheetParseError(
    `Unsupported file type for "${fileName}". Upload a .csv or .xlsx file.`
  );
}

export async function parseDatasetBuffer(
  arrayBuffer,
  fileName,
  requestedSheetName = ""
) {
  const lower = String(fileName || "").toLowerCase();

  if (lower.endsWith(".csv")) {
    const text = new TextDecoder("utf-8").decode(arrayBuffer);
    const parsed = parseCsvText(text);
    return { ...parsed, sheetName: null };
  }

  if (lower.endsWith(".xlsx")) {
    const workbook = await loadExcelWorkbook(arrayBuffer, fileName);
    const worksheetNames = workbook.worksheets.map((ws) => ws.name);
    const targetName =
      requestedSheetName && worksheetNames.includes(requestedSheetName)
        ? requestedSheetName
        : worksheetNames[0];
    const worksheet = workbook.getWorksheet(targetName);

    if (!worksheet) {
      throw new SpreadsheetParseError(
        `Worksheet "${targetName}" was not found in "${fileName}".`
      );
    }

    const { rawHeaders, dataRows } = worksheetToMatrix(worksheet);
    if (rawHeaders.length === 0 || rawHeaders.every((h) => h === "")) {
      throw new SpreadsheetParseError(
        `Worksheet "${targetName}" in "${fileName}" has no column headers in row 1.`
      );
    }

    if (dataRows.length === 0) {
      throw new SpreadsheetParseError(
        `Worksheet "${targetName}" in "${fileName}" has headers but zero data rows.`
      );
    }

    return { rawHeaders, dataRows, sheetName: targetName };
  }

  throw new SpreadsheetParseError(
    `Unsupported file type for "${fileName}". Upload a .csv or .xlsx file.`
  );
}

export async function parseWorkbookNamedSheets(arrayBuffer, fileName) {
  const lower = String(fileName || "").toLowerCase();

  if (lower.endsWith(".json")) {
    const text = new TextDecoder("utf-8").decode(arrayBuffer);
    try {
      return { kind: "json", data: JSON.parse(text) };
    } catch {
      throw new SpreadsheetParseError(
        `Form schema "${fileName}" is not valid JSON.`
      );
    }
  }

  if (lower.endsWith(".csv")) {
    const text = new TextDecoder("utf-8").decode(arrayBuffer);
    const { rawHeaders, dataRows } = parseCsvText(text);
    return {
      kind: "xlsform",
      surveyRows: matrixToObjects(rawHeaders, dataRows),
      choiceRows: [],
    };
  }

  if (lower.endsWith(".xlsx")) {
    const workbook = await loadExcelWorkbook(arrayBuffer, fileName);
    const surveySheet =
      workbook.worksheets.find((w) => w.name.toLowerCase() === "survey") ||
      workbook.worksheets[0];
    const surveyMatrix = worksheetToMatrix(surveySheet);
    const surveyRows = matrixToObjects(
      surveyMatrix.rawHeaders,
      surveyMatrix.dataRows
    );

    const choicesSheet = workbook.worksheets.find(
      (w) => w.name.toLowerCase() === "choices"
    );
    const choiceRows = choicesSheet
      ? (() => {
          const m = worksheetToMatrix(choicesSheet);
          return matrixToObjects(m.rawHeaders, m.dataRows);
        })()
      : [];

    return { kind: "xlsform", surveyRows, choiceRows };
  }

  throw new SpreadsheetParseError(
    `Unsupported form file "${fileName}". Upload an .xlsx, .csv, or .json form file.`
  );
}

export async function fetchKoboSubmissions({ serverUrl, assetUid, apiToken }) {
  const cleanServer = String(serverUrl || "https://kf.kobotoolbox.org")
    .trim()
    .replace(/\/+$/, "");
  const cleanUid = String(assetUid || "").trim();
  const cleanToken = String(apiToken || "").trim();

  if (!cleanUid || !cleanToken) {
    throw new SpreadsheetParseError(
      "Both Kobo Asset UID and API Token are required to pull data from KoboToolbox API."
    );
  }

  const endpoint = `${cleanServer}/api/v2/assets/${encodeURIComponent(cleanUid)}/data.json`;
  let response;
  try {
    response = await fetch(endpoint, {
      headers: {
        Authorization: `Token ${cleanToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
  } catch {
    throw new SpreadsheetParseError(
      `Could not reach KoboToolbox server at ${cleanServer}. Check the server URL and internet connection.`
    );
  }

  if (!response.ok) {
    throw new SpreadsheetParseError(
      `KoboToolbox API returned HTTP ${response.status}. Verify your Asset UID, API Token, and server URL.`
    );
  }

  const json = await response.json();
  const records = Array.isArray(json?.results)
    ? json.results
    : Array.isArray(json)
      ? json
      : [];

  if (records.length === 0) {
    throw new SpreadsheetParseError(
      "KoboToolbox API returned 0 submissions for this form Asset UID."
    );
  }

  const headerSet = new Set();
  const normalizedRecords = records.map((rec) => {
    const flat = {};
    for (const [k, v] of Object.entries(rec || {})) {
      if (k === "_geolocation" && Array.isArray(v) && v.length >= 2) {
        flat.gps_lat = v[0] ?? "";
        flat.gps_lon = v[1] ?? "";
        headerSet.add("gps_lat");
        headerSet.add("gps_lon");
        continue;
      }
      if (k.startsWith("_") && k !== "_submission_time" && k !== "_id") {
        continue;
      }
      const cleanKey = k.includes("/") ? k.split("/").pop() : k;
      flat[cleanKey] =
        v !== null && v !== undefined && typeof v === "object"
          ? JSON.stringify(v)
          : String(v ?? "");
      headerSet.add(cleanKey);
    }
    return flat;
  });

  const rawHeaders = Array.from(headerSet);
  const dataRows = normalizedRecords.map((obj) =>
    rawHeaders.map((h) => String(obj[h] ?? "").trim())
  );

  return { rawHeaders, dataRows };
}
