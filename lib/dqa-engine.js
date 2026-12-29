import {
  autoMinInterviewSeconds,
  countQuestions,
  SECONDS_PER_QUESTION,
} from "./field-behaviour";
import { parseCsvText, SpreadsheetParseError } from "./spreadsheet";
import { analyseData, applyCleanupRules, readDate } from "./data-cleanup";
import { COUNTRIES } from "./geo/countries";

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
  const clean = String(raw || "").trim().replace(/^\[|\]$/g, "").trim();
  if (!clean) return null;
  const parts = clean.split(/[\s,;]+/).filter(Boolean);
  if (parts.length < 2) return null;
  const lat = Number(parts[0]);
  const lon = Number(parts[1]);
  if (Number.isNaN(lat) || Number.isNaN(lon)) return { invalid: true, raw: clean };
  return { invalid: false, lat, lon };
}

// ---------- Field location checks (same spot, impossible travel) ----------
const SAME_SPOT_RADIUS_M = 50;
const SAME_SPOT_SHARE = 0.6; // 60% or more of an agent's interviews in one spot
const SAME_SPOT_MIN_INTERVIEWS = 5;
const TRAVEL_MIN_KM = 2;
const TRAVEL_MAX_KMH = 80;
const MAX_MAP_POINTS = 10000;

function distanceMeters(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function decimalPlaces(n) {
  const text = String(n);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

// Finds a column whose values look like Kobo geopoints ("lat lon altitude accuracy")
function sniffGeopointColumn(headers, rows) {
  const sample = rows.slice(0, 40);
  for (let c = 0; c < headers.length; c += 1) {
    let filled = 0;
    let looksLikeGps = 0;
    for (const row of sample) {
      const raw = String(row[c] ?? "").trim();
      if (!raw) continue;
      filled += 1;
      const p = parseGpsCoordinatePair(raw);
      const parts = raw.replace(/^\[|\]$/g, "").split(/[\s,;]+/).filter(Boolean);
      if (
        p &&
        !p.invalid &&
        parts.length >= 2 &&
        Math.abs(p.lat) <= 90 &&
        Math.abs(p.lon) <= 180 &&
        decimalPlaces(parts[0]) >= 3 &&
        decimalPlaces(parts[1]) >= 3
      ) {
        looksLikeGps += 1;
      }
    }
    if (filled >= 3 && looksLikeGps / filled >= 0.8) return c;
  }
  return -1;
}

function analyseLocations({ points, trackAgents }) {
  // points: [{ r, agent, lat, lon, start, end }]
  const rowIssues = new Map();
  const perAgent = new Map();
  const push = (r, code, message) => {
    if (!rowIssues.has(r)) rowIssues.set(r, []);
    rowIssues.get(r).push({ code, message });
  };
  const statsOf = (agent) => {
    if (!perAgent.has(agent)) {
      perAgent.set(agent, {
        located: 0,
        same_spot: 0,
        same_spot_share: 0,
        duplicate_coords: 0,
        impossible_travel: 0,
      });
    }
    return perAgent.get(agent);
  };

  // Exact same coordinates on different responses (GPS normally varies by a few metres)
  const seen = new Map();
  for (const p of points) {
    statsOf(p.agent).located += 1;
    if (decimalPlaces(p.lat) < 5 || decimalPlaces(p.lon) < 5) continue;
    const key = `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
    if (seen.has(key)) {
      statsOf(p.agent).duplicate_coords += 1;
      push(p.r, "SAME_COORDS", `Exactly the same GPS point as row ${seen.get(key) + 2}.`);
    } else {
      seen.set(key, p.r);
    }
  }

  if (!trackAgents) return { rowIssues, perAgent };

  const byAgent = new Map();
  for (const p of points) {
    if (!byAgent.has(p.agent)) byAgent.set(p.agent, []);
    byAgent.get(p.agent).push(p);
  }

  for (const [agent, list] of byAgent) {
    const stats = statsOf(agent);

    // Same spot: the biggest group of interviews within 50 m of one point
    if (list.length >= SAME_SPOT_MIN_INTERVIEWS) {
      let bestIdx = -1;
      let bestCount = 0;
      for (let i = 0; i < list.length; i += 1) {
        let count = 0;
        for (let j = 0; j < list.length; j += 1) {
          if (distanceMeters(list[i], list[j]) <= SAME_SPOT_RADIUS_M) count += 1;
        }
        if (count > bestCount) {
          bestCount = count;
          bestIdx = i;
        }
      }
      const share = bestCount / list.length;
      stats.same_spot_share = Number(share.toFixed(2));
      if (share >= SAME_SPOT_SHARE) {
        const centre = list[bestIdx];
        const pctText = Math.round(share * 100);
        for (const p of list) {
          if (distanceMeters(centre, p) <= SAME_SPOT_RADIUS_M) {
            stats.same_spot += 1;
            push(
              p.r,
              "SAME_SPOT",
              `${bestCount} of this agent's ${list.length} interviews (${pctText}%) were recorded within ${SAME_SPOT_RADIUS_M} m of the same spot.`
            );
          }
        }
      }
    }

    // Impossible travel check removed per product alignment; only Same spot & Copied GPS remain.
  }

  return { rowIssues, perAgent };
}

// ---------- Field behaviour (speed and timing of interviews) ----------
const BACK_TO_BACK_SECONDS = 30;
const FIELD_HOURS = { start: 5, end: 22 }; // interviews outside 05:00-22:00 are flagged

// Reads the clock time as written (keeps the agent's local time) plus an absolute timestamp.
function parseInterviewTime(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) return null;
  const m = text.match(/[T ](\d{1,2}):(\d{2})/);
  const hour = m ? Number(m[1]) : new Date(ms).getHours();
  const minute = m ? Number(m[2]) : new Date(ms).getMinutes();
  return { ms, hour, minute };
}

function formatClock(t) {
  return `${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}`;
}

export function formatSeconds(totalSeconds) {
  const secs = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const r = secs % 60;
  return r ? `${m}m ${r}s` : `${m} min`;
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function analyseFieldBehaviour({
  rows,
  startIdx,
  endIdx,
  durationIdx,
  agentKeyOf,
  trackAgents,
  minSeconds,
}) {
  const rowIssues = new Map(); // row index -> [{ code, message }]
  const perAgent = new Map();
  const push = (r, code, message) => {
    if (!rowIssues.has(r)) rowIssues.set(r, []);
    rowIssues.get(r).push({ code, message });
  };
  const agentOf = (key) => {
    if (!perAgent.has(key)) {
      perAgent.set(key, {
        interviews: 0,
        timed: 0,
        durations: [],
        too_fast: 0,
        back_to_back: 0,
        overlaps: 0,
        odd_hours: 0,
        sessions: [],
      });
    }
    return perAgent.get(key);
  };

  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r];
    const key = agentKeyOf(row);
    const stats = agentOf(key);
    stats.interviews += 1;

    const start = startIdx !== -1 ? parseInterviewTime(row[startIdx]) : null;
    const end = endIdx !== -1 ? parseInterviewTime(row[endIdx]) : null;

    let seconds = null;
    if (durationIdx !== -1) {
      const rawDur = String(row[durationIdx] ?? "").trim();
      if (rawDur !== "" && !Number.isNaN(Number(rawDur))) seconds = Number(rawDur);
    }
    if (seconds === null && start && end) {
      seconds = (end.ms - start.ms) / 1000;
      if (seconds < 0) {
        push(r, "TIME_ORDER", "Interview end time is before its start time.");
        seconds = null;
      }
    }

    if (seconds !== null) {
      stats.timed += 1;
      stats.durations.push(seconds);
      if (seconds < minSeconds) {
        stats.too_fast += 1;
        push(
          r,
          "TOO_FAST",
          `Interview took ${formatSeconds(seconds)}. The minimum for this form is ${formatSeconds(minSeconds)}.`
        );
      }
    }

    if (start && (start.hour < FIELD_HOURS.start || start.hour >= FIELD_HOURS.end)) {
      stats.odd_hours += 1;
      push(
        r,
        "ODD_HOURS",
        `Interview started at ${formatClock(start)}, outside field hours (05:00 to 22:00).`
      );
    }

    if (trackAgents && start && end && end.ms >= start.ms) {
      stats.sessions.push({ r, start, end });
    }
  }

  // Gaps between one agent's interviews
  for (const stats of perAgent.values()) {
    const sessions = stats.sessions.sort((a, b) => a.start.ms - b.start.ms);
    for (let i = 1; i < sessions.length; i += 1) {
      const prev = sessions[i - 1];
      const cur = sessions[i];
      const gap = (cur.start.ms - prev.end.ms) / 1000;
      if (gap < -5) {
        stats.overlaps += 1;
        push(
          cur.r,
          "OVERLAP",
          `Started at ${formatClock(cur.start)} while the same agent's interview in row ${prev.r + 2} was still running (ended ${formatClock(prev.end)}).`
        );
      }
    }
    delete stats.sessions;
  }

  return { rowIssues, perAgent };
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
  minInterviewSeconds = null, // null = work it out from the number of questions
  fallbackCountries = [], // countries picked at upload when the data has no country column
  cleanupRules = [], // accepted desk fixes, applied to a copy of the data before scoring
  cleanupLog = [], // history of applied fixes, carried forward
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

  // Accepted desk fixes from the clean-up guide (never changes the original file)
  const appliedFixes = applyCleanupRules(headers, rows, cleanupRules);
  rows = appliedFixes.rows;

  const isFieldMode = checkPurpose === "field_survey";

  const selectedKeyInput = String(
    mappingOverrides.unique_key_column || uniqueKey || ""
  ).trim();
  const isFullRowDuplicateMode =
    !isFieldMode && (!selectedKeyInput || selectedKeyInput === "__all_rows__");

  if (!selectedKeyInput && isFieldMode) {
    throw new DqaValidationError(
      "Select a Unique Key column before running DQA."
    );
  }

  const normalizedHeaders = headers.map(normalizeHeader);

  let uniqueKeyIdx = isFullRowDuplicateMode
    ? -1
    : findColumnIndex(
        headers,
        normalizedHeaders,
        selectedKeyInput,
        UNIQUE_KEY_ALIASES[selectedKeyInput] || []
      );

  if (!isFullRowDuplicateMode && uniqueKeyIdx === -1) {
    const keyLabel = UNIQUE_KEY_LABELS[selectedKeyInput] || selectedKeyInput;
    const detectedList = headers.filter(Boolean).join(", ");
    throw new DqaValidationError(
      `Selected Unique Key column "${keyLabel}" does not exist in "${fileName}". Columns found: ${detectedList}. Choose a matching Unique Key column.`
    );
  }

  const matchedColumnHeader = isFullRowDuplicateMode
    ? "Full row"
    : headers[uniqueKeyIdx];
  const canonicalUniqueKey = isFullRowDuplicateMode
    ? "full_row"
    : UNIQUE_KEY_ALIASES[selectedKeyInput]
      ? selectedKeyInput
      : classifyCanonicalUniqueKey(matchedColumnHeader);

  const resolvedScope = !isFieldMode
    ? "farmer"
    : ["farmer", "agent", "field_survey_both"].includes(entityScope)
      ? entityScope
      : "field_survey_both";
  const allowAgents = isFieldMode && resolvedScope !== "farmer";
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
  let gpsCoordIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.gps_column,
        ["gps", "gps_coordinates", "coordinates", "location", "geopoint", "farm_gps", "gps_location", "gps_point", "farm_location", "household_gps", "geolocation"]
      )
    : -1;
  const latIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.gps_lat_column,
        ["gps_lat", "latitude", "lat", "gps_latitude"]
      )
    : -1;
  const lonIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.gps_lon_column,
        ["gps_lon", "gps_lng", "longitude", "lon", "lng", "gps_longitude"]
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

  // Kobo geopoint questions can have any name; spot them by their values
  if (
    allowFarmerFields &&
    gpsCoordIdx === -1 &&
    !(latIdx !== -1 && lonIdx !== -1) &&
    mappingOverrides.gps_column !== "__none__"
  ) {
    gpsCoordIdx = sniffGeopointColumn(headers, rows);
  }

  const countryIdx = findColumnIndex(
    headers,
    normalizedHeaders,
    mappingOverrides.country_column,
    ["country", "country_name", "nation"]
  );
  const stateIdx = findColumnIndex(
    headers,
    normalizedHeaders,
    mappingOverrides.state_column,
    ["state", "state_name", "county", "county_name", "region", "province", "admin1"]
  );
  const lgaIdx = findColumnIndex(
    headers,
    normalizedHeaders,
    mappingOverrides.lga_column,
    ["lga", "lga_name", "local_government", "local_government_area", "sub_county", "subcounty", "sub_county_name", "district", "admin2"]
  );

  const startIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.start_column,
        ["start", "starttime", "start_time", "interview_start"]
      )
    : -1;
  const endIdx = allowFarmerFields
    ? findColumnIndex(
        headers,
        normalizedHeaders,
        mappingOverrides.end_column,
        ["end", "endtime", "end_time", "interview_end"]
      )
    : -1;

  const uniqueKeyNorm = normalizeHeader(matchedColumnHeader);
  const uniqueKeyIsAgentCol =
    allowAgents &&
    /^(agent_id|agent_email|agent_phone|fba_id|fba_email|fba_phone|enumerator_id|enumerator_email|enumerator_phone|interviewer_id)$/.test(
      uniqueKeyNorm
    );
  const trackAgents =
    allowAgents &&
    (agentIdIdx !== -1 ||
      agentNameIdx !== -1 ||
      agentContactIdx !== -1 ||
      uniqueKeyIsAgentCol ||
      resolvedScope === "agent");

  // Generic Pre-Analysis column type detection across any dataset
  const genericNumericCols = [];
  const genericDateCols = [];
  const genericEmailCols = [];
  if (!isFieldMode) {
    const reservedIdxs = new Set(
      [uniqueKeyIdx, phoneIdx, emailIdx, dateIdx, plotIdx, yieldIdx, ageIdx].filter(
        (i) => i !== -1
      )
    );
    for (let c = 0; c < headers.length; c += 1) {
      if (reservedIdxs.has(c)) continue;
      let nonBlank = 0;
      let numHits = 0;
      let dateHits = 0;
      let emailHits = 0;
      for (let r = 0; r < rows.length; r += 1) {
        const raw = String(rows[r][c] ?? "").trim();
        if (!raw) continue;
        nonBlank += 1;
        if (raw.includes("@")) {
          emailHits += 1;
        } else if (!/^0\d+$/.test(raw) && !Number.isNaN(Number(raw))) {
          numHits += 1;
        } else if (readDate(raw)) {
          dateHits += 1;
        }
      }
      if (nonBlank < 3) continue;
      const headerLabel = headers[c] || `Column ${c + 1}`;
      if (emailHits / nonBlank >= 0.6) {
        genericEmailCols.push({ idx: c, header: headerLabel });
      } else if (numHits / nonBlank >= 0.8) {
        genericNumericCols.push({ idx: c, header: headerLabel });
      } else if (dateHits / nonBlank >= 0.7) {
        genericDateCols.push({ idx: c, header: headerLabel });
      }
    }
  }

  const hasValidityChecks =
    phoneIdx !== -1 ||
    emailIdx !== -1 ||
    agentContactIdx !== -1 ||
    canonicalUniqueKey === "farmer_phone" ||
    canonicalUniqueKey === "email" ||
    plotIdx !== -1 ||
    yieldIdx !== -1 ||
    ageIdx !== -1 ||
    farmerNameIdx !== -1 ||
    (!isFieldMode &&
      (genericNumericCols.length > 0 ||
        genericDateCols.length > 0 ||
        genericEmailCols.length > 0));
  const hasConsistencyChecks = plotIdx !== -1 || yieldIdx !== -1 || ageIdx !== -1;
  const hasBehaviourTimes =
    isFieldMode && (durationIdx !== -1 || startIdx !== -1 || endIdx !== -1);
  const effectivePreAnalysisDateIdx =
    !isFieldMode && dateIdx === -1 && genericDateCols.length > 0
      ? genericDateCols[0].idx
      : dateIdx;
  const hasTimelinessChecks =
    (isFieldMode && (dateIdx !== -1 || hasBehaviourTimes)) ||
    (!isFieldMode && effectivePreAnalysisDateIdx !== -1);

  const questionCount = countQuestions(headers);
  const customMinSeconds = Number(minInterviewSeconds);
  const hasCustomMin = Number.isFinite(customMinSeconds) && customMinSeconds > 0;
  const resolvedMinSeconds = hasCustomMin
    ? Math.round(customMinSeconds)
    : autoMinInterviewSeconds(headers);

  const agentKeyOf = (row) => {
    const rawAgentId = agentIdIdx !== -1 ? String(row[agentIdIdx] || "").trim() : "";
    const name = agentNameIdx !== -1 ? String(row[agentNameIdx] || "").trim() : "";
    const contact = agentContactIdx !== -1 ? String(row[agentContactIdx] || "").trim() : "";
    const fallback = uniqueKeyIsAgentCol ? String(row[uniqueKeyIdx] || "").trim() : "";
    return trackAgents
      ? rawAgentId || name || contact || fallback || "Missing Agent ID"
      : "Dataset";
  };

  const behaviour = hasBehaviourTimes
    ? analyseFieldBehaviour({
        rows,
        startIdx,
        endIdx,
        durationIdx,
        agentKeyOf,
        trackAgents,
        minSeconds: resolvedMinSeconds,
      })
    : null;

  const geoOf = (row) => {
    let p = null;
    if (gpsCoordIdx !== -1) {
      p = parseGpsCoordinatePair(row[gpsCoordIdx]);
    } else if (latIdx !== -1 && lonIdx !== -1) {
      const lat = Number(String(row[latIdx] ?? "").trim());
      const lon = Number(String(row[lonIdx] ?? "").trim());
      if (String(row[latIdx] ?? "").trim() !== "" && !Number.isNaN(lat) && !Number.isNaN(lon)) {
        p = { invalid: false, lat, lon };
      }
    }
    if (!p || p.invalid) return null;
    if (Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180 || (p.lat === 0 && p.lon === 0)) return null;
    return p;
  };

  const activePhoneIdx =
    phoneIdx !== -1
      ? phoneIdx
      : canonicalUniqueKey === "farmer_phone"
        ? uniqueKeyIdx
        : -1;
  const agentContactIsPhone =
    agentContactIdx !== -1 &&
    rows.slice(0, 50).some((row) => /\d{6,}/.test(String(row[agentContactIdx] ?? "").replace(/\D/g, "")));
  const headerPhoneIdxs = headers
    .map((h, i) => (/(phone|mobile|tel|whatsapp|gsm)/i.test(String(h || "")) ? i : -1))
    .filter((i) => i !== -1);
  const phoneIdxs = [activePhoneIdx, agentContactIsPhone ? agentContactIdx : -1, ...headerPhoneIdxs].filter(
    (i, k, arr) => i !== -1 && arr.indexOf(i) === k
  );
  const dateIdxs = [dateIdx, ...genericDateCols.map((c) => c.idx)].filter(
    (i, k, arr) => i !== -1 && arr.indexOf(i) === k
  );
  const emailIdxs = [emailIdx, ...genericEmailCols.map((c) => c.idx)].filter(
    (i, k, arr) => i !== -1 && arr.indexOf(i) === k
  );
  const numericIdxs = [plotIdx, yieldIdx, ageIdx, ...genericNumericCols.map((c) => c.idx)].filter(
    (i, k, arr) => i !== -1 && arr.indexOf(i) === k
  );
  const hasGpsColumns = gpsCoordIdx !== -1 || (latIdx !== -1 && lonIdx !== -1);
  const analysis = analyseData({
    headers,
    rows,
    countryIdx,
    stateIdx,
    lgaIdx,
    phoneIdxs,
    dateIdx,
    dateIdxs,
    emailIdxs,
    numericIdxs,
    geoOf: hasGpsColumns ? geoOf : null,
    fallbackCountries,
    skipIdxs: [
      gpsCoordIdx,
      latIdx,
      lonIdx,
      gpsAccIdx,
      startIdx,
      endIdx,
      durationIdx,
      uniqueKeyIdx,
    ],
  });
  const phoneVerdictAt = (idx, r) => analysis.phoneVerdicts.get(idx)?.[r] || null;

  const hasLocation = isFieldMode && (gpsCoordIdx !== -1 || (latIdx !== -1 && lonIdx !== -1));
  const locatedPoints = [];
  if (hasLocation) {
    for (let r = 0; r < rows.length; r += 1) {
      const g = geoOf(rows[r]);
      if (!g) continue;
      locatedPoints.push({
        r,
        agent: agentKeyOf(rows[r]),
        lat: g.lat,
        lon: g.lon,
        start: startIdx !== -1 ? parseInterviewTime(rows[r][startIdx]) : null,
        end: endIdx !== -1 ? parseInterviewTime(rows[r][endIdx]) : null,
      });
    }
  }
  const geo = hasLocation ? analyseLocations({ points: locatedPoints, trackAgents }) : null;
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
      const areaIdx = analysis.rowAreas[r];
      if (areaIdx !== -1) {
        if (!agentRec.area_counts) agentRec.area_counts = new Map();
        agentRec.area_counts.set(areaIdx, (agentRec.area_counts.get(areaIdx) || 0) + 1);
      }
      if (!agentRec.agent_contact && agentContactVal) {
        agentRec.agent_contact = agentContactVal;
      }
      if (!agentRec.agent_name && agentName) {
        agentRec.agent_name = agentName;
      }
    }

    const rawUniqueVal =
      isFullRowDuplicateMode || uniqueKeyIdx === -1
        ? `Row ${rowNumber}`
        : String(row[uniqueKeyIdx] || "").trim();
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
      if (activePhoneIdx !== -1) {
        const phoneVal = String(row[activePhoneIdx] ?? "").trim();
        const verdict = phoneVerdictAt(activePhoneIdx, r);
        if (phoneVal !== "" && verdict?.status === "invalid") {
          validityIssues.push(`Phone "${phoneVal}" is not a real number: ${verdict.reason}.`);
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
          } else {
            const verdict = phoneVerdictAt(agentContactIdx, r);
            const bad = verdict ? verdict.status === "invalid" : !isValidPhoneNumber(acVal);
            if (bad) {
              validityIssues.push(
                `Agent phone "${acVal}" is not a real number${verdict?.reason ? `: ${verdict.reason}` : ""}.`
              );
            }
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
      if (!isFieldMode) {
        for (const col of genericNumericCols) {
          const rawNum = String(row[col.idx] ?? "").trim();
          if (rawNum !== "" && (Number.isNaN(Number(rawNum)) || /^0\d+$/.test(rawNum))) {
            validityIssues.push(`"${col.header}" has non-numeric value "${rawNum}".`);
          }
        }
        for (const col of genericDateCols) {
          const rawDt = String(row[col.idx] ?? "").trim();
          if (rawDt !== "" && !readDate(rawDt)) {
            validityIssues.push(`"${col.header}" has invalid date "${rawDt}".`);
          }
        }
        for (const col of genericEmailCols) {
          const rawEm = String(row[col.idx] ?? "").trim();
          if (rawEm !== "" && !isValidEmail(rawEm)) {
            validityIssues.push(`"${col.header}" has invalid email "${rawEm}".`);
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
    if (isFullRowDuplicateMode) {
      const hasAnyCell = row.some((v) => String(v ?? "").trim() !== "");
      const fullRowKey = row
        .map((v) => String(v ?? "").trim().toLowerCase())
        .join("\u0001");
      if (!hasAnyCell) {
        addFlag(
          "integrity",
          "BLANK_UNIQUE_KEY",
          `Row ${rowNumber} is completely blank.`
        );
      } else if (seenKeys.has(fullRowKey)) {
        const firstRow = seenKeys.get(fullRowKey);
        addFlag(
          "integrity",
          "DUPLICATE_KEY",
          `Duplicate row (exact match with row ${firstRow}).`
        );
      } else {
        seenKeys.set(fullRowKey, rowNumber);
        integrityPassed += 1;
      }
    } else {
      const keyVerdict =
        canonicalUniqueKey === "farmer_phone" ? phoneVerdictAt(uniqueKeyIdx, r) : null;
      const normKey =
        keyVerdict && (keyVerdict.status === "valid" || keyVerdict.status === "untidy")
          ? keyVerdict.clean
          : normalizeUniqueKeyValue(rawUniqueVal, canonicalUniqueKey);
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
    }

    // 5. Timeliness (when mapped in Field Survey, or when a date column is mapped/detected in Pre-Analysis)
    if (hasTimelinessChecks) {
      const timeIssues = [];
      const activeDateColIdx = isFieldMode ? dateIdx : effectivePreAnalysisDateIdx;
      if (activeDateColIdx !== -1) {
        const rawDate = String(row[activeDateColIdx] ?? "").trim();
        if (rawDate !== "") {
          const readable =
            activeDateColIdx === dateIdx ? analysis.rowDates?.[r] : readDate(rawDate);
          const parsedMs = readable ? readable.ms : Date.parse(rawDate);
          if (Number.isNaN(parsedMs)) {
            timeIssues.push(`Date "${rawDate}" is not a valid date.`);
          } else if (parsedMs > nowPlusOneDay) {
            timeIssues.push(`Date "${rawDate}" is dated in the future.`);
          }
        }
      }
      const behaviourIssues = behaviour?.rowIssues.get(r) || [];
      if (timeIssues.length === 0 && behaviourIssues.length === 0) {
        timelinessPassed += 1;
      } else {
        if (timeIssues.length > 0) {
          addFlag("timeliness", "TIMELINESS_FLAG", timeIssues.join(" "));
        }
        for (const issue of behaviourIssues) {
          addFlag("timeliness", issue.code, issue.message);
        }
      }
    }

    // 6. Accuracy (when GPS mapped in Field Survey)
    if (hasAccuracyChecks) {
      const accIssues = [];
      const rowCc = analysis.rowCountry[r];
      const outsideCountry = (lat, lon) => {
        if (!rowCc) return false;
        const b = COUNTRIES[rowCc].bounds;
        return lat < b.minLat || lat > b.maxLat || lon < b.minLon || lon > b.maxLon;
      };
      if (gpsCoordIdx !== -1) {
        const parsedGps = parseGpsCoordinatePair(row[gpsCoordIdx]);
        if (parsedGps) {
          if (parsedGps.invalid) {
            accIssues.push(
              `GPS coordinates "${parsedGps.raw}" are not valid decimal degrees.`
            );
          } else if (outsideCountry(parsedGps.lat, parsedGps.lon)) {
            accIssues.push(
              `GPS coordinates (${parsedGps.lat}, ${parsedGps.lon}) fall outside ${COUNTRIES[rowCc].name}.`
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
          } else if (outsideCountry(lat, lon)) {
            accIssues.push(
              `GPS coordinates (${rawLat}, ${rawLon}) fall outside ${COUNTRIES[rowCc].name}.`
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
      const geoIssues = geo?.rowIssues.get(r) || [];
      if (accIssues.length === 0 && geoIssues.length === 0) {
        accuracyPassed += 1;
      } else {
        if (accIssues.length > 0) {
          addFlag("accuracy", "FIELD_ACCURACY_FLAG", accIssues.join(" "));
        }
        for (const issue of geoIssues) {
          addFlag("accuracy", issue.code, issue.message);
        }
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
      formula_label: isFullRowDuplicateMode
        ? "Unique rows / Total rows x 100"
        : `Unique "${matchedColumnHeader}" rows / Total rows x 100`,
    },
    hasTimelinessChecks
      ? {
          dimension_name: "timeliness",
          is_applicable: true,
          passed_count: timelinessPassed,
          total_count: totalRows,
          score_pct: pct(timelinessPassed, totalRows),
          formula_label: "Rows with valid dates and normal interview timing / Total rows x 100",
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
          formula_label: "Rows with valid GPS and normal field locations / Total rows x 100",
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
          const fb = behaviour?.perAgent.get(a.agent_id);
          const loc = geo?.perAgent.get(a.agent_id);
          let homeArea = null;
          if (a.area_counts) {
            let best = -1;
            let bestN = 0;
            for (const [idx, n] of a.area_counts) {
              if (n > bestN) {
                best = idx;
                bestN = n;
              }
            }
            if (best !== -1) homeArea = best;
          }
          return {
            agent_id: a.agent_id,
            agent_name: a.agent_name,
            agent_contact: a.agent_contact || null,
            home_area: homeArea,
            field_behaviour:
              fb || loc
                ? {
                    interviews: a.total_rows,
                    timed: fb ? fb.timed : 0,
                    median_seconds:
                      fb && fb.durations.length > 0 ? Math.round(median(fb.durations)) : null,
                    too_fast: fb ? fb.too_fast : 0,
                    back_to_back: fb ? fb.back_to_back : 0,
                    overlaps: fb ? fb.overlaps : 0,
                    odd_hours: fb ? fb.odd_hours : 0,
                    located: loc ? loc.located : 0,
                    same_spot: loc ? loc.same_spot : 0,
                    same_spot_share: loc ? loc.same_spot_share : 0,
                    duplicate_coords: loc ? loc.duplicate_coords : 0,
                    impossible_travel: loc ? loc.impossible_travel : 0,
                  }
                : null,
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
    field_behaviour:
      behaviour || geo
        ? (() => {
            const timing = behaviour ? Array.from(behaviour.perAgent.values()) : [];
            const places = geo ? Array.from(geo.perAgent.values()) : [];
            const sum = (list, k) => list.reduce((n, a) => n + a[k], 0);
            const durations = timing.flatMap((a) => a.durations);
            return {
              available: true,
              has_timing: Boolean(behaviour),
              has_location: Boolean(geo),
              question_count: questionCount,
              seconds_per_question: SECONDS_PER_QUESTION,
              min_seconds: resolvedMinSeconds,
              min_source: hasCustomMin ? "custom" : "auto",
              has_start_end: startIdx !== -1 && endIdx !== -1,
              interviews: totalRows,
              timed: durations.length,
              median_seconds: durations.length ? Math.round(median(durations)) : null,
              too_fast: sum(timing, "too_fast"),
              back_to_back: sum(timing, "back_to_back"),
              overlaps: sum(timing, "overlaps"),
              odd_hours: sum(timing, "odd_hours"),
              located: sum(places, "located"),
              same_spot: sum(places, "same_spot"),
              duplicate_coords: sum(places, "duplicate_coords"),
              impossible_travel: sum(places, "impossible_travel"),
              same_spot_radius_m: SAME_SPOT_RADIUS_M,
              same_spot_share_pct: Math.round(SAME_SPOT_SHARE * 100),
              travel_max_kmh: TRAVEL_MAX_KMH,
            };
          })()
        : { available: false },
    // One entry per located response, for the map. Short keys keep it small.
    field_points: (() => {
      if (!geo) return [];
      const step = Math.max(1, Math.ceil(locatedPoints.length / MAX_MAP_POINTS));
      const out = [];
      for (let i = 0; i < locatedPoints.length; i += step) {
        const p = locatedPoints[i];
        const codes = [
          ...(behaviour?.rowIssues.get(p.r) || []),
          ...(geo.rowIssues.get(p.r) || []),
        ].map((x) => x.code);
        const rawStart = startIdx !== -1 ? String(rows[p.r][startIdx] ?? "").trim() : "";
        const startText = rawStart ? rawStart.replace("T", " ").slice(0, 16) : null;
        const dur =
          p.start && p.end && p.end.ms >= p.start.ms
            ? Math.round((p.end.ms - p.start.ms) / 1000)
            : null;
        const areaIdx = analysis.rowAreas[p.r];
        const areaObj = areaIdx !== -1 ? analysis.areas[areaIdx] : null;
        const rowKey =
          uniqueKeyIdx !== -1 ? String(rows[p.r]?.[uniqueKeyIdx] ?? "").trim() : "";
        out.push({
          r: p.r + 2,
          a: p.agent,
          la: Number(p.lat.toFixed(6)),
          lo: Number(p.lon.toFixed(6)),
          t: startText,
          d: dur,
          f: Array.from(new Set(codes)),
          ...(rowKey ? { k: rowKey } : {}),
          ...(areaObj?.c ? { c: areaObj.c } : {}),
          ...(areaObj?.s ? { s: areaObj.s } : {}),
        });
      }
      return out;
    })(),
    gps_detected_column: gpsCoordIdx !== -1 ? headers[gpsCoordIdx] : null,
    country_column: countryIdx !== -1 ? headers[countryIdx] : null,
    state_column: stateIdx !== -1 ? headers[stateIdx] : null,
    lga_column: lgaIdx !== -1 ? headers[lgaIdx] : null,
    fallback_countries: (fallbackCountries || []).filter((c) => COUNTRIES[c]),
    location: analysis.location,
    // Area dictionary [{ c, s, l }] and each row's index into it (-1 = unknown)
    areas: analysis.areas,
    row_areas: analysis.rowAreas,
    // Desk fixes for the clean-up guide. They never count against agents.
    cleanup: analysis.cleanup,
    cleanup_rules: Array.isArray(cleanupRules) ? cleanupRules : [],
    cleanup_applied: appliedFixes.changed,
    cleanup_log: Array.isArray(cleanupLog) ? cleanupLog.slice(-50) : [],
    start_column: startIdx !== -1 ? headers[startIdx] : null,
    end_column: endIdx !== -1 ? headers[endIdx] : null,
    duration_column: durationIdx !== -1 ? headers[durationIdx] : null,
    headers,
    unique_key_column: matchedColumnHeader,
    unique_key_mode: isFullRowDuplicateMode ? "full_row" : "column",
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
      unique_key_field: isFullRowDuplicateMode ? "farmer_id" : canonicalUniqueKey,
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

/** Settings saved with a check that must be reused every time it is scored again. */
export function savedRunOptions(mapping = {}) {
  return {
    passMark: Number(mapping.pass_mark) === 98 ? 98 : 95,
    minInterviewSeconds:
      mapping.field_behaviour?.min_source === "custom" ? mapping.field_behaviour.min_seconds : null,
    fallbackCountries: Array.isArray(mapping.fallback_countries) ? mapping.fallback_countries : [],
    cleanupRules: Array.isArray(mapping.cleanup_rules) ? mapping.cleanup_rules : [],
    cleanupLog: Array.isArray(mapping.cleanup_log) ? mapping.cleanup_log : [],
  };
}
