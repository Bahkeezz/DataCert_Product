"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import ExportMenu from "../../components/ExportMenu";
import RefreshButton from "../../components/RefreshButton";
import CleanupGuide from "../../components/CleanupGuide";
import InsightsView from "../../components/InsightsView";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildAgentErrorMessage,
  DIMENSION_HELP,
  DIMENSION_LABELS,
  downloadCsv,
  groupFlagsByDimension,
} from "../../lib/report-utils";

const PAGE_SIZE = 25;

function fmtSeconds(totalSeconds) {
  if (totalSeconds === null || totalSeconds === undefined) return "–";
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
  { key: "too_fast", label: "Too fast" },
  { key: "back_to_back", label: "Back-to-back" },
  { key: "overlaps", label: "Overlapping" },
  { key: "odd_hours", label: "Odd hours" },
];

const LOCATION_COLUMNS = [
  { key: "same_spot", label: "Same spot" },
  { key: "impossible_travel", label: "Impossible travel" },
  { key: "duplicate_coords", label: "Copied GPS" },
];

export default function DqaScoreDashboardPage() {
  const [activeRun, setActiveRun] = useState(null);
  const [dimensions, setDimensions] = useState([]);
  const [flaggedRows, setFlaggedRows] = useState([]);
  const [isLoading, setIsLoading] = useState(true);


  const [activeSubTab, setActiveSubTab] = useState("overview"); // "overview" | "flagged_agents" | "cleared_agents"
  const [selectedAgentId, setSelectedAgentId] = useState(null);

  // Manual Clear (Overlook) state
  const [clearTarget, setClearTarget] = useState(null); // { mode: "agent" | "row", agentId, rowId? }
  const [clearReason, setClearReason] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  // Bulk Archive & Replace state
  const [showBulkReplace, setShowBulkReplace] = useState(false);
  const [replaceAgentId, setReplaceAgentId] = useState("");
  const [replaceFile, setReplaceFile] = useState(null);
  const [isDraggingReplace, setIsDraggingReplace] = useState(false);
  const replaceInputRef = useRef(null);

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
    } finally {
      setIsLoading(false);
    }
  }

  // Pass mark is chosen at upload and saved with the check
  const greenThreshold =
    Number(activeRun?.column_mapping?.pass_mark) === 98 ? 98 : 95;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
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
  const [showOnlyWarnings, setShowOnlyWarnings] = useState(true);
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
  const fieldPoints = Array.isArray(activeRun?.column_mapping?.field_points)
    ? activeRun.column_mapping.field_points
    : [];
  const behaviourWarnings = hasFieldBehaviour
    ? BEHAVIOUR_COLUMNS.reduce((n, c) => n + Number(fieldSummary[c.key] || 0), 0)
    : 0;
  const behaviourAgents = useMemo(() => {
    const list = agents
      .filter((a) => a.field_behaviour)
      .map((a) => ({
        ...a,
        warning_total: BEHAVIOUR_COLUMNS.reduce(
          (n, c) => n + Number(a.field_behaviour[c.key] || 0),
          0
        ),
      }))
      .sort((a, b) => b.warning_total - a.warning_total);
    return showOnlyWarnings ? list.filter((a) => a.warning_total > 0) : list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agents, showOnlyWarnings, hasTiming, hasLocation]);
  const openFlags = useMemo(
    () => flaggedRows.filter((f) => f.resolution_status === "open"),
    [flaggedRows]
  );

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
          status_label: isException ? "Passed (approved by you)" : "Passed",
        };
      });
  }, [agents, hasMappedAgents, flaggedAgentGroups, flaggedRows, greenThreshold]);

  const cleanRowsPreview = useMemo(() => {
    const raw = activeRun?.column_mapping?.clean_records_preview;
    return Array.isArray(raw) ? raw : [];
  }, [activeRun]);

  const selectedAgentGroup = useMemo(
    () =>
      flaggedAgentGroups.find((g) => g.agent_id === selectedAgentId) ||
      flaggedAgentGroups[0] ||
      null,
    [flaggedAgentGroups, selectedAgentId]
  );

  useEffect(() => {
    if (
      activeSubTab === "flagged_agents" &&
      flaggedAgentGroups.length > 0 &&
      (!selectedAgentId ||
        !flaggedAgentGroups.some((g) => g.agent_id === selectedAgentId))
    ) {
      setSelectedAgentId(flaggedAgentGroups[0].agent_id);
    }
  }, [activeSubTab, flaggedAgentGroups, selectedAgentId]);

  useEffect(() => {
    if (flaggedAgentGroups.length > 0 && !replaceAgentId) {
      setReplaceAgentId(flaggedAgentGroups[0].agent_id);
    }
  }, [flaggedAgentGroups, replaceAgentId]);

  async function handleManualClearSubmit(event) {
    event.preventDefault();
    if (!clearTarget) return;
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
      setClearTarget(null);
      setClearReason("");
      setFeedbackMsg(
        clearTarget.mode === "agent"
          ? `All issues for ${clearTarget.agentId} marked as OK. Scores updated.`
          : "Row marked as OK. Scores updated."
      );
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleBulkArchiveReplace(event) {
    event.preventDefault();
    setErrorMessage("");
    setFeedbackMsg("");

    if (!replaceAgentId || !replaceFile) {
      setErrorMessage(
        "Choose an agent and upload their corrected file first."
      );
      return;
    }

    setIsBusy(true);
    try {
      const fd = new FormData();
      fd.append("action", "archive_replace");
      fd.append("runId", activeRun.id);
      fd.append("agentId", replaceAgentId);
      fd.append("file", replaceFile);

      const res = await fetch("/api/clearance", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "We couldn't accept that file. Check it has the same columns as the original.");
        return;
      }

      setActiveRun(data.activeRun);
      setDimensions(data.dimensions || []);
      setFlaggedRows(data.flaggedRows || []);
      setReplaceFile(null);
      setShowBulkReplace(false);
      setFeedbackMsg(data.message || "Corrected data accepted. The old rows are saved in the archive.");
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsBusy(false);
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

  return (
    <main id="main-content" className="workspace-stack" tabIndex={-1}>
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

      {/* Page Top Header */}
      <div className={`results-topbar ${isTargetedPrint ? "no-print" : ""}`}>
        <div>
          <h1 className="page-heading">Quality Score</h1>
          <p className="page-tagline">
            {activeRun.project_name} · {activeRun.total_rows} rows
          </p>
        </div>

        <div className="action-bar no-print">
          <RefreshButton
            run={activeRun}
            onRefreshed={(data) => {
              setErrorMessage("");
              setFeedbackMsg(data.message || "Refreshed.");
              loadRun(activeRun.id);
            }}
            onError={(msg) => setErrorMessage(msg)}
          />

          <Link href="/check-data?editDraft=1" className="neutral-btn">
            Change settings
          </Link>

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
        </div>
      </div>

      {/* Hero Score Card */}
      <section
        className={`saas-card hero-card hero-gate-${effectiveGate} ${isTargetedPrint ? "no-print" : ""}`}
      >
        <div className="hero-olive-accent" aria-hidden="true" />
        <div className="hero-grid">
          <div className="hero-score-block">
            <span className="hero-eyebrow">
              Overall quality score ·{" "}
              {activeRun.scoring_mode === "weighted" ? "Weighted" : "Equal"}{" "}
              scoring
            </span>
            <div className="hero-score-line">
              <span className="hero-score-number">
                {scoreNumber.toFixed(1)}%
              </span>
              <span
                className={`gate-badge ${
                  effectiveGate === "green"
                    ? "gate-green"
                    : effectiveGate === "yellow"
                      ? "gate-yellow"
                      : "gate-red"
                }`}
              >
                {effectiveGate === "green"
                  ? "✓ Passed"
                  : effectiveGate === "yellow"
                    ? "Needs review"
                    : "Not ready: fix errors first"}
              </span>
            </div>
          </div>

          <div className="hero-side">
            {cleanupSummary && (
              <button
                type="button"
                className="clean-mini no-print"
                onClick={() => setActiveSubTab("cleanup")}
              >
                <span>Cleaning needed</span>
                <strong className="tabular-nums">
                  {Number(cleanupSummary.pct_rows || 0).toFixed(1)}% of rows
                </strong>
              </button>
            )}
            <span className="gate-badge gate-muted tabular-nums">
              Pass mark: {greenThreshold}%
            </span>
          </div>
        </div>

        <div className="hero-stats-row">
          <span className="stat-chip">
            <strong>{activeRun.clean_rows}</strong> clean rows
          </span>
          <span className="stat-chip">
            <strong>{activeRun.flagged_rows_count}</strong> flagged rows
          </span>
          <span className="stat-chip">
            <strong>{openFlags.length}</strong> issues to fix
          </span>
          <span className="stat-chip">
            ID column:{" "}
            <strong>
              {activeRun.column_mapping?.unique_key_column ||
                activeRun.unique_key_field}
            </strong>
          </span>
          {activeRun.column_mapping?.sheet_name && (
            <span className="stat-chip">
              Sheet: <strong>{activeRun.column_mapping.sheet_name}</strong>
            </span>
          )}
        </div>
      </section>

      {allAgentsCleared && (
        <div
          className={`clean-audit-banner ${isTargetedPrint ? "no-print" : ""}`}
          role="status"
        >
          <span>🎉 Every agent passed. No issues left to fix.</span>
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

      {/* 3-Tab Sub-Navigation Bar */}
      <nav className="subnav-bar no-print" aria-label="DQA score sub-views">
        <div className="clearance-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "overview"}
            className={`clearance-tab ${
              activeSubTab === "overview" ? "clearance-tab-active" : ""
            }`}
            onClick={() => setActiveSubTab("overview")}
          >
            Summary
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "flagged_agents"}
            className={`clearance-tab ${
              activeSubTab === "flagged_agents" ? "clearance-tab-active" : ""
            }`}
            onClick={() => setActiveSubTab("flagged_agents")}
          >
            <span>Needs fixing</span>
            <span className="tab-count tabular-nums">
              {flaggedAgentGroups.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "cleared_agents"}
            className={`clearance-tab ${
              activeSubTab === "cleared_agents" ? "clearance-tab-active" : ""
            }`}
            onClick={() => setActiveSubTab("cleared_agents")}
          >
            <span>
              {hasMappedAgents
                ? "Passed agents"
                : "Passed rows"}
            </span>
            <span className="tab-count tabular-nums">
              {hasMappedAgents ? clearedAgentsList.length : activeRun.clean_rows}
            </span>
          </button>
        {hasFieldBehaviour && (
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "field_behaviour"}
            className={`clearance-tab ${
              activeSubTab === "field_behaviour" ? "clearance-tab-active" : ""
            }`}
            onClick={() => setActiveSubTab("field_behaviour")}
          >
            <span>Field behaviour</span>
            {behaviourWarnings > 0 && (
              <span className="tab-count tab-count-warn tabular-nums">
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
            className={`clearance-tab ${activeSubTab === "insights" ? "clearance-tab-active" : ""}`}
            onClick={() => setActiveSubTab("insights")}
          >
            <span>Insights</span>
          </button>
        )}
        {cleanupSummary && (
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "cleanup"}
            className={`clearance-tab ${activeSubTab === "cleanup" ? "clearance-tab-active" : ""}`}
            onClick={() => setActiveSubTab("cleanup")}
          >
            <span>Clean-up guide</span>
            {cleanupCount > 0 && (
              <span className="tab-count tab-count-warn tabular-nums">{cleanupCount}</span>
            )}
          </button>
        )}
        </div>

        {hasMappedAgents && (
          <Link
            href={`/clearance?runId=${activeRun.id}`}
            className="btn-primary-cta"
            style={{ width: "auto", textDecoration: "none" }}
          >
            Approve payments →
          </Link>
        )}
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

      {/* Field behaviour: speed and timing of interviews */}
      {activeSubTab === "field_behaviour" && hasFieldBehaviour && (
        <section className="workspace-stack no-print" aria-label="Field behaviour">
          <div className="fb-stats">
            {hasTiming && (
              <div className="fb-stat">
                <span className="fb-stat-label">Typical interview</span>
                <strong className="fb-stat-value tabular-nums">
                  {fmtSeconds(fieldSummary.median_seconds)}
                </strong>
              </div>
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
              </div>
            ))}
          </div>

          <p className="fb-rule">
            {hasTiming && (
              <>
            Shortest allowed interview:{" "}
            <strong>{fmtSeconds(fieldSummary.min_seconds)}</strong>
            {fieldSummary.min_source === "auto"
              ? ` (${fieldSummary.question_count} questions × ${fieldSummary.seconds_per_question}s)`
              : " (set at upload)"}
            {" · "}Back-to-back: next interview within 30s{" · "}Field hours: 05:00 to 22:00
            {!fieldSummary.has_start_end && (
              <>
                {" · "}
                <span className="fb-note">
                  No start and end times, so back-to-back, overlapping and travel can't be checked
                </span>
              </>
            )}
              </>
            )}
            {hasLocation && (
              <>
                {hasTiming && <br />}
                Same spot: {fieldSummary.same_spot_share_pct}% or more of an agent's
                interviews within {fieldSummary.same_spot_radius_m} m{" · "}Impossible
                travel: faster than {fieldSummary.travel_max_kmh} km/h between interviews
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

          {fieldPoints.length > 0 && <FieldMap points={fieldPoints} agents={agents} />}

          {hasMappedAgents ? (
            <section className="saas-card roster-card">
              <div className="roster-toolbar">
                <h2 className="card-subheading" style={{ margin: 0 }}>
                  Agents
                </h2>
                <label className="fb-toggle">
                  <input
                    type="checkbox"
                    checked={showOnlyWarnings}
                    onChange={(e) => setShowOnlyWarnings(e.target.checked)}
                  />
                  Only agents with warnings
                </label>
              </div>
              <div className="table-scroll-wrap">
                <table className="audit-table roster-table">
                  <thead>
                    <tr>
                      <th scope="col">Agent</th>
                      <th scope="col" className="num-col">Interviews</th>
                      {hasTiming && (
                        <th scope="col" className="num-col">Typical time</th>
                      )}
                      {BEHAVIOUR_COLUMNS.map((c) => (
                        <th key={c.key} scope="col" className="num-col">
                          {c.label}
                        </th>
                      ))}
                      <th scope="col" className="actions-col">
                        <span className="sr-only">Review</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {behaviourAgents.length === 0 ? (
                      <tr>
                        <td colSpan={(hasTiming ? 3 : 2) + BEHAVIOUR_COLUMNS.length + 1} className="empty-table-cell">
                          {showOnlyWarnings
                            ? "No timing warnings. Every agent looks normal."
                            : "No timing data."}
                        </td>
                      </tr>
                    ) : (
                      behaviourAgents.map((a) => {
                        const fb = a.field_behaviour;
                        const tooFastShare =
                          fb.interviews > 0 ? fb.too_fast / fb.interviews : 0;
                        return (
                          <tr key={a.agent_id}>
                            <td>
                              <span className="agent-id">{a.agent_id}</span>
                              <span className="agent-sub">
                                {a.agent_name || "Unlisted"}
                                {a.agent_contact ? ` · ${a.agent_contact}` : ""}
                              </span>
                            </td>
                            <td className="num-col tabular-nums">{fb.interviews}</td>
                            {hasTiming && (
                              <td
                                className={`num-col tabular-nums ${
                                  fb.median_seconds !== null &&
                                  fb.median_seconds < fieldSummary.min_seconds
                                    ? "fb-cell-hot"
                                    : ""
                                }`}
                              >
                                {fmtSeconds(fb.median_seconds)}
                              </td>
                            )}
                            {BEHAVIOUR_COLUMNS.map((c) => (
                              <td
                                key={c.key}
                                className={`num-col tabular-nums ${
                                  Number(fb[c.key]) > 0 ? "fb-cell-warn" : "fb-cell-zero"
                                } ${
                                  (c.key === "too_fast" && tooFastShare >= 0.25) ||
                                  (c.key === "same_spot" && Number(fb[c.key]) > 0) ||
                                  (c.key === "impossible_travel" && Number(fb[c.key]) > 0)
                                    ? "fb-cell-hot"
                                    : ""
                                }`}
                              >
                                {Number(fb[c.key] || 0)}
                              </td>
                            ))}
                            <td className="actions-col">
                              <Link
                                href={`/clearance?runId=${activeRun.id}&agentId=${encodeURIComponent(a.agent_id)}`}
                                className="neutral-btn row-actions-btn"
                              >
                                Review →
                              </Link>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <section className="saas-card">
              <p className="page-tagline" style={{ margin: 0 }}>
                Match an agent column to see these numbers per agent.
              </p>
            </section>
          )}
        </section>
      )}

      {/* TAB 1: Overview & 6 Dimensions */}
      {activeSubTab === "overview" && (
        <section
          aria-label="Six-dimension DQA scores"
          className={isTargetedPrint ? "no-print" : ""}
        >
          <dl className="dimensions-grid">
            {dimensions.map((dim) => {
              const applicable = dim.is_applicable;
              const val =
                applicable && dim.score_pct !== null
                  ? Number(dim.score_pct)
                  : null;
              const dotClass = !applicable
                ? "dot-na"
                : val >= greenThreshold
                  ? "dot-pass"
                  : val >= 80
                    ? "dot-warn"
                    : "dot-fail";
              return (
                <div
                  key={dim.dimension_name}
                  className={`dimension-card dimension-${dotClass} ${
                    applicable ? "" : "dimension-card-na"
                  }`}
                >
                  <div className="dimension-header">
                    <dt className="dimension-title">
                      {DIMENSION_LABELS[dim.dimension_name]
                        ? dim.dimension_name.charAt(0).toUpperCase() +
                          dim.dimension_name.slice(1)
                        : dim.dimension_name}
                    </dt>
                    <span
                      className={`dim-status-dot ${dotClass}`}
                      aria-hidden="true"
                    />
                  </div>
                  <dd>
                    <span className="dimension-score">
                      {val !== null ? `${val.toFixed(1)}%` : "N/A"}
                    </span>
                    {val !== null && (
                      <span className="dimension-bar" aria-hidden="true">
                        <span style={{ width: `${Math.max(0, Math.min(100, val))}%` }} />
                      </span>
                    )}
                    <span className="dimension-sample">
                      {applicable
                        ? `${dim.passed_count} / ${dim.total_count} passed`
                        : "Not checked for this data"}
                    </span>
                    <span className="dimension-help">{DIMENSION_HELP[dim.dimension_name] || dim.formula_label}</span>
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      )}

      {/* TAB 2: Flagged Agents + Breakdown + Manual Clear + Bulk Actions */}
      {activeSubTab === "flagged_agents" && (
        <div className="workspace-stack">
          {/* Bulk Actions Bar */}
          {flaggedAgentGroups.length > 0 && (
            <section className="saas-card no-print" aria-label="Bulk actions for flagged agents">
              <div className="results-topbar">
                <div>
                  <h2 className="card-subheading">
                    {flaggedAgentGroups.length}{" "}
                    {hasMappedAgents ? "agents" : "groups"} need fixing
                  </h2>
                  <p className="page-tagline">
                    Send each agent their list of errors, or upload corrected
                    data once it comes back from the field.
                  </p>
                </div>
                <div className="action-bar">
                  <ExportMenu
                    items={[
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
                    ]}
                  />
                  <button
                    type="button"
                    className="btn-primary-cta"
                    style={{ width: "auto" }}
                    onClick={() => setShowBulkReplace((v) => !v)}
                  >
                    {showBulkReplace ? "Cancel" : "Upload corrected data"}
                  </button>
                </div>
              </div>

              {showBulkReplace && (
                <form
                  onSubmit={handleBulkArchiveReplace}
                  className="replace-box"
                >
                  <div className="controls-grid">
                    <div className="field-group">
                      <label htmlFor="bulk-replace-agent" className="field-label">
                        Which agent's data is this?
                      </label>
                      <select
                        id="bulk-replace-agent"
                        className="saas-select"
                        value={replaceAgentId}
                        onChange={(e) => setReplaceAgentId(e.target.value)}
                      >
                        {flaggedAgentGroups.map((g) => (
                          <option key={g.agent_id} value={g.agent_id}>
                            {g.agent_name
                              ? `${g.agent_name} (${g.agent_id})`
                              : g.agent_id}{" "}
                            ({g.flagged_rows_count} flagged rows)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field-group">
                      <span className="field-label">
                        Corrected file (CSV or Excel)
                      </span>
                      <div
                        className={`dropzone dropzone-compact ${
                          isDraggingReplace ? "dropzone-dragging" : ""
                        } ${replaceFile ? "dropzone-active-file" : ""}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => replaceInputRef.current?.click()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            replaceInputRef.current?.click();
                          }
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDraggingReplace(true);
                        }}
                        onDragLeave={() => setIsDraggingReplace(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDraggingReplace(false);
                          setReplaceFile(e.dataTransfer?.files?.[0] || null);
                        }}
                      >
                        <input
                          ref={replaceInputRef}
                          type="file"
                          className="sr-only"
                          accept=".csv,.xlsx"
                          onChange={(e) =>
                            setReplaceFile(e.target.files?.[0] || null)
                          }
                        />
                        <span className="dropzone-title">
                          {replaceFile ? (
                            replaceFile.name
                          ) : (
                            <>
                              Drop clean replacement file, or{" "}
                              <span className="dropzone-browse">browse</span>
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="btn-primary-cta"
                    style={{ width: "auto", alignSelf: "flex-start" }}
                    disabled={isBusy}
                  >
                    {isBusy
                      ? "Checking the corrected file…"
                      : "Check and replace old rows"}
                  </button>
                </form>
              )}
            </section>
          )}

          {flaggedAgentGroups.length === 0 ? (
            <section className="saas-card">
              <div className="clean-audit-banner">
                0 open flagged rows remain. Switch to Cleared / Passed Agents to
                export or print the clean roster.
              </div>
            </section>
          ) : (
            <>
              {/* Grouped By Agent Table */}
              <section
                className={`saas-card ${
                  printMode === "individual_agent" ? "no-print" : ""
                }`}
                aria-label="Flagged agents summary"
              >
                <div className="table-card-header">
                  <h2 className="card-subheading">
                    Flagged Agents Summary ({flaggedAgentGroups.length})
                  </h2>
                  <span className="page-tagline">
                    Click an agent to see exactly what needs fixing
                  </span>
                </div>

                <div className="table-scroll-wrap">
                  <table className="audit-table">
                    <thead>
                      <tr>
                        <th scope="col">Agent</th>
                        <th scope="col">Rows</th>
                        <th scope="col">Rows with issues</th>
                        <th scope="col">Problem areas</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="no-print">
                          Inspect
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {flaggedAgentGroups.map((grp) => {
                        const isSelected =
                          selectedAgentGroup?.agent_id === grp.agent_id;
                        return (
                          <tr
                            key={grp.agent_id}
                            className={isSelected ? "selected-table-row" : ""}
                          >
                            <td>
                              <div className="key-cell">{grp.agent_id}</div>
                              {grp.agent_name && (
                                <div className="agent-cell">{grp.agent_name}</div>
                              )}
                            </td>
                            <td className="row-num-cell">{grp.total_rows}</td>
                            <td className="row-num-cell">
                              {grp.flagged_rows_count} row(s) ({grp.open_flags.length}{" "}
                              items)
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
                                  grp.score_pct !== null && grp.score_pct >= 80
                                    ? "gate-yellow"
                                    : "gate-red"
                                }`}
                              >
                                {grp.score_pct !== null && grp.score_pct >= 80
                                  ? "Review"
                                  : "Flagged"}
                              </span>
                            </td>
                            <td className="no-print">
                              <button
                                type="button"
                                className={
                                  isSelected ? "secondary-btn" : "neutral-btn"
                                }
                                onClick={() => setSelectedAgentId(grp.agent_id)}
                              >
                                {isSelected ? "Viewing" : "View issues"}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Selected Agent Error Breakdown Grouped by Dimension */}
              {selectedAgentGroup && (
                <section
                  className="printable-sheet"
                  aria-label="Selected agent error breakdown"
                >
                  <div className="cert-header">
                    <div>
                      <span className="step-pill">Agent Error Breakdown</span>
                      <h2 className="section-heading" style={{ marginTop: "6px" }}>
                        {selectedAgentGroup.agent_name
                          ? `${selectedAgentGroup.agent_name} (${selectedAgentGroup.agent_id})`
                          : selectedAgentGroup.agent_id}
                      </h2>
                      <p className="page-tagline tabular-nums">
                        {activeRun.project_name} ·{" "}
                        {selectedAgentGroup.flagged_rows_count}{" "}
                        {selectedAgentGroup.flagged_rows_count === 1 ? "row has" : "rows have"}{" "}
                        {selectedAgentGroup.open_flags.length}{" "}
                        {selectedAgentGroup.open_flags.length === 1 ? "issue" : "issues"} to fix
                      </p>
                    </div>

                    <div className="action-bar no-print">
                      <button
                        type="button"
                        className="btn-primary-cta"
                        style={{ width: "auto" }}
                        onClick={() => {
                          setClearTarget({
                            mode: "agent",
                            agentId: selectedAgentGroup.agent_id,
                          });
                          setClearReason("");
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
                          : "Copy message for agent"}
                      </button>

                      <ExportMenu
                        items={[
                          {
                            label: "Print this agent's report",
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
                  </div>

                  {/* Manual Clear Form (Agent-wide or Single Row) */}
                  {clearTarget && (
                    <form
                      onSubmit={handleManualClearSubmit}
                      className="replace-box no-print"
                      style={{ marginBottom: "16px" }}
                    >
                      <div className="field-label-row">
                        <span className="field-label">
                          {clearTarget.mode === "agent"
                            ? `Mark all issues for ${clearTarget.agentId} as OK`
                            : `Mark this row as OK`}
                        </span>
                        <button
                          type="button"
                          className="link-inline-btn"
                          onClick={() => {
                            setClearTarget(null);
                            setClearReason("");
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                      <input
                        type="text"
                        className="saas-input"
                        placeholder="Why is this OK? (e.g. Confirmed by phone with the farmer)"
                        value={clearReason}
                        onChange={(e) => setClearReason(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="secondary-btn"
                        style={{ alignSelf: "flex-start" }}
                        disabled={isBusy}
                      >
                        {isBusy ? "Saving…" : "Confirm"}
                      </button>
                    </form>
                  )}

                  {/* Dimension-Grouped Error Sections */}
                  <div className="dim-breakdown-stack">
                    {groupFlagsByDimension(selectedAgentGroup.open_flags).map(
                      (dimGroup) => (
                        <div key={dimGroup.dimension} className="dim-breakdown-card">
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
                                        onClick={() => {
                                          setClearTarget({
                                            mode: "row",
                                            agentId: selectedAgentGroup.agent_id,
                                            rowId: item.id,
                                          });
                                          setClearReason("");
                                        }}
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
                </section>
              )}
            </>
          )}
        </div>
      )}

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
                          <span className="gate-badge gate-green">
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
