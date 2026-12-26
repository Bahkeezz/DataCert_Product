"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import ExportMenu from "../../components/ExportMenu";
import RefreshButton from "../../components/RefreshButton";
import CleanupGuide from "../../components/CleanupGuide";
import InsightsView from "../../components/InsightsView";
import { useEffect, useMemo, useState } from "react";
import {
  buildAgentErrorMessage,
  DIMENSION_HELP,
  DIMENSION_LABELS,
  downloadCsv,
  groupFlagsByDimension,
} from "../../lib/report-utils";

import { resolveFieldPoints } from "../../lib/geo/resolve-points";
import { COUNTRIES } from "../../lib/geo/countries";

const PAGE_SIZE = 25;

const VALID_SUBTABS = new Set([
  "overview",
  "flagged_agents",
  "cleared_agents",
  "field_behaviour",
  "insights",
  "cleanup",
]);

const POINT_FLAG_LABELS = {
  TOO_FAST: "Too fast",
  OVERLAP: "Overlapping",
  ODD_HOURS: "Odd hours",
  TIME_ORDER: "End before start",
  SAME_SPOT: "Same spot",
  SAME_COORDS: "Copied GPS",
};

const SOURCE_LABELS = {
  kobotoolbox_api: "KoboToolbox",
  kobotoolbox_export: "KoboToolbox Export",
  google_sheets: "Google Sheets",
  google_forms: "Google Forms",
  zoho_sheet: "Zoho Sheet",
  zoho_forms: "Zoho Forms",
  athena: "Amazon Athena",
  excel_csv: "CSV / Excel Upload",
};

function formatRelativeTime(value) {
  if (!value) return "just now";
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return "just now";
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} ${mins === 1 ? "min" : "mins"} ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} ${hrs === 1 ? "hr" : "hrs"} ago`;
  const days = Math.round(hrs / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

function DimIcon({ tier }) {
  const props = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  if (tier === "pass") {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="9" />
        <polyline points="8.5 12.5 11 15 15.5 9.5" />
      </svg>
    );
  }
  if (tier === "warn") {
    return (
      <svg {...props}>
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function fmtSeconds(totalSeconds) {
  if (totalSeconds === null || totalSeconds === undefined) return "--";
  const secs = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const r = secs % 60;
  return r ? `${m}m ${r}s` : `${m} min`;
}

// Leaflet needs the browser, so the map loads on the client only
const FieldMap = dynamic(() => import("../../components/FieldMap"), {
  ssr: false,
  loading: () => <section className="saas-card field-map-loading">Loading map…</section>,
});

const TIMING_COLUMNS = [
  { key: "too_fast", label: "Too fast", hint: "Below minimum time" },
  { key: "overlaps", label: "Overlapping", hint: "Started before previous ended" },
  { key: "odd_hours", label: "Odd hours", hint: "Outside 05:00 to 22:00" },
];

const LOCATION_COLUMNS = [
  { key: "same_spot", label: "Same spot", hint: "60%+ within 50 m" },
  { key: "duplicate_coords", label: "Copied GPS", hint: "Exact GPS repeat" },
];

export default function DqaScoreDashboardPage() {
  const [activeRun, setActiveRun] = useState(null);
  const [dimensions, setDimensions] = useState([]);
  const [flaggedRows, setFlaggedRows] = useState([]);
  const [isLoading, setIsLoading] = useState(true);


  const [activeSubTab, setActiveSubTab] = useState("overview");
  const [selectedAgentId, setSelectedAgentId] = useState(null);
  const [issueDimensionFilter, setIssueDimensionFilter] = useState("all");
  const [flaggedStatusFilter, setFlaggedStatusFilter] = useState("all"); // "all" | "flagged" | "review"
  const [flaggedSearch, setFlaggedSearch] = useState("");
  const [flaggedPage, setFlaggedPage] = useState(1);
  const [selectedReviewIds, setSelectedReviewIds] = useState([]);

  // Field behaviour map + synchronized location/status/agent filters
  const [fbCountryFilter, setFbCountryFilter] = useState("all");
  const [fbStateFilter, setFbStateFilter] = useState("all");
  const [fbAgentFilter, setFbAgentFilter] = useState("all");
  const [fbMapMode, setFbMapMode] = useState("heat");
  const [fbMapWarningsOnly, setFbMapWarningsOnly] = useState(false);
  const [fbStatusFilter, setFbStatusFilter] = useState("all"); // "all" | "warnings" | "passed"
  const [fbSearch, setFbSearch] = useState("");
  const [fbPage, setFbPage] = useState(1);
  const [inspectedBehaviourAgentId, setInspectedBehaviourAgentId] = useState(null);
  const [fbModalViewMode, setFbModalViewMode] = useState("flagged"); // "flagged" | "all"
  const [editingMinBench, setEditingMinBench] = useState(false);
  const [minBenchInput, setMinBenchInput] = useState("");
  const [isUpdatingBench, setIsUpdatingBench] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [resolvedGeoData, setResolvedGeoData] = useState({ points: [], loadedGeos: {} });

  // Manual Clear (Overlook) state
  const [clearTarget, setClearTarget] = useState(null); // { mode: "agent" | "batch_review" | "row", agentId?, agentIds?, rowId?, label?, isHighRisk? }
  const [clearReason, setClearReason] = useState("");
  const [integrityConfirmed, setIntegrityConfirmed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const [clearedPage, setClearedPage] = useState(1);
  const [printMode, setPrintMode] = useState("full"); // "full" | "individual_agent" | "cleared_list"
  const [copiedKey, setCopiedKey] = useState("");
  const [feedbackMsg, setFeedbackMsg] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  async function loadRun(runId = "") {
    setIsLoading(true);
    try {
      const url = runId
        ? `/api/dqa-runs?runId=${encodeURIComponent(runId)}`
        : "/api/dqa-runs";
      const res = await fetch(url, { cache: "no-store" });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setActiveRun(data.activeRun || null);
      setDimensions(data.dimensions || []);
      setFlaggedRows(data.flaggedRows || []);
      setClearedPage(1);
      setFlaggedPage(1);
    } finally {
      setIsLoading(false);
    }
  }

  // Pass mark is chosen at upload and saved with the check
  const greenThreshold =
    Number(activeRun?.column_mapping?.pass_mark) === 98 ? 98 : 95;

  function selectSubTab(nextTab) {
    setActiveSubTab(nextTab);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", nextTab);
      if (activeRun?.id && !url.searchParams.get("runId")) {
        url.searchParams.set("runId", String(activeRun.id));
      }
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    } catch {
      /* ignore URL sync error */
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reqTab = params.get("tab");
    if (reqTab && VALID_SUBTABS.has(reqTab)) {
      setActiveSubTab(reqTab);
    }
    loadRun(params.get("runId") || "");

    const onAfterPrint = () => setPrintMode("full");
    window.addEventListener("afterprint", onAfterPrint);
    return () => window.removeEventListener("afterprint", onAfterPrint);
  }, []);

  const agents = useMemo(
    () =>
      Array.isArray(activeRun?.agent_summaries)
        ? activeRun.agent_summaries
        : [],
    [activeRun]
  );

  const hasMappedAgents = agents.length > 0;
  const fieldSummary = activeRun?.column_mapping?.field_behaviour;
  const hasFieldBehaviour = Boolean(fieldSummary?.available);
  // Checks run before the location update only have timing numbers
  const hasTiming = hasFieldBehaviour && fieldSummary.has_timing !== false;
  const hasLocation = hasFieldBehaviour && Boolean(fieldSummary.has_location);
  const BEHAVIOUR_COLUMNS = [
    ...(hasTiming ? TIMING_COLUMNS : []),
    ...(hasLocation ? LOCATION_COLUMNS : []),
  ];
  const cleanupSummary = activeRun?.column_mapping?.cleanup || null;
  const cleanupCount = Array.isArray(cleanupSummary?.columns)
    ? cleanupSummary.columns.reduce((n, c) => n + c.items.length, 0)
    : 0;
  const hasAreas =
    Array.isArray(activeRun?.column_mapping?.areas) && activeRun.column_mapping.areas.length > 0;
  const fieldPoints = useMemo(
    () =>
      Array.isArray(activeRun?.column_mapping?.field_points)
        ? activeRun.column_mapping.field_points
        : [],
    [activeRun]
  );

  useEffect(() => {
    setFbCountryFilter("all");
    setFbStateFilter("all");
    setFbAgentFilter("all");
    setFbPage(1);
    setInspectedBehaviourAgentId(null);
  }, [activeRun?.id]);

  // Lazy-resolve Country & State boundaries for all GPS points (even without Country/State columns)
  useEffect(() => {
    let cancelled = false;
    if (fieldPoints.length === 0) {
      setResolvedGeoData({ points: [], loadedGeos: {} });
      return;
    }
    setResolvedGeoData({ points: fieldPoints, loadedGeos: {} });
    resolveFieldPoints(fieldPoints).then((res) => {
      if (!cancelled) setResolvedGeoData(res);
    });
    return () => {
      cancelled = true;
    };
  }, [fieldPoints]);

  // Build Country/State/point map per agent from resolved GPS points
  const agentGeoMap = useMemo(() => {
    const map = new Map();
    for (const p of resolvedGeoData.points || []) {
      let rec = map.get(p.a);
      if (!rec) {
        rec = { countries: new Set(), states: new Set(), points: [] };
        map.set(p.a, rec);
      }
      if (p.c) rec.countries.add(p.c);
      if (p.s) rec.states.add(p.s);
      rec.points.push(p);
    }
    return map;
  }, [resolvedGeoData.points]);

  const behaviourWarnings = hasFieldBehaviour
    ? BEHAVIOUR_COLUMNS.reduce((n, c) => n + Number(fieldSummary[c.key] || 0), 0)
    : 0;

  const allBehaviourAgents = useMemo(() => {
    return agents
      .filter((a) => a.field_behaviour)
      .map((a) => {
        const warning_total = BEHAVIOUR_COLUMNS.reduce(
          (n, c) => n + Number(a.field_behaviour[c.key] || 0),
          0
        );
        const geoRec = agentGeoMap.get(a.agent_id);
        const states = geoRec ? Array.from(geoRec.states) : [];
        const countries = geoRec ? Array.from(geoRec.countries) : [];
        const countryLabels = countries.map((cc) => COUNTRIES[cc]?.name || cc);
        const locationLabel =
          states.length > 0
            ? `${states.slice(0, 2).join(", ")}${states.length > 2 ? ` +${states.length - 2}` : ""}`
            : countryLabels.length > 0
              ? countryLabels.join(", ")
              : "Location not mapped";
        return {
          ...a,
          warning_total,
          geo_countries: countries,
          geo_states: states,
          geo_points: geoRec ? geoRec.points : [],
          location_label: locationLabel,
          location_search: `${states.join(" ")} ${countryLabels.join(" ")}`.toLowerCase(),
        };
      })
      .sort((a, b) => b.warning_total - a.warning_total || (a.agent_name || a.agent_id).localeCompare(b.agent_name || b.agent_id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agents, agentGeoMap, hasTiming, hasLocation]);

  // Apply synchronized map slicers (Country -> State -> Agent)
  const locationScopedBehaviourAgents = useMemo(() => {
    return allBehaviourAgents.filter((a) => {
      if (fbCountryFilter !== "all" && !a.geo_countries.includes(fbCountryFilter)) return false;
      if (fbStateFilter !== "all" && !a.geo_states.includes(fbStateFilter)) return false;
      if (fbAgentFilter !== "all" && a.agent_id !== fbAgentFilter) return false;
      return true;
    });
  }, [allBehaviourAgents, fbCountryFilter, fbStateFilter, fbAgentFilter]);

  const fbCounts = useMemo(() => {
    let warnings = 0;
    let passed = 0;
    for (const a of locationScopedBehaviourAgents) {
      if (a.warning_total > 0) warnings += 1;
      else passed += 1;
    }
    return { all: locationScopedBehaviourAgents.length, warnings, passed };
  }, [locationScopedBehaviourAgents]);

  const behaviourAgents = useMemo(() => {
    const q = fbSearch.trim().toLowerCase();
    return locationScopedBehaviourAgents.filter((a) => {
      if (fbStatusFilter === "warnings" && a.warning_total === 0) return false;
      if (fbStatusFilter === "passed" && a.warning_total > 0) return false;
      if (!q) return true;
      const hay = `${a.agent_name || ""} ${a.agent_contact || ""} ${a.agent_id || ""} ${a.location_search}`.toLowerCase();
      return hay.includes(q);
    });
  }, [locationScopedBehaviourAgents, fbStatusFilter, fbSearch]);

  const totalBehaviourPages = Math.max(1, Math.ceil(behaviourAgents.length / PAGE_SIZE));
  const safeBehaviourPage = Math.min(fbPage, totalBehaviourPages);
  const pagedBehaviourAgents = behaviourAgents.slice(
    (safeBehaviourPage - 1) * PAGE_SIZE,
    safeBehaviourPage * PAGE_SIZE
  );

  const inspectedBehaviourAgent = useMemo(
    () =>
      inspectedBehaviourAgentId
        ? allBehaviourAgents.find((a) => a.agent_id === inspectedBehaviourAgentId) || null
        : null,
    [allBehaviourAgents, inspectedBehaviourAgentId]
  );

  function openBehaviourAgentModal(agent) {
    if (!agent) return;
    setInspectedBehaviourAgentId(agent.agent_id);
    setFbModalViewMode(agent.warning_total > 0 ? "flagged" : "all");
  }

  const inspectedRespondents = useMemo(() => {
    if (!inspectedBehaviourAgent) return { all: [], flagged: [] };
    const BEHAVIOUR_CODES = new Set([
      "TOO_FAST",
      "OVERLAP",
      "ODD_HOURS",
      "TIME_ORDER",
      "SAME_SPOT",
      "SAME_COORDS",
    ]);
    const byRow = new Map();

    // 1. Seed from geo_points (gives duration, start time, state/country, respondent key if stored)
    for (const pt of inspectedBehaviourAgent.geo_points || []) {
      const codes = (pt.f || []).filter((c) => BEHAVIOUR_CODES.has(c));
      byRow.set(pt.r, {
        rowNumber: pt.r,
        respondentId: pt.k || "",
        durationSec: pt.d !== null && pt.d !== undefined ? pt.d : null,
        durationLabel: pt.d !== null && pt.d !== undefined ? fmtSeconds(pt.d) : "",
        started: pt.t || "--",
        location: [pt.s, pt.cn].filter(Boolean).join(", ") || `${pt.la}, ${pt.lo}`,
        codes: new Set(codes),
      });
    }

    // 2. Merge flaggedRows for this agent (works even without GPS / field_points)
    for (const f of flaggedRows) {
      if (f.agent_id !== inspectedBehaviourAgent.agent_id) continue;
      if (!BEHAVIOUR_CODES.has(f.error_code)) continue;
      let entry = byRow.get(f.row_number);
      if (!entry) {
        entry = {
          rowNumber: f.row_number,
          respondentId: f.unique_key_value || "",
          durationSec: null,
          durationLabel: "",
          started: "--",
          location: "--",
          codes: new Set(),
        };
        byRow.set(f.row_number, entry);
      }
      if (!entry.respondentId && f.unique_key_value) {
        entry.respondentId = f.unique_key_value;
      }
      entry.codes.add(f.error_code);
      if (!entry.durationLabel && f.error_code === "TOO_FAST" && f.error_message) {
        const m = String(f.error_message).match(/Interview took ([^.]+)\./i);
        if (m) entry.durationLabel = m[1].trim();
      }
    }

    const list = Array.from(byRow.values())
      .map((item) => {
        const issueList = Array.from(item.codes).map(
          (c) => POINT_FLAG_LABELS[c] || c
        );
        const isTooFast =
          item.codes.has("TOO_FAST") ||
          (item.durationSec !== null &&
            fieldSummary?.min_seconds &&
            item.durationSec < fieldSummary.min_seconds);
        return {
          ...item,
          issueList,
          isFlagged: issueList.length > 0,
          isTooFast,
        };
      })
      .sort((a, b) => {
        if (a.isFlagged !== b.isFlagged) return a.isFlagged ? -1 : 1;
        return a.rowNumber - b.rowNumber;
      });

    return {
      all: list,
      flagged: list.filter((x) => x.isFlagged),
    };
  }, [inspectedBehaviourAgent, flaggedRows, fieldSummary]);

  const inspectedBehaviourIndex = inspectedBehaviourAgent
    ? behaviourAgents.findIndex((a) => a.agent_id === inspectedBehaviourAgent.agent_id)
    : -1;
  const openFlags = useMemo(() => {
    const LEGACY_REMOVED_CODES = new Set(["BACK_TO_BACK", "IMPOSSIBLE_TRAVEL"]);
    return flaggedRows.filter(
      (f) => f.resolution_status === "open" && !LEGACY_REMOVED_CODES.has(f.error_code)
    );
  }, [flaggedRows]);

  // Group open flagged rows by agent (even if unmapped, group under Dataset so user can act/clear)
  const flaggedAgentGroups = useMemo(() => {
    const summaryMap = new Map(agents.map((a) => [a.agent_id, a]));
    const groups = new Map();

    for (const f of openFlags) {
      const key = f.agent_id || "Dataset";
      if (!groups.has(key)) {
        const meta = summaryMap.get(key);
        groups.set(key, {
          agent_id: key,
          agent_name: f.agent_name || meta?.agent_name || null,
          agent_contact: meta?.agent_contact || null,
          total_rows: meta?.total_rows || Number(activeRun?.total_rows || 0),
          score_pct: meta ? Number(meta.score_pct) : null,
          open_flags: [],
          flagged_row_nums: new Set(),
          dims_failed: new Set(),
        });
      }
      const g = groups.get(key);
      g.open_flags.push(f);
      g.flagged_row_nums.add(f.row_number);
      g.dims_failed.add(DIMENSION_LABELS[f.dimension_name] || f.dimension_name);
    }

    return Array.from(groups.values())
      .map((g) => ({
        ...g,
        flagged_rows_count: g.flagged_row_nums.size,
        dimensions_list: Array.from(g.dims_failed),
      }))
      .sort((a, b) => b.flagged_rows_count - a.flagged_rows_count);
  }, [openFlags, agents, activeRun]);

  // Cleared / Passed agents (0 open flags and score >= threshold OR manually resolved exception)
  const clearedAgentsList = useMemo(() => {
    if (!hasMappedAgents) return [];
    const openMap = new Map(flaggedAgentGroups.map((g) => [g.agent_id, g]));
    const resolvedByAgent = new Map();
    for (const f of flaggedRows) {
      if (f.resolution_status !== "open") {
        resolvedByAgent.set(
          f.agent_id,
          (resolvedByAgent.get(f.agent_id) || 0) + 1
        );
      }
    }

    return agents
      .filter((ag) => {
        const hasOpen = openMap.has(ag.agent_id);
        return !hasOpen && Number(ag.score_pct) >= greenThreshold;
      })
      .map((ag) => {
        const resolvedCount = resolvedByAgent.get(ag.agent_id) || 0;
        const isException =
          ag.clearance_category === "cleared_exception" || resolvedCount > 0;
        return {
          ...ag,
          is_exception: isException,
          status_label: isException ? "Passed (Exception)" : "Passed (Clean)",
        };
      });
  }, [agents, hasMappedAgents, flaggedAgentGroups, flaggedRows, greenThreshold]);

  const cleanRowsPreview = useMemo(() => {
    const raw = activeRun?.column_mapping?.clean_records_preview;
    return Array.isArray(raw) ? raw : [];
  }, [activeRun]);

  const flaggedStatusCounts = useMemo(() => {
    let review = 0;
    let flagged = 0;
    for (const g of flaggedAgentGroups) {
      if (g.score_pct !== null && g.score_pct >= 80) review += 1;
      else flagged += 1;
    }
    return { all: flaggedAgentGroups.length, review, flagged };
  }, [flaggedAgentGroups]);

  const filteredFlaggedGroups = useMemo(() => {
    const q = flaggedSearch.trim().toLowerCase();
    return flaggedAgentGroups.filter((g) => {
      const isReview = g.score_pct !== null && g.score_pct >= 80;
      if (flaggedStatusFilter === "review" && !isReview) return false;
      if (flaggedStatusFilter === "flagged" && isReview) return false;
      if (!q) return true;
      const hay = `${g.agent_name || ""} ${g.agent_contact || ""} ${g.agent_id || ""} ${g.dimensions_list.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [flaggedAgentGroups, flaggedStatusFilter, flaggedSearch]);

  const totalFlaggedPages = Math.max(
    1,
    Math.ceil(filteredFlaggedGroups.length / PAGE_SIZE)
  );
  const safeFlaggedPage = Math.min(flaggedPage, totalFlaggedPages);
  const pagedFlaggedGroups = filteredFlaggedGroups.slice(
    (safeFlaggedPage - 1) * PAGE_SIZE,
    safeFlaggedPage * PAGE_SIZE
  );

  const filteredFlaggedRows = useMemo(() => {
    const q = flaggedSearch.trim().toLowerCase();
    if (!q) return openFlags;
    return openFlags.filter((f) => {
      const dim = DIMENSION_LABELS[f.dimension_name] || f.dimension_name || "";
      const hay = `row ${f.row_number} ${f.unique_key_value || ""} ${dim} ${f.error_message || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [openFlags, flaggedSearch]);

  const totalFlaggedRowPages = Math.max(
    1,
    Math.ceil(filteredFlaggedRows.length / PAGE_SIZE)
  );
  const safeFlaggedRowPage = Math.min(flaggedPage, totalFlaggedRowPages);
  const pagedFlaggedRows = filteredFlaggedRows.slice(
    (safeFlaggedRowPage - 1) * PAGE_SIZE,
    safeFlaggedRowPage * PAGE_SIZE
  );

  const selectedAgentGroup = useMemo(
    () =>
      selectedAgentId
        ? flaggedAgentGroups.find((g) => g.agent_id === selectedAgentId) || null
        : null,
    [flaggedAgentGroups, selectedAgentId]
  );

  const selectedAgentDimensionGroups = useMemo(
    () =>
      selectedAgentGroup
        ? groupFlagsByDimension(selectedAgentGroup.open_flags)
        : [],
    [selectedAgentGroup]
  );

  const activeIssueDimensionFilter =
    issueDimensionFilter === "all" ||
    selectedAgentDimensionGroups.some((g) => g.dimension === issueDimensionFilter)
      ? issueDimensionFilter
      : "all";

  const visibleAgentDimensionGroups = useMemo(
    () =>
      activeIssueDimensionFilter === "all"
        ? selectedAgentDimensionGroups
        : selectedAgentDimensionGroups.filter(
            (g) => g.dimension === activeIssueDimensionFilter
          ),
    [selectedAgentDimensionGroups, activeIssueDimensionFilter]
  );

  useEffect(() => {
    setIssueDimensionFilter("all");
  }, [selectedAgentId]);

  const selectedAgentIndex = selectedAgentGroup
    ? filteredFlaggedGroups.findIndex((g) => g.agent_id === selectedAgentGroup.agent_id)
    : -1;

  useEffect(() => {
    if (!selectedAgentGroup && !inspectedBehaviourAgent) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setSelectedAgentId(null);
        setClearTarget(null);
        setInspectedBehaviourAgentId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedAgentGroup, inspectedBehaviourAgent]);

  async function handleManualClearSubmit(event) {
    event.preventDefault();
    if (!clearTarget) return;
    if (clearTarget.isHighRisk && !integrityConfirmed) {
      setErrorMessage("Confirm you reviewed these high-risk flags before passing.");
      return;
    }
    setErrorMessage("");
    setFeedbackMsg("");

    setIsBusy(true);
    try {
      const res = await fetch("/api/clearance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "overlook_row",
          runId: activeRun.id,
          rowId: clearTarget.mode === "row" ? clearTarget.rowId : undefined,
          agentId: clearTarget.mode === "agent" ? clearTarget.agentId : undefined,
          agentIds:
            clearTarget.mode === "batch_review" ? clearTarget.agentIds : undefined,
          reason: clearReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "We couldn't save that approval. Try again.");
        return;
      }

      setActiveRun(data.activeRun);
      setDimensions(data.dimensions || []);
      setFlaggedRows(data.flaggedRows || []);
      if (clearTarget.mode === "batch_review") {
        setSelectedReviewIds([]);
      } else if (clearTarget.mode === "agent") {
        setSelectedReviewIds((prev) =>
          prev.filter((id) => id !== clearTarget.agentId)
        );
      }
      setClearTarget(null);
      setClearReason("");
      setIntegrityConfirmed(false);
      setFeedbackMsg(
        clearTarget.mode === "batch_review"
          ? `${clearTarget.agentIds?.length || 0} Review agent(s) marked as OK. Scores updated.`
          : clearTarget.mode === "agent"
            ? `All issues for ${clearTarget.label || clearTarget.agentId} marked as OK. Scores updated.`
            : "Row marked as OK. Scores updated."
      );
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsBusy(false);
    }
  }

  function openClearTarget(target) {
    setErrorMessage("");
    setClearTarget(target);
    setClearReason("");
    setIntegrityConfirmed(false);
  }

  function renderManualClearForm(className = "replace-box no-print") {
    if (!clearTarget) return null;
    const PRESET_REASONS = [
      "Minor gap verified by phone with respondent",
      "Within acceptable field tolerance (non-critical)",
      "Confirmed clean / corrected in master dataset",
    ];
    return (
      <form
        onSubmit={handleManualClearSubmit}
        className={className}
        style={{ marginBottom: "16px" }}
      >
        <div className="field-label-row">
          <span className="field-label">
            {clearTarget.mode === "batch_review"
              ? `Mark ${clearTarget.agentIds?.length || 0} selected Review agent(s) as OK`
              : clearTarget.mode === "agent"
                ? `Mark all issues for ${clearTarget.label || clearTarget.agentId} as OK`
                : "Mark this row as OK"}
          </span>
          <button
            type="button"
            className="link-inline-btn"
            onClick={() => {
              setClearTarget(null);
              setClearReason("");
              setIntegrityConfirmed(false);
            }}
          >
            Cancel
          </button>
        </div>
        {clearTarget.isHighRisk && (
          <div className="warning-banner" style={{ marginBottom: "4px" }}>
            <label className="fcx-check-inline" style={{ color: "#92400E" }}>
              <input
                type="checkbox"
                checked={integrityConfirmed}
                onChange={(e) => setIntegrityConfirmed(e.target.checked)}
              />
              <span>
                High-risk alert (score under 80% or Integrity/GPS flag). Confirm you verified these rows before clearing.
              </span>
            </label>
          </div>
        )}
        <div className="dqs-preset-chips" aria-label="Quick audit reason presets">
          {PRESET_REASONS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`dqs-preset-chip ${clearReason === preset ? "is-active" : ""}`}
              onClick={() => setClearReason(preset)}
            >
              {preset}
            </button>
          ))}
        </div>
        <input
          type="text"
          className="saas-input"
          placeholder="Audit reason required (min 4 characters, e.g. Verified with respondent)"
          value={clearReason}
          onChange={(e) => setClearReason(e.target.value)}
        />
        <button
          type="submit"
          className="secondary-btn"
          style={{ alignSelf: "flex-start" }}
          disabled={
            isBusy ||
            clearReason.trim().length < 4 ||
            (Boolean(clearTarget.isHighRisk) && !integrityConfirmed)
          }
        >
          {isBusy ? "Saving..." : "Confirm & mark OK"}
        </button>
      </form>
    );
  }

  async function handleSaveMinBenchmark(e) {
    e.preventDefault();
    const mins = Number(minBenchInput);
    if (!Number.isFinite(mins) || mins <= 0) {
      setErrorMessage("Enter a minimum time greater than 0 minutes.");
      return;
    }
    setErrorMessage("");
    setFeedbackMsg("");
    setIsUpdatingBench(true);
    try {
      const res = await fetch(`/api/dqa-runs/${activeRun.id}/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minInterviewMinutes: mins }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(
          data.error || "Could not re-check with that minimum time. Try again."
        );
        return;
      }
      setEditingMinBench(false);
      setFeedbackMsg(`Minimum time updated to ${mins} min and check re-scored.`);
      await loadRun(activeRun.id);
    } catch {
      setErrorMessage("Could not reach DataCert to update the minimum time.");
    } finally {
      setIsUpdatingBench(false);
    }
  }

  async function handleToggleClosed() {
    if (!activeRun?.id) return;
    const nextClosed = !Boolean(activeRun.column_mapping?.is_closed);
    setErrorMessage("");
    setFeedbackMsg("");
    setIsUpdatingStatus(true);
    try {
      const res = await fetch(`/api/dqa-runs/${encodeURIComponent(activeRun.id)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closed: nextClosed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Could not update dataset status. Try again.");
        return;
      }
      setFeedbackMsg(
        data.message ||
          (nextClosed
            ? "Dataset closed and moved to Past Checks."
            : "Dataset reopened and restored to active monitoring.")
      );
      window.dispatchEvent(new Event("datacert-runs-updated"));
      await loadRun(activeRun.id);
    } catch {
      setErrorMessage("Could not reach DataCert to update dataset status.");
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  function triggerPrint(mode) {
    setPrintMode(mode);
    setTimeout(() => window.print(), 150);
  }

  function copyWithFeedback(key, text) {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 2200);
  }

  function handleBulkDownloadAllFlaggedCsv() {
    const slug = String(activeRun?.project_name || "datacert")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    const rows = [];
    for (const grp of flaggedAgentGroups) {
      for (const item of grp.open_flags) {
        rows.push([
          grp.agent_id,
          grp.agent_name || "",
          item.row_number,
          item.unique_key_value,
          DIMENSION_LABELS[item.dimension_name] || item.dimension_name,
          item.error_code,
          item.error_message,
        ]);
      }
    }
    downloadCsv(
      `${slug}-all-flagged-reports.csv`,
      [
        "Agent ID",
        "Agent Name",
        "Row #",
        "Unique Key",
        "Dimension",
        "Error Code",
        "What to Fix",
      ],
      rows
    );
  }

  function handleDownloadSingleAgentCsv(grp) {
    const slug = grp.agent_id.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    downloadCsv(
      `${slug}-error-report.csv`,
      ["Agent ID", "Row #", "Unique Key", "Dimension", "What to Fix"],
      grp.open_flags.map((f) => [
        grp.agent_id,
        f.row_number,
        f.unique_key_value,
        DIMENSION_LABELS[f.dimension_name] || f.dimension_name,
        f.error_message,
      ])
    );
  }

  function handleDownloadClearedCsv() {
    const slug = String(activeRun?.project_name || "datacert")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    if (hasMappedAgents) {
      downloadCsv(
        `${slug}-cleared-agents.csv`,
        ["Agent ID", "Agent Name", "Clean Rows", "Total Rows", "DQA Score (%)", "Status"],
        clearedAgentsList.map((ag) => [
          ag.agent_id,
          ag.agent_name || "Unlisted",
          ag.clean_rows,
          ag.total_rows,
          Number(ag.score_pct).toFixed(1),
          ag.status_label,
        ])
      );
    } else {
      downloadCsv(
        `${slug}-clean-rows.csv`,
        ["Row #", "Unique Key", "Status"],
        cleanRowsPreview.map((r) => [r.row_number, r.unique_key_value, "Cleared"])
      );
    }
  }

  if (isLoading) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <section className="saas-card">
          <p className="page-tagline">Loading your quality score…</p>
        </section>
      </main>
    );
  }

  if (!activeRun) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <section className="saas-card empty-state-box">
          <h1 className="page-heading">Quality Score</h1>
          <p className="page-tagline">
            You haven't checked any data yet. Upload a file or connect a form
            and your quality score will appear here.
          </p>
          <Link href="/check-data" className="btn-primary-cta" style={{ maxWidth: "240px" }}>
            Check data
          </Link>
        </section>
      </main>
    );
  }

  const scoreNumber = Number(activeRun.readiness_score);
  const effectiveGate =
    scoreNumber >= greenThreshold
      ? "green"
      : scoreNumber >= 80
        ? "yellow"
        : "red";

  const allAgentsCleared =
    hasMappedAgents &&
    clearedAgentsList.length === agents.length &&
    openFlags.length === 0;

  const isTargetedPrint =
    printMode === "individual_agent" || printMode === "cleared_list";

  const totalCleanPages = Math.max(
    1,
    Math.ceil(cleanRowsPreview.length / PAGE_SIZE)
  );
  const safeCleanPage = Math.min(clearedPage, totalCleanPages);
  const pagedCleanRows = cleanRowsPreview.slice(
    (safeCleanPage - 1) * PAGE_SIZE,
    safeCleanPage * PAGE_SIZE
  );

  const scoreDelta = scoreNumber - greenThreshold;
  const keyColumnLabel =
    activeRun.column_mapping?.unique_key_column || activeRun.unique_key_field || "id";
  const tabOrTable =
    activeRun.column_mapping?.sheet_name ||
    activeRun.source_config?.sheetName ||
    activeRun.source_config?.table ||
    activeRun.project_name;
  const tabOrTableLabel =
    activeRun.column_mapping?.sheet_name || activeRun.source_config?.sheetName
      ? "Sheet Tab Name"
      : activeRun.source_config?.table
        ? "Warehouse Table"
        : "Dataset Name";
  const isLiveSource = [
    "kobotoolbox_api",
    "google_sheets",
    "google_forms",
    "zoho_sheet",
    "zoho_forms",
    "athena",
  ].includes(activeRun.source_config?.platform || activeRun.source_platform);
  const sourceLabel =
    SOURCE_LABELS[activeRun.source_config?.platform || activeRun.source_platform] ||
    "Uploaded File";
  const lastValidatedText = formatRelativeTime(
    activeRun.last_synced_at || activeRun.created_at
  );

  return (
    <main id="main-content" className="workspace-stack dqs-shell" tabIndex={-1}>
      <div className="print-only-header">
        <img src="/logo.svg" alt="DataCert" className="brand-logo" />
        <span className="gate-badge gate-muted">
          {printMode === "individual_agent" && selectedAgentGroup
            ? `Agent Error Report: ${selectedAgentGroup.agent_id}`
            : printMode === "cleared_list"
              ? "Passed Agents Report"
              : activeRun.check_purpose === "field_survey"
                ? "Data Quality Report: Field Survey"
                : "Data Quality Report: Analysis"}
        </span>
      </div>

      {/* Breadcrumb + Top Header */}
      <div className={`dqs-header-wrap ${isTargetedPrint ? "no-print" : ""}`}>
        <nav className="fcx-crumbs no-print" aria-label="Breadcrumb">
          <Link href="/check-data">Check Data</Link>
          <span aria-hidden="true">/</span>
          <span>{activeRun.project_name}</span>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Quality Score</span>
        </nav>

        <div className="dqs-topbar">
          <div className="dqs-title-wrap">
            <h1 className="fcx-title">Quality Score: {activeRun.project_name}</h1>
            {activeRun.column_mapping?.is_closed && (
              <span className="status-closed-pill">Closed</span>
            )}
          </div>

          <div className="action-bar no-print">
            <RefreshButton
              run={activeRun}
              hideTimestamp
              onRefreshed={(data) => {
                setErrorMessage("");
                setFeedbackMsg(data.message || "Refreshed.");
                loadRun(activeRun.id);
              }}
              onError={(msg) => setErrorMessage(msg)}
            />

            <Link
              href={`/check-data?runId=${encodeURIComponent(activeRun.id)}`}
              className="neutral-btn dqs-action-btn"
            >
              Change settings
            </Link>

            <button
              type="button"
              className="neutral-btn dqs-action-btn"
              disabled={isUpdatingStatus}
              onClick={handleToggleClosed}
            >
              {isUpdatingStatus
                ? "Saving..."
                : activeRun.column_mapping?.is_closed
                  ? "Reopen dataset"
                  : "Close dataset"}
            </button>

            <ExportMenu
              items={[
                {
                  label: "Print or save as PDF",
                  icon: "print",
                  onSelect: () => triggerPrint("full"),
                },
                {
                  label: "Download Excel",
                  icon: "excel",
                  href: `/api/dqa-runs/${activeRun.id}/excel`,
                },
              ]}
            />

            {hasMappedAgents && (
              <Link
                href={`/clearance?runId=${activeRun.id}&from=dqa-score&tab=${activeSubTab}`}
                className="btn-primary-cta dqs-approve-btn"
              >
                Approve payments →
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Hero Score Banner with 4 KPI Cards */}
      <section
        className={`dqs-hero dqs-hero-${effectiveGate} ${isTargetedPrint ? "no-print" : ""}`}
        aria-label="Overall quality score summary"
      >
        <div className="dqs-hero-grid">
          <div className="dqs-hero-left">
            <span className="dqs-hero-eyebrow">Overall Quality Score</span>
            <div className="dqs-hero-score-row">
              <strong className="dqs-hero-num tabular-nums">
                {scoreNumber.toFixed(1)}%
              </strong>
              <span
                className={`dqs-gate-pill dqs-gate-${effectiveGate}`}
              >
                {effectiveGate === "green"
                  ? "Passed"
                  : effectiveGate === "yellow"
                    ? "Needs review"
                    : "Not ready"}
              </span>
            </div>

            <div className="dqs-gauge">
              <div className="dqs-gauge-labels tabular-nums">
                <span>
                  {scoreNumber.toFixed(1)}% score · {greenThreshold.toFixed(1)}% pass mark
                </span>
              </div>
              <div className="dqs-gauge-track" aria-hidden="true">
                <span
                  className={`dqs-gauge-fill dqs-fill-${effectiveGate}`}
                  style={{ width: `${Math.max(0, Math.min(100, scoreNumber))}%` }}
                />
                <span
                  className="dqs-gauge-target"
                  style={{ left: `${greenThreshold}%` }}
                />
              </div>
              <div className={`dqs-gauge-delta tabular-nums ${scoreDelta >= 0 ? "ok" : "warn"}`}>
                {scoreDelta >= 0 ? "+" : ""}
                {scoreDelta.toFixed(1)}%
              </div>
            </div>
          </div>

          <div className="dqs-hero-kpis">
            <div className="dqs-kpi-card">
              <span className="dqs-kpi-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="4" y="4" width="16" height="16" rx="2.5" />
                  <path d="M8 9h8M8 13h8M8 17h5" />
                </svg>
              </span>
              <strong className="dqs-kpi-val tabular-nums">
                {Number(activeRun.total_rows || 0).toLocaleString()}
              </strong>
              <span className="dqs-kpi-label">Total Rows Analyzed</span>
              <span className="dqs-kpi-sub">100% processed</span>
            </div>

            <div className="dqs-kpi-card">
              <span className="dqs-kpi-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M5 4v16M5 5h11l-2 4 2 4H5" />
                </svg>
              </span>
              <strong className="dqs-kpi-val tabular-nums">
                {openFlags.length.toLocaleString()}
              </strong>
              <span className="dqs-kpi-label">Issues Flagged</span>
              <span className="dqs-kpi-sub tabular-nums">
                Across {Number(activeRun.flagged_rows_count || 0).toLocaleString()} rows
              </span>
            </div>

            <div className="dqs-kpi-card">
              <span className="dqs-kpi-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <circle cx="8" cy="15" r="4" />
                  <path d="M11 12l8-8M16 7l3 3" />
                </svg>
              </span>
              <strong className="dqs-kpi-val">{keyColumnLabel}</strong>
              <span className="dqs-kpi-label">Key Identifier Column</span>
              <span className="dqs-kpi-sub">Primary ID</span>
            </div>

            <div className="dqs-kpi-card">
              <span className="dqs-kpi-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="3.5" y="4" width="17" height="16" rx="2.5" />
                  <path d="M3.5 9.5h17M9.5 9.5V20" />
                </svg>
              </span>
              <strong className="dqs-kpi-val">{tabOrTable}</strong>
              <span className="dqs-kpi-label">{tabOrTableLabel}</span>
              <span className="dqs-kpi-sub">
                {isLiveSource ? "Connected live" : "Uploaded file"}
              </span>
            </div>
          </div>
        </div>

        <div className="dqs-hero-footer tabular-nums">
          <span>Source: {sourceLabel}</span>
          <span aria-hidden="true">·</span>
          <span>Last validated: {lastValidatedText}</span>
          <span aria-hidden="true">·</span>
          <span>
            {Number(activeRun.clean_rows || 0).toLocaleString()} of{" "}
            {Number(activeRun.total_rows || 0).toLocaleString()} rows passed 100% clean
          </span>
        </div>
      </section>

      {allAgentsCleared && (
        <div
          className={`clean-audit-banner ${isTargetedPrint ? "no-print" : ""}`}
          role="status"
        >
          <span>Every agent passed. No issues left to fix.</span>
        </div>
      )}

      {feedbackMsg && (
        <div className="success-banner no-print" role="status">
          <span>{feedbackMsg}</span>
        </div>
      )}

      {errorMessage && (
        <div className="inline-error-alert no-print" role="alert">
          <div>{errorMessage}</div>
        </div>
      )}

      {/* Clean Underline Tab Navigation */}
      <nav className="dqs-tabs-bar no-print" aria-label="DQA score sub-views">
        <div className="dqs-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "overview"}
            className={`dqs-tab ${activeSubTab === "overview" ? "dqs-tab-active" : ""}`}
            onClick={() => selectSubTab("overview")}
          >
            <span>Summary</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "flagged_agents"}
            className={`dqs-tab ${activeSubTab === "flagged_agents" ? "dqs-tab-active" : ""}`}
            onClick={() => selectSubTab("flagged_agents")}
          >
            <span>Needs fixing</span>
            <span className="dqs-tab-count dqs-count-warn tabular-nums">
              {hasMappedAgents ? flaggedAgentGroups.length : openFlags.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "cleared_agents"}
            className={`dqs-tab ${activeSubTab === "cleared_agents" ? "dqs-tab-active" : ""}`}
            onClick={() => selectSubTab("cleared_agents")}
          >
            <span>{hasMappedAgents ? "Passed agents" : "Passed rows"}</span>
            <span className="dqs-tab-count dqs-count-pass tabular-nums">
              {hasMappedAgents ? clearedAgentsList.length : activeRun.clean_rows}
            </span>
          </button>

          {hasFieldBehaviour && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === "field_behaviour"}
              className={`dqs-tab ${activeSubTab === "field_behaviour" ? "dqs-tab-active" : ""}`}
              onClick={() => selectSubTab("field_behaviour")}
            >
              <span>Field behaviour</span>
              {behaviourWarnings > 0 && (
                <span className="dqs-tab-count dqs-count-muted tabular-nums">
                  {behaviourWarnings}
                </span>
              )}
            </button>
          )}

          {hasAreas && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === "insights"}
              className={`dqs-tab ${activeSubTab === "insights" ? "dqs-tab-active" : ""}`}
              onClick={() => selectSubTab("insights")}
            >
              <span>Insights</span>
            </button>
          )}

          {cleanupSummary && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === "cleanup"}
              className={`dqs-tab ${activeSubTab === "cleanup" ? "dqs-tab-active" : ""}`}
              onClick={() => selectSubTab("cleanup")}
            >
              <span>Clean-up guide</span>
              {cleanupCount > 0 && (
                <span className="dqs-tab-count dqs-count-muted tabular-nums">
                  {cleanupCount}
                </span>
              )}
            </button>
          )}
        </div>
      </nav>

      {activeSubTab === "insights" && hasAreas && (
        <section className="no-print" aria-label="Insights">
          <InsightsView
            run={activeRun}
            agents={agents}
            flaggedRows={flaggedRows}
            dimensions={dimensions}
            passMark={greenThreshold}
          />
        </section>
      )}

      {activeSubTab === "cleanup" && cleanupSummary && (
        <section className="no-print" aria-label="Clean-up guide">
          <CleanupGuide
            run={activeRun}
            onApplied={(data) => {
              setErrorMessage("");
              setFeedbackMsg(data.message || "Fixes applied.");
              loadRun(activeRun.id);
            }}
            onError={(msg) => setErrorMessage(msg)}
          />
        </section>
      )}

      {/* Field behaviour: speed, timing and location checks */}
      {activeSubTab === "field_behaviour" && hasFieldBehaviour && (
        <section className="workspace-stack no-print" aria-label="Field behaviour">
          <div className="fb-stats">
            {hasTiming && (
              <>
                <div className="fb-stat fb-stat-bench">
                  <div className="fb-bench-head">
                    <span className="fb-stat-label">Minimum time allowed</span>
                    {isLiveSource && !editingMinBench && (
                      <button
                        type="button"
                        className="link-inline-btn fb-bench-change"
                        onClick={() => {
                          setMinBenchInput(
                            String(
                              Math.max(
                                1,
                                Math.round((Number(fieldSummary.min_seconds || 300) / 60) * 10) / 10
                              )
                            )
                          );
                          setEditingMinBench(true);
                        }}
                      >
                        Change
                      </button>
                    )}
                  </div>
                  {editingMinBench ? (
                    <form onSubmit={handleSaveMinBenchmark} className="fb-bench-form">
                      <input
                        type="number"
                        min="0.5"
                        step="0.5"
                        className="saas-input fb-bench-input"
                        aria-label="Minimum interview minutes"
                        value={minBenchInput}
                        onChange={(e) => setMinBenchInput(e.target.value)}
                      />
                      <span className="fb-bench-unit">min</span>
                      <button
                        type="submit"
                        className="secondary-btn fb-bench-apply"
                        disabled={isUpdatingBench}
                      >
                        {isUpdatingBench ? "Saving..." : "Apply"}
                      </button>
                      <button
                        type="button"
                        className="neutral-btn fb-bench-apply"
                        disabled={isUpdatingBench}
                        onClick={() => setEditingMinBench(false)}
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <strong className="fb-stat-value tabular-nums">
                      {fmtSeconds(fieldSummary.min_seconds)}
                    </strong>
                  )}
                  <span className="fb-stat-hint">
                    {fieldSummary.min_source === "auto"
                      ? `Auto benchmark (${fieldSummary.question_count} questions)`
                      : "Custom benchmark"}
                  </span>
                </div>
                <div className="fb-stat">
                  <span className="fb-stat-label">Average interview time</span>
                  <strong className="fb-stat-value tabular-nums">
                    {fmtSeconds(fieldSummary.median_seconds)}
                  </strong>
                  <span className="fb-stat-hint">Median time spent</span>
                </div>
              </>
            )}
            {BEHAVIOUR_COLUMNS.map((c) => (
              <div
                key={c.key}
                className={`fb-stat ${Number(fieldSummary[c.key]) > 0 ? "fb-stat-warn" : ""}`}
              >
                <span className="fb-stat-label">{c.label}</span>
                <strong className="fb-stat-value tabular-nums">
                  {Number(fieldSummary[c.key] || 0)}
                </strong>
                <span className="fb-stat-hint">{c.hint}</span>
              </div>
            ))}
          </div>

          <p className="fb-rule">
            {hasTiming && (
              <>
                Minimum time allowed:{" "}
                <strong>{fmtSeconds(fieldSummary.min_seconds)}</strong>
                {fieldSummary.min_source === "auto"
                  ? ` (${fieldSummary.question_count} questions × ${fieldSummary.seconds_per_question}s)`
                  : " (set at upload)"}
                {" · "}Field hours: 05:00 to 22:00
                {!fieldSummary.has_start_end && (
                  <>
                    {" · "}
                    <span className="fb-note">
                      No start and end times, so overlapping interviews cannot be checked
                    </span>
                  </>
                )}
              </>
            )}
            {hasLocation && (
              <>
                {hasTiming && " · "}
                Same spot: {fieldSummary.same_spot_share_pct}% or more within{" "}
                {fieldSummary.same_spot_radius_m} m{" · "}Copied GPS: identical
                coordinates repeated across rows
              </>
            )}
            {hasTiming && !hasLocation && (
              <>
                <br />
                <span className="fb-note">
                  No GPS column found, so there's no map or location checks
                </span>
              </>
            )}
          </p>

          {fieldPoints.length > 0 && (
            <FieldMap
              points={fieldPoints}
              agents={agents}
              resolvedData={resolvedGeoData}
              countryFilter={fbCountryFilter}
              onCountryChange={(val) => {
                setFbCountryFilter(val);
                setFbStateFilter("all");
                setFbAgentFilter("all");
                setFbPage(1);
              }}
              stateFilter={fbStateFilter}
              onStateChange={(val) => {
                setFbStateFilter(val);
                setFbAgentFilter("all");
                setFbPage(1);
              }}
              agentFilter={fbAgentFilter}
              onAgentChange={(val) => {
                setFbAgentFilter(val);
                setFbPage(1);
              }}
              mode={fbMapMode}
              onModeChange={setFbMapMode}
              onlyWarnings={fbMapWarningsOnly}
              onOnlyWarningsChange={setFbMapWarningsOnly}
            />
          )}

          {hasMappedAgents ? (
            <section className="saas-card roster-card">
              <div className="roster-toolbar">
                <div>
                  <h2 className="card-subheading" style={{ margin: 0 }}>
                    Field Activity ({behaviourAgents.length})
                  </h2>
                  {(fbCountryFilter !== "all" || fbStateFilter !== "all" || fbAgentFilter !== "all") && (
                    <p className="page-tagline" style={{ margin: "2px 0 0", fontSize: "12.5px" }}>
                      Showing{" "}
                      {[
                        fbStateFilter !== "all" ? fbStateFilter : null,
                        fbCountryFilter !== "all"
                          ? COUNTRIES[fbCountryFilter]?.name || fbCountryFilter
                          : null,
                        fbAgentFilter !== "all"
                          ? allBehaviourAgents.find((x) => x.agent_id === fbAgentFilter)?.agent_name || fbAgentFilter
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>

                <div className="fb-filter-controls">
                  <div className="slicer" role="group" aria-label="Filter agents by warning status">
                    {[
                      { key: "all", label: `All (${fbCounts.all})` },
                      { key: "warnings", label: `With warnings (${fbCounts.warnings})` },
                      { key: "passed", label: `No warnings (${fbCounts.passed})` },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        aria-pressed={fbStatusFilter === opt.key}
                        className={`slicer-option ${
                          fbStatusFilter === opt.key ? "slicer-option-active" : ""
                        }`}
                        onClick={() => {
                          setFbStatusFilter(opt.key);
                          setFbPage(1);
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="dqs-search-wrap" style={{ minWidth: "220px" }}>
                    <input
                      type="search"
                      className="dqs-search-input"
                      aria-label="Search field activity by name, phone, or state"
                      placeholder="Search name, phone, or state..."
                      value={fbSearch}
                      onChange={(e) => {
                        setFbSearch(e.target.value);
                        setFbPage(1);
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="table-scroll-wrap">
                <table className="audit-table roster-table fb-activity-table">
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col">Phone number</th>
                      <th scope="col">Location</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="num-col">Interviews</th>
                      {BEHAVIOUR_COLUMNS.map((c) => (
                        <th key={c.key} scope="col" className="num-col">
                          {c.label}
                        </th>
                      ))}
                      <th scope="col" className="actions-col" aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {pagedBehaviourAgents.length === 0 ? (
                      <tr>
                        <td colSpan={5 + BEHAVIOUR_COLUMNS.length + 1} className="empty-table-cell">
                          {allBehaviourAgents.length === 0
                            ? "No timing data."
                            : "No agents match the selected country, state, or filter."}
                        </td>
                      </tr>
                    ) : (
                      pagedBehaviourAgents.map((a) => {
                        const fb = a.field_behaviour;
                        const tooFastShare =
                          fb.interviews > 0 ? fb.too_fast / fb.interviews : 0;
                        const isInspecting = inspectedBehaviourAgentId === a.agent_id;
                        return (
                          <tr
                            key={a.agent_id}
                            className={`clickable-row ${isInspecting ? "row-selected" : ""}`}
                            onClick={() => openBehaviourAgentModal(a)}
                          >
                            <td>
                              <span className="agent-id">
                                {a.agent_name || a.agent_id}
                              </span>
                            </td>
                            <td className="row-num-cell tabular-nums">
                              {a.agent_contact || "Not mapped"}
                            </td>
                            <td className="row-num-cell">
                              {a.location_label}
                            </td>
                            <td>
                              <span
                                className={`gate-badge ${
                                  a.warning_total === 0 ? "gate-green" : "gate-yellow"
                                }`}
                              >
                                {a.warning_total === 0 ? "No warnings" : "Warnings"}
                              </span>
                            </td>
                            <td className="num-col tabular-nums">{fb.interviews}</td>
                            {BEHAVIOUR_COLUMNS.map((c) => (
                              <td
                                key={c.key}
                                className={`num-col tabular-nums ${
                                  Number(fb[c.key]) > 0 ? "fb-cell-warn" : "fb-cell-zero"
                                } ${
                                  (c.key === "too_fast" && tooFastShare >= 0.25) ||
                                  (c.key === "same_spot" && Number(fb[c.key]) > 0)
                                    ? "fb-cell-hot"
                                    : ""
                                }`}
                              >
                                {Number(fb[c.key] || 0)}
                              </td>
                            ))}
                            <td
                              className="actions-col"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                className={`${isInspecting ? "secondary-btn" : "neutral-btn"} fb-view-btn`}
                                onClick={() => openBehaviourAgentModal(a)}
                              >
                                {isInspecting ? "Viewing" : "View"}
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {behaviourAgents.length > PAGE_SIZE && (
                <div className="ld-footer">
                  <span className="ld-footer-summary tabular-nums">
                    Showing {(safeBehaviourPage - 1) * PAGE_SIZE + 1}-
                    {Math.min(safeBehaviourPage * PAGE_SIZE, behaviourAgents.length)} of{" "}
                    {behaviourAgents.length} people
                  </span>
                  <div className="ld-pagination">
                    <button
                      type="button"
                      className="ld-page-btn"
                      disabled={safeBehaviourPage <= 1}
                      aria-label="Previous page"
                      onClick={() => setFbPage((p) => Math.max(1, p - 1))}
                    >
                      ‹
                    </button>
                    <span className="ld-page-num tabular-nums">
                      {safeBehaviourPage}
                    </span>
                    <button
                      type="button"
                      className="ld-page-btn"
                      disabled={safeBehaviourPage >= totalBehaviourPages}
                      aria-label="Next page"
                      onClick={() => setFbPage((p) => Math.min(totalBehaviourPages, p + 1))}
                    >
                      ›
                    </button>
                  </div>
                </div>
              )}
            </section>
          ) : (
            <section className="saas-card">
              <p className="page-tagline" style={{ margin: 0 }}>
                Match a name or ID column to see these numbers per person.
              </p>
            </section>
          )}

          {/* Field Activity Agent Inspect Modal (works for both Passed & Flagged agents) */}
          {inspectedBehaviourAgent && (
            <div
              className="dqs-modal-backdrop"
              role="presentation"
              onClick={(e) => {
                if (e.target === e.currentTarget) setInspectedBehaviourAgentId(null);
              }}
            >
              <section
                className="dqs-modal-sheet"
                role="dialog"
                aria-modal="true"
                aria-label="Agent field activity details"
              >
                <div className="dqs-modal-top">
                  <div>
                    <div className="dqs-modal-title-row">
                      <h2 className="section-heading">
                        {inspectedBehaviourAgent.agent_name ||
                          inspectedBehaviourAgent.agent_id}
                      </h2>
                      <span
                        className={`gate-badge ${
                          inspectedBehaviourAgent.warning_total === 0
                            ? "gate-green"
                            : "gate-yellow"
                        }`}
                      >
                        {inspectedBehaviourAgent.warning_total === 0
                          ? "No warnings (0)"
                          : `${inspectedBehaviourAgent.warning_total} warnings`}
                      </span>
                      {inspectedBehaviourAgent.agent_contact && (
                        <span className="step-pill tabular-nums">
                          {inspectedBehaviourAgent.agent_contact}
                        </span>
                      )}
                    </div>
                    <p className="page-tagline tabular-nums">
                      {inspectedBehaviourAgent.location_label} ·{" "}
                      {inspectedBehaviourAgent.field_behaviour.interviews} interviews
                      {hasTiming && fieldSummary?.min_seconds
                        ? ` · Minimum allowed: ${fmtSeconds(fieldSummary.min_seconds)}`
                        : ""}
                    </p>
                  </div>

                  <div className="dqs-modal-nav">
                    <button
                      type="button"
                      className="neutral-btn dqs-step-btn"
                      disabled={inspectedBehaviourIndex <= 0}
                      aria-label="Previous person"
                      onClick={() => {
                        if (inspectedBehaviourIndex > 0) {
                          openBehaviourAgentModal(
                            behaviourAgents[inspectedBehaviourIndex - 1]
                          );
                        }
                      }}
                    >
                      ‹ Prev
                    </button>
                    <button
                      type="button"
                      className="neutral-btn dqs-step-btn"
                      disabled={
                        inspectedBehaviourIndex < 0 ||
                        inspectedBehaviourIndex >= behaviourAgents.length - 1
                      }
                      aria-label="Next person"
                      onClick={() => {
                        if (
                          inspectedBehaviourIndex >= 0 &&
                          inspectedBehaviourIndex < behaviourAgents.length - 1
                        ) {
                          openBehaviourAgentModal(
                            behaviourAgents[inspectedBehaviourIndex + 1]
                          );
                        }
                      }}
                    >
                      Next ›
                    </button>
                    <button
                      type="button"
                      className="neutral-btn"
                      onClick={() => setInspectedBehaviourAgentId(null)}
                    >
                      Close
                    </button>
                  </div>
                </div>

                <div className="dqs-modal-body">
                  <div className="fb-stats">
                    {BEHAVIOUR_COLUMNS.map((c) => {
                      const val = Number(
                        inspectedBehaviourAgent.field_behaviour[c.key] || 0
                      );
                      return (
                        <div
                          key={c.key}
                          className={`fb-stat ${val > 0 ? "fb-stat-warn" : ""}`}
                        >
                          <span className="fb-stat-label">{c.label}</span>
                          <strong className="fb-stat-value tabular-nums">{val}</strong>
                          <span className="fb-stat-hint">{c.hint}</span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="action-bar">
                    {inspectedBehaviourAgent.geo_points.length > 0 && (
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => {
                          setFbAgentFilter(inspectedBehaviourAgent.agent_id);
                          setFbMapMode("points");
                          setFbMapWarningsOnly(false);
                          setInspectedBehaviourAgentId(null);
                          document
                            .querySelector(".field-map-card")
                            ?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }}
                      >
                        Show all {inspectedBehaviourAgent.geo_points.length} pins on map
                      </button>
                    )}

                    <Link
                      href={`/clearance?runId=${activeRun.id}&agentId=${encodeURIComponent(
                        inspectedBehaviourAgent.agent_id
                      )}&from=dqa-score&tab=field_behaviour`}
                      className="neutral-btn"
                    >
                      Open in Approve payments -&gt;
                    </Link>
                  </div>

                  {inspectedRespondents.all.length > 0 ? (
                    (() => {
                      const activeRows =
                        fbModalViewMode === "flagged" &&
                        inspectedRespondents.flagged.length > 0
                          ? inspectedRespondents.flagged
                          : inspectedRespondents.all;
                      return (
                        <div className="dim-breakdown-card">
                          <div className="table-card-header fb-modal-bar">
                            <div>
                              <h3 className="card-subheading">
                                {fbModalViewMode === "flagged" &&
                                inspectedRespondents.flagged.length > 0
                                  ? `Flagged Respondents (${inspectedRespondents.flagged.length})`
                                  : `Recorded Interviews (${inspectedRespondents.all.length})`}
                              </h3>
                            </div>

                            <div className="slicer" role="group" aria-label="Filter modal respondents">
                              {inspectedRespondents.flagged.length > 0 && (
                                <button
                                  type="button"
                                  aria-pressed={fbModalViewMode === "flagged"}
                                  className={`slicer-option ${
                                    fbModalViewMode === "flagged"
                                      ? "slicer-option-active"
                                      : ""
                                  }`}
                                  onClick={() => setFbModalViewMode("flagged")}
                                >
                                  Flagged ({inspectedRespondents.flagged.length})
                                </button>
                              )}
                              <button
                                type="button"
                                aria-pressed={
                                  fbModalViewMode === "all" ||
                                  inspectedRespondents.flagged.length === 0
                                }
                                className={`slicer-option ${
                                  fbModalViewMode === "all" ||
                                  inspectedRespondents.flagged.length === 0
                                    ? "slicer-option-active"
                                    : ""
                                }`}
                                onClick={() => setFbModalViewMode("all")}
                              >
                                All ({inspectedRespondents.all.length})
                              </button>
                            </div>
                          </div>

                          <div className="table-scroll-wrap">
                            <table className="audit-table">
                              <thead>
                                <tr>
                                  <th scope="col">Row #</th>
                                  <th scope="col">Respondent</th>
                                  <th scope="col">Time spent</th>
                                  <th scope="col">Location</th>
                                  <th scope="col">Started</th>
                                  <th scope="col">Status</th>
                                </tr>
                              </thead>
                              <tbody>
                                {activeRows.slice(0, 150).map((item) => (
                                  <tr key={`${item.rowNumber}-${item.respondentId}`}>
                                    <td className="row-num-cell">#{item.rowNumber}</td>
                                    <td className="key-cell">
                                      {item.respondentId || "--"}
                                    </td>
                                    <td
                                      className={`tabular-nums ${
                                        item.isTooFast ? "fb-dur-hot" : ""
                                      }`}
                                    >
                                      {item.durationLabel || "--"}
                                      {item.isTooFast && fieldSummary?.min_seconds ? (
                                        <span className="fb-dur-bench">
                                          (min {fmtSeconds(fieldSummary.min_seconds)})
                                        </span>
                                      ) : null}
                                    </td>
                                    <td>{item.location}</td>
                                    <td className="tabular-nums">{item.started}</td>
                                    <td>
                                      {item.issueList.length > 0 ? (
                                        <span className="gate-badge gate-yellow">
                                          {item.issueList.join(", ")}
                                        </span>
                                      ) : (
                                        <span className="gate-badge gate-green">
                                          No warnings
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <p className="page-tagline">
                      No respondent timing rows were flagged for this person across {inspectedBehaviourAgent.field_behaviour.interviews} interviews.
                    </p>
                  )}
                </div>
              </section>
            </div>
          )}
        </section>
      )}

      {/* TAB 1: Overview & 6 Dimensions */}
      {activeSubTab === "overview" && (
        <section
          aria-label="Six-dimension DQA scores"
          className={isTargetedPrint ? "no-print" : ""}
        >
          <dl className="dqs-dim-grid">
            {dimensions.map((dim) => {
              const applicable = dim.is_applicable;
              const val =
                applicable && dim.score_pct !== null
                  ? Number(dim.score_pct)
                  : null;
              const tier = !applicable
                ? "na"
                : val >= greenThreshold
                  ? "pass"
                  : val >= 80
                    ? "warn"
                    : "fail";
              const badgeLabel =
                tier === "pass"
                  ? "Passed"
                  : tier === "warn"
                    ? "Needs attention"
                    : tier === "fail"
                      ? "Critical"
                      : "Not checked";
              const titleText = DIMENSION_LABELS[dim.dimension_name]
                ? dim.dimension_name.charAt(0).toUpperCase() +
                  dim.dimension_name.slice(1)
                : dim.dimension_name;
              return (
                <div
                  key={dim.dimension_name}
                  className={`dqs-dim-card dqs-dim-${tier}`}
                >
                  <div className="dqs-dim-head">
                    <dt className="dqs-dim-title-wrap">
                      <span className={`dqs-dim-icon dqs-icon-${tier}`}>
                        <DimIcon tier={tier} />
                      </span>
                      <span className="dqs-dim-title">{titleText}</span>
                    </dt>
                    <span className={`dqs-dim-pill dqs-pill-${tier}`}>
                      {tier === "pass" ? "✓ " : tier === "warn" ? "⚠ " : tier === "fail" ? "! " : ""}
                      {badgeLabel}
                    </span>
                  </div>
                  <dd className="dqs-dim-body">
                    <span className="dqs-dim-score tabular-nums">
                      {val !== null ? `${val.toFixed(1)}%` : "N/A"}
                    </span>
                    {val !== null && (
                      <span className="dqs-dim-bar" aria-hidden="true">
                        <span style={{ width: `${Math.max(0, Math.min(100, val))}%` }} />
                      </span>
                    )}
                    <span className="dqs-dim-sample tabular-nums">
                      {applicable
                        ? `${Number(dim.passed_count || 0).toLocaleString()} / ${Number(dim.total_count || 0).toLocaleString()} passed`
                        : "Not checked for this data"}
                    </span>
                    <span className="dqs-dim-help">
                      {DIMENSION_HELP[dim.dimension_name] || dim.formula_label}
                    </span>
                    <button
                      type="button"
                      className="dqs-dim-link no-print"
                      onClick={() => selectSubTab("flagged_agents")}
                    >
                      View issues -&gt;
                    </button>
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      )}

      {/* TAB 2: Flagged Agents + Breakdown + Manual Clear + Bulk Actions */}
      {activeSubTab === "flagged_agents" && (() => {
        const flaggedExportItems = [
          {
            label: "Download all error lists (CSV)",
            icon: "csv",
            onSelect: handleBulkDownloadAllFlaggedCsv,
          },
          {
            label: "Download Excel",
            icon: "excel",
            href: `/api/dqa-runs/${activeRun.id}/excel`,
          },
        ];
        return (
        <div className="workspace-stack">
          {(hasMappedAgents ? flaggedAgentGroups.length === 0 : openFlags.length === 0) ? (
            <section className="saas-card">
              <div className="clean-audit-banner">
                {hasMappedAgents
                  ? "0 open flagged rows remain. Switch to Passed agents to export or print the clean roster."
                  : "0 open flagged rows remain. Switch to Passed rows to inspect or export clean records."}
              </div>
            </section>
          ) : !hasMappedAgents ? (
            <section className="saas-card dqs-flagged-card" aria-label="Flagged rows">
              <div className="dqs-flagged-toolbar">
                <div>
                  <h2 className="card-subheading">
                    Flagged Rows ({filteredFlaggedRows.length})
                  </h2>
                </div>
                <div className="dqs-flagged-controls">
                  <input
                    type="search"
                    className="saas-input dqs-search-input"
                    aria-label="Search flagged rows by row number, record ID, dimension, or issue"
                    placeholder="Search row #, ID, dimension, or issue..."
                    value={flaggedSearch}
                    onChange={(e) => {
                      setFlaggedSearch(e.target.value);
                      setFlaggedPage(1);
                    }}
                  />
                  <ExportMenu items={flaggedExportItems} />
                </div>
              </div>

              {clearTarget?.mode === "row" && renderManualClearForm("manual-clear-box no-print")}

              <div className="table-scroll-wrap">
                <table className="audit-table">
                  <thead>
                    <tr>
                      <th scope="col">Row #</th>
                      <th scope="col">Record ID</th>
                      <th scope="col">Dimension</th>
                      <th scope="col">What to fix</th>
                      <th scope="col" className="actions-col no-print" aria-label="Action" />
                    </tr>
                  </thead>
                  <tbody>
                    {pagedFlaggedRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="empty-table-cell">
                          No flagged rows match "{flaggedSearch}".
                        </td>
                      </tr>
                    ) : (
                      pagedFlaggedRows.map((item) => (
                        <tr key={item.id}>
                          <td className="row-num-cell">#{item.row_number}</td>
                          <td className="key-cell">{item.unique_key_value}</td>
                          <td>
                            <span className="dim-pill">
                              {DIMENSION_LABELS[item.dimension_name] || item.dimension_name}
                            </span>
                          </td>
                          <td className="issue-cell">{item.error_message}</td>
                          <td className="actions-col no-print">
                            <button
                              type="button"
                              className="neutral-btn"
                              onClick={() => {
                                setClearTarget({
                                  mode: "row",
                                  agentId: item.agent_id || "Dataset",
                                  rowId: item.id,
                                });
                                setClearReason("");
                              }}
                            >
                              Mark as OK
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {filteredFlaggedRows.length > PAGE_SIZE && (
                <div className="ld-footer">
                  <span className="ld-footer-summary tabular-nums">
                    Showing {(safeFlaggedRowPage - 1) * PAGE_SIZE + 1}-
                    {Math.min(safeFlaggedRowPage * PAGE_SIZE, filteredFlaggedRows.length)}{" "}
                    of {filteredFlaggedRows.length} issues
                  </span>
                  <div className="ld-pagination" role="navigation" aria-label="Flagged rows pagination">
                    <button
                      type="button"
                      className="ld-page-btn"
                      disabled={safeFlaggedRowPage <= 1}
                      aria-label="Previous page"
                      onClick={() => setFlaggedPage((p) => Math.max(1, p - 1))}
                    >
                      ‹
                    </button>
                    <span className="ld-page-num" aria-current="page">
                      {safeFlaggedRowPage}
                    </span>
                    <button
                      type="button"
                      className="ld-page-btn"
                      disabled={safeFlaggedRowPage >= totalFlaggedRowPages}
                      aria-label="Next page"
                      onClick={() => setFlaggedPage((p) => Math.min(totalFlaggedRowPages, p + 1))}
                    >
                      ›
                    </button>
                  </div>
                </div>
              )}
            </section>
          ) : (
            <>
              {/* Grouped Summary Table */}
              <section
                className={`saas-card dqs-flagged-card ${
                  printMode === "individual_agent" ? "no-print" : ""
                }`}
                aria-label="Flagged summary"
              >
                <div className="dqs-flagged-toolbar">
                  <div>
                    <h2 className="card-subheading">
                      Flagged Summary ({filteredFlaggedGroups.length})
                    </h2>
                  </div>
                  <div className="dqs-flagged-controls">
                    <div className="slicer-pills" role="group" aria-label="Filter flagged summary by status">
                      {[
                        ["all", `All (${flaggedStatusCounts.all})`],
                        ["flagged", `Flagged (${flaggedStatusCounts.flagged})`],
                        ["review", `Review (${flaggedStatusCounts.review})`],
                      ].map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          className={`slicer-pill ${flaggedStatusFilter === val ? "slicer-pill-active" : ""}`}
                          onClick={() => {
                            setFlaggedStatusFilter(val);
                            setFlaggedPage(1);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="search"
                      className="saas-input dqs-search-input"
                      aria-label="Search flagged list by name, phone number, or problem"
                      placeholder="Search name, phone, or problem..."
                      value={flaggedSearch}
                      onChange={(e) => {
                        setFlaggedSearch(e.target.value);
                        setFlaggedPage(1);
                      }}
                    />
                    <ExportMenu items={flaggedExportItems} />
                  </div>
                </div>

                {selectedReviewIds.length > 0 && (
                  <div className="dqs-batch-bar no-print" role="region" aria-label="Batch review actions">
                    <span>
                      <strong>{selectedReviewIds.length}</strong> Review{" "}
                      {selectedReviewIds.length === 1 ? "agent" : "agents"} selected
                    </span>
                    <div className="action-bar">
                      <button
                        type="button"
                        className="neutral-btn"
                        onClick={() => setSelectedReviewIds([])}
                      >
                        Clear selection
                      </button>
                      <button
                        type="button"
                        className="btn-primary-cta"
                        style={{ width: "auto", minHeight: "34px", padding: "0 14px" }}
                        onClick={() =>
                          openClearTarget({
                            mode: "batch_review",
                            agentIds: selectedReviewIds,
                            isHighRisk: false,
                          })
                        }
                      >
                        Mark selected as OK
                      </button>
                    </div>
                  </div>
                )}

                {!selectedAgentGroup &&
                  (clearTarget?.mode === "batch_review" || clearTarget?.mode === "agent") &&
                  renderManualClearForm()}

                <div className="table-scroll-wrap">
                  <table className="audit-table">
                    <thead>
                      <tr>
                        {flaggedStatusCounts.review > 0 && (
                          <th scope="col" className="no-print" style={{ width: "36px" }}>
                            <span className="sr-only">Select</span>
                          </th>
                        )}
                        <th scope="col">Name</th>
                        <th scope="col">Phone number</th>
                        <th scope="col">Rows</th>
                        <th scope="col">Problem areas</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="no-print">
                          Inspect
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedFlaggedGroups.length === 0 ? (
                        <tr>
                          <td
                            colSpan={flaggedStatusCounts.review > 0 ? 7 : 6}
                            className="empty-table-cell"
                          >
                            No flagged entries match your filter.
                          </td>
                        </tr>
                      ) : (
                        pagedFlaggedGroups.map((grp) => {
                          const isSelected =
                            selectedAgentGroup?.agent_id === grp.agent_id;
                          const isReviewTier =
                            grp.score_pct !== null && grp.score_pct >= 80;
                          const hasIntegrity = grp.open_flags.some(
                            (f) => f.dimension_name === "integrity"
                          );
                          const isChecked = selectedReviewIds.includes(grp.agent_id);
                          return (
                            <tr
                              key={grp.agent_id}
                              className={`dqs-clickable-row ${
                                isSelected ? "selected-table-row" : ""
                              }`}
                              onClick={() => {
                                setClearTarget(null);
                                setSelectedAgentId(grp.agent_id);
                              }}
                            >
                              {flaggedStatusCounts.review > 0 && (
                                <td
                                  className="no-print"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {isReviewTier ? (
                                    <input
                                      type="checkbox"
                                      aria-label={`Select ${grp.agent_name || grp.agent_id} for batch approval`}
                                      checked={isChecked}
                                      onChange={(e) => {
                                        const checked = e.target.checked;
                                        setSelectedReviewIds((prev) =>
                                          checked
                                            ? [...prev, grp.agent_id]
                                            : prev.filter((id) => id !== grp.agent_id)
                                        );
                                      }}
                                    />
                                  ) : null}
                                </td>
                              )}
                              <td>
                                <div className="key-cell">
                                  {grp.agent_name || grp.agent_id}
                                </div>
                              </td>
                              <td className="row-num-cell tabular-nums">
                                {grp.agent_contact || "Not mapped"}
                              </td>
                              <td className="row-num-cell tabular-nums">
                                <div>
                                  {grp.flagged_rows_count} / {grp.total_rows} flagged
                                </div>
                                <div className="agent-cell">
                                  {grp.open_flags.length}{" "}
                                  {grp.open_flags.length === 1 ? "issue" : "issues"}
                                </div>
                              </td>
                              <td>
                                <div className="dim-pill-wrap">
                                  {grp.dimensions_list.map((d) => (
                                    <span key={d} className="dim-pill">
                                      {d}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td>
                                <span
                                  className={`gate-badge ${
                                    isReviewTier ? "gate-yellow" : "gate-red"
                                  }`}
                                >
                                  {isReviewTier ? "Review" : "Flagged"}
                                </span>
                              </td>
                              <td className="no-print">
                                <div className="dqs-row-actions">
                                  <button
                                    type="button"
                                    className={
                                      isSelected ? "secondary-btn" : "neutral-btn"
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setClearTarget(null);
                                      setSelectedAgentId(grp.agent_id);
                                    }}
                                  >
                                    {isSelected ? "Viewing" : "View issues"}
                                  </button>
                                  {isReviewTier && (
                                    <button
                                      type="button"
                                      className="neutral-btn"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openClearTarget({
                                          mode: "agent",
                                          agentId: grp.agent_id,
                                          label: grp.agent_name || grp.agent_id,
                                          isHighRisk: hasIntegrity,
                                        });
                                      }}
                                    >
                                      Mark OK
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {filteredFlaggedGroups.length > PAGE_SIZE && (
                  <div className="ld-footer">
                    <span className="ld-footer-summary tabular-nums">
                      Showing {(safeFlaggedPage - 1) * PAGE_SIZE + 1}-
                      {Math.min(
                        safeFlaggedPage * PAGE_SIZE,
                        filteredFlaggedGroups.length
                      )}{" "}
                      of {filteredFlaggedGroups.length} flagged
                    </span>
                    <div
                      className="ld-pagination"
                      role="navigation"
                      aria-label="Flagged list pagination"
                    >
                      <button
                        type="button"
                        className="ld-page-btn"
                        disabled={safeFlaggedPage <= 1}
                        aria-label="Previous page"
                        onClick={() =>
                          setFlaggedPage((p) => Math.max(1, p - 1))
                        }
                      >
                        ‹
                      </button>
                      <span className="ld-page-num" aria-current="page">
                        {safeFlaggedPage}
                      </span>
                      <button
                        type="button"
                        className="ld-page-btn"
                        disabled={safeFlaggedPage >= totalFlaggedPages}
                        aria-label="Next page"
                        onClick={() =>
                          setFlaggedPage((p) =>
                            Math.min(totalFlaggedPages, p + 1)
                          )
                        }
                      >
                        ›
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* Instant Popup Error Breakdown Grouped by Dimension */}
              {selectedAgentGroup && (
                <div
                  className="dqs-modal-backdrop"
                  role="presentation"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) {
                      setSelectedAgentId(null);
                      setClearTarget(null);
                    }
                  }}
                >
                  <section
                    className="dqs-modal-sheet printable-sheet"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Flagged error breakdown"
                  >
                    <div className="dqs-modal-top">
                      <div>
                        <div className="dqs-modal-title-row">
                          <h2 className="section-heading">
                            {selectedAgentGroup.agent_name ||
                              selectedAgentGroup.agent_id}
                          </h2>
                          {selectedAgentGroup.agent_contact && (
                            <span className="step-pill tabular-nums">
                              {selectedAgentGroup.agent_contact}
                            </span>
                          )}
                        </div>
                        <p className="page-tagline tabular-nums">
                          {activeRun.project_name} ·{" "}
                          {selectedAgentGroup.flagged_rows_count}{" "}
                          {selectedAgentGroup.flagged_rows_count === 1
                            ? "row has"
                            : "rows have"}{" "}
                          {selectedAgentGroup.open_flags.length}{" "}
                          {selectedAgentGroup.open_flags.length === 1
                            ? "issue"
                            : "issues"}{" "}
                          to fix
                        </p>
                      </div>

                      <div className="dqs-modal-nav no-print">
                        <button
                          type="button"
                          className="neutral-btn dqs-step-btn"
                          disabled={selectedAgentIndex <= 0}
                          aria-label="Previous person"
                          onClick={() => {
                            if (selectedAgentIndex > 0) {
                              setClearTarget(null);
                              setSelectedAgentId(
                                filteredFlaggedGroups[selectedAgentIndex - 1]
                                  .agent_id
                              );
                            }
                          }}
                        >
                          ‹ Prev
                        </button>
                        <button
                          type="button"
                          className="neutral-btn dqs-step-btn"
                          disabled={
                            selectedAgentIndex < 0 ||
                            selectedAgentIndex >= filteredFlaggedGroups.length - 1
                          }
                          aria-label="Next person"
                          onClick={() => {
                            if (
                              selectedAgentIndex >= 0 &&
                              selectedAgentIndex <
                                filteredFlaggedGroups.length - 1
                            ) {
                              setClearTarget(null);
                              setSelectedAgentId(
                                filteredFlaggedGroups[selectedAgentIndex + 1]
                                  .agent_id
                              );
                            }
                          }}
                        >
                          Next ›
                        </button>
                        <button
                          type="button"
                          className="neutral-btn dqs-close-btn"
                          aria-label="Close breakdown"
                          onClick={() => {
                            setSelectedAgentId(null);
                            setClearTarget(null);
                          }}
                        >
                          Close ×
                        </button>
                      </div>
                    </div>

                    <div className="dqs-modal-actions no-print">
                      <button
                        type="button"
                        className="btn-primary-cta"
                        style={{ width: "auto" }}
                        onClick={() => {
                          const isFlagged =
                            selectedAgentGroup.score_pct === null ||
                            selectedAgentGroup.score_pct < 80;
                          const hasIntegrity = selectedAgentGroup.open_flags.some(
                            (f) => f.dimension_name === "integrity"
                          );
                          openClearTarget({
                            mode: "agent",
                            agentId: selectedAgentGroup.agent_id,
                            label:
                              selectedAgentGroup.agent_name ||
                              selectedAgentGroup.agent_id,
                            isHighRisk: isFlagged || hasIntegrity,
                          });
                        }}
                      >
                        Mark all as OK
                      </button>

                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() =>
                          copyWithFeedback(
                            "agentMsg",
                            buildAgentErrorMessage({
                              agentId: selectedAgentGroup.agent_id,
                              agentName: selectedAgentGroup.agent_name,
                              projectName: activeRun.project_name,
                              openFlags: selectedAgentGroup.open_flags,
                            })
                          )
                        }
                      >
                        {copiedKey === "agentMsg"
                          ? "Copied ✓"
                          : "Copy message"}
                      </button>

                      <ExportMenu
                        items={[
                          {
                            label: "Print this report",
                            icon: "print",
                            onSelect: () => triggerPrint("individual_agent"),
                          },
                          {
                            label: "Download CSV",
                            icon: "csv",
                            onSelect: () =>
                              handleDownloadSingleAgentCsv(selectedAgentGroup),
                          },
                        ]}
                      />
                    </div>

                    <div className="dqs-modal-body">
                      {/* Manual Clear Form (Whole group or Single Row) */}
                      {renderManualClearForm()}

                      {selectedAgentDimensionGroups.length > 1 && (
                        <div
                          className="slicer-pills no-print"
                          role="group"
                          aria-label="Filter issues by dimension"
                          style={{ marginBottom: "14px" }}
                        >
                          <button
                            type="button"
                            className={`slicer-pill ${
                              activeIssueDimensionFilter === "all"
                                ? "slicer-pill-active"
                                : ""
                            }`}
                            onClick={() => setIssueDimensionFilter("all")}
                          >
                            All ({selectedAgentGroup.open_flags.length})
                          </button>
                          {selectedAgentDimensionGroups.map((dimGroup) => (
                            <button
                              key={dimGroup.dimension}
                              type="button"
                              className={`slicer-pill ${
                                activeIssueDimensionFilter === dimGroup.dimension
                                  ? "slicer-pill-active"
                                  : ""
                              }`}
                              onClick={() =>
                                setIssueDimensionFilter(dimGroup.dimension)
                              }
                            >
                              {dimGroup.label} ({dimGroup.rows.length})
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Dimension-Grouped Error Sections */}
                      <div className="dim-breakdown-stack">
                        {visibleAgentDimensionGroups.map(
                          (dimGroup) => (
                            <div
                              key={dimGroup.dimension}
                              className="dim-breakdown-card"
                            >
                              <div className="table-card-header">
                                <h3 className="card-subheading">
                                  {dimGroup.label} Errors ({dimGroup.rows.length})
                                </h3>
                                <span className="dim-pill">{dimGroup.label}</span>
                              </div>

                              <div className="table-scroll-wrap">
                                <table className="audit-table">
                                  <thead>
                                    <tr>
                                      <th scope="col">Row #</th>
                                      <th scope="col">Response ID</th>
                                      <th scope="col">What to fix</th>
                                      <th scope="col" className="no-print">
                                        Row Action
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {dimGroup.rows.map((item) => (
                                      <tr key={item.id}>
                                        <td className="row-num-cell">
                                          #{item.row_number}
                                        </td>
                                        <td className="key-cell">
                                          {item.unique_key_value}
                                        </td>
                                        <td className="issue-cell">
                                          {item.error_message}
                                        </td>
                                        <td className="no-print">
                                          <button
                                            type="button"
                                            className="neutral-btn"
                                            onClick={() =>
                                              openClearTarget({
                                                mode: "row",
                                                agentId: selectedAgentGroup.agent_id,
                                                rowId: item.id,
                                                isHighRisk: item.dimension_name === "integrity",
                                              })
                                            }
                                          >
                                            Mark as OK
                                          </button>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  </section>
                </div>
              )}
            </>
          )}
        </div>
        );
      })()}

      {/* TAB 3: Cleared / Passed Agents & Rows */}
      {activeSubTab === "cleared_agents" && (
        <section className="saas-card" aria-label="Cleared and passed roster">
          <div className="results-topbar" style={{ marginBottom: "16px" }}>
            <div>
              <h2 className="card-subheading">
                {hasMappedAgents
                  ? `Passed agents (${clearedAgentsList.length} of ${agents.length})`
                  : `Passed rows (${activeRun.clean_rows} of ${activeRun.total_rows})`}
              </h2>
              <p className="page-tagline">
                {hasMappedAgents
                  ? `Agents scoring ${greenThreshold}% or more with no issues left to fix.`
                  : "Rows with no issues."}
              </p>
            </div>

            <div className="action-bar no-print">
              <ExportMenu
                items={[
                  {
                    label: "Print list",
                    icon: "print",
                    onSelect: () => triggerPrint("cleared_list"),
                  },
                  {
                    label: "Download CSV",
                    icon: "csv",
                    onSelect: handleDownloadClearedCsv,
                    disabled: hasMappedAgents
                      ? clearedAgentsList.length === 0
                      : cleanRowsPreview.length === 0,
                  },
                ]}
              />
            </div>
          </div>

          {hasMappedAgents ? (
            clearedAgentsList.length === 0 ? (
              <div className="empty-state-box">
                <p className="page-tagline">
                  No agents have passed yet. Open "Needs fixing" to mark issues as
                  OK or upload corrected data.
                </p>
              </div>
            ) : (
              <div className="table-scroll-wrap">
                <table className="audit-table">
                  <thead>
                    <tr>
                      <th scope="col">Agent ID</th>
                      <th scope="col">Agent Name</th>
                      <th scope="col">Passed rows</th>
                      <th scope="col">Score</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clearedAgentsList.map((ag) => (
                      <tr key={ag.agent_id}>
                        <td className="key-cell">{ag.agent_id}</td>
                        <td>{ag.agent_name || "Unlisted"}</td>
                        <td className="row-num-cell">
                          {ag.clean_rows} / {ag.total_rows}
                        </td>
                        <td className="key-cell">
                          {Number(ag.score_pct).toFixed(1)}%
                        </td>
                        <td>
                          <span className={`gate-badge ${ag.is_exception ? "gate-yellow" : "gate-green"}`}>
                            {ag.status_label}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : cleanRowsPreview.length === 0 ? (
            <p className="page-tagline">
              0 clean rows recorded in this run.
            </p>
          ) : (
            <>
              <div className="table-scroll-wrap">
                <table className="audit-table">
                  <thead>
                    <tr>
                      <th scope="col">Row #</th>
                      <th scope="col">Response ID</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedCleanRows.map((r) => (
                      <tr key={r.row_number}>
                        <td className="row-num-cell">#{r.row_number}</td>
                        <td className="key-cell">{r.unique_key_value}</td>
                        <td>
                          <span className="gate-badge gate-green">Cleared</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalCleanPages > 1 && (
                <div className="pagination-bar no-print">
                  <span className="page-tagline tabular-nums">
                    Page {safeCleanPage} of {totalCleanPages} (
                    {cleanRowsPreview.length} rows)
                  </span>
                  <div className="action-bar">
                    <button
                      type="button"
                      className="neutral-btn"
                      disabled={safeCleanPage <= 1}
                      onClick={() => setClearedPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="neutral-btn"
                      disabled={safeCleanPage >= totalCleanPages}
                      onClick={() =>
                        setClearedPage((p) => Math.min(totalCleanPages, p + 1))
                      }
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
}
