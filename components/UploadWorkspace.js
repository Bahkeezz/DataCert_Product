"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadAuditDraft, saveAuditDraft } from "../lib/draft-storage";
import DataSourceSelect from "./DataSourceSelect";
import ActiveData from "./ActiveData";
import { autoMinInterviewSeconds } from "../lib/field-behaviour";

const ATHENA_REGIONS = [
  { value: "us-east-1", label: "US East (N. Virginia) - us-east-1" },
  { value: "us-west-2", label: "US West (Oregon) - us-west-2" },
  { value: "eu-west-1", label: "Europe (Ireland) - eu-west-1" },
  { value: "eu-central-1", label: "Europe (Frankfurt) - eu-central-1" },
  { value: "af-south-1", label: "Africa (Cape Town) - af-south-1" },
  { value: "ap-southeast-1", label: "Asia Pacific (Singapore) - ap-southeast-1" },
  { value: "__custom__", label: "Other region…" },
];

const SOURCE_LABELS = {
  kobotoolbox_api: "KoboToolbox",
  google_forms: "Google Forms",
  google_sheets: "Google Sheets",
  zoho_forms: "Zoho Forms",
  zoho_sheet: "Zoho Sheet",
  athena: "Amazon Athena",
  excel_csv: "Uploaded file",
};

function categoryFromPlatform(platform) {
  if (platform === "kobotoolbox_api" || platform === "kobotoolbox_export") {
    return "forms";
  }
  if (
    platform === "google_sheets" ||
    platform === "zoho_sheet" ||
    platform === "google_forms" ||
    platform === "zoho_forms"
  ) {
    return "online_sheets";
  }
  if (platform === "athena") {
    return "warehouse";
  }
  return "local_file";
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
  { value: "farmer", label: "Farmers only" },
  { value: "agent", label: "Agents only" },
  { value: "field_survey_both", label: "Agents and farmers" },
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
      country_column: findMatch(["country", "country_name", "nation"]),
      state_column: findMatch([
        "state",
        "state_name",
        "county",
        "county_name",
        "region",
        "province",
        "admin1",
      ]),
      lga_column: findMatch([
        "lga",
        "lga_name",
        "local_government",
        "local_government_area",
        "sub_county",
        "subcounty",
        "sub_county_name",
        "district",
        "admin2",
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
  country_column: "__none__",
  state_column: "__none__",
  lga_column: "__none__",
  fallback_countries: [],
};

const COUNTRY_CHOICES = [
  { code: "NG", name: "Nigeria" },
  { code: "KE", name: "Kenya" },
];

export default function UploadWorkspace({ initialRunId = "" }) {
  const router = useRouter();

  const [sourceCategory, setSourceCategory] = useState("");
  const [sourcePlatform, setSourcePlatform] = useState("");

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
  const [passMark, setPassMark] = useState(95);
  const [minInterviewMinutes, setMinInterviewMinutes] = useState(""); // blank = automatic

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

  // Connect Zoho (sign in once, then pick a sheet)
  const [zoho, setZoho] = useState({ loaded: false, configured: false, connected: false, email: "" });
  const [zohoBooks, setZohoBooks] = useState([]);
  const [zohoBooksState, setZohoBooksState] = useState("idle"); // idle | loading | ready | error
  const [zohoBook, setZohoBook] = useState("");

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
  const [liveRuns, setLiveRuns] = useState([]);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [showNewDataForm, setShowNewDataForm] = useState(false);
  const [editingRunId, setEditingRunId] = useState(null);
  const [editingRunMeta, setEditingRunMeta] = useState(null);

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
  const autoMinInterviewMinutes =
    Math.round((autoMinInterviewSeconds(detectedColumns) / 60) * 10) / 10;
  const canOpenStep2 =
    hasDetectedHeaders &&
    !isInspectingFile &&
    !isFetchingKobo &&
    !isFetchingLiveLink &&
    !isPreviewingAthena;
  const isGeneralPreAnalysis = checkPurpose === "general_dataset";
  const canOpenStep3 =
    canOpenStep2 &&
    (Boolean(columnMapping.unique_key_column) || isGeneralPreAnalysis);

  const showFarmerFields =
    !isGeneralPreAnalysis &&
    (entityScope === "farmer" || entityScope === "field_survey_both");
  const showAgentFields =
    !isGeneralPreAnalysis &&
    (entityScope === "agent" || entityScope === "field_survey_both");

  const resetWorkspaceForNewCheck = useCallback(() => {
    setEditingRunId(null);
    setEditingRunMeta(null);
    setSourceCategory("");
    setSourcePlatform("");
    setSelectedFile(null);
    setWorksheetNames([]);
    setSelectedSheet("");
    setDetectedColumns([]);
    setColumnMapping(EMPTY_MAPPING);
    setEntityScope("field_survey_both");
    setGpsMode("single");
    setProjectName("");
    setCheckPurpose("field_survey");
    setScoringMode("weighted");
    setPassMark(95);
    setMinInterviewMinutes("");
    setSelectedSavedTemplate("");
    setTemplateName("");
    setKoboApiToken("");
    setKoboAssetUid("");
    setKoboPreviewInfo("");
    setLiveUrl("");
    setLiveToken("");
    setLiveSheets([]);
    setLiveSelectedSheet("");
    setLivePreviewInfo("");
    setAthenaDatabases([]);
    setAthenaDatabase("");
    setAthenaTables([]);
    setAthenaTable("");
    setAthenaPreviewInfo("");
    setDraftNotice("");
    setErrorMessage("");
    setCurrentStep(1);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const loadLiveRuns = useCallback(async () => {
    try {
      const res = await fetch("/api/home?live=1", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setLiveRuns(data.live || []);
      }
    } catch {
      // Ignore optional live runs fetch error
    } finally {
      setLiveLoaded(true);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const params = new URLSearchParams(window.location.search);
      const runIdParam = params.get("runId") || initialRunId;
      if (runIdParam || params.get("editDraft") === "1" || params.get("zoho") || params.get("new") === "1") {
        setShowNewDataForm(true);
      }

      loadLiveRuns();

      if (runIdParam) {
        try {
          const runRes = await fetch(
            `/api/dqa-runs?runId=${encodeURIComponent(runIdParam)}&settingsOnly=1`,
            { cache: "no-store" }
          );
          if (runRes.status === 401) {
            window.location.assign("/login");
            return;
          }
          const runData = await runRes.json();
          if (cancelled) return;
          if (!runRes.ok || !runData.activeRun) {
            setErrorMessage(
              runData.error || "Could not load that dataset's settings."
            );
            return;
          }
          setSavedMappings(runData.savedMappings || []);

          const run = runData.activeRun;
          const cm = run.column_mapping || {};
          const sc = run.source_config || {};
          const LEGACY_PLATFORM = {
            kobotoolbox_export: "excel_csv",
            google_forms: "google_sheets",
            zoho_forms: "zoho_sheet",
          };
          const restoredPlatform =
            LEGACY_PLATFORM[run.source_platform] || run.source_platform || "excel_csv";
          const headers = Array.isArray(cm.headers) ? cm.headers : [];

          const restoredMapping = { ...EMPTY_MAPPING };
          for (const key of Object.keys(EMPTY_MAPPING)) {
            if (cm[key] !== undefined && cm[key] !== null) {
              restoredMapping[key] = cm[key];
            }
          }
          const rawUniqueKey =
            cm.unique_key_column ||
            run.unique_key_field ||
            "";
          restoredMapping.unique_key_column =
            rawUniqueKey === "__all_rows__" ||
            rawUniqueKey === "All columns" ||
            rawUniqueKey === "Full row"
              ? "__all_rows__"
              : rawUniqueKey;

          const restoredGpsMode =
            restoredMapping.gps_lat_column && restoredMapping.gps_lat_column !== "__none__"
              ? "lat_lon"
              : "single";

          setEditingRunId(run.id);
          setEditingRunMeta({
            id: run.id,
            projectName: run.project_name || "",
            sourceType: run.source_type,
            fileName: cm.file_name || "",
            isClosed: Boolean(cm.is_closed),
          });
          setSourcePlatform(restoredPlatform);
          setSourceCategory(categoryFromPlatform(restoredPlatform));
          setProjectName(run.project_name || "");
          setCheckPurpose(run.check_purpose || "field_survey");
          setScoringMode(run.scoring_mode || "weighted");
          setPassMark(Number(cm.pass_mark) === 98 ? 98 : 95);
          setMinInterviewMinutes(
            cm.min_interview_source === "custom" && Number(cm.min_interview_seconds) > 0
              ? String(Math.round((Number(cm.min_interview_seconds) / 60) * 10) / 10)
              : ""
          );
          setEntityScope(cm.entity_scope || "field_survey_both");
          setDetectedColumns(headers);
          setColumnMapping(restoredMapping);
          setGpsMode(restoredGpsMode);
          setTemplateName(cm.template_name || "");

          if (run.source_type === "kobo_api") {
            setKoboServerUrl(sc.serverUrl || "https://kf.kobotoolbox.org");
            setKoboAssetUid(sc.assetUid || "");
            setKoboPreviewInfo(
              sc.assetUid
                ? `Loaded settings for Kobo asset ${sc.assetUid}. Paste your API token in Step 1 before saving changes.`
                : ""
            );
          } else if (run.source_type === "live_link") {
            const tabName = sc.sheetName || cm.sheet_name || "";
            setLiveUrl(sc.liveUrl || "");
            setLiveSelectedSheet(tabName);
            setLiveSheets(tabName ? [tabName] : []);
            setLivePreviewInfo(
              sc.liveUrl
                ? `Connected to saved link${tabName ? ` (${tabName})` : ""}.`
                : ""
            );
          } else if (run.source_type === "athena_live") {
            const savedRegion = String(sc.region || "us-east-1").trim();
            const isPreset = ATHENA_REGIONS.some(
              (r) => r.value !== "__custom__" && r.value === savedRegion
            );
            setAthenaRegionPreset(isPreset ? savedRegion : "__custom__");
            setAthenaCustomRegion(isPreset ? "" : savedRegion);
            setAthenaOutputLocation(sc.outputLocation || "");
            setAthenaDatabase(sc.database || "");
            setAthenaTable(sc.table || "");
            setAthenaDatabases(sc.database ? [sc.database] : []);
            setAthenaTables(sc.table ? [{ name: sc.table }] : []);
            setAthenaPreviewInfo(
              sc.database && sc.table
                ? `Loaded Athena target ${sc.database}.${sc.table}. Enter AWS keys in Step 1 before saving changes.`
                : ""
            );
          } else {
            const savedSheet = sc.sheetName || cm.sheet_name || "";
            setSelectedSheet(savedSheet);
            setWorksheetNames(savedSheet ? [savedSheet] : []);
            // Only attach local draft file if it matches this exact run's filename
            const draft = await loadAuditDraft().catch(() => null);
            if (!cancelled && draft?.file && (!cm.file_name || draft.file.name === cm.file_name)) {
              setSelectedFile(draft.file);
            }
          }

          setCurrentStep(headers.length > 0 ? 2 : 1);
          setDraftNotice(
            `Editing "${run.project_name}". Switch between Step 1, Step 2, and Step 3 freely, then click Save & re-score dataset.`
          );
          return;
        } catch {
          if (!cancelled) {
            setErrorMessage("Could not load that dataset's settings.");
          }
          return;
        }
      }

      try {
        const res = await fetch("/api/dqa-runs?settingsOnly=1", { cache: "no-store" });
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

      // Back from Zoho sign-in
      const zohoResult = params.get("zoho");
      if (zohoResult && !cancelled) {
        setSourcePlatform("zoho_sheet");
        setSourceCategory(categoryFromPlatform("zoho_sheet"));
        if (zohoResult === "denied") setErrorMessage("Zoho wasn't connected. You can try again.");
        else if (zohoResult === "failed") setErrorMessage("We couldn't connect to Zoho. Try again.");
        else if (zohoResult === "not_set_up") setErrorMessage("Zoho sign-in isn't set up on this server yet.");
        params.delete("zoho");
        const rest = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
      }

      if (params.get("editDraft") === "1") {
        const draft = await loadAuditDraft();
        if (!cancelled && draft && draft.detectedColumns?.length > 0) {
          // Google Forms / Zoho Forms are now covered by the Google Sheets / Zoho options
          const LEGACY_PLATFORM = {
            kobotoolbox_export: "excel_csv",
            google_forms: "google_sheets",
            zoho_forms: "zoho_sheet",
          };
          const restoredPlatform =
            LEGACY_PLATFORM[draft.sourcePlatform] || draft.sourcePlatform || "excel_csv";
          setSourcePlatform(restoredPlatform);
          setSourceCategory(categoryFromPlatform(restoredPlatform));
          setProjectName(draft.projectName || "");
          setCheckPurpose(draft.checkPurpose || "field_survey");
          setScoringMode(draft.scoringMode || "weighted");
          setPassMark(Number(draft.passMark) === 98 ? 98 : 95);
          setMinInterviewMinutes(draft.minInterviewMinutes || "");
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
              "We kept your KoboToolbox settings and column matches. Paste your API token again to reload the data."
            );
          } else if (draft.liveUrl) {
            setDraftNotice(
              "We kept your link and column matches from last time."
            );
          }
        }
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, [initialRunId, loadLiveRuns]);

  // Zoho: is sign-in set up, and is this person connected?
  useEffect(() => {
    if (sourcePlatform !== "zoho_sheet" || zoho.loaded) return;
    let cancelled = false;
    fetch("/api/zoho", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        setZoho({
          loaded: true,
          configured: Boolean(d?.configured),
          connected: Boolean(d?.connected),
          email: d?.email || "",
        });
      })
      .catch(() => !cancelled && setZoho((z) => ({ ...z, loaded: true })));
    return () => {
      cancelled = true;
    };
  }, [sourcePlatform, zoho.loaded]);

  useEffect(() => {
    if (!zoho.connected || zohoBooksState !== "idle") return;
    setZohoBooksState("loading");
    fetch("/api/zoho/workbooks", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "");
        setZohoBooks(d.workbooks || []);
        setZohoBooksState("ready");
      })
      .catch(() => setZohoBooksState("error"));
  }, [zoho.connected, zohoBooksState]);

  function connectZoho() {
    window.location.assign("/api/zoho/connect?return=/check-data");
  }

  async function disconnectZoho() {
    setErrorMessage("");
    try {
      const r = await fetch("/api/zoho", { method: "DELETE" });
      if (!r.ok) throw new Error();
      setZoho((z) => ({ ...z, connected: false, email: "" }));
      setZohoBooks([]);
      setZohoBooksState("idle");
      setZohoBook("");
      setLiveUrl("");
      resetDetectedState();
    } catch {
      setErrorMessage("Couldn't disconnect Zoho. Try again.");
    }
  }

  function pickZohoBook(id) {
    setZohoBook(id);
    const book = zohoBooks.find((b) => b.id === id);
    if (!book) return;
    setLiveUrl(book.url);
    setLiveToken("");
    handleFetchLiveLinkPreview("", book.url);
  }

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

  function handleSelectSource(nextPlatform) {
    setSourceCategory(categoryFromPlatform(nextPlatform));
    setSourcePlatform(nextPlatform);
    setCurrentStep(1);
    resetDetectedState();
  }

  function applyDetectedHeaders(cols, fileNameForDefault = "") {
    const auto = autoDetectMapping(cols);
    setDetectedColumns(cols);
    setGpsMode(auto.gpsMode);
    setColumnMapping({
      ...auto.mapping,
      unique_key_column:
        auto.mapping.unique_key_column ||
        (checkPurpose === "general_dataset" ? "__all_rows__" : ""),
    });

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
      country_column: hasHeader(m.country_column) || "__none__",
      state_column: hasHeader(m.state_column) || "__none__",
      lga_column: hasHeader(m.lga_column) || "__none__",
      fallback_countries: Array.isArray(m.fallback_countries)
        ? m.fallback_countries
        : prev.fallback_countries || [],
    }));
  }

  async function handleLoadKoboAssets() {
    setErrorMessage("");
    if (!koboApiToken.trim()) {
      setErrorMessage("Paste your KoboToolbox API token first, then load your forms.");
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
        setErrorMessage("We didn't find any forms in this KoboToolbox account. Check that the token belongs to the right account.");
        return;
      }
      if (!koboAssetUid && list[0]?.uid) {
        setKoboAssetUid(list[0].uid);
        if (!projectName.trim()) {
          setProjectName(list[0].name);
        }
      }
    } catch {
      setErrorMessage("We couldn't reach KoboToolbox. Check your internet connection and try again.");
    } finally {
      setIsLoadingKoboAssets(false);
    }
  }

  async function handleFetchKoboPreview() {
    setErrorMessage("");
    setKoboPreviewInfo("");

    if (!koboAssetUid.trim() || !koboApiToken.trim()) {
      setErrorMessage("Paste your API token and choose a form first.");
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
      setErrorMessage("We couldn't reach KoboToolbox. Check your internet connection and try again.");
    } finally {
      setIsFetchingKobo(false);
    }
  }

  async function handleFetchLiveLinkPreview(requestedSheet = "", urlOverride = "") {
    setErrorMessage("");
    setLivePreviewInfo("");
    const linkUrl = (urlOverride || liveUrl).trim();

    if (!linkUrl) {
      setErrorMessage("Paste the link to your sheet or form first.");
      return;
    }

    setIsFetchingLiveLink(true);
    try {
      const res = await fetch("/api/live-link-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: sourcePlatform,
          url: linkUrl,
          apiToken: liveToken.trim(),
          sheetName: requestedSheet,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDetectedColumns([]);
        setErrorMessage(
          data.error || "We couldn't open that link. Make sure it's shared so anyone with the link can view it."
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
      setErrorMessage("We couldn't open that link. Check your internet connection and try again.");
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
      setErrorMessage("We couldn't load the tables. Check your connection and try again.");
    } finally {
      setIsLoadingAthenaTables(false);
    }
  }

  async function handleConnectAthenaDatabases() {
    setErrorMessage("");
    setAthenaPreviewInfo("");

    if (!resolvedAthenaRegion) {
      setErrorMessage("Choose your AWS region first.");
      return;
    }
    if (!athenaAccessKeyId.trim() || !athenaSecretAccessKey.trim()) {
      setErrorMessage("Enter your AWS access key and secret key.");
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
          data.error || "We couldn't connect to Athena. Double-check your keys and region."
        );
        return;
      }
      const dbs = data.databases || [];
      setAthenaDatabases(dbs);
      if (dbs.length === 0) {
        setErrorMessage("Connected to Athena, but this account has no databases we can read.");
        return;
      }
      setAthenaDatabase(dbs[0]);
      await loadAthenaTablesForDb(dbs[0], creds);
    } catch {
      setErrorMessage("We couldn't reach Athena. Check your internet connection and try again.");
    } finally {
      setIsLoadingAthenaDbs(false);
    }
  }

  async function handlePreviewAthenaTable() {
    setErrorMessage("");
    setAthenaPreviewInfo("");

    if (!athenaOutputLocation.trim().startsWith("s3://")) {
      setErrorMessage(
        "Enter the S3 folder where Athena saves results (it starts with s3://)."
      );
      return;
    }
    if (!athenaDatabase || !athenaTable) {
      setErrorMessage("Choose a database and table first.");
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
          data.error || "We couldn't read that table's columns."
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
      setErrorMessage("We couldn't reach Athena. Check your internet connection and try again.");
    } finally {
      setIsPreviewingAthena(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");

    let fileToSubmit = selectedFile;
    if (isKoboLive) {
      if (!koboAssetUid.trim() || !koboApiToken.trim()) {
        setErrorMessage(
          "Paste your KoboToolbox API token and choose a form before running the check."
        );
        return;
      }
    } else if (isLiveLink) {
      if (!liveUrl.trim()) {
        setErrorMessage("Paste the link to your sheet or form before running the check.");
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
          "Connect to Athena and choose a database, table and results folder before running the check."
        );
        return;
      }
    } else if (!fileToSubmit) {
      if (editingRunId) {
        const draft = await loadAuditDraft().catch(() => null);
        if (
          draft?.file &&
          (!editingRunMeta?.fileName || draft.file.name === editingRunMeta.fileName)
        ) {
          fileToSubmit = draft.file;
        }
      }
      if (!fileToSubmit) {
        setErrorMessage(
          editingRunId
            ? `Re-attach "${editingRunMeta?.fileName || "your CSV or Excel file"}" in Step 1 (Choose data) to save and re-score these settings.`
            : "Upload a CSV or Excel file before running the check."
        );
        return;
      }
    }

    if (!columnMapping.unique_key_column && !isGeneralPreAnalysis) {
      setErrorMessage("Choose the column that gives each response its own ID (for example, submission ID).");
      return;
    }

    const effectiveMapping = {
      ...columnMapping,
      unique_key_column:
        columnMapping.unique_key_column ||
        (isGeneralPreAnalysis ? "__all_rows__" : ""),
      ...(gpsMode === "single"
        ? { gps_lat_column: "__none__", gps_lon_column: "__none__" }
        : { gps_column: "__none__" }),
      ...(isGeneralPreAnalysis
        ? {
            farmer_name_column: "__none__",
            plot_size_column: "__none__",
            gps_column: "__none__",
            gps_lat_column: "__none__",
            gps_lon_column: "__none__",
            agent_id_column: "__none__",
            agent_name_column: "__none__",
            agent_contact_column: "__none__",
          }
        : entityScope === "farmer"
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
        file: isLocalUpload ? fileToSubmit : null,
        sourcePlatform,
        projectName,
        checkPurpose,
        scoringMode,
        passMark,
        minInterviewMinutes,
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
      formData.append("passMark", String(passMark));
      if (Number(minInterviewMinutes) > 0) {
        formData.append("minInterviewMinutes", String(minInterviewMinutes));
      }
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
        formData.append("file", fileToSubmit);
      }

      const targetEndpoint = editingRunId
        ? `/api/dqa-runs/${encodeURIComponent(editingRunId)}/refresh`
        : "/api/dqa-runs";
      const response = await fetch(targetEndpoint, {
        method: "POST",
        body: formData,
      });
      const payload = await response.json();

      if (!response.ok) {
        setErrorMessage(
          payload.error ||
            "We couldn't check this data. Review your settings and try again."
        );
        return;
      }

      const targetRunId = payload.activeRun?.id || editingRunId;
      router.push(`/dqa-score?runId=${encodeURIComponent(targetRunId)}`);
    } catch {
      setErrorMessage(
        "We couldn't reach DataCert. Check your internet connection and try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleAdvanceToStep2() {
    setErrorMessage("");
    if (!hasDetectedHeaders) {
      if (isKoboLive) {
        setErrorMessage("Connect to KoboToolbox first so we can read your columns.");
      } else if (isLiveLink) {
        setErrorMessage("Connect your link first so we can read your columns.");
      } else if (isAthenaLive) {
        setErrorMessage("Connect to Athena and choose a table first so we can read your columns.");
      } else {
        setErrorMessage("Upload a CSV or Excel file first so we can read your columns.");
      }
      return;
    }
    setCurrentStep(2);
  }

  function handleAdvanceToStep3() {
    setErrorMessage("");
    if (!columnMapping.unique_key_column && !isGeneralPreAnalysis) {
      setErrorMessage("Choose the column that gives each response its own ID before you continue.");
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
    [
      isGeneralPreAnalysis ? "Unique ID" : "Response ID",
      columnMapping.unique_key_column === "__all_rows__"
        ? "Full row duplicate check"
        : columnMapping.unique_key_column,
    ],
    ...(isGeneralPreAnalysis
      ? [
          ["Date Column", columnMapping.date_column],
          ["Phone Column", columnMapping.phone_column],
        ]
      : []),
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
    ...(!isGeneralPreAnalysis
      ? [
          ["Country", columnMapping.country_column],
          ["State / County", columnMapping.state_column],
          ["LGA / Sub-county", columnMapping.lga_column],
        ]
      : []),
  ].filter(([, col]) => col && col !== "__none__");

  const isShowingLiveView =
    liveLoaded && liveRuns.length > 0 && !showNewDataForm && currentStep === 1;

  return (
    <main id="main-content" className="workspace-stack check-data-shell" tabIndex={-1}>
      <div className="fcx-intro no-print">
        <nav className="fcx-crumbs" aria-label="Breadcrumb">
          <span>Data</span>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Check data</span>
        </nav>
        <div className="cd-header-row">
          <div>
            <h1 className="fcx-title">
              {editingRunId
                ? `Edit settings: ${editingRunMeta?.projectName || projectName || "Dataset"}`
                : "Check your survey data"}
            </h1>
            <p className="fcx-tagline">
              {editingRunId
                ? "Change any step (source, column matches, or scoring rules) and save to re-score this exact dataset."
                : "Monitor connected datasets or bring in a new source to score quality in minutes."}
            </p>
          </div>
          {isShowingLiveView && (
            <button
              type="button"
              className="cd-add-btn"
              onClick={() => {
                resetWorkspaceForNewCheck();
                setShowNewDataForm(true);
              }}
            >
              + Check new data
            </button>
          )}
          {!isShowingLiveView && editingRunId && (
            <div className="cd-header-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  resetWorkspaceForNewCheck();
                  setShowNewDataForm(true);
                  router.replace("/check-data?new=1");
                }}
              >
                + Start new check
              </button>
              <Link
                href={`/dqa-score?runId=${encodeURIComponent(editingRunId)}`}
                className="secondary-btn"
              >
                &lt;- Back to Quality Score
              </Link>
            </div>
          )}
          {!isShowingLiveView && !editingRunId && liveRuns.length > 0 && (
            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                setErrorMessage("");
                setCurrentStep(1);
                setShowNewDataForm(false);
              }}
            >
              &lt;- Back to Live datasets
            </button>
          )}
        </div>
      </div>

      {draftNotice && (
        <div className="success-banner" role="status">
          <span>{draftNotice}</span>
        </div>
      )}

      {isShowingLiveView ? (
        <ActiveData live={liveRuns} onRefreshList={loadLiveRuns} />
      ) : !liveLoaded && !showNewDataForm ? (
        <div className="ld-loading-card" aria-busy="true">
          Loading connected datasets...
        </div>
      ) : (
        <div className="upload-studio-wrap">
          <section
            className="upload-studio-card"
            aria-label="Guided dataset upload and configuration"
          >
          {/* 3-Step Horizontal Progress Stepper */}
          <nav className="upload-stepper-3" aria-label="Upload workflow steps">
            {[
              { step: 1, label: "Choose data", enabled: true },
              { step: 2, label: "Match columns", enabled: canOpenStep2 },
              { step: 3, label: "Review & run", enabled: canOpenStep3 },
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
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <form onSubmit={handleSubmit} className="form-stack" noValidate>
            {/* STEP 1: 4-Category Source Selector */}
            {currentStep === 1 && (
              <div className="step-section">
                <div className="field-group ds-field">
                  <span className="field-label" id="data-source-label">
                    Data source
                  </span>
                  <DataSourceSelect
                    id="data-source-select"
                    labelId="data-source-label"
                    value={sourcePlatform}
                    onChange={handleSelectSource}
                  />
                </div>

                {/* CATEGORY 1: FORMS */}
                {sourceCategory === "forms" && (
                  <div className="athena-panel">
                    {sourcePlatform === "kobotoolbox_api" && (
                      <>
                        <div className="field-stack-single">
                          <MaskedTokenInput
                            id="kobo-api-token"
                            name="kobo_api_token"
                            label="KoboToolbox API token"
                            placeholder="Paste your Kobo API token"
                            value={koboApiToken}
                            onChange={(e) => setKoboApiToken(e.target.value)}
                          />
                          <p className="field-hint">
                            In KoboToolbox, open <strong>Account Settings → Security</strong> and
                            copy your API key.
                          </p>
                        </div>

                        <div className="athena-actions-row">
                          <button
                            type="button"
                            className="secondary-btn"
                            onClick={handleLoadKoboAssets}
                            disabled={isLoadingKoboAssets}
                          >
                            {isLoadingKoboAssets ? "Loading your forms…" : "Load my forms"}
                          </button>
                        </div>

                        {koboAssets.length > 0 && (
                          <div className="field-stack-single">
                            <div className="field-group">
                              <label htmlFor="kobo-form-select" className="field-label">
                                Choose your form ({koboAssets.length} found)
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
                          </div>
                        )}

                        <details className="advanced-options">
                          <summary>Advanced: a different server, or enter a form ID yourself</summary>
                          <div className="athena-grid">
                            <div className="field-group">
                              <label htmlFor="kobo-server-url" className="field-label">
                                KoboToolbox server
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

                            <div className="field-group">
                              <label htmlFor="kobo-asset-uid" className="field-label">
                                Form ID (from the form's URL)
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
                        </details>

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
                                <span>Connecting…</span>
                              </>
                            ) : (
                              "Use this form"
                            )}
                          </button>
                          {koboPreviewInfo && (
                            <span className="detected-pill">{koboPreviewInfo}</span>
                          )}
                        </div>
                      </>
                    )}

                  </div>
                )}

                {/* CATEGORY 2: ONLINE SHEETS */}
                {sourceCategory === "online_sheets" && (
                  <div className="athena-panel">
                    <div className="athena-grid">
                      <div className="field-group">
                        <label htmlFor="online-sheet-url" className="field-label">
                          {sourcePlatform === "google_sheets"
                            ? "Google Sheet link"
                            : "Zoho Sheet or Zoho Forms link"}
                        </label>
                        <input
                          type="url"
                          id="online-sheet-url"
                          name="online_sheet_url"
                          className="saas-input"
                          placeholder={
                            sourcePlatform === "google_sheets"
                              ? "https://docs.google.com/spreadsheets/d/..."
                              : "https://sheet.zoho.com/... or https://workdrive.zohopublic.com/..."
                          }
                          autoComplete="off"
                          value={liveUrl}
                          onChange={(e) => setLiveUrl(e.target.value)}
                        />
                        <p className="field-hint" style={{ marginTop: "6px" }}>
                          {sourcePlatform === "google_sheets"
                            ? "Set Share to 'Anyone with the link can view' in Google Sheets, then paste the link."
                            : "In Zoho Sheet or WorkDrive, set Share access so anyone on the internet can view it, then paste the link."}
                        </p>
                      </div>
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
                            <span>Connecting…</span>
                          </>
                        ) : (
                          "Connect"
                        )}
                      </button>
                      {livePreviewInfo && (
                        <span className="detected-pill">{livePreviewInfo}</span>
                      )}
                    </div>

                    {liveSheets.length > 0 && (
                      <div className="field-group">
                        <label htmlFor="online-sheet-tab" className="field-label">
                          Which tab? ({liveSheets.length} found)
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
                    <div className="athena-grid">

                      <div className="field-group">
                        <label htmlFor="athena-access-key" className="field-label">
                          AWS access key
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
                        label="AWS secret key"
                        placeholder="Paste your secret key"
                        value={athenaSecretAccessKey}
                        onChange={(e) => setAthenaSecretAccessKey(e.target.value)}
                      />
                      <div className="field-group">
                        <label htmlFor="athena-region-select" className="field-label">
                          AWS region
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
                            Region code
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
                            <span>Connecting…</span>
                          </>
                        ) : (
                          "Connect to Athena"
                        )}
                      </button>
                    </div>

                    <p className="athena-security-note">
                      Your keys are only used for this session. DataCert never saves them.
                    </p>

                    {athenaDatabases.length > 0 && (
                      <div className="athena-catalog-box">
                        <div className="athena-grid">
                          <div className="field-group">
                            <label htmlFor="athena-db-select" className="field-label">
                              Database ({athenaDatabases.length} found)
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
                                ? "(loading…)"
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
                                <option value="">This database has no tables</option>
                              ) : (
                                athenaTables.map((tbl) => (
                                  <option key={tbl.name} value={tbl.name}>
                                    {tbl.name}
                                    {tbl.columns?.length
                                      ? ` (${tbl.columns.length} columns)`
                                      : ""}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>

                          <div className="field-group">
                            <label htmlFor="athena-output-bucket" className="field-label">
                              S3 results folder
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
                        </div>
                        <p className="field-hint">
                          Athena saves query results to an S3 folder. Use the same one
                          your team uses in the AWS console (it starts with s3://).
                        </p>

                        <div className="athena-preview-bar">
                          <button
                            type="button"
                            className="btn-primary-cta"
                            style={{ width: "auto", minWidth: "200px" }}
                            onClick={handlePreviewAthenaTable}
                            disabled={
                              isPreviewingAthena ||
                              isLoadingAthenaTables ||
                              !athenaDatabase ||
                              !athenaTable
                            }
                          >
                            {isPreviewingAthena
                              ? "Reading table…"
                              : "Use this table"}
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
                          Reading your file…
                        </span>
                      ) : selectedFile ? (
                        <>
                          <span className="dropzone-title">{selectedFile.name}</span>
                          <span className="dropzone-meta">
                            {(selectedFile.size / 1024).toFixed(1)} KB
                            {selectedSheet ? ` · Tab: ${selectedSheet}` : ""}
                            {hasDetectedHeaders
                              ? ` · ${detectedColumns.length} columns found`
                              : ""}
                            {" · "}
                            <span className="dropzone-browse">Choose a different file</span>
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="dropzone-title">
                            Drag your file here, or{" "}
                            <span className="dropzone-browse">choose a file</span>
                          </span>
                          <span className="dropzone-meta">
                            If your Excel file has several tabs, you'll pick one next
                          </span>
                        </>
                      )}

                      <div
                        className="dropzone-footer-bar"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="dropzone-badges">
                          <span className="dropzone-spec-pill">CSV or Excel</span>
                          <span className="dropzone-spec-pill">Up to 10 MB</span>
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
                          <span>Try with sample data</span>
                        </a>
                      </div>
                    </div>

                    {worksheetNames.length > 0 && (
                      <div className="field-group">
                        <label htmlFor="worksheet-select" className="field-label">
                          Which tab? ({worksheetNames.length} found)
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
                      ? "Reading your file…"
                      : "Continue →"}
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
                        ? ` · Region: ${resolvedAthenaRegion}`
                        : ""}
                      {(isLiveLink ? liveSelectedSheet : selectedSheet)
                        ? ` · Sheet: ${
                            isLiveLink ? liveSelectedSheet : selectedSheet
                          }`
                        : ""}
                      {` · ${detectedColumns.length} columns found`}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setCurrentStep(1)}
                  >
                    Change data
                  </button>
                </div>

                <div className="controls-grid">
                  <div className="field-group">
                    <label htmlFor="project-name-input" className="field-label">
                      Name this check
                    </label>
                    <input
                      type="text"
                      id="project-name-input"
                      className="saas-input"
                      placeholder="e.g. Kano maize survey, March 2026"
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="unique-key-select" className="field-label">
                      {isGeneralPreAnalysis ? "Primary ID column (optional)" : "Response ID column"}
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
                      {isGeneralPreAnalysis ? (
                        <option value="__all_rows__">
                          No ID column (check exact duplicate rows)
                        </option>
                      ) : (
                        <option value="">
                          Choose the column with a unique ID per response
                        </option>
                      )}
                      {detectedColumns.map((col) => (
                        <option key={col} value={col}>
                          {col}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field-group">
                    <label htmlFor="check-purpose-select" className="field-label">
                      What is this data for?
                    </label>
                    <select
                      id="check-purpose-select"
                      className="saas-select"
                      value={checkPurpose}
                      onChange={(e) => {
                        const next = e.target.value;
                        setCheckPurpose(next);
                        if (next === "general_dataset" && !columnMapping.unique_key_column) {
                          setColumnMapping((prev) => ({
                            ...prev,
                            unique_key_column: "__all_rows__",
                          }));
                        } else if (next === "field_survey" && columnMapping.unique_key_column === "__all_rows__") {
                          setColumnMapping((prev) => ({
                            ...prev,
                            unique_key_column: "",
                          }));
                        }
                      }}
                    >
                      <option value="field_survey">Field survey (agents and respondents)</option>
                      <option value="general_dataset">General dataset (pre-analysis, any data)</option>
                    </select>
                  </div>

                  <div className="field-group">
                    <label htmlFor="scoring-mode-select" className="field-label">
                      How to score
                    </label>
                    <select
                      id="scoring-mode-select"
                      className="saas-select"
                      value={scoringMode}
                      onChange={(e) => setScoringMode(e.target.value)}
                    >
                      <option value="weighted">Weighted, recommended (key checks count more)</option>
                      <option value="equal">Equal (every check counts the same)</option>
                    </select>
                  </div>
                </div>

                <div className="mapping-panel">
                  {!isGeneralPreAnalysis ? (
                    <div className="mapping-top-stack">
                      <div className="field-group">
                        <span className="field-label">
                          Who is in this data?
                        </span>
                        <div
                          className="segmented-control-3"
                          role="radiogroup"
                          aria-label="Who is in this data?"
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
                            Use saved column matches
                          </label>
                          <select
                            id="saved-template-select"
                            className="saas-select"
                            value={selectedSavedTemplate}
                            onChange={(e) => applySavedMappingTemplate(e.target.value)}
                          >
                            <option value="">None (we matched columns automatically)</option>
                            {savedMappings.map((m) => (
                              <option key={m.template_name} value={m.template_name}>
                                {m.template_name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="preanalysis-banner">
                      <strong>Pre-analysis quality checks enabled:</strong> DataCert will automatically check blank cells across all columns, mixed or broken numbers/dates/emails, and duplicate IDs or rows.
                    </div>
                  )}

                  <div className="mapping-grid">
                    {isGeneralPreAnalysis && (
                      <>
                        <div className="field-group">
                          <label htmlFor="map-pre-date" className="field-label">
                            Date column (optional)
                          </label>
                          <select
                            id="map-pre-date"
                            className="saas-select"
                            value={columnMapping.date_column}
                            onChange={(e) =>
                              setColumnMapping((p) => ({
                                ...p,
                                date_column: e.target.value,
                              }))
                            }
                          >
                            <option value="__none__">Auto-detect dates</option>
                            {detectedColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field-group">
                          <label htmlFor="map-pre-phone" className="field-label">
                            Phone column (optional)
                          </label>
                          <select
                            id="map-pre-phone"
                            className="saas-select"
                            value={columnMapping.phone_column}
                            onChange={(e) =>
                              setColumnMapping((p) => ({
                                ...p,
                                phone_column: e.target.value,
                              }))
                            }
                          >
                            <option value="__none__">Not in my data</option>
                            {detectedColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}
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
                            <option value="__none__">Not in my data</option>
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
                            <option value="__none__">Not in my data</option>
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
                            <option value="__none__">Not in my data</option>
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
                            <option value="__none__">Not in my data</option>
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
                              GPS location
                            </label>
                            <button
                              type="button"
                              className="link-inline-btn"
                              onClick={() =>
                                setGpsMode((m) => (m === "single" ? "lat_lon" : "single"))
                              }
                            >
                              {gpsMode === "single"
                                ? "Latitude and longitude are separate columns"
                                : "GPS is in one column"}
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
                              <option value="__none__">Not in my data</option>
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
                                <option value="__none__">No latitude</option>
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
                                <option value="__none__">No longitude</option>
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
                            Agent ID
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
                            <option value="__none__">Not in my data</option>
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
                            <option value="__none__">Not in my data</option>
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
                            <option value="__none__">Not in my data</option>
                            {detectedColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}

                    {!isGeneralPreAnalysis && (
                      <>
                        <div className="map-section-label">Location</div>
                        {[
                          ["map-country", "Country", "country_column"],
                          ["map-state", "State / County", "state_column"],
                          ["map-lga", "LGA / Sub-county", "lga_column"],
                        ].map(([id, label, key]) => (
                          <div className="field-group" key={key}>
                            <label htmlFor={id} className="field-label">
                              {label}
                            </label>
                            <select
                              id={id}
                              className="saas-select"
                              value={columnMapping[key] || "__none__"}
                              onChange={(e) =>
                                setColumnMapping((p) => ({ ...p, [key]: e.target.value }))
                              }
                            >
                              <option value="__none__">Not in my data</option>
                              {detectedColumns.map((col) => (
                                <option key={col} value={col}>
                                  {col}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                        {(columnMapping.country_column || "__none__") === "__none__" && (
                          <fieldset className="field-group country-pick">
                            <legend className="field-label">Countries in this data</legend>
                            <div className="country-pick-row">
                              {COUNTRY_CHOICES.map((c) => {
                                const list = columnMapping.fallback_countries || [];
                                const on = list.includes(c.code);
                                return (
                                  <label key={c.code} className={`check-chip ${on ? "check-chip-on" : ""}`}>
                                    <input
                                      type="checkbox"
                                      checked={on}
                                      onChange={() =>
                                        setColumnMapping((p) => {
                                          const cur = p.fallback_countries || [];
                                          return {
                                            ...p,
                                            fallback_countries: on
                                              ? cur.filter((x) => x !== c.code)
                                              : [...cur, c.code],
                                          };
                                        })
                                      }
                                    />
                                    {c.name}
                                  </label>
                                );
                              })}
                            </div>
                          </fieldset>
                        )}
                      </>
                    )}

                    <div className="field-group">
                      <label htmlFor="save-template-name" className="field-label">
                        Save these matches for next time (optional)
                      </label>
                      <input
                        type="text"
                        id="save-template-name"
                        className="saas-input"
                        placeholder="e.g. Kano maize survey"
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
                    ← Back
                  </button>
                  <button
                    type="button"
                    className="btn-primary-cta"
                    style={{ width: "auto", minWidth: "220px" }}
                    onClick={handleAdvanceToStep3}
                  >
                    Continue →
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: Review & Run DQA */}
            {currentStep === 3 && hasDetectedHeaders && (
              <div className="step-section">
                <div className="review-summary-card">
                  <h2 className="card-subheading">Check everything looks right</h2>
                  <div className="review-summary-grid">
                    <div className="review-stat-item">
                      <span className="review-stat-label">Name</span>
                      <strong className="review-stat-value">
                        {projectName.trim() || datasetLabel || "Survey Audit"}
                      </strong>
                    </div>
                    <div className="review-stat-item">
                      <span className="review-stat-label">Data from</span>
                      <strong className="review-stat-value">
                        {SOURCE_LABELS[sourcePlatform] || sourcePlatform}
                      </strong>
                    </div>
                    <div className="review-stat-item">
                      <span className="review-stat-label">
                        {isAthenaLive ? "Table" : "File or link"}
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
                      <span className="review-stat-label">Purpose and scoring</span>
                      <strong className="review-stat-value">
                        {checkPurpose === "field_survey"
                          ? "Field survey"
                          : "General dataset (pre-analysis)"}
                        {" · "}
                        {scoringMode === "weighted" ? "Weighted" : "Equal"}
                      </strong>
                    </div>
                    <div className="review-stat-item">
                      <label htmlFor="pass-mark-select" className="review-stat-label">
                        Pass mark
                      </label>
                      <select
                        id="pass-mark-select"
                        className="saas-select"
                        value={passMark}
                        onChange={(e) => setPassMark(Number(e.target.value))}
                      >
                        <option value={95}>95% (standard)</option>
                        <option value={98}>98% (strict)</option>
                      </select>
                    </div>
                    {checkPurpose === "field_survey" && (
                      <div className="review-stat-item">
                        <label htmlFor="min-interview-input" className="review-stat-label">
                          Shortest allowed interview
                        </label>
                        <div className="input-suffix-wrap">
                          <input
                            id="min-interview-input"
                            type="number"
                            min="1"
                            step="0.5"
                            inputMode="decimal"
                            className="saas-input"
                            placeholder={`Auto (${autoMinInterviewMinutes} min)`}
                            value={minInterviewMinutes}
                            onChange={(e) => setMinInterviewMinutes(e.target.value)}
                          />
                          <span className="input-suffix">min</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="review-mapped-list">
                    <span className="review-stat-label">
                      Columns we'll check ({mappedColumnsSummary.length})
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
                    ← Back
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
                        <span>{editingRunId ? "Saving & re-scoring..." : "Checking your data..."}</span>
                      </>
                    ) : editingRunId ? (
                      "Save & re-score dataset"
                    ) : (
                      "Check data quality"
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
      )}
    </main>
  );
}
