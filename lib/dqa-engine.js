import { parseCsvText, SpreadsheetParseError } from "./spreadsheet";

export class DqaValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "DqaValidationError";
  }
}

export const SOURCE_PLATFORM_META = {
  kobotoolbox_export: { label: "KoboToolbox (CSV / Excel Export)", sourceType: "csv_excel" },
  kobotoolbox_api: { label: "KoboToolbox (Live API Pull)", sourceType: "kobo_api" },
  google_forms: { label: "Google Forms (Linked Response Sheet)", sourceType: "live_link" },
  google_sheets: { label: "Google Sheets (Live URL)", sourceType: "live_link" },
  zoho_forms: { label: "Zoho Forms (Live API / Link)", sourceType: "live_link" },
  zoho_sheet: { label: "Zoho Sheet (Live URL)", sourceType: "live_link" },
  athena: { label: "Amazon Athena (Live Warehouse Query)", sourceType: "athena_live" },
  excel_csv: { label: "Upload File (CSV / Excel)", sourceType: "csv_excel" },
};

const UNIQUE_KEY_LABELS = {
  farmer_id: "Farmer ID",
  farmer_phone: "Farmer Phone",
  email: "Email",
};

const UNIQUE_KEY_ALIASES = {
  farmer_id: [
    "farmer_id",
    "farmerid",
    "respondent_id",
    "beneficiary_id",
    "participant_id",
    "record_id",
    "id",
    "_id",
    "uuid",
  ],
  farmer_phone: [
    "farmer_phone",
    "phone",
    "phone_number",
    "phonenumber",
    "mobile",
    "mobile_number",
    "telephone",
    "tel",
    "contact_phone",
  ],
  email: [
    "email",
    "email_address",
    "farmer_email",
    "respondent_email",
    "e_mail",
  ],
};

// Option B weights from DQA_idea_card.md Section 4.4
const OPTION_B_WEIGHTS = {
  integrity: 0.25,
  completeness: 0.2,
  validity: 0.2,
  consistency: 0.15,
  accuracy: 0.15,
  timeliness: 0.05,
};

export function normalizeHeader(header) {
  return String(header || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function classifyCanonicalUniqueKey(headerName) {
  const norm = normalizeHeader(headerName);
  if (
    UNIQUE_KEY_ALIASES.farmer_phone.includes(norm) ||
    /(phone|mobile|tel|msisdn)/.test(norm)
  ) {
    return "farmer_phone";
  }
  if (UNIQUE_KEY_ALIASES.email.includes(norm) || /mail/.test(norm)) {
    return "email";
  }
  return "farmer_id";
}

function findColumnIndex(rawHeaders, normalizedHeaders, overrideName, aliases) {
  if (overrideName) {
    const clean = String(overrideName).trim();
    if (clean === "__none__") return -1;
    const exactIdx = rawHeaders.findIndex(
      (h) => h.toLowerCase() === clean.toLowerCase()
    );
    if (exactIdx !== -1) return exactIdx;
    const normIdx = normalizedHeaders.indexOf(normalizeHeader(clean));
    if (normIdx !== -1) return normIdx;
  }
  for (const candidate of aliases) {
    const idx = normalizedHeaders.indexOf(candidate);
    if (idx !== -1) return idx;
  }
  return -1;
}

function sanitizePhoneDigits(raw) {
  return String(raw || "")
    .trim()
    .replace(/[\s().-]/g, "")
    .replace(/^\+/, "");
}

function isValidPhoneNumber(raw) {
  const cleaned = sanitizePhoneDigits(raw);
  if (!/^\d{10,15}$/.test(cleaned)) return false;
  if (/(\d)\1{5,}/.test(cleaned)) return false;
  return true;
}

export function normalizeUniqueKeyValue(raw, canonicalType) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (canonicalType === "farmer_phone") {
    const digits = sanitizePhoneDigits(trimmed);
    if (/^\d{10}$/.test(digits)) {
      return "0" + digits;
    }
    if (digits.startsWith("234") && digits.length === 13) {
      return "0" + digits.slice(3);
    }
    return digits;
  }
  return trimmed.toLowerCase();
}

function isValidEmail(raw) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(raw || "").trim());
}

export function computeOverallScore(dimensions, scoringMode = "equal") {
  const active = dimensions.filter((d) => d.is_applicable && d.score_pct !== null);
  if (active.length === 0) return 0;

  if (scoringMode === "weighted") {
    const totalActiveWeight = active.reduce(
      (sum, d) => sum + (OPTION_B_WEIGHTS[d.dimension_name] || 0),
      0
    );
    if (totalActiveWeight > 0) {
      const weightedSum = active.reduce((sum, d) => {
        const rescaledWeight =
          (OPTION_B_WEIGHTS[d.dimension_name] || 0) / totalActiveWeight;
        return sum + Number(d.score_pct) * rescaledWeight;
      }, 0);
      return Number(weightedSum.toFixed(2));
    }
  }

  const avg =
    active.reduce((sum, d) => sum + Number(d.score_pct), 0) / active.length;
  return Number(avg.toFixed(2));
}

export function gateFromScore(score, greenThreshold = 95) {
  if (score >= greenThreshold) return "green";
  if (score >= 80) return "yellow";
  return "red";
}

/**
 * Classifies an agent into one of 4 clearance categories for Finance payout routing.
 */
export function classifyAgentClearance({
  scorePct,
  openFlags = 0,
  resolvedFlags = 0,
  hasIntegrityFlag = false,
  thresholdPct = 95,
}) {
  if (openFlags === 0 && Number(scorePct) >= thresholdPct) {
    return resolvedFlags > 0 ? "cleared_exception" : "cleared";
  }
  if (hasIntegrityFlag || Number(scorePct) < 80) {
    return "on_hold";
  }
  return "needs_review";
}

function parseGpsCoordinatePair(raw) {
  const clean = String(raw || "").trim();
  if (!clean) return null;
  const parts = clean.split(/[\s,;]+/).filter(Boolean);
  if (parts.length < 2) return null;
  const lat = Number(parts[0]);
  const lon = Number(parts[1]);
  if (Number.isNaN(lat) || Number.isNaN(lon)) return { invalid: true, raw: clean };
  return { invalid: false, lat, lon };
}

export function evaluateDatasetDqa({
  rawHeaders,
  dataRows,
  csvText,
  fileName = "survey.csv",
  sheetName = "",
  projectName = "",
  sourcePlatform = "excel_csv",
  sourceTypeOverride = "",
  checkPurpose = "field_survey",
  scoringMode = "weighted",
  uniqueKey = "farmer_phone",
  entityScope = "field_survey_both",
  mappingOverrides = {},
  templateName = "",
  passMark = 95,
}) {
  // Pass mark is chosen once per check (95 standard, 98 strict) and saved with it.
  const resolvedPassMark = Number(passMark) === 98 ? 98 : 95;
  if (!["field_survey", "general_dataset"].includes(checkPurpose)) {
    throw new DqaValidationError("Invalid Check Purpose selected.");
  }
  if (!["equal", "weighted"].includes(scoringMode)) {
    throw new DqaValidationError("Invalid Scoring Mode selected.");
  }

  let headers = rawHeaders;
  let rows = dataRows;

  if ((!headers || !rows) && typeof csvText === "string") {
    try {
      const parsed = parseCsvText(csvText);
      headers = parsed.rawHeaders;
      rows = parsed.dataRows;
    } catch (err) {
      if (err instanceof SpreadsheetParseError) {
        throw new DqaValidationError(err.message);
      }
      throw err;
    }
  }

  if (!Array.isArray(headers) || headers.length === 0 || !Array.isArray(rows) || rows.length === 0) {
    throw new DqaValidationError("Uploaded dataset contains no headers or rows.");
  }

  const selectedKeyInput = String(
    mappingOverrides.unique_key_column || uniqueKey || ""
  ).trim();
  if (!selectedKeyInput) {
    throw new DqaValidationError(
      "Select a Unique Key column before running DQA."
    );
  }

  const normalizedHeaders = headers.map(normalizeHeader);

  let uniqueKeyIdx = findColumnIndex(
    headers,
    normalizedHeaders,
    selectedKeyInput,
    UNIQUE_KEY_ALIASES[selectedKeyInput] || []
  );

  if (uniqueKeyIdx === -1) {
    const keyLabel = UNIQUE_KEY_LABELS[selectedKeyInput] || selectedKeyInput;
    const detectedList = headers.filter(Boolean).join(", ");
    throw new DqaValidationError(
      `Selected Unique Key column "${keyLabel}" does not exist in "${fileName}". Columns found: ${detectedList}. Choose a matching Unique Key column.`
    );
  }

  const matchedColumnHeader = headers[uniqueKeyIdx];
  const canonicalUniqueKey = UNIQUE_KEY_ALIASES[selectedKeyInput]
    ? selectedKeyInput
    : classifyCanonicalUniqueKey(matchedColumnHeader);

  const resolvedScope = ["farmer", "agent", "field_survey_both"].includes(
    entityScope
  )
    ? entityScope
    : "field_survey_both";
  const allowAgents = resolvedScope !== "farmer";
  const allowFarmerFields = resolvedScope !== "agent";

  const agentIdIdx = allowAgents
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.agent_id_column,
        ["agent_id", "fba_id", "enumerator_id", "agent", "fba", "enumerator", "interviewer_id", "submitted_by"]
      )
    : -1;
  const agentNameIdx = allowAgents
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.agent_name_column,
        ["agent_name", "fba_name", "enumerator_name", "interviewer_name"]
      )
    : -1;
  const agentContactIdx = allowAgents
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.agent_contact_column,
        ["agent_phone", "agent_email", "fba_phone", "fba_email", "enumerator_phone", "enumerator_email"]
      )
    : -1;
  const farmerNameIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.farmer_name_column,
        ["farmer_name", "respondent_name", "beneficiary_name", "full_name", "name"]
      )
    : -1;
  const phoneIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.phone_column,
        UNIQUE_KEY_ALIASES.farmer_phone
      )
    : -1;
  const emailIdx = findColumnIndex(
    headers,
    normalizedHeaders,
    mappingOverrides.email_column,
    UNIQUE_KEY_ALIASES.email
  );
  const plotIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.plot_size_column,
        ["plot_size_ha", "plot_size", "farm_size_ha", "farm_size", "hectares", "land_size", "area_ha"]
      )
    : -1;
  const yieldIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.yield_column,
        ["yield_kg", "yield", "harvest_kg", "expected_yield_kg", "output_kg", "production_kg"]
      )
    : -1;
  const ageIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.age_column,
        ["age", "farmer_age", "respondent_age"]
      )
    : -1;
  const dateIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.date_column,
        ["survey_date", "_submission_time", "submission_date", "submitted_at", "interview_date", "created_at", "timestamp", "start"]
      )
    : -1;
  const durationIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.duration_column,
        ["duration_seconds", "duration_sec", "interview_seconds"]
      )
    : -1;
  const gpsCoordIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.gps_column,
        ["gps", "gps_coordinates", "coordinates", "location", "geopoint", "farm_gps"]
      )
    : -1;
  const latIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.gps_lat_column,
        ["gps_lat", "latitude", "lat"]
      )
    : -1;
  const lonIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.gps_lon_column,
        ["gps_lon", "gps_lng", "longitude", "lon", "lng"]
      )
    : -1;
  const gpsAccIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.gps_accuracy_column,
        ["gps_accuracy_m", "gps_accuracy", "accuracy_m"]
      )
    : -1;

  const isFieldMode = checkPurpose === "field_survey";
  const uniqueKeyNorm = normalizeHeader(matchedColumnHeader);
  const uniqueKeyIsAgentCol =
    /^(agent_id|agent_email|agent_phone|fba_id|fba_email|fba_phone|enumerator_id|enumerator_email|enumerator_phone|interviewer_id)$/.test(
      uniqueKeyNorm
    );
  const trackAgents =
    agentIdIdx !== -1 ||
    agentNameIdx !== -1 ||
    agentContactIdx !== -1 ||
    uniqueKeyIsAgentCol ||
    resolvedScope === "agent";

  const hasValidityChecks =
    phoneIdx !== -1 ||
    emailIdx !== -1 ||
    agentContactIdx !== -1 ||
    canonicalUniqueKey === "farmer_phone" ||
    canonicalUniqueKey === "email" ||
    plotIdx !== -1 ||
    yieldIdx !== -1 ||
    ageIdx !== -1 ||
    farmerNameIdx !== -1;
  const hasConsistencyChecks = plotIdx !== -1 || yieldIdx !== -1 || ageIdx !== -1;
  const hasTimelinessChecks = isFieldMode && (dateIdx !== -1 || durationIdx !== -1);
  const hasAccuracyChecks =
    isFieldMode &&
    (gpsCoordIdx !== -1 || (latIdx !== -1 && lonIdx !== -1) || gpsAccIdx !== -1);

  const totalRows = rows.length;
  const numCols = headers.length;
  const totalCells = totalRows * numCols;

  let nonBlankCells = 0;
  let validityPassed = 0;
  let consistencyPassed = 0;
  let integrityPassed = 0;
  let timelinessPassed = 0;
  let accuracyPassed = 0;

  const seenKeys = new Map();
  const flaggedRows = [];
  const rowsWithAnyError = new Set();
  const agentStats = new Map();
  const rowIndexSummary = [];

  const nowPlusOneDay = Date.now() + 24 * 60 * 60 * 1000;

  for (let r = 0; r < totalRows; r += 1) {
    const row = rows[r];
    const rowNumber = r + 2;

    const rawAgentId =
      agentIdIdx !== -1 ? String(row[agentIdIdx] || "").trim() : "";
    const agentName =
      agentNameIdx !== -1 && String(row[agentNameIdx] || "").trim()
        ? String(row[agentNameIdx]).trim()
        : null;
    const agentContactVal =
      agentContactIdx !== -1 ? String(row[agentContactIdx] || "").trim() : "";
    const fallbackUniqueAgent = uniqueKeyIsAgentCol
      ? String(row[uniqueKeyIdx] || "").trim()
      : "";
    const agentId = trackAgents
      ? rawAgentId || agentName || agentContactVal || fallbackUniqueAgent || "Missing Agent ID"
      : "Dataset";

    let agentRec = null;
    if (trackAgents) {
      if (!agentStats.has(agentId)) {
        agentStats.set(agentId, {
          agent_id: agentId,
          agent_name: agentName,
          total_rows: 0,
          flagged_row_numbers: new Set(),
          issue_count: 0,
          has_integrity_flag: false,
          agent_contact: null,
        });
      }
      agentRec = agentStats.get(agentId);
      agentRec.total_rows += 1;
      if (!agentRec.agent_contact && agentContactVal) {
        agentRec.agent_contact = agentContactVal;
      }
      if (!agentRec.agent_name && agentName) {
        agentRec.agent_name = agentName;
      }
    }

    const rawUniqueVal = String(row[uniqueKeyIdx] || "").trim();
    rowIndexSummary.push({
      row_number: rowNumber,
      unique_key_value: rawUniqueVal || "(blank)",
      agent_id: trackAgents ? agentId : null,
      agent_name: trackAgents ? agentName : null,
    });

    const addFlag = (dimensionName, errorCode, errorMessage) => {
      rowsWithAnyError.add(rowNumber);
      if (agentRec) {
        agentRec.flagged_row_numbers.add(rowNumber);
        agentRec.issue_count += 1;
        if (dimensionName === "integrity") {
          agentRec.has_integrity_flag = true;
        }
      }
      flaggedRows.push({
        agent_id: agentId,
        agent_name: trackAgents ? agentName : null,
        row_number: rowNumber,
        unique_key_value: rawUniqueVal || "(blank)",
        dimension_name: dimensionName,
        error_code: errorCode,
        error_message: errorMessage,
      });
    };

    // 1. Completeness
    const missingCols = [];
    for (let c = 0; c < numCols; c += 1) {
      const val = String(row[c] ?? "").trim();
      if (val !== "") {
        nonBlankCells += 1;
      } else {
        missingCols.push(headers[c] || `Column ${c + 1}`);
      }
    }
    if (missingCols.length > 0) {
      addFlag(
        "completeness",
        "MISSING_VALUE",
        `Missing value in ${missingCols.join(", ")}.`
      );
    }

    // 2. Validity
    if (hasValidityChecks) {
      const validityIssues = [];
      const activePhoneIdx =
        phoneIdx !== -1
          ? phoneIdx
          : canonicalUniqueKey === "farmer_phone"
            ? uniqueKeyIdx
            : -1;
      if (activePhoneIdx !== -1) {
        const phoneVal = String(row[activePhoneIdx] ?? "").trim();
        if (phoneVal !== "" && !isValidPhoneNumber(phoneVal)) {
          validityIssues.push(
            `Phone "${phoneVal}" is invalid (expected 10 to 15 numeric digits without fake repeated sequences).`
          );
        }
      }
      const activeEmailIdx =
        emailIdx !== -1
          ? emailIdx
          : canonicalUniqueKey === "email"
            ? uniqueKeyIdx
            : -1;
      if (activeEmailIdx !== -1) {
        const emailVal = String(row[activeEmailIdx] ?? "").trim();
        if (emailVal !== "" && !isValidEmail(emailVal)) {
          validityIssues.push(`Email "${emailVal}" is not a valid email format.`);
        }
      }
      if (agentContactIdx !== -1) {
        const acVal = String(row[agentContactIdx] ?? "").trim();
        if (acVal !== "") {
          if (acVal.includes("@")) {
            if (!isValidEmail(acVal)) {
              validityIssues.push(`Agent email "${acVal}" is not valid.`);
            }
          } else if (!isValidPhoneNumber(acVal)) {
            validityIssues.push(
              `Agent phone "${acVal}" is invalid (expected 10 to 15 numeric digits).`
            );
          }
        }
      }
      if (farmerNameIdx !== -1) {
        const fName = String(row[farmerNameIdx] ?? "").trim();
        if (fName !== "" && fName.length < 2) {
          validityIssues.push(`Farmer name "${fName}" is too short.`);
        }
      }
      for (const [colIdx, label] of [
        [plotIdx, "Plot size"],
        [yieldIdx, "Yield"],
        [ageIdx, "Age"],
      ]) {
        if (colIdx !== -1) {
          const rawNum = String(row[colIdx] ?? "").trim();
          if (rawNum !== "" && Number.isNaN(Number(rawNum))) {
            validityIssues.push(`${label} "${rawNum}" is not a valid number.`);
          }
        }
      }
      if (validityIssues.length === 0) {
        validityPassed += 1;
      } else {
        addFlag("validity", "INVALID_FORMAT", validityIssues.join(" "));
      }
    }

    // 3. Consistency
    if (hasConsistencyChecks) {
      const consistencyIssues = [];
      const plotVal =
        plotIdx !== -1 && String(row[plotIdx] ?? "").trim() !== ""
          ? Number(row[plotIdx])
          : null;
      const yieldVal =
        yieldIdx !== -1 && String(row[yieldIdx] ?? "").trim() !== ""
          ? Number(row[yieldIdx])
          : null;
      const ageVal =
        ageIdx !== -1 && String(row[ageIdx] ?? "").trim() !== ""
          ? Number(row[ageIdx])
          : null;

      if (plotVal !== null && !Number.isNaN(plotVal) && plotVal <= 0) {
        consistencyIssues.push(`Plot size (${plotVal} ha) must be greater than 0.`);
      }
      if (yieldVal !== null && !Number.isNaN(yieldVal) && yieldVal < 0) {
        consistencyIssues.push(`Yield (${yieldVal} kg) cannot be negative.`);
      }
      if (
        plotVal !== null &&
        yieldVal !== null &&
        !Number.isNaN(plotVal) &&
        !Number.isNaN(yieldVal) &&
        plotVal > 0
      ) {
        const yieldPerHa = yieldVal / plotVal;
        if (yieldPerHa > 12000) {
          consistencyIssues.push(
            `Reported yield (${yieldVal} kg on ${plotVal} ha = ${Math.round(yieldPerHa)} kg/ha) exceeds realistic smallholder maize/grain ratio.`
          );
        }
      }
      if (
        ageVal !== null &&
        !Number.isNaN(ageVal) &&
        (ageVal < 15 || ageVal > 105)
      ) {
        consistencyIssues.push(
          `Farmer age (${ageVal}) is outside expected range (15 to 105).`
        );
      }

      if (consistencyIssues.length === 0) {
        consistencyPassed += 1;
      } else {
        addFlag("consistency", "LOGIC_CONFLICT", consistencyIssues.join(" "));
      }
    }

    // 4. Integrity
    const normKey = normalizeUniqueKeyValue(rawUniqueVal, canonicalUniqueKey);
    if (!normKey) {
      addFlag(
        "integrity",
        "BLANK_UNIQUE_KEY",
        `Column "${matchedColumnHeader}" is blank and cannot verify uniqueness.`
      );
    } else if (seenKeys.has(normKey)) {
      const firstRow = seenKeys.get(normKey);
      addFlag(
        "integrity",
        "DUPLICATE_KEY",
        `Duplicate "${matchedColumnHeader}" value "${rawUniqueVal}" (already recorded in row ${firstRow}).`
      );
    } else {
      seenKeys.set(normKey, rowNumber);
      integrityPassed += 1;
    }

    // 5. Timeliness (when mapped in Field Survey)
    if (hasTimelinessChecks) {
      const timeIssues = [];
      if (dateIdx !== -1) {
        const rawDate = String(row[dateIdx] ?? "").trim();
        if (rawDate !== "") {
          const parsedMs = Date.parse(rawDate);
          if (Number.isNaN(parsedMs)) {
            timeIssues.push(`Survey date "${rawDate}" is not a valid date.`);
          } else if (parsedMs > nowPlusOneDay) {
            timeIssues.push(`Survey date "${rawDate}" is dated in the future.`);
          }
        }
      }
      if (durationIdx !== -1) {
        const rawDur = String(row[durationIdx] ?? "").trim();
        if (
          rawDur !== "" &&
          !Number.isNaN(Number(rawDur)) &&
          Number(rawDur) < 120
        ) {
          timeIssues.push(
            `Interview duration (${rawDur}s) is under the 120-second minimum threshold.`
          );
        }
      }
      if (timeIssues.length === 0) {
        timelinessPassed += 1;
      } else {
        addFlag("timeliness", "TIMELINESS_FLAG", timeIssues.join(" "));
      }
    }

    // 6. Accuracy (when GPS mapped in Field Survey)
    if (hasAccuracyChecks) {
      const accIssues = [];
      if (gpsCoordIdx !== -1) {
        const parsedGps = parseGpsCoordinatePair(row[gpsCoordIdx]);
        if (parsedGps) {
          if (parsedGps.invalid) {
            accIssues.push(
              `GPS coordinates "${parsedGps.raw}" are not valid decimal degrees.`
            );
          } else if (
            parsedGps.lat < 4.0 ||
            parsedGps.lat > 14.0 ||
            parsedGps.lon < 2.5 ||
            parsedGps.lon > 15.0
          ) {
            accIssues.push(
              `GPS coordinates (${parsedGps.lat}, ${parsedGps.lon}) fall outside Nigeria boundaries.`
            );
          }
        }
      } else if (latIdx !== -1 && lonIdx !== -1) {
        const rawLat = String(row[latIdx] ?? "").trim();
        const rawLon = String(row[lonIdx] ?? "").trim();
        if (rawLat !== "" && rawLon !== "") {
          const lat = Number(rawLat);
          const lon = Number(rawLon);
          if (Number.isNaN(lat) || Number.isNaN(lon)) {
            accIssues.push(
              `GPS coordinates (${rawLat}, ${rawLon}) are not valid decimal degrees.`
            );
          } else if (lat < 4.0 || lat > 14.0 || lon < 2.5 || lon > 15.0) {
            accIssues.push(
              `GPS coordinates (${rawLat}, ${rawLon}) fall outside Nigeria boundaries.`
            );
          }
        }
      }
      if (gpsAccIdx !== -1) {
        const rawAcc = String(row[gpsAccIdx] ?? "").trim();
        if (rawAcc !== "" && !Number.isNaN(Number(rawAcc)) && Number(rawAcc) > 25) {
          accIssues.push(
            `GPS accuracy (${rawAcc}m) exceeds the 25m field precision limit.`
          );
        }
      }
      if (accIssues.length === 0) {
        accuracyPassed += 1;
      } else {
        addFlag("accuracy", "FIELD_ACCURACY_FLAG", accIssues.join(" "));
      }
    }
  }

  const pct = (passed, total) =>
    total > 0 ? Number(((passed / total) * 100).toFixed(2)) : 0;

  const dimensions = [
    {
      dimension_name: "completeness",
      is_applicable: true,
      passed_count: nonBlankCells,
      total_count: totalCells,
      score_pct: pct(nonBlankCells, totalCells),
      formula_label: "Non-blank fields / Total fields x 100",
    },
    hasValidityChecks
      ? {
          dimension_name: "validity",
          is_applicable: true,
          passed_count: validityPassed,
          total_count: totalRows,
          score_pct: pct(validityPassed, totalRows),
          formula_label:
            "Rows passing format & phone rules (10 to 15 digits) / Total rows x 100",
        }
      : {
          dimension_name: "validity",
          is_applicable: false,
          passed_count: 0,
          total_count: 0,
          score_pct: null,
          formula_label: "Marked N/A (format columns skipped; weights rescaled to 100%)",
        },
    hasConsistencyChecks
      ? {
          dimension_name: "consistency",
          is_applicable: true,
          passed_count: consistencyPassed,
          total_count: totalRows,
          score_pct: pct(consistencyPassed, totalRows),
          formula_label: "Rows passing cross-field logic / Total rows x 100",
        }
      : {
          dimension_name: "consistency",
          is_applicable: false,
          passed_count: 0,
          total_count: 0,
          score_pct: null,
          formula_label: "Marked N/A (farm size/yield skipped; weights rescaled to 100%)",
        },
    {
      dimension_name: "integrity",
      is_applicable: true,
      passed_count: integrityPassed,
      total_count: totalRows,
      score_pct: pct(integrityPassed, totalRows),
      formula_label: `Unique "${matchedColumnHeader}" rows / Total rows x 100`,
    },
    hasTimelinessChecks
      ? {
          dimension_name: "timeliness",
          is_applicable: true,
          passed_count: timelinessPassed,
          total_count: totalRows,
          score_pct: pct(timelinessPassed, totalRows),
          formula_label: "Rows within valid survey window / Total rows x 100",
        }
      : {
          dimension_name: "timeliness",
          is_applicable: false,
          passed_count: 0,
          total_count: 0,
          score_pct: null,
          formula_label: isFieldMode
            ? "Marked N/A (survey date skipped; weights rescaled to 100%)"
            : "Marked N/A in Pre-Analysis mode (active weights rescale to 100%)",
        },
    hasAccuracyChecks
      ? {
          dimension_name: "accuracy",
          is_applicable: true,
          passed_count: accuracyPassed,
          total_count: totalRows,
          score_pct: pct(accuracyPassed, totalRows),
          formula_label: "Rows within Nigeria GPS bounds / Total rows x 100",
        }
      : {
          dimension_name: "accuracy",
          is_applicable: false,
          passed_count: 0,
          total_count: 0,
          score_pct: null,
          formula_label: isFieldMode
            ? "Marked N/A (GPS coordinates skipped; weights rescaled to 100%)"
            : "Marked N/A in Pre-Analysis mode (active weights rescale to 100%)",
        },
  ];

  const readinessScore = computeOverallScore(dimensions, scoringMode);
  const gateStatus = gateFromScore(readinessScore, resolvedPassMark);

  const flaggedRowsCount = rowsWithAnyError.size;
  const cleanRows = Math.max(0, totalRows - flaggedRowsCount);

  const agentSummaries = trackAgents
    ? Array.from(agentStats.values())
        .map((a) => {
          const flagged = a.flagged_row_numbers.size;
          const clean = Math.max(0, a.total_rows - flagged);
          const scorePct = pct(clean, a.total_rows);
          const category = classifyAgentClearance({
            scorePct,
            openFlags: flagged,
            resolvedFlags: 0,
            hasIntegrityFlag: a.has_integrity_flag,
            thresholdPct: resolvedPassMark,
          });
          return {
            agent_id: a.agent_id,
            agent_name: a.agent_name,
            agent_contact: a.agent_contact || null,
            total_rows: a.total_rows,
            clean_rows: clean,
            flagged_rows: flagged,
            issue_count: a.issue_count,
            resolved_count: 0,
            has_integrity_flag: a.has_integrity_flag,
            score_pct: scorePct,
            clearance_category: category,
            payout_status: category.startsWith("cleared") ? "cleared" : "paused",
          };
        })
        .sort((a, b) => a.score_pct - b.score_pct)
    : [];

  const resolvedProjectName =
    String(projectName || "").trim() ||
    fileName.replace(/\.(csv|xlsx|xls)$/i, "").replace(/[_-]+/g, " ");

  const platformMeta =
    SOURCE_PLATFORM_META[sourcePlatform] || SOURCE_PLATFORM_META.excel_csv;
  const resolvedSourceType = ["athena_live", "live_link", "kobo_api", "csv_excel"].includes(
    sourceTypeOverride
  )
    ? sourceTypeOverride
    : platformMeta.sourceType;

  const cleanRecordsPreview = rowIndexSummary
    .filter((rec) => !rowsWithAnyError.has(rec.row_number))
    .slice(0, 200);

  const columnMapping = {
    file_name: fileName,
    sheet_name: sheetName || null,
    entity_scope: resolvedScope,
    has_mapped_agents: trackAgents,
    clean_records_preview: cleanRecordsPreview,
    template_name: String(templateName || "").trim() || null,
    pass_mark: resolvedPassMark,
    headers,
    unique_key_column: matchedColumnHeader,
    farmer_name_column: farmerNameIdx !== -1 ? headers[farmerNameIdx] : null,
    agent_id_column: agentIdIdx !== -1 ? headers[agentIdIdx] : null,
    agent_name_column: agentNameIdx !== -1 ? headers[agentNameIdx] : null,
    agent_contact_column: agentContactIdx !== -1 ? headers[agentContactIdx] : null,
    phone_column: phoneIdx !== -1 ? headers[phoneIdx] : null,
    email_column: emailIdx !== -1 ? headers[emailIdx] : null,
    plot_size_column: plotIdx !== -1 ? headers[plotIdx] : null,
    yield_column: yieldIdx !== -1 ? headers[yieldIdx] : null,
    date_column: dateIdx !== -1 ? headers[dateIdx] : null,
    gps_column: gpsCoordIdx !== -1 ? headers[gpsCoordIdx] : null,
    gps_lat_column: latIdx !== -1 ? headers[latIdx] : null,
    gps_lon_column: lonIdx !== -1 ? headers[lonIdx] : null,
  };

  return {
    run: {
      project_name: resolvedProjectName,
      check_purpose: checkPurpose,
      source_type: resolvedSourceType,
      source_platform: SOURCE_PLATFORM_META[sourcePlatform]
        ? sourcePlatform
        : "excel_csv",
      scoring_mode: scoringMode,
      unique_key_field: canonicalUniqueKey,
      column_mapping: columnMapping,
      agent_summaries: agentSummaries,
      total_rows: totalRows,
      clean_rows: cleanRows,
      flagged_rows_count: flaggedRowsCount,
      readiness_score: readinessScore,
      gate_status: gateStatus,
    },
    dimensions,
    flaggedRows,
  };
}

export const evaluateCsvDqa = evaluateDatasetDqa;
