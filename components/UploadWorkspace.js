"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { loadAuditDraft, saveAuditDraft } from "../lib/draft-storage";

const DATA_SOURCES = [
  { value: "kobotoolbox_export", label: "KoboToolbox (CSV / Excel Export)" },
  { value: "kobotoolbox_api", label: "KoboToolbox (Live API Pull)" },
  { value: "google_forms", label: "Google Forms (CSV / Excel Export)" },
  { value: "zoho_forms", label: "Zoho Forms (CSV / Excel Export)" },
  { value: "zoho_sheet", label: "Zoho Sheet (CSV / Excel Export)" },
  { value: "athena", label: "Athena Warehouse (CSV / Excel Export)" },
  { value: "excel_csv", label: "Other Excel / CSV File" },
];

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
        "start",
      ]),
      agent_id_column: findMatch([
        "agent_id",
        "fba_id",
        "enumerator_id",
        "agent",
        "fba",
        "enumerator",
        "submitted_by",
      ]),
      agent_name_column: findMatch([
        "agent_name",
        "fba_name",
        "enumerator_name",
        "interviewer_name",
      ]),
      agent_contact_column: findMatch([
        "agent_phone",
        "agent_email",
        "fba_phone",
        "fba_email",
        "enumerator_phone",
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

export default function UploadDatasetPage() {
  const router = useRouter();

  const [sourcePlatform, setSourcePlatform] = useState("kobotoolbox_export");
  const [selectedFile, setSelectedFile] = useState(null);
  const [worksheetNames, setWorksheetNames] = useState([]);
  const [selectedSheet, setSelectedSheet] = useState("");
  const [isInspectingFile, setIsInspectingFile] = useState(false);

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

  // Kobo API state
  const [koboServerUrl, setKoboServerUrl] = useState("https://kf.kobotoolbox.org");
  const [koboAssetUid, setKoboAssetUid] = useState("");
  const [koboApiToken, setKoboApiToken] = useState("");
  const [koboPreviewInfo, setKoboPreviewInfo] = useState("");
  const [isFetchingKobo, setIsFetchingKobo] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [draftNotice, setDraftNotice] = useState("");

  const fileInputRef = useRef(null);
  const isKoboApi = sourcePlatform === "kobotoolbox_api";
  const hasDetectedHeaders = detectedColumns.length > 0;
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
          setSourcePlatform(draft.sourcePlatform || "kobotoolbox_export");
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
          if (draft.file) {
            setSelectedFile(draft.file);
            setDraftNotice(
              `Restored "${draft.file.name}" and your column mappings. Adjust any setting below and click Run DQA Check.`
            );
          } else if (draft.koboAssetUid) {
            setDraftNotice(
              "Restored your Kobo settings and column mappings. Re-enter your API Token to pull and re-run."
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

  function applyDetectedHeaders(cols, fileNameForDefault = "") {
    const auto = autoDetectMapping(cols);
    setDetectedColumns(cols);
    setGpsMode(auto.gpsMode);
    setColumnMapping(auto.mapping);

    if (auto.mapping.agent_id_column !== "__none__" || auto.mapping.agent_name_column !== "__none__") {
      if (auto.mapping.phone_column !== "__none__" || auto.mapping.plot_size_column !== "__none__" || auto.mapping.farmer_name_column !== "__none__") {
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

    // Excel (.xlsx) inspection via ExcelJS endpoint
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

  async function handleFetchKoboPreview() {
    setErrorMessage("");
    setKoboPreviewInfo("");

    if (!koboAssetUid.trim() || !koboApiToken.trim()) {
      setErrorMessage("Enter both Kobo Asset UID and Kobo API Token first.");
      return;
    }

    setIsFetchingKobo(true);
    try {
      const res = await fetch("/api/kobo-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serverUrl: koboServerUrl,
          assetUid: koboAssetUid,
          apiToken: koboApiToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Could not connect to KoboToolbox API.");
        return;
      }
      applyDetectedHeaders(data.headers || []);
      setKoboPreviewInfo(
        `Connected to KoboToolbox: ${data.rowCount} submissions and ${data.headers.length} columns detected.`
      );
    } catch {
      setErrorMessage("Network error while contacting KoboToolbox API.");
    } finally {
      setIsFetchingKobo(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");

    if (isKoboApi) {
      if (!koboAssetUid.trim() || !koboApiToken.trim()) {
        setErrorMessage(
          "Enter your Kobo Asset UID and API Token to pull submissions."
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

    setIsSubmitting(true);
    try {
      await saveAuditDraft({
        file: isKoboApi ? null : selectedFile,
        sourcePlatform,
        projectName,
        checkPurpose,
        scoringMode,
        entityScope,
        worksheetNames,
        selectedSheet,
        detectedColumns,
        columnMapping,
        gpsMode,
        templateName,
        koboServerUrl,
        koboAssetUid,
        koboPreviewInfo,
      });

      const formData = new FormData();
      formData.append("sourcePlatform", sourcePlatform);
      formData.append("projectName", projectName);
      formData.append("checkPurpose", checkPurpose);
      formData.append("scoringMode", scoringMode);
      formData.append("entityScope", entityScope);
      formData.append("uniqueKey", columnMapping.unique_key_column);
      formData.append("columnMapping", JSON.stringify(effectiveMapping));
      if (selectedSheet) {
        formData.append("sheetName", selectedSheet);
      }
      if (templateName.trim()) {
        formData.append("templateName", templateName.trim());
      }

      if (isKoboApi) {
        formData.append("koboServerUrl", koboServerUrl);
        formData.append("koboAssetUid", koboAssetUid);
        formData.append("koboApiToken", koboApiToken);
      } else {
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

  return (
    <main id="main-content" className="workspace-stack" tabIndex={-1}>
      <div className="page-intro">
        <div>
          <h1 className="page-heading">Upload &amp; Configure Audit</h1>
          <p className="page-tagline">
            Upload a CSV or multi-sheet Excel export, confirm column roles, and
            generate your 6-dimension DQA Readiness Score.
          </p>
        </div>
        <a
          href="/sample-maize-survey.csv"
          download
          className="sample-download-link"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M8 2.5V10.5M8 10.5L5 7.5M8 10.5L11 7.5M3 13H13"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>Sample CSV</span>
        </a>
      </div>

      {draftNotice && (
        <div className="success-banner" role="status">
          <span>{draftNotice}</span>
        </div>
      )}

      <section className="saas-card" aria-label="Dataset upload and configuration">
        <form onSubmit={handleSubmit} className="form-stack" noValidate>
          {/* Step 1: Data Source & File Upload */}
          <div className="step-section">
            <div className="step-header">
              <span className="step-pill">Step 1</span>
              <h2 className="card-subheading">Data Source &amp; Dataset</h2>
            </div>

            <div className="field-group">
              <label htmlFor="source-platform-select" className="field-label">
                Data Source Platform
              </label>
              <select
                id="source-platform-select"
                className="saas-select"
                value={sourcePlatform}
                onChange={(e) => {
                  setSourcePlatform(e.target.value);
                  setErrorMessage("");
                }}
              >
                {DATA_SOURCES.map((src) => (
                  <option key={src.value} value={src.value}>
                    {src.label}
                  </option>
                ))}
              </select>
            </div>

            {isKoboApi ? (
              <div className="kobo-grid">
                <div className="field-group">
                  <label htmlFor="kobo-server-url" className="field-label">
                    Kobo Server URL
                  </label>
                  <input
                    type="url"
                    id="kobo-server-url"
                    className="saas-input"
                    value={koboServerUrl}
                    onChange={(e) => setKoboServerUrl(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="kobo-asset-uid" className="field-label">
                    Form Asset UID
                  </label>
                  <input
                    type="text"
                    id="kobo-asset-uid"
                    className="saas-input"
                    placeholder="e.g. aK7xP2..."
                    value={koboAssetUid}
                    onChange={(e) => setKoboAssetUid(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="kobo-api-token" className="field-label">
                    API Token
                  </label>
                  <input
                    type="password"
                    id="kobo-api-token"
                    className="saas-input"
                    placeholder="Paste Kobo API token"
                    value={koboApiToken}
                    onChange={(e) => setKoboApiToken(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={handleFetchKoboPreview}
                    disabled={isFetchingKobo}
                  >
                    {isFetchingKobo ? "Connecting..." : "Connect & Detect Columns"}
                  </button>
                  {koboPreviewInfo && (
                    <span className="dropzone-meta">{koboPreviewInfo}</span>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div
                  className={`dropzone ${isDragging ? "dropzone-dragging" : ""} ${
                    selectedFile ? "dropzone-active-file" : ""
                  }`}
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
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                      <path
                        d="M10 13V4M10 4L6.5 7.5M10 4L13.5 7.5M3.5 14.5V15.5C3.5 16.05 3.95 16.5 4.5 16.5H15.5C16.05 16.5 16.5 16.05 16.5 15.5V14.5"
                        stroke="currentColor"
                        strokeWidth="1.7"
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
                        CSV parses directly; Excel workbooks let you choose a worksheet
                      </span>
                    </>
                  )}
                </div>

                {/* Sheet Selector shown ONLY for .xlsx uploads */}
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
          </div>

          {/* Steps 2 & 3 hidden until columns are detected */}
          {hasDetectedHeaders && (
            <>
              {/* Step 2: Core Run Settings */}
              <div className="step-section">
                <div className="step-header">
                  <span className="step-pill">Step 2</span>
                  <h2 className="card-subheading">Core Run Settings</h2>
                  <span className="detected-pill">
                    {detectedColumns.length} columns detected
                  </span>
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
              </div>

              {/* Step 3: Dynamic Entity-Based Column Mapping */}
              <div className="step-section">
                <div className="step-header">
                  <span className="step-pill">Step 3</span>
                  <h2 className="card-subheading">Dynamic Entity Mapping</h2>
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
              </div>
            </>
          )}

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

          {hasDetectedHeaders && (
            <button
              type="submit"
              className="btn-primary-cta"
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
          )}
        </form>
      </section>
    </main>
  );
}
