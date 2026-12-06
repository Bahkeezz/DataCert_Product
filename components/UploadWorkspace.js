"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { loadAuditDraft, saveAuditDraft } from "../lib/draft-storage";

const CATEGORY_TILES = [
  {
    id: "forms",
    label: "Forms",
    subtitle: "KoboToolbox, Google, Zoho",
    defaultPlatform: "kobotoolbox_api",
    icon: "forms",
  },
  {
    id: "online_sheets",
    label: "Online Sheets",
    subtitle: "Google Sheets, Zoho Sheet",
    defaultPlatform: "google_sheets",
    icon: "online_sheets",
  },
  {
    id: "warehouse",
    label: "Database / Warehouse",
    subtitle: "Amazon Athena & SQL",
    defaultPlatform: "athena",
    icon: "warehouse",
  },
  {
    id: "local_file",
    label: "Upload File (CSV / Excel)",
    subtitle: "Local .csv or .xlsx",
    defaultPlatform: "excel_csv",
    icon: "upload",
  },
];

const FORMS_PLATFORMS = [
  { value: "kobotoolbox_api", label: "KoboToolbox" },
  { value: "google_forms", label: "Google Forms" },
  { value: "zoho_forms", label: "Zoho Forms" },
];

const SHEETS_PLATFORMS = [
  { value: "google_sheets", label: "Google Sheets" },
  { value: "zoho_sheet", label: "Zoho Sheet" },
];

const WAREHOUSE_PROVIDERS = [
  { value: "athena", label: "Amazon Athena" },
];

const ATHENA_REGIONS = [
  { value: "us-east-1", label: "US East (N. Virginia) - us-east-1" },
  { value: "us-west-2", label: "US West (Oregon) - us-west-2" },
  { value: "eu-west-1", label: "Europe (Ireland) - eu-west-1" },
  { value: "eu-central-1", label: "Europe (Frankfurt) - eu-central-1" },
  { value: "af-south-1", label: "Africa (Cape Town) - af-south-1" },
  { value: "ap-southeast-1", label: "Asia Pacific (Singapore) - ap-southeast-1" },
  { value: "__custom__", label: "Custom AWS Region..." },
];

const SOURCE_LABELS = {
  kobotoolbox_api: "KoboToolbox (Live API)",
  google_forms: "Google Forms (Linked Sheet)",
  google_sheets: "Google Sheets (Live URL)",
  zoho_forms: "Zoho Forms (Live API / Link)",
  zoho_sheet: "Zoho Sheet (Live URL)",
  athena: "Amazon Athena (Live Warehouse Query)",
  excel_csv: "Upload File (CSV / Excel)",
};

function categoryFromPlatform(platform) {
  if (
    platform === "kobotoolbox_api" ||
    platform === "kobotoolbox_export" ||
    platform === "google_forms" ||
    platform === "zoho_forms"
  ) {
    return "forms";
  }
  if (platform === "google_sheets" || platform === "zoho_sheet") {
    return "online_sheets";
  }
  if (platform === "athena") {
    return "warehouse";
  }
  return "local_file";
}

function CategoryTileIcon({ kind }) {
  const props = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  if (kind === "forms") {
    return (
      <svg {...props}>
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="M9 10l2 2 4-4" />
        <line x1="8" y1="16" x2="16" y2="16" />
      </svg>
    );
  }
  if (kind === "online_sheets") {
    return (
      <svg {...props}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <line x1="3" y1="10" x2="21" y2="10" />
        <line x1="9" y1="10" x2="9" y2="20" />
      </svg>
    );
  }
  if (kind === "warehouse") {
    return (
      <svg {...props}>
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
        <path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

function MaskedTokenInput({
  id,
  name,
  label,
  value,
  onChange,
  placeholder,
  disabled,
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="field-group">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <div className="password-input-wrap">
        <input
          id={id}
          name={name || id}
          type={visible ? "text" : "password"}
          className="saas-input password-input-padded"
          placeholder={placeholder}
          autoComplete="off"
          value={value}
          onChange={onChange}
          disabled={disabled}
        />
        <button
          type="button"
          className="password-toggle-btn"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          aria-pressed={visible}
          disabled={disabled}
        >
          {visible ? (
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
              <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
              <line x1="1" y1="1" x2="23" y2="23" />
            </svg>
          ) : (
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}

const ENTITY_SCOPES = [
  { value: "farmer", label: "Farmer Dataset" },
  { value: "agent", label: "Agent (FBA) Dataset" },
  { value: "field_survey_both", label: "Field Survey (Agents + Farmers)" },
];

const AUTO_KEY_PRIORITY = [
  "farmer_phone",
  "phone",
  "phone_number",
  "mobile",
  "farmer_id",
  "agent_id",
  "id",
  "_id",
  "respondent_id",
  "beneficiary_id",
  "email",
  "email_address",
];

function norm(s) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function parseFirstCsvHeaderLine(text) {
  const clean = String(text || "").replace(/^\uFEFF/, "");
  const headers = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      headers.push(current.trim());
      current = "";
    } else if (ch === "\r" || ch === "\n") {
      if (current.trim() || headers.length > 0) {
        headers.push(current.trim());
        break;
      }
    } else {
      current += ch;
    }
  }

  if (headers.length === 0 && current.trim()) {
    headers.push(current.trim());
  }

  return headers.filter((h) => h.length > 0);
}

function autoDetectMapping(columns) {
  const findMatch = (aliases) => {
    for (const alias of aliases) {
      const found = columns.find((c) => norm(c) === alias);
      if (found) return found;
    }
    return "__none__";
  };

  const uniqueMatch = (() => {
    for (const alias of AUTO_KEY_PRIORITY) {
      const found = columns.find((c) => norm(c) === alias);
      if (found) return found;
    }
    return "";
  })();

  const latMatch = findMatch(["gps_lat", "latitude", "lat"]);
  const lonMatch = findMatch(["gps_lon", "gps_lng", "longitude", "lon", "lng"]);
  const singleGpsMatch = findMatch([
    "gps",
    "gps_coordinates",
    "coordinates",
    "location",
    "geopoint",
    "farm_gps",
  ]);
  const detectedGpsMode =
    latMatch !== "__none__" && lonMatch !== "__none__" ? "lat_lon" : "single";

  return {
    gpsMode: detectedGpsMode,
    mapping: {
      unique_key_column: uniqueMatch,
      farmer_name_column: findMatch([
        "farmer_name",
        "respondent_name",
        "beneficiary_name",
        "full_name",
      ]),
      phone_column: findMatch([
        "farmer_phone",
        "phone",
        "phone_number",
        "mobile",
        "telephone",
      ]),
      gps_column: singleGpsMatch,
      gps_lat_column: latMatch,
      gps_lon_column: lonMatch,
      plot_size_column: findMatch([
        "plot_size_ha",
        "plot_size",
        "farm_size_ha",
        "farm_size",
        "hectares",
        "land_size",
      ]),
      date_column: findMatch([
        "survey_date",
        "_submission_time",
        "submission_date",
        "interview_date",
        "timestamp",
        "date",
      ]),
      agent_id_column: findMatch([
        "agent_id",
        "fba_id",
        "enumerator_id",
        "collector_id",
        "staff_id",
      ]),
      agent_name_column: findMatch([
        "agent_name",
        "fba_name",
        "enumerator_name",
        "collector_name",
      ]),
      agent_contact_column: findMatch([
        "agent_phone",
        "agent_email",
        "fba_phone",
        "fba_email",
        "enumerator_email",
      ]),
    },
  };
}

const EMPTY_MAPPING = {
  unique_key_column: "",
  farmer_name_column: "__none__",
  phone_column: "__none__",
  gps_column: "__none__",
  gps_lat_column: "__none__",
  gps_lon_column: "__none__",
  plot_size_column: "__none__",
  date_column: "__none__",
  agent_id_column: "__none__",
  agent_name_column: "__none__",
  agent_contact_column: "__none__",
};

export default function UploadWorkspace() {
  const router = useRouter();

  const [sourceCategory, setSourceCategory] = useState("forms");
  const [sourcePlatform, setSourcePlatform] = useState("kobotoolbox_api");

  // Local CSV/Excel upload state
  const [selectedFile, setSelectedFile] = useState(null);
  const [worksheetNames, setWorksheetNames] = useState([]);
  const [selectedSheet, setSelectedSheet] = useState("");
  const [isInspectingFile, setIsInspectingFile] = useState(false);

  // Common mapping / config state
  const [detectedColumns, setDetectedColumns] = useState([]);
  const [entityScope, setEntityScope] = useState("field_survey_both");
  const [gpsMode, setGpsMode] = useState("single");
  const [columnMapping, setColumnMapping] = useState(EMPTY_MAPPING);

  const [projectName, setProjectName] = useState("");
  const [checkPurpose, setCheckPurpose] = useState("field_survey");
  const [scoringMode, setScoringMode] = useState("weighted");

  const [savedMappings, setSavedMappings] = useState([]);
  const [selectedSavedTemplate, setSelectedSavedTemplate] = useState("");
  const [templateName, setTemplateName] = useState("");

  // KoboToolbox Live API state
  const [koboServerUrl, setKoboServerUrl] = useState("https://kf.kobotoolbox.org");
  const [koboApiToken, setKoboApiToken] = useState("");
  const [koboAssets, setKoboAssets] = useState([]);
  const [isLoadingKoboAssets, setIsLoadingKoboAssets] = useState(false);
  const [koboAssetUid, setKoboAssetUid] = useState("");
  const [koboPreviewInfo, setKoboPreviewInfo] = useState("");
  const [isFetchingKobo, setIsFetchingKobo] = useState(false);

  // Live Links state (Google Forms response sheet, Zoho Forms, Google Sheets, Zoho Sheet)
  const [liveUrl, setLiveUrl] = useState("");
  const [liveToken, setLiveToken] = useState("");
  const [liveSheets, setLiveSheets] = useState([]);
  const [liveSelectedSheet, setLiveSelectedSheet] = useState("");
  const [livePreviewInfo, setLivePreviewInfo] = useState("");
  const [isFetchingLiveLink, setIsFetchingLiveLink] = useState(false);

  // Amazon Athena Live Connector state (credentials stay in memory only)
  const [athenaRegionPreset, setAthenaRegionPreset] = useState("us-east-1");
  const [athenaCustomRegion, setAthenaCustomRegion] = useState("");
  const [athenaOutputLocation, setAthenaOutputLocation] = useState("");
  const [athenaAccessKeyId, setAthenaAccessKeyId] = useState("");
  const [athenaSecretAccessKey, setAthenaSecretAccessKey] = useState("");
  const [athenaDatabases, setAthenaDatabases] = useState([]);
  const [athenaDatabase, setAthenaDatabase] = useState("");
  const [athenaTables, setAthenaTables] = useState([]);
  const [athenaTable, setAthenaTable] = useState("");
  const [isLoadingAthenaDbs, setIsLoadingAthenaDbs] = useState(false);
  const [isLoadingAthenaTables, setIsLoadingAthenaTables] = useState(false);
  const [isPreviewingAthena, setIsPreviewingAthena] = useState(false);
  const [athenaPreviewInfo, setAthenaPreviewInfo] = useState("");

  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [draftNotice, setDraftNotice] = useState("");
  const [currentStep, setCurrentStep] = useState(1);

  const fileInputRef = useRef(null);

  const isKoboLive = sourcePlatform === "kobotoolbox_api";
  const isLiveLink = ["google_forms", "google_sheets", "zoho_forms", "zoho_sheet"].includes(
    sourcePlatform
  );
  const isAthenaLive = sourcePlatform === "athena";
  const isLocalUpload = sourceCategory === "local_file";

  const resolvedAthenaRegion =
    athenaRegionPreset === "__custom__"
      ? athenaCustomRegion.trim()
      : athenaRegionPreset;

  const hasDetectedHeaders = detectedColumns.length > 0;
  const canOpenStep2 =
    hasDetectedHeaders &&
    !isInspectingFile &&
    !isFetchingKobo &&
    !isFetchingLiveLink &&
    !isPreviewingAthena;
  const canOpenStep3 =
    canOpenStep2 && Boolean(columnMapping.unique_key_column);

  const showFarmerFields =
    entityScope === "farmer" || entityScope === "field_survey_both";
  const showAgentFields =
    entityScope === "agent" || entityScope === "field_survey_both";

  useEffect(() => {
    let cancelled = false;

    async function init() {
      try {
        const res = await fetch("/api/dqa-runs", { cache: "no-store" });
        if (res.status === 401) {
          window.location.assign("/login");
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (!cancelled) {
            setSavedMappings(data.savedMappings || []);
          }
        }
      } catch {
        // Ignore template load errors
      }

      const params = new URLSearchParams(window.location.search);
      if (params.get("editDraft") === "1") {
        const draft = await loadAuditDraft();
        if (!cancelled && draft && draft.detectedColumns?.length > 0) {
          const restoredPlatform =
            draft.sourcePlatform === "kobotoolbox_export"
              ? "excel_csv"
              : draft.sourcePlatform || "excel_csv";
          setSourcePlatform(restoredPlatform);
          setSourceCategory(categoryFromPlatform(restoredPlatform));
          setProjectName(draft.projectName || "");
          setCheckPurpose(draft.checkPurpose || "field_survey");
          setScoringMode(draft.scoringMode || "weighted");
          setEntityScope(draft.entityScope || "field_survey_both");
          setWorksheetNames(draft.worksheetNames || []);
          setSelectedSheet(draft.selectedSheet || "");
          setDetectedColumns(draft.detectedColumns || []);
          setColumnMapping({ ...EMPTY_MAPPING, ...(draft.columnMapping || {}) });
          setGpsMode(draft.gpsMode || "single");
          setTemplateName(draft.templateName || "");
          setKoboServerUrl(draft.koboServerUrl || "https://kf.kobotoolbox.org");
          setKoboAssetUid(draft.koboAssetUid || "");
          setKoboPreviewInfo(draft.koboPreviewInfo || "");
          setLiveUrl(draft.liveUrl || "");
          setLiveSheets(draft.liveSheets || []);
          setLiveSelectedSheet(draft.liveSelectedSheet || "");
          setLivePreviewInfo(draft.livePreviewInfo || "");
          setCurrentStep(2);
          if (draft.file) {
            setSelectedFile(draft.file);
            setDraftNotice(
              `Restored "${draft.file.name}" and your column mappings. Adjust any setting below and run DQA.`
            );
          } else if (draft.koboAssetUid) {
            setDraftNotice(
              "Restored your Kobo settings and column mappings. Re-enter your API Token to pull and re-run."
            );
          } else if (draft.liveUrl) {
            setDraftNotice(
              "Restored your live sheet/form link and column mappings."
            );
          }
        }
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, []);

  function resetDetectedState() {
    setDetectedColumns([]);
    setColumnMapping(EMPTY_MAPPING);
    setKoboPreviewInfo("");
    setLivePreviewInfo("");
    setLiveSheets([]);
    setLiveSelectedSheet("");
    setAthenaPreviewInfo("");
    setErrorMessage("");
    setDraftNotice("");
  }

  function handleSelectCategory(catTile) {
    setSourceCategory(catTile.id);
    setSourcePlatform(catTile.defaultPlatform);
    setCurrentStep(1);
    resetDetectedState();
  }

  function handleSelectPlatformPill(nextPlatform) {
    setSourcePlatform(nextPlatform);
    setCurrentStep(1);
    resetDetectedState();
  }

  function applyDetectedHeaders(cols, fileNameForDefault = "") {
    const auto = autoDetectMapping(cols);
    setDetectedColumns(cols);
    setGpsMode(auto.gpsMode);
    setColumnMapping(auto.mapping);

    if (
      auto.mapping.agent_id_column !== "__none__" ||
      auto.mapping.agent_name_column !== "__none__"
    ) {
      if (
        auto.mapping.phone_column !== "__none__" ||
        auto.mapping.plot_size_column !== "__none__" ||
        auto.mapping.farmer_name_column !== "__none__"
      ) {
        setEntityScope("field_survey_both");
      } else {
        setEntityScope("agent");
      }
    } else {
      setEntityScope("farmer");
    }

    if (fileNameForDefault && !projectName.trim()) {
      setProjectName(
        fileNameForDefault.replace(/\.(csv|xlsx)$/i, "").replace(/[_-]+/g, " ")
      );
    }
  }

  async function inspectSelectedFile(file, requestedSheet = "") {
    setErrorMessage("");
    setDraftNotice("");
    setSelectedFile(file);

    if (!file) {
      setWorksheetNames([]);
      setSelectedSheet("");
      setDetectedColumns([]);
      setColumnMapping(EMPTY_MAPPING);
      return;
    }

    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".xlsx")) {
      setWorksheetNames([]);
      setSelectedSheet("");
      setDetectedColumns([]);
      setErrorMessage(
        `File "${file.name}" is not supported. Upload a .csv or .xlsx file.`
      );
      return;
    }

    if (file.size === 0) {
      setWorksheetNames([]);
      setSelectedSheet("");
      setDetectedColumns([]);
      setErrorMessage(
        `File "${file.name}" is empty (0 bytes). Upload a file containing headers and rows.`
      );
      return;
    }

    if (lower.endsWith(".csv")) {
      try {
        const sliceText = await file.slice(0, 16384).text();
        if (sliceText.startsWith("PK\u0003\u0004") || sliceText.includes("\u0000")) {
          setWorksheetNames([]);
          setSelectedSheet("");
          setDetectedColumns([]);
          setErrorMessage(
            `File "${file.name}" is a binary Excel workbook. Rename it with .xlsx or export as CSV.`
          );
          return;
        }
        const cols = parseFirstCsvHeaderLine(sliceText);
        if (cols.length === 0) {
          setDetectedColumns([]);
          setErrorMessage(
            `Could not detect any column headers in "${file.name}". Check row 1.`
          );
          return;
        }
        setWorksheetNames([]);
        setSelectedSheet("");
        applyDetectedHeaders(cols, file.name);
      } catch {
        setDetectedColumns([]);
        setErrorMessage(`Could not read "${file.name}".`);
      }
      return;
    }

    setIsInspectingFile(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (requestedSheet) {
        fd.append("sheetName", requestedSheet);
      }
      const res = await fetch("/api/workbook-preview", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setWorksheetNames([]);
        setSelectedSheet("");
        setDetectedColumns([]);
        setErrorMessage(
          data.error || `Could not inspect worksheets in "${file.name}".`
        );
        return;
      }

      setWorksheetNames(data.worksheetNames || []);
      setSelectedSheet(data.selectedSheet || "");
      applyDetectedHeaders(data.headers || [], file.name);
    } catch {
      setDetectedColumns([]);
      setErrorMessage(`Network error while reading Excel sheets in "${file.name}".`);
    } finally {
      setIsInspectingFile(false);
    }
  }

  async function handleWorksheetChange(newSheet) {
    setSelectedSheet(newSheet);
    if (selectedFile) {
      await inspectSelectedFile(selectedFile, newSheet);
    }
  }

  function applySavedMappingTemplate(tName) {
    setSelectedSavedTemplate(tName);
    const found = savedMappings.find((m) => m.template_name === tName);
    if (!found || !found.mapping) return;
    const m = found.mapping;
    if (m.entity_scope) setEntityScope(m.entity_scope);

    const hasHeader = (col) =>
      col && detectedColumns.includes(col) ? col : null;

    setColumnMapping((prev) => ({
      unique_key_column: hasHeader(m.unique_key_column) || prev.unique_key_column,
      farmer_name_column: hasHeader(m.farmer_name_column) || "__none__",
      phone_column: hasHeader(m.phone_column) || "__none__",
      gps_column: hasHeader(m.gps_column) || "__none__",
      gps_lat_column: hasHeader(m.gps_lat_column) || "__none__",
      gps_lon_column: hasHeader(m.gps_lon_column) || "__none__",
      plot_size_column: hasHeader(m.plot_size_column) || "__none__",
      date_column: hasHeader(m.date_column) || "__none__",
      agent_id_column: hasHeader(m.agent_id_column) || "__none__",
      agent_name_column: hasHeader(m.agent_name_column) || "__none__",
      agent_contact_column: hasHeader(m.agent_contact_column) || "__none__",
    }));
  }

  async function handleLoadKoboAssets() {
    setErrorMessage("");
    if (!koboApiToken.trim()) {
      setErrorMessage("Enter your KoboToolbox API Token before loading forms.");
      return;
    }

    setIsLoadingKoboAssets(true);
    try {
      const res = await fetch("/api/kobo-assets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serverUrl: koboServerUrl,
          apiToken: koboApiToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Could not load forms from KoboToolbox.");
        return;
      }
      const list = data.assets || [];
      setKoboAssets(list);
      if (list.length === 0) {
        setErrorMessage("No survey forms were found for this KoboToolbox account.");
        return;
      }
      if (!koboAssetUid && list[0]?.uid) {
        setKoboAssetUid(list[0].uid);
        if (!projectName.trim()) {
          setProjectName(list[0].name);
        }
      }
    } catch {
      setErrorMessage("Network error while loading KoboToolbox forms.");
    } finally {
      setIsLoadingKoboAssets(false);
    }
  }

  async function handleFetchKoboPreview() {
    setErrorMessage("");
    setKoboPreviewInfo("");

    if (!koboAssetUid.trim() || !koboApiToken.trim()) {
      setErrorMessage("Enter both Kobo API Token and Form Asset UID first.");
      return;
    }

    setIsFetchingKobo(true);
    try {
      const res = await fetch("/api/kobo-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serverUrl: koboServerUrl,
          assetUid: koboAssetUid.trim(),
          apiToken: koboApiToken.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Could not connect to KoboToolbox API.");
        return;
      }
      const matchedAsset = koboAssets.find((a) => a.uid === koboAssetUid.trim());
      applyDetectedHeaders(
        data.headers || [],
        matchedAsset?.name || `Kobo_${koboAssetUid.trim()}`
      );
      setKoboPreviewInfo(
        `Connected: ${data.rowCount} submissions and ${data.headers.length} columns detected.`
      );
    } catch {
      setErrorMessage("Network error while contacting KoboToolbox API.");
    } finally {
      setIsFetchingKobo(false);
    }
  }

  async function handleFetchLiveLinkPreview(requestedSheet = "") {
    setErrorMessage("");
    setLivePreviewInfo("");

    if (!liveUrl.trim()) {
      setErrorMessage("Paste a live link URL before connecting.");
      return;
    }

    setIsFetchingLiveLink(true);
    try {
      const res = await fetch("/api/live-link-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: sourcePlatform,
          url: liveUrl.trim(),
          apiToken: liveToken.trim(),
          sheetName: requestedSheet,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDetectedColumns([]);
        setErrorMessage(
          data.error || "Could not inspect the provided live link."
        );
        return;
      }

      const sheets = data.sheets || [];
      setLiveSheets(sheets);
      setLiveSelectedSheet(data.activeSheet || "");
      applyDetectedHeaders(
        data.headers || [],
        SOURCE_LABELS[sourcePlatform] || "Live Dataset"
      );
      setLivePreviewInfo(
        `Connected: ${data.rowCount} rows and ${data.headers.length} columns detected${
          data.activeSheet ? ` (Tab: ${data.activeSheet})` : ""
        }.`
      );
    } catch {
      setDetectedColumns([]);
      setErrorMessage("Network error while fetching the live link.");
    } finally {
      setIsFetchingLiveLink(false);
    }
  }

  async function loadAthenaTablesForDb(dbName, credsOverride = null) {
    if (!dbName) {
      setAthenaTables([]);
      setAthenaTable("");
      return;
    }

    setIsLoadingAthenaTables(true);
    setAthenaTables([]);
    setAthenaTable("");
    setAthenaPreviewInfo("");
    try {
      const creds = credsOverride || {
        region: resolvedAthenaRegion,
        accessKeyId: athenaAccessKeyId,
        secretAccessKey: athenaSecretAccessKey,
      };
      const res = await fetch("/api/athena/tables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...creds,
          database: dbName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || `Could not load tables for "${dbName}".`);
        return;
      }
      const tbls = data.tables || [];
      setAthenaTables(tbls);
      if (tbls.length > 0) {
        setAthenaTable(tbls[0].name);
      }
    } catch {
      setErrorMessage("Network error while loading Athena tables.");
    } finally {
      setIsLoadingAthenaTables(false);
    }
  }

  async function handleConnectAthenaDatabases() {
    setErrorMessage("");
    setAthenaPreviewInfo("");

    if (!resolvedAthenaRegion) {
      setErrorMessage("Select or enter an AWS region first.");
      return;
    }
    if (!athenaAccessKeyId.trim() || !athenaSecretAccessKey.trim()) {
      setErrorMessage("Enter your AWS Access Key ID and Secret Access Key.");
      return;
    }

    setIsLoadingAthenaDbs(true);
    setAthenaDatabases([]);
    setAthenaDatabase("");
    setAthenaTables([]);
    setAthenaTable("");
    try {
      const creds = {
        region: resolvedAthenaRegion,
        accessKeyId: athenaAccessKeyId,
        secretAccessKey: athenaSecretAccessKey,
      };
      const res = await fetch("/api/athena/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(creds),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(
          data.error || "Could not connect to AWS Athena. Verify your credentials."
        );
        return;
      }
      const dbs = data.databases || [];
      setAthenaDatabases(dbs);
      if (dbs.length === 0) {
        setErrorMessage("Connected to AWS Athena, but 0 databases were found in AwsDataCatalog.");
        return;
      }
      setAthenaDatabase(dbs[0]);
      await loadAthenaTablesForDb(dbs[0], creds);
    } catch {
      setErrorMessage("Network error while connecting to AWS Athena.");
    } finally {
      setIsLoadingAthenaDbs(false);
    }
  }

  async function handlePreviewAthenaTable() {
    setErrorMessage("");
    setAthenaPreviewInfo("");

    if (!athenaOutputLocation.trim().startsWith("s3://")) {
      setErrorMessage(
        "Enter your S3 Query Results Bucket path starting with s3:// before running a query."
      );
      return;
    }
    if (!athenaDatabase || !athenaTable) {
      setErrorMessage("Select an Athena database and table first.");
      return;
    }

    setIsPreviewingAthena(true);
    try {
      const res = await fetch("/api/athena/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region: resolvedAthenaRegion,
          outputLocation: athenaOutputLocation,
          accessKeyId: athenaAccessKeyId,
          secretAccessKey: athenaSecretAccessKey,
          database: athenaDatabase,
          table: athenaTable,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(
          data.error || "Could not preview Athena table columns."
        );
        return;
      }
      applyDetectedHeaders(
        data.headers || [],
        `${athenaDatabase}_${athenaTable}`
      );
      setAthenaPreviewInfo(
        `Previewed ${athenaDatabase}.${athenaTable}: ${data.headers.length} columns and ${data.rowCount} sample rows ready.`
      );
    } catch {
      setErrorMessage("Network error while previewing Athena table.");
    } finally {
      setIsPreviewingAthena(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");

    if (isKoboLive) {
      if (!koboAssetUid.trim() || !koboApiToken.trim()) {
        setErrorMessage(
          "Enter your Kobo API Token and Form Asset UID before running DQA."
        );
        return;
      }
    } else if (isLiveLink) {
      if (!liveUrl.trim()) {
        setErrorMessage("Paste a live link URL before running DQA.");
        return;
      }
    } else if (isAthenaLive) {
      if (
        !resolvedAthenaRegion ||
        !athenaOutputLocation.trim() ||
        !athenaAccessKeyId.trim() ||
        !athenaSecretAccessKey.trim() ||
        !athenaDatabase ||
        !athenaTable
      ) {
        setErrorMessage(
          "Connect to AWS Athena and select a database, table, and S3 output bucket before running DQA."
        );
        return;
      }
    } else if (!selectedFile) {
      setErrorMessage("Upload a .csv or .xlsx file before running DQA.");
      return;
    }

    if (!columnMapping.unique_key_column) {
      setErrorMessage("Select a Unique ID Column before running DQA.");
      return;
    }

    const effectiveMapping = {
      ...columnMapping,
      ...(gpsMode === "single"
        ? { gps_lat_column: "__none__", gps_lon_column: "__none__" }
        : { gps_column: "__none__" }),
      ...(entityScope === "farmer"
        ? {
            agent_id_column: "__none__",
            agent_name_column: "__none__",
            agent_contact_column: "__none__",
          }
        : entityScope === "agent"
          ? {
              farmer_name_column: "__none__",
              phone_column: "__none__",
              gps_column: "__none__",
              gps_lat_column: "__none__",
              gps_lon_column: "__none__",
              plot_size_column: "__none__",
              date_column: "__none__",
            }
          : {}),
    };

    const activeSheetToSave = isLiveLink ? liveSelectedSheet : selectedSheet;

    setIsSubmitting(true);
    try {
      await saveAuditDraft({
        file: isLocalUpload ? selectedFile : null,
        sourcePlatform,
        projectName,
        checkPurpose,
        scoringMode,
        entityScope,
        worksheetNames,
        selectedSheet: activeSheetToSave,
        detectedColumns,
        columnMapping,
        gpsMode,
        templateName,
        koboServerUrl,
        koboAssetUid,
        koboPreviewInfo,
        liveUrl: isLiveLink ? liveUrl.trim() : "",
        liveSheets,
        liveSelectedSheet,
        livePreviewInfo,
      });

      const formData = new FormData();
      formData.append("sourcePlatform", sourcePlatform);
      formData.append("projectName", projectName);
      formData.append("checkPurpose", checkPurpose);
      formData.append("scoringMode", scoringMode);
      formData.append("entityScope", entityScope);
      formData.append("uniqueKey", columnMapping.unique_key_column);
      formData.append("columnMapping", JSON.stringify(effectiveMapping));
      if (activeSheetToSave) {
        formData.append("sheetName", activeSheetToSave);
      }
      if (templateName.trim()) {
        formData.append("templateName", templateName.trim());
      }

      if (isKoboLive) {
        formData.append("sourceType", "kobo_api");
        formData.append("koboServerUrl", koboServerUrl);
        formData.append("koboAssetUid", koboAssetUid.trim());
        formData.append("koboApiToken", koboApiToken.trim());
      } else if (isLiveLink) {
        formData.append("sourceType", "live_link");
        formData.append("liveUrl", liveUrl.trim());
        if (liveToken.trim()) {
          formData.append("liveToken", liveToken.trim());
        }
      } else if (isAthenaLive) {
        formData.append("sourceType", "athena_live");
        formData.append("athenaRegion", resolvedAthenaRegion);
        formData.append("athenaOutputLocation", athenaOutputLocation.trim());
        formData.append("athenaAccessKeyId", athenaAccessKeyId.trim());
        formData.append("athenaSecretAccessKey", athenaSecretAccessKey);
        formData.append("athenaDatabase", athenaDatabase);
        formData.append("athenaTable", athenaTable);
      } else {
        formData.append("sourceType", "csv_excel");
        formData.append("file", selectedFile);
      }

      const response = await fetch("/api/dqa-runs", {
        method: "POST",
        body: formData,
      });
      const payload = await response.json();

      if (!response.ok) {
        setErrorMessage(
          payload.error ||
            "Could not run DQA check on this dataset. Verify your inputs and try again."
        );
        return;
      }

      router.push(`/dqa-score?runId=${encodeURIComponent(payload.activeRun.id)}`);
    } catch {
      setErrorMessage(
        "Network error while contacting the server. Confirm localhost is running and try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleAdvanceToStep2() {
    setErrorMessage("");
    if (!hasDetectedHeaders) {
      if (isKoboLive) {
        setErrorMessage("Connect to KoboToolbox and detect columns before continuing.");
      } else if (isLiveLink) {
        setErrorMessage("Connect your live URL and detect columns before continuing.");
      } else if (isAthenaLive) {
        setErrorMessage("Connect to AWS Athena and preview a table before continuing.");
      } else {
        setErrorMessage("Upload a valid .csv or .xlsx file first to detect column headers.");
      }
      return;
    }
    setCurrentStep(2);
  }

  function handleAdvanceToStep3() {
    setErrorMessage("");
    if (!columnMapping.unique_key_column) {
      setErrorMessage("Select a Unique ID Column before continuing to Run DQA.");
      return;
    }
    setCurrentStep(3);
  }

  const datasetLabel = isKoboLive
    ? `Kobo Asset: ${koboAssetUid}`
    : isAthenaLive
      ? `Athena: ${athenaDatabase}.${athenaTable}`
      : isLiveLink
        ? liveUrl.trim() || SOURCE_LABELS[sourcePlatform]
        : selectedFile?.name || "Uploaded Dataset";

  const mappedColumnsSummary = [
    ["Unique ID", columnMapping.unique_key_column],
    ...(showFarmerFields
      ? [
          ["Farmer Name", columnMapping.farmer_name_column],
          ["Farmer Phone", columnMapping.phone_column],
          ["Farm Size", columnMapping.plot_size_column],
          ["Survey Date", columnMapping.date_column],
          gpsMode === "single"
            ? ["GPS Coordinates", columnMapping.gps_column]
            : ["GPS Lat", columnMapping.gps_lat_column],
        ]
      : []),
    ...(showAgentFields
      ? [
          ["Agent ID", columnMapping.agent_id_column],
          ["Agent Name", columnMapping.agent_name_column],
          ["Agent Contact", columnMapping.agent_contact_column],
        ]
      : []),
  ].filter(([, col]) => col && col !== "__none__");

  return (
    <main id="main-content" className="workspace-stack" tabIndex={-1}>
      <div className="upload-studio-wrap">
        <div className="page-intro">
          <div>
            <h1 className="page-heading">Upload &amp; Configure Audit</h1>
            <p className="page-tagline">
              Connect a live survey form, online sheet, data warehouse, or upload
              a CSV/Excel file to run your 6-dimension DQA audit.
            </p>
          </div>
        </div>

        {draftNotice && (
          <div className="success-banner" role="status">
            <span>{draftNotice}</span>
          </div>
        )}

        <section
          className="upload-studio-card"
          aria-label="Guided dataset upload and configuration"
        >
          {/* 3-Step Horizontal Progress Stepper */}
          <nav className="upload-stepper-3" aria-label="Upload workflow steps">
            {[
              { step: 1, label: "Source & File", enabled: true },
              { step: 2, label: "Map Columns", enabled: canOpenStep2 },
              { step: 3, label: "Run DQA", enabled: canOpenStep3 },
            ].map((item) => {
              const isActive = currentStep === item.step;
              const isDone = currentStep > item.step && item.enabled;
              return (
                <button
                  key={item.step}
                  type="button"
                  disabled={!item.enabled}
                  className={`upload-step-tab ${
                    isActive ? "upload-step-tab-active" : ""
                  } ${isDone ? "upload-step-tab-done" : ""}`}
                  onClick={() => {
                    if (!item.enabled) return;
                    setErrorMessage("");
                    setCurrentStep(item.step);
                  }}
                >
                  <span className="upload-step-num" aria-hidden="true">
                    {isDone ? "✓" : item.step}
                  </span>
                  <span>
                    {item.step}. {item.label}
                  </span>
                </button>
              );
            })}
          </nav>

          <form onSubmit={handleSubmit} className="form-stack" noValidate>
            {/* STEP 1: 4-Category Source Selector */}
            {currentStep === 1 && (
              <div className="step-section">
                <div className="field-group">
                  <span className="field-label">Choose Source Category</span>
                  <div
                    className="source-tiles-grid source-tiles-grid-4"
                    role="radiogroup"
                    aria-label="Data source category"
                  >
                    {CATEGORY_TILES.map((tile) => {
                      const isSelected = sourceCategory === tile.id;
                      return (
                        <button
                          key={tile.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          className={`source-tile ${
                            isSelected ? "source-tile-active" : ""
                          }`}
                          onClick={() => handleSelectCategory(tile)}
                        >
                          <div className="source-tile-top">
                            <span className="source-tile-icon">
                              <CategoryTileIcon kind={tile.icon} />
                            </span>
                            {isSelected && (
                              <span className="source-tile-check" aria-hidden="true">
                                ✓
                              </span>
                            )}
                          </div>
                          <span className="source-tile-title">{tile.label}</span>
                          <span className="source-tile-sub">{tile.subtitle}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* CATEGORY 1: FORMS */}
                {sourceCategory === "forms" && (
                  <div className="athena-panel">
                    <div className="submode-row" style={{ padding: "8px 12px", backgroundColor: "#ffffff" }}>
                      <span className="field-label">Form Platform:</span>
                      <div className="submode-pills">
                        {FORMS_PLATFORMS.map((plat) => (
                          <button
                            key={plat.value}
                            type="button"
                            className={`submode-pill ${
                              sourcePlatform === plat.value ? "submode-pill-active" : ""
                            }`}
                            onClick={() => handleSelectPlatformPill(plat.value)}
                          >
                            {plat.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {sourcePlatform === "kobotoolbox_api" && (
                      <>
                        <div className="athena-grid">
                          <div className="field-group">
                            <label htmlFor="kobo-server-url" className="field-label">
                              Kobo Server URL
                            </label>
                            <input
                              type="url"
                              id="kobo-server-url"
                              name="kobo_server_url"
                              className="saas-input"
                              autoComplete="off"
                              value={koboServerUrl}
                              onChange={(e) => setKoboServerUrl(e.target.value)}
                            />
                          </div>

                          <MaskedTokenInput
                            id="kobo-api-token"
                            name="kobo_api_token"
                            label="Kobo API Token"
                            placeholder="Paste your Kobo API token"
                            value={koboApiToken}
                            onChange={(e) => setKoboApiToken(e.target.value)}
                          />
                        </div>

                        <div className="athena-actions-row">
                          <button
                            type="button"
                            className="secondary-btn"
                            onClick={handleLoadKoboAssets}
                            disabled={isLoadingKoboAssets}
                          >
                            {isLoadingKoboAssets ? "Loading Forms..." : "Load My Forms"}
                          </button>
                        </div>

                        <div className="athena-grid">
                          {koboAssets.length > 0 && (
                            <div className="field-group">
                              <label htmlFor="kobo-form-select" className="field-label">
                                Select Survey Form ({koboAssets.length} found)
                              </label>
                              <select
                                id="kobo-form-select"
                                className="saas-select"
                                value={koboAssetUid}
                                onChange={(e) => {
                                  const uid = e.target.value;
                                  setKoboAssetUid(uid);
                                  setKoboPreviewInfo("");
                                  const found = koboAssets.find((a) => a.uid === uid);
                                  if (found && !projectName.trim()) {
                                    setProjectName(found.name);
                                  }
                                }}
                              >
                                {koboAssets.map((asset) => (
                                  <option key={asset.uid} value={asset.uid}>
                                    {asset.name} ({asset.submissionCount} submissions)
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div className="field-group">
                            <label htmlFor="kobo-asset-uid" className="field-label">
                              Form Asset UID
                            </label>
                            <input
                              type="text"
                              id="kobo-asset-uid"
                              name="kobo_asset_uid"
                              className="saas-input"
                              placeholder="e.g. aK7xP2..."
                              autoComplete="off"
                              value={koboAssetUid}
                              onChange={(e) => setKoboAssetUid(e.target.value)}
                            />
                          </div>
                        </div>

                        <div className="athena-preview-bar">
                          <button
                            type="button"
                            className="btn-primary-cta"
                            style={{ width: "auto", minWidth: "230px" }}
                            onClick={handleFetchKoboPreview}
                            disabled={isFetchingKobo}
                          >
                            {isFetchingKobo ? (
                              <>
                                <span className="spinner" aria-hidden="true" />
                                <span>Connecting...</span>
                              </>
                            ) : (
                              "Connect & Detect Columns"
                            )}
                          </button>
                          {koboPreviewInfo && (
                            <span className="detected-pill">{koboPreviewInfo}</span>
                          )}
                        </div>
                      </>
                    )}

                    {sourcePlatform === "google_forms" && (
                      <>
                        <div className="athena-grid">
                          <div className="field-group">
                            <label htmlFor="google-forms-url" className="field-label">
                              Linked Response Sheet URL
                            </label>
                            <input
                              type="url"
                              id="google-forms-url"
                              name="google_forms_sheet_url"
                              className="saas-input"
                              placeholder="https://docs.google.com/spreadsheets/d/..."
                              autoComplete="off"
                              value={liveUrl}
                              onChange={(e) => setLiveUrl(e.target.value)}
                            />
                            <span className="auth-hint">
                              Paste the linked Google Sheet response link
                            </span>
                          </div>

                          <MaskedTokenInput
                            id="google-forms-token"
                            name="google_forms_token"
                            label="OAuth / Access Token (Optional)"
                            placeholder="Only needed for private sheets"
                            value={liveToken}
                            onChange={(e) => setLiveToken(e.target.value)}
                          />
                        </div>

                        <div className="athena-preview-bar">
                          <button
                            type="button"
                            className="btn-primary-cta"
                            style={{ width: "auto", minWidth: "230px" }}
                            onClick={() => handleFetchLiveLinkPreview("")}
                            disabled={isFetchingLiveLink}
                          >
                            {isFetchingLiveLink ? (
                              <>
                                <span className="spinner" aria-hidden="true" />
                                <span>Connecting...</span>
                              </>
                            ) : (
                              "Connect & Detect Columns"
                            )}
                          </button>
                          {livePreviewInfo && (
                            <span className="detected-pill">{livePreviewInfo}</span>
                          )}
                        </div>

                        {liveSheets.length > 1 && (
                          <div className="field-group">
                            <label htmlFor="google-forms-tab" className="field-label">
                              Worksheet Tab ({liveSheets.length} found)
                            </label>
                            <select
                              id="google-forms-tab"
                              className="saas-select"
                              value={liveSelectedSheet}
                              disabled={isFetchingLiveLink}
                              onChange={(e) => handleFetchLiveLinkPreview(e.target.value)}
                            >
                              {liveSheets.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </>
                    )}

                    {sourcePlatform === "zoho_forms" && (
                      <>
                        <div className="athena-grid">
                          <div className="field-group">
                            <label htmlFor="zoho-forms-url" className="field-label">
                              Zoho Form API / Live Export URL
                            </label>
                            <input
                              type="url"
                              id="zoho-forms-url"
                              name="zoho_forms_url"
                              className="saas-input"
                              placeholder="https://forms.zoho.com/..."
                              autoComplete="off"
                              value={liveUrl}
                              onChange={(e) => setLiveUrl(e.target.value)}
                            />
                          </div>

                          <MaskedTokenInput
                            id="zoho-forms-token"
                            name="zoho_forms_token"
                            label="API / OAuth Token (Optional)"
                            placeholder="Optional Zoho access token"
                            value={liveToken}
                            onChange={(e) => setLiveToken(e.target.value)}
                          />
                        </div>

                        <div className="athena-preview-bar">
                          <button
                            type="button"
                            className="btn-primary-cta"
                            style={{ width: "auto", minWidth: "230px" }}
                            onClick={() => handleFetchLiveLinkPreview("")}
                            disabled={isFetchingLiveLink}
                          >
                            {isFetchingLiveLink ? (
                              <>
                                <span className="spinner" aria-hidden="true" />
                                <span>Connecting...</span>
                              </>
                            ) : (
                              "Connect & Detect Columns"
                            )}
                          </button>
                          {livePreviewInfo && (
                            <span className="detected-pill">{livePreviewInfo}</span>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* CATEGORY 2: ONLINE SHEETS */}
                {sourceCategory === "online_sheets" && (
                  <div className="athena-panel">
                    <div className="submode-row" style={{ padding: "8px 12px", backgroundColor: "#ffffff" }}>
                      <span className="field-label">Sheet Platform:</span>
                      <div className="submode-pills">
                        {SHEETS_PLATFORMS.map((plat) => (
                          <button
                            key={plat.value}
                            type="button"
                            className={`submode-pill ${
                              sourcePlatform === plat.value ? "submode-pill-active" : ""
                            }`}
                            onClick={() => handleSelectPlatformPill(plat.value)}
                          >
                            {plat.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="athena-grid">
                      <div className="field-group">
                        <label htmlFor="online-sheet-url" className="field-label">
                          {sourcePlatform === "google_sheets"
                            ? "Live Google Sheet URL"
                            : "Live Zoho Sheet URL"}
                        </label>
                        <input
                          type="url"
                          id="online-sheet-url"
                          name="online_sheet_url"
                          className="saas-input"
                          placeholder={
                            sourcePlatform === "google_sheets"
                              ? "https://docs.google.com/spreadsheets/d/..."
                              : "https://sheet.zoho.com/..."
                          }
                          autoComplete="off"
                          value={liveUrl}
                          onChange={(e) => setLiveUrl(e.target.value)}
                        />
                      </div>

                      <MaskedTokenInput
                        id="online-sheet-token"
                        name="online_sheet_token"
                        label="API / Access Token (Optional)"
                        placeholder="Only needed for private sheets"
                        value={liveToken}
                        onChange={(e) => setLiveToken(e.target.value)}
                      />
                    </div>

                    <div className="athena-preview-bar">
                      <button
                        type="button"
                        className="btn-primary-cta"
                        style={{ width: "auto", minWidth: "230px" }}
                        onClick={() => handleFetchLiveLinkPreview("")}
                        disabled={isFetchingLiveLink}
                      >
                        {isFetchingLiveLink ? (
                          <>
                            <span className="spinner" aria-hidden="true" />
                            <span>Connecting...</span>
                          </>
                        ) : (
                          "Connect & Detect Columns"
                        )}
                      </button>
                      {livePreviewInfo && (
                        <span className="detected-pill">{livePreviewInfo}</span>
                      )}
                    </div>

                    {liveSheets.length > 0 && (
                      <div className="field-group">
                        <label htmlFor="online-sheet-tab" className="field-label">
                          Worksheet Tab ({liveSheets.length} found)
                        </label>
                        <select
                          id="online-sheet-tab"
                          className="saas-select"
                          value={liveSelectedSheet}
                          disabled={isFetchingLiveLink}
                          onChange={(e) => handleFetchLiveLinkPreview(e.target.value)}
                        >
                          {liveSheets.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {/* CATEGORY 3: DATABASE / WAREHOUSE */}
                {sourceCategory === "warehouse" && (
                  <div className="athena-panel">
                    <div className="submode-row" style={{ padding: "8px 12px", backgroundColor: "#ffffff" }}>
                      <span className="field-label">Warehouse Provider:</span>
                      <div className="submode-pills">
                        {WAREHOUSE_PROVIDERS.map((prov) => (
                          <button
                            key={prov.value}
                            type="button"
                            className={`submode-pill ${
                              sourcePlatform === prov.value ? "submode-pill-active" : ""
                            }`}
                            onClick={() => handleSelectPlatformPill(prov.value)}
                          >
                            {prov.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="athena-grid">
                      <div className="field-group">
                        <label htmlFor="athena-region-select" className="field-label">
                          AWS Region
                        </label>
                        <select
                          id="athena-region-select"
                          className="saas-select"
                          value={athenaRegionPreset}
                          onChange={(e) => setAthenaRegionPreset(e.target.value)}
                        >
                          {ATHENA_REGIONS.map((reg) => (
                            <option key={reg.value} value={reg.value}>
                              {reg.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {athenaRegionPreset === "__custom__" && (
                        <div className="field-group">
                          <label htmlFor="athena-custom-region" className="field-label">
                            Custom AWS Region
                          </label>
                          <input
                            type="text"
                            id="athena-custom-region"
                            className="saas-input"
                            placeholder="e.g. me-south-1"
                            autoComplete="off"
                            value={athenaCustomRegion}
                            onChange={(e) => setAthenaCustomRegion(e.target.value)}
                          />
                        </div>
                      )}

                      <div className="field-group">
                        <label htmlFor="athena-output-bucket" className="field-label">
                          S3 Query Results Bucket
                        </label>
                        <input
                          type="text"
                          id="athena-output-bucket"
                          name="athena_output_bucket"
                          className="saas-input"
                          placeholder="s3://your-athena-results-bucket/datacert/"
                          autoComplete="off"
                          value={athenaOutputLocation}
                          onChange={(e) => setAthenaOutputLocation(e.target.value)}
                        />
                      </div>

                      <div className="field-group">
                        <label htmlFor="athena-access-key" className="field-label">
                          AWS Access Key ID
                        </label>
                        <input
                          type="text"
                          id="athena-access-key"
                          name="athena_access_key_id"
                          className="saas-input"
                          placeholder="AKIA..."
                          autoComplete="off"
                          value={athenaAccessKeyId}
                          onChange={(e) => setAthenaAccessKeyId(e.target.value)}
                        />
                      </div>

                      <MaskedTokenInput
                        id="athena-secret-key"
                        name="athena_secret_access_key"
                        label="AWS Secret Access Key"
                        placeholder="Enter IAM secret access key"
                        value={athenaSecretAccessKey}
                        onChange={(e) => setAthenaSecretAccessKey(e.target.value)}
                      />
                    </div>

                    <div className="athena-actions-row">
                      <button
                        type="button"
                        className="btn-primary-cta"
                        style={{ width: "auto", minWidth: "230px" }}
                        onClick={handleConnectAthenaDatabases}
                        disabled={isLoadingAthenaDbs}
                      >
                        {isLoadingAthenaDbs ? (
                          <>
                            <span className="spinner" aria-hidden="true" />
                            <span>Connecting to AWS...</span>
                          </>
                        ) : (
                          "Connect & Load Databases"
                        )}
                      </button>
                    </div>

                    <p className="athena-security-note">
                      Credentials are used only for this live session and are
                      never stored in DataCert.
                    </p>

                    {athenaDatabases.length > 0 && (
                      <div className="athena-catalog-box">
                        <div className="athena-grid">
                          <div className="field-group">
                            <label htmlFor="athena-db-select" className="field-label">
                              Database ({athenaDatabases.length} available)
                            </label>
                            <select
                              id="athena-db-select"
                              className="saas-select"
                              value={athenaDatabase}
                              disabled={isLoadingAthenaTables}
                              onChange={(e) => {
                                const db = e.target.value;
                                setAthenaDatabase(db);
                                loadAthenaTablesForDb(db);
                              }}
                            >
                              {athenaDatabases.map((db) => (
                                <option key={db} value={db}>
                                  {db}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="field-group">
                            <label htmlFor="athena-table-select" className="field-label">
                              Table{" "}
                              {isLoadingAthenaTables
                                ? "(Loading...)"
                                : `(${athenaTables.length} found)`}
                            </label>
                            <select
                              id="athena-table-select"
                              className="saas-select"
                              value={athenaTable}
                              disabled={isLoadingAthenaTables || athenaTables.length === 0}
                              onChange={(e) => {
                                setAthenaTable(e.target.value);
                                setAthenaPreviewInfo("");
                              }}
                            >
                              {athenaTables.length === 0 ? (
                                <option value="">No tables in database</option>
                              ) : (
                                athenaTables.map((tbl) => (
                                  <option key={tbl.name} value={tbl.name}>
                                    {tbl.name}
                                    {tbl.columns?.length
                                      ? ` (${tbl.columns.length} cols)`
                                      : ""}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>
                        </div>

                        <div className="athena-preview-bar">
                          <button
                            type="button"
                            className="secondary-btn"
                            onClick={handlePreviewAthenaTable}
                            disabled={
                              isPreviewingAthena ||
                              isLoadingAthenaTables ||
                              !athenaDatabase ||
                              !athenaTable
                            }
                          >
                            {isPreviewingAthena
                              ? "Querying Sample Rows..."
                              : "Preview & Detect Columns"}
                          </button>
                          {athenaPreviewInfo && (
                            <span className="detected-pill">{athenaPreviewInfo}</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* CATEGORY 4: UPLOAD FILE (ONLY category showing local file upload box) */}
                {sourceCategory === "local_file" && (
                  <>
                    <div
                      className={`dropzone dropzone-studio ${
                        isDragging ? "dropzone-dragging" : ""
                      } ${selectedFile ? "dropzone-active-file" : ""}`}
                      role="button"
                      tabIndex={0}
                      aria-label="Upload CSV or Excel file"
                      onClick={() => fileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDragging(false);
                        const file = e.dataTransfer?.files?.[0];
                        if (file) inspectSelectedFile(file);
                      }}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv,.xlsx"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          inspectSelectedFile(file);
                        }}
                      />

                      <div className="dropzone-icon-wrap" aria-hidden="true">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                          <path
                            d="M12 16V4M12 4L7.5 8.5M12 4L16.5 8.5M4 17V18C4 19.1 4.9 20 6 20H18C19.1 20 20 19.1 20 18V17"
                            stroke="currentColor"
                            strokeWidth="1.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </div>

                      {isInspectingFile ? (
                        <span className="dropzone-title">
                          Reading worksheets and row 1 headers...
                        </span>
                      ) : selectedFile ? (
                        <>
                          <span className="dropzone-title">{selectedFile.name}</span>
                          <span className="dropzone-meta">
                            {(selectedFile.size / 1024).toFixed(1)} KB
                            {selectedSheet ? ` | Sheet: ${selectedSheet}` : ""}
                            {hasDetectedHeaders
                              ? ` | ${detectedColumns.length} columns detected`
                              : ""}{" "}
                            | <span className="dropzone-browse">Replace file</span>
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="dropzone-title">
                            Drop your .csv or .xlsx file here, or{" "}
                            <span className="dropzone-browse">browse</span>
                          </span>
                          <span className="dropzone-meta">
                            CSV parses directly; multi-sheet Excel workbooks let
                            you choose a worksheet
                          </span>
                        </>
                      )}

                      <div
                        className="dropzone-footer-bar"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="dropzone-badges">
                          <span className="dropzone-spec-pill">.CSV / .XLSX</span>
                          <span className="dropzone-spec-pill">Max 10 MB</span>
                        </div>
                        <a
                          href="/sample-maize-survey.csv"
                          download
                          className="sample-download-link"
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 16 16"
                            fill="none"
                            aria-hidden="true"
                          >
                            <path
                              d="M8 2.5V10.5M8 10.5L5 7.5M8 10.5L11 7.5M3 13H13"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                          <span>Download Sample CSV</span>
                        </a>
                      </div>
                    </div>

                    {worksheetNames.length > 0 && (
                      <div className="field-group">
                        <label htmlFor="worksheet-select" className="field-label">
                          Select Worksheet ({worksheetNames.length} found)
                        </label>
                        <select
                          id="worksheet-select"
                          className="saas-select"
                          value={selectedSheet}
                          disabled={isInspectingFile}
                          onChange={(e) => handleWorksheetChange(e.target.value)}
                        >
                          {worksheetNames.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </>
                )}

                <div className="step-nav-row step-nav-end">
                  <button
                    type="button"
                    className="btn-primary-cta"
                    style={{ width: "auto", minWidth: "220px" }}
                    disabled={!canOpenStep2}
                    onClick={handleAdvanceToStep2}
                  >
                    {isInspectingFile
                      ? "Reading Workbook..."
                      : "Continue to Mapping ->"}
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: Map Columns & Run Settings */}
            {currentStep === 2 && hasDetectedHeaders && (
              <div className="step-section">
                <div className="dataset-context-bar">
                  <div>
                    <span className="field-label">{datasetLabel}</span>
                    <p className="dropzone-meta" style={{ margin: 0 }}>
                      {SOURCE_LABELS[sourcePlatform] || sourcePlatform}
                      {isAthenaLive && resolvedAthenaRegion
                        ? ` | Region: ${resolvedAthenaRegion}`
                        : ""}
                      {(isLiveLink ? liveSelectedSheet : selectedSheet)
                        ? ` | Sheet: ${
                            isLiveLink ? liveSelectedSheet : selectedSheet
                          }`
                        : ""}
                      {` | ${detectedColumns.length} columns detected`}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setCurrentStep(1)}
                  >
                    Change Source
                  </button>
                </div>

                <div className="controls-grid">
                  <div className="field-group">
                    <label htmlFor="project-name-input" className="field-label">
                      Project / Survey Wave Name
                    </label>
                    <input
                      type="text"
                      id="project-name-input"
                      className="saas-input"
                      placeholder="e.g. Kano Wet Season Maize Survey"
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="unique-key-select" className="field-label">
                      Unique ID Column
                    </label>
                    <select
                      id="unique-key-select"
                      className="saas-select"
                      value={columnMapping.unique_key_column}
                      onChange={(e) => {
                        setColumnMapping((prev) => ({
                          ...prev,
                          unique_key_column: e.target.value,
                        }));
                        if (errorMessage) setErrorMessage("");
                      }}
                    >
                      <option value="">Select Unique ID column</option>
                      {detectedColumns.map((col) => (
                        <option key={col} value={col}>
                          {col}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field-group">
                    <label htmlFor="check-purpose-select" className="field-label">
                      Check Purpose
                    </label>
                    <select
                      id="check-purpose-select"
                      className="saas-select"
                      value={checkPurpose}
                      onChange={(e) => setCheckPurpose(e.target.value)}
                    >
                      <option value="field_survey">Field Survey</option>
                      <option value="general_dataset">Pre-Analysis</option>
                    </select>
                  </div>

                  <div className="field-group">
                    <label htmlFor="scoring-mode-select" className="field-label">
                      Readiness Formula
                    </label>
                    <select
                      id="scoring-mode-select"
                      className="saas-select"
                      value={scoringMode}
                      onChange={(e) => setScoringMode(e.target.value)}
                    >
                      <option value="weighted">Option B: Weighted (Recommended)</option>
                      <option value="equal">Option A: Equal Weight</option>
                    </select>
                  </div>
                </div>

                <div className="mapping-panel">
                  <div className="mapping-top-stack">
                    <div className="field-group">
                      <span className="field-label">
                        What are you mapping in this dataset?
                      </span>
                      <div
                        className="segmented-control-3"
                        role="radiogroup"
                        aria-label="What are you mapping in this dataset?"
                      >
                        {ENTITY_SCOPES.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={entityScope === opt.value}
                            className={`segment-btn ${
                              entityScope === opt.value ? "segment-btn-active" : ""
                            }`}
                            onClick={() => setEntityScope(opt.value)}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {savedMappings.length > 0 && (
                      <div className="field-group">
                        <label htmlFor="saved-template-select" className="field-label">
                          Apply Saved Template (Optional)
                        </label>
                        <select
                          id="saved-template-select"
                          className="saas-select"
                          value={selectedSavedTemplate}
                          onChange={(e) => applySavedMappingTemplate(e.target.value)}
                        >
                          <option value="">Auto-detected from headers</option>
                          {savedMappings.map((m) => (
                            <option key={m.template_name} value={m.template_name}>
                              {m.template_name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="mapping-grid">
                    {showFarmerFields && (
                      <>
                        <div className="field-group">
                          <label htmlFor="map-farmer-name" className="field-label">
                            Farmer Name
                          </label>
                          <select
                            id="map-farmer-name"
                            className="saas-select"
                            value={columnMapping.farmer_name_column}
                            onChange={(e) =>
                              setColumnMapping((p) => ({
                                ...p,
                                farmer_name_column: e.target.value,
                              }))
                            }
                          >
                            <option value="__none__">Not in dataset (Skip)</option>
                            {detectedColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field-group">
                          <label htmlFor="map-farmer-phone" className="field-label">
                            Farmer Phone
                          </label>
                          <select
                            id="map-farmer-phone"
                            className="saas-select"
                            value={columnMapping.phone_column}
                            onChange={(e) =>
                              setColumnMapping((p) => ({
                                ...p,
                                phone_column: e.target.value,
                              }))
                            }
                          >
                            <option value="__none__">Not in dataset (Skip)</option>
                            {detectedColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field-group">
                          <label htmlFor="map-farm-size" className="field-label">
                            Farm Size
                          </label>
                          <select
                            id="map-farm-size"
                            className="saas-select"
                            value={columnMapping.plot_size_column}
                            onChange={(e) =>
                              setColumnMapping((p) => ({
                                ...p,
                                plot_size_column: e.target.value,
                              }))
                            }
                          >
                            <option value="__none__">Not in dataset (Skip)</option>
                            {detectedColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field-group">
                          <label htmlFor="map-survey-date" className="field-label">
                            Survey Date
                          </label>
                          <select
                            id="map-survey-date"
                            className="saas-select"
                            value={columnMapping.date_column}
                            onChange={(e) =>
                              setColumnMapping((p) => ({
                                ...p,
                                date_column: e.target.value,
                              }))
                            }
                          >
                            <option value="__none__">Not in dataset (Skip)</option>
                            {detectedColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field-group">
                          <div className="field-label-row">
                            <label htmlFor="map-gps-mode" className="field-label">
                              GPS Coordinates Format
                            </label>
                            <button
                              type="button"
                              className="link-inline-btn"
                              onClick={() =>
                                setGpsMode((m) => (m === "single" ? "lat_lon" : "single"))
                              }
                            >
                              {gpsMode === "single"
                                ? "Use separate Lat/Lon"
                                : "Use single column"}
                            </button>
                          </div>

                          {gpsMode === "single" ? (
                            <select
                              id="map-gps-mode"
                              className="saas-select"
                              value={columnMapping.gps_column}
                              onChange={(e) =>
                                setColumnMapping((p) => ({
                                  ...p,
                                  gps_column: e.target.value,
                                }))
                              }
                            >
                              <option value="__none__">Not in dataset (Skip)</option>
                              {detectedColumns.map((col) => (
                                <option key={col} value={col}>
                                  {col}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div className="gps-pair-row">
                              <select
                                aria-label="GPS Latitude"
                                className="saas-select"
                                value={columnMapping.gps_lat_column}
                                onChange={(e) =>
                                  setColumnMapping((p) => ({
                                    ...p,
                                    gps_lat_column: e.target.value,
                                  }))
                                }
                              >
                                <option value="__none__">Lat: Skip</option>
                                {detectedColumns.map((col) => (
                                  <option key={col} value={col}>
                                    Lat: {col}
                                  </option>
                                ))}
                              </select>
                              <select
                                aria-label="GPS Longitude"
                                className="saas-select"
                                value={columnMapping.gps_lon_column}
                                onChange={(e) =>
                                  setColumnMapping((p) => ({
                                    ...p,
                                    gps_lon_column: e.target.value,
                                  }))
                                }
                              >
                                <option value="__none__">Lon: Skip</option>
                                {detectedColumns.map((col) => (
                                  <option key={col} value={col}>
                                    Lon: {col}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    {showAgentFields && (
                      <>
                        <div className="field-group">
                          <label htmlFor="map-agent-id" className="field-label">
                            Agent / FBA ID
                          </label>
                          <select
                            id="map-agent-id"
                            className="saas-select"
                            value={columnMapping.agent_id_column}
                            onChange={(e) =>
                              setColumnMapping((p) => ({
                                ...p,
                                agent_id_column: e.target.value,
                              }))
                            }
                          >
                            <option value="__none__">Not in dataset (Skip)</option>
                            {detectedColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field-group">
                          <label htmlFor="map-agent-name" className="field-label">
                            Agent Name
                          </label>
                          <select
                            id="map-agent-name"
                            className="saas-select"
                            value={columnMapping.agent_name_column}
                            onChange={(e) =>
                              setColumnMapping((p) => ({
                                ...p,
                                agent_name_column: e.target.value,
                              }))
                            }
                          >
                            <option value="__none__">Not in dataset (Skip)</option>
                            {detectedColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field-group">
                          <label htmlFor="map-agent-contact" className="field-label">
                            Agent Phone or Email
                          </label>
                          <select
                            id="map-agent-contact"
                            className="saas-select"
                            value={columnMapping.agent_contact_column}
                            onChange={(e) =>
                              setColumnMapping((p) => ({
                                ...p,
                                agent_contact_column: e.target.value,
                              }))
                            }
                          >
                            <option value="__none__">Not in dataset (Skip)</option>
                            {detectedColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}

                    <div className="field-group">
                      <label htmlFor="save-template-name" className="field-label">
                        Save Mapping As (Optional)
                      </label>
                      <input
                        type="text"
                        id="save-template-name"
                        className="saas-input"
                        placeholder="e.g. Kano Maize Wave 2"
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="step-nav-row">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setCurrentStep(1)}
                  >
                    &lt;- Back to Source
                  </button>
                  <button
                    type="button"
                    className="btn-primary-cta"
                    style={{ width: "auto", minWidth: "220px" }}
                    onClick={handleAdvanceToStep3}
                  >
                    Continue to Run DQA -&gt;
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: Review & Run DQA */}
            {currentStep === 3 && hasDetectedHeaders && (
              <div className="step-section">
                <div className="review-summary-card">
                  <h2 className="card-subheading">Pre-Audit Review</h2>
                  <div className="review-summary-grid">
                    <div className="review-stat-item">
                      <span className="review-stat-label">Project Wave</span>
                      <strong className="review-stat-value">
                        {projectName.trim() || datasetLabel || "Survey Audit"}
                      </strong>
                    </div>
                    <div className="review-stat-item">
                      <span className="review-stat-label">Data Source</span>
                      <strong className="review-stat-value">
                        {SOURCE_LABELS[sourcePlatform] || sourcePlatform}
                      </strong>
                    </div>
                    <div className="review-stat-item">
                      <span className="review-stat-label">
                        {isAthenaLive ? "Warehouse Table" : "Dataset / Connection"}
                      </span>
                      <strong className="review-stat-value">
                        {datasetLabel}
                        {isAthenaLive && resolvedAthenaRegion
                          ? ` (${resolvedAthenaRegion})`
                          : ""}
                        {(isLiveLink ? liveSelectedSheet : selectedSheet)
                          ? ` (${isLiveLink ? liveSelectedSheet : selectedSheet})`
                          : ""}
                      </strong>
                    </div>
                    <div className="review-stat-item">
                      <span className="review-stat-label">Check Purpose &amp; Mode</span>
                      <strong className="review-stat-value">
                        {checkPurpose === "field_survey"
                          ? "Field Survey"
                          : "Pre-Analysis"}{" "}
                        | {scoringMode === "weighted" ? "Weighted (Option B)" : "Equal Weight"}
                      </strong>
                    </div>
                  </div>

                  <div className="review-mapped-list">
                    <span className="review-stat-label">
                      Mapped Roles ({mappedColumnsSummary.length} fields)
                    </span>
                    <div className="review-chip-row">
                      {mappedColumnsSummary.map(([role, col]) => (
                        <span key={role} className="review-map-chip">
                          {role}: <strong>{col}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {errorMessage && (
                  <div className="inline-error-alert" role="alert">
                    <svg
                      className="alert-icon-sm"
                      viewBox="0 0 20 20"
                      fill="none"
                      aria-hidden="true"
                    >
                      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.8" />
                      <path d="M10 6.5V10.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                      <circle cx="10" cy="13.5" r="1" fill="currentColor" />
                    </svg>
                    <div>{errorMessage}</div>
                  </div>
                )}

                <div className="step-nav-row">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setCurrentStep(2)}
                    disabled={isSubmitting}
                  >
                    &lt;- Back to Mapping
                  </button>
                  <button
                    type="submit"
                    className="btn-primary-cta"
                    style={{ flex: 1 }}
                    disabled={isSubmitting}
                    aria-busy={isSubmitting ? "true" : "false"}
                  >
                    {isSubmitting ? (
                      <>
                        <span className="spinner" aria-hidden="true" />
                        <span>Running 6-Dimension DQA Check...</span>
                      </>
                    ) : (
                      "Run DQA Check"
                    )}
                  </button>
                </div>
              </div>
            )}

            {currentStep !== 3 && errorMessage && (
              <div className="inline-error-alert" role="alert">
                <svg
                  className="alert-icon-sm"
                  viewBox="0 0 20 20"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M10 6.5V10.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  <circle cx="10" cy="13.5" r="1" fill="currentColor" />
                </svg>
                <div>{errorMessage}</div>
              </div>
            )}
          </form>
        </section>
      </div>
    </main>
  );
}
