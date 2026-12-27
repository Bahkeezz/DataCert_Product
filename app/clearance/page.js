"use client";

import Link from "next/link";
import ExportMenu from "../../components/ExportMenu";
import RefreshButton from "../../components/RefreshButton";
import RunSwitcherPopover from "../../components/RunSwitcherPopover";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildAgentErrorMessage,
  DIMENSION_LABELS,
  downloadCsv,
  formatDateTime,
  groupFlagsByDimension,
} from "../../lib/report-utils";
import { agentStatus } from "../../lib/agent-status";

const STATUS_TABS = [
  { key: "all", label: "All" },
  { key: "cleared", label: "Approved to pay" },
  { key: "pending_review", label: "Needs review" },
  { key: "return_to_field", label: "Return to field" },
];

const CATEGORY_BADGES = {
  cleared: { label: "Passed (Clean)", cls: "gate-green" },
  cleared_exception: { label: "Passed (Exception)", cls: "gate-green" },
  pending_review: { label: "Needs review", cls: "gate-yellow" },
  return_to_field: { label: "Return to field", cls: "gate-red" },
};

const PRESET_REASONS = [
  "Minor gap verified by phone with respondent",
  "Within acceptable field tolerance (non-critical)",
  "Confirmed clean / corrected in master dataset",
];

function formatSyncAgo(value) {
  if (!value) return "";
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return "";
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) return "Synced just now";
  if (mins < 60) return `Synced ${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `Synced ${hrs} hr${hrs === 1 ? "" : "s"} ago`;
  const days = Math.round(hrs / 24);
  return `Synced ${days} day${days === 1 ? "" : "s"} ago`;
}

const LEGACY_REMOVED_CODES = new Set(["BACK_TO_BACK", "IMPOSSIBLE_TRAVEL"]);

function classifyTabAgent(agent, allFlags, thresholdPct) {
  const agentFlags = allFlags.filter(
    (f) => f.agent_id === agent.agent_id && !LEGACY_REMOVED_CODES.has(f.error_code)
  );
  const openFlags = agentFlags.filter((f) => f.resolution_status === "open");
  const resolvedFlags = agentFlags.filter((f) => f.resolution_status !== "open");
  const hasIntegrity =
    Boolean(agent.has_integrity_flag) ||
    openFlags.some((f) => f.dimension_name === "integrity");
  const scorePct = Number(agent.score_pct || 0);
  const openCount = openFlags.length;
  const resolvedCount =
    typeof agent.resolved_count === "number"
      ? agent.resolved_count
      : resolvedFlags.length;

  const status = agentStatus({
    scorePct,
    openCount,
    hasIntegrity,
    passMark: thresholdPct,
  });
  const tabBucket =
    status === "ready" ? "cleared" : status === "back" ? "return_to_field" : "pending_review";
  const badgeKey =
    status === "ready" && resolvedCount > 0 ? "cleared_exception" : tabBucket;

  const exceptionNotes = Array.from(
    new Set(resolvedFlags.map((f) => f.resolution_note).filter(Boolean))
  );
  const holdAreas = Array.from(
    new Set(
      openFlags.map((f) => DIMENSION_LABELS[f.dimension_name] || f.dimension_name)
    )
  );
  const holdSummary = openFlags
    .slice(0, 3)
    .map((f) => f.error_message)
    .filter(Boolean)
    .join(" | ");

  return {
    ...agent,
    open_issue_count: openCount,
    resolved_count: resolvedCount,
    has_integrity_flag: hasIntegrity,
    tab_bucket: tabBucket,
    badge_key: badgeKey,
    is_cleared: tabBucket === "cleared",
    exception_notes: exceptionNotes,
    hold_areas: holdAreas,
    hold_summary: holdSummary,
  };
}

export default function ClearanceReportPage() {
  const [activeRun, setActiveRun] = useState(null);
  const [flaggedRows, setFlaggedRows] = useState([]);
  const [recentRuns, setRecentRuns] = useState([]);
  const [approval, setApproval] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState({ key: "issues", dir: "desc" });
  const [issueDimensionFilter, setIssueDimensionFilter] = useState("all");

  const [selectedAgentForReport, setSelectedAgentForReport] = useState(null);
  const [returnTab, setReturnTab] = useState("overview");
  const [showClearedPrintSheet, setShowClearedPrintSheet] = useState(false);

  // Archive & Replace state
  const [replaceAgentId, setReplaceAgentId] = useState("");
  const [replaceFile, setReplaceFile] = useState(null);
  const [isDraggingReplace, setIsDraggingReplace] = useState(false);
  const replaceInputRef = useRef(null);

  // Manual Clear (Overlook) state (row or whole agent)
  const [clearTarget, setClearTarget] = useState(null);
  const [clearReason, setClearReason] = useState("");
  const [integrityConfirmed, setIntegrityConfirmed] = useState(false);

  // Single-Approver Payment Clearance Share state
  const [approverName, setApproverName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientNote, setRecipientNote] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [sendOpen, setSendOpen] = useState(false);
  const sendDialogRef = useRef(null);

  const [feedbackMsg, setFeedbackMsg] = useState("");
  const [warningMsg, setWarningMsg] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  async function loadClearance(runId = "") {
    setIsLoading(true);
    try {
      const url = runId
        ? `/api/clearance?runId=${encodeURIComponent(runId)}`
        : "/api/clearance";
      const res = await fetch(url, { cache: "no-store" });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setActiveRun(data.activeRun || null);
      setFlaggedRows(data.flaggedRows || []);
      setRecentRuns(data.recentRuns || []);
      setApproval(data.approval || null);
    } finally {
      setIsLoading(false);
    }
  }

  const passThreshold =
    Number(activeRun?.column_mapping?.pass_mark) === 98 ? 98 : 95;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rId = params.get("runId") || "";
    const aId = params.get("agentId") || "";
    const tabParam = params.get("tab") || "";
    if (aId) setSelectedAgentForReport(aId);
    if (tabParam) setReturnTab(tabParam);
    loadClearance(rId);

    try {
      const savedEmail = window.localStorage.getItem("datacert.opsEmail");
      if (savedEmail) setRecipientEmail(savedEmail);
    } catch {
      /* storage unavailable */
    }
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const name = String(d?.user?.name || d?.user?.email || "").trim();
        if (name.length >= 2) {
          setApproverName(name);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const d = sendDialogRef.current;
    if (!d) return;
    if (sendOpen && !d.open) d.showModal();
    if (!sendOpen && d.open) d.close();
  }, [sendOpen]);

  function openAgentPanel(kind, agentId, meta = {}) {
    setShowClearedPrintSheet(false);
    if (kind === "report") {
      setIssueDimensionFilter("all");
      setClearTarget(null);
      setSelectedAgentForReport(agentId);
      return;
    } else if (kind === "clear") {
      setReplaceAgentId("");
      setClearTarget({ mode: "agent", agentId, ...meta });
      setClearReason("");
      setIntegrityConfirmed(false);
    } else if (kind === "replace") {
      setClearTarget(null);
      setReplaceAgentId(agentId);
      setReplaceFile(null);
    }
    setTimeout(() => {
      document
        .getElementById("agent-panel")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }

  function toggleSort(key) {
    setSortBy((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "desc" ? "asc" : "desc" }
        : { key, dir: key === "name" ? "asc" : "desc" }
    );
  }

  function copyAgentMessage(ag) {
    copyText(
      `msg-${ag.agent_id}`,
      buildAgentErrorMessage({
        agentId: ag.agent_id,
        agentName: ag.agent_name,
        projectName: activeRun.project_name,
        openFlags: flaggedRows.filter(
          (f) => f.agent_id === ag.agent_id && f.resolution_status === "open"
        ),
      })
    );
  }

  function runSlug() {
    return String(activeRun?.project_name || "datacert")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
  }

  function downloadClearedCsv() {
    downloadCsv(
      `approved-to-pay-${runSlug()}.csv`,
      ["Agent ID", "Name", "Phone / Contact", "Rows passed", "Total rows", "Score (%)", "Status", "Exception Reason"],
      classifiedAgents
        .filter((a) => a.is_cleared)
        .map((ag) => [
          ag.agent_id,
          ag.agent_name || "Unlisted",
          ag.agent_contact || "",
          ag.clean_rows,
          ag.total_rows,
          Number(ag.score_pct).toFixed(1),
          CATEGORY_BADGES[ag.badge_key]?.label || "Passed (Clean)",
          ag.exception_notes?.join("; ") || "",
        ])
    );
  }

  function downloadHeldCsv() {
    downloadCsv(
      `return-to-field-${runSlug()}.csv`,
      ["Agent ID", "Name", "Phone / Contact", "Rows passed", "Total rows", "Score (%)", "Status", "Open issues", "Problem areas", "Issues to fix"],
      classifiedAgents
        .filter((a) => !a.is_cleared)
        .map((ag) => [
          ag.agent_id,
          ag.agent_name || "Unlisted",
          ag.agent_contact || "",
          ag.clean_rows,
          ag.total_rows,
          Number(ag.score_pct).toFixed(1),
          CATEGORY_BADGES[ag.badge_key]?.label || "Return to field",
          ag.open_issue_count,
          ag.hold_areas?.join(", ") || "",
          ag.hold_summary || "",
        ])
    );
  }

  async function handleArchiveReplace(event, agentId) {
    event.preventDefault();
    setErrorMessage("");
    setFeedbackMsg("");
    setWarningMsg("");

    if (!replaceFile) {
      setErrorMessage("Choose the corrected CSV or Excel file first.");
      return;
    }

    setIsBusy(true);
    try {
      const fd = new FormData();
      fd.append("action", "archive_replace");
      fd.append("runId", activeRun.id);
      fd.append("agentId", agentId);
      fd.append("file", replaceFile);

      const res = await fetch("/api/clearance", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(
          data.error || "We couldn't accept that file. Check it has the same columns as the original."
        );
        return;
      }

      setActiveRun(data.activeRun);
      setFlaggedRows(data.flaggedRows || []);
      setRecentRuns(data.recentRuns || []);
      setApproval(data.approval || null);
      setFeedbackMsg(data.message || "Corrected data accepted. Old rows are archived.");
      setReplaceAgentId("");
      setReplaceFile(null);
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleManualClearSubmit(event) {
    event.preventDefault();
    if (!clearTarget) return;
    if (clearTarget.isHighRisk && !integrityConfirmed) {
      setErrorMessage("Confirm you verified these flagged rows before passing.");
      return;
    }
    setErrorMessage("");
    setFeedbackMsg("");
    setWarningMsg("");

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
      setFlaggedRows(data.flaggedRows || []);
      setRecentRuns(data.recentRuns || []);
      setApproval(data.approval || null);
      setFeedbackMsg(
        clearTarget.mode === "agent"
          ? `All issues for ${clearTarget.label || clearTarget.agentId} marked as OK.`
          : "Row marked as OK. Scores updated."
      );
      setClearTarget(null);
      setClearReason("");
      setIntegrityConfirmed(false);
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleShareReport(event, { copyLink = false } = {}) {
    event?.preventDefault();
    setErrorMessage("");
    setFeedbackMsg("");
    setWarningMsg("");

    const trimmedEmail = copyLink ? "" : recipientEmail.trim();
    if (approverName.trim().length < 2) {
      setErrorMessage("Enter the approver name before sharing or saving.");
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage("That email doesn't look right. Fix it or leave it blank.");
      return;
    }

    setIsBusy(true);
    try {
      const res = await fetch("/api/clearance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_payment_report",
          runId: activeRun.id,
          approverName: approverName.trim(),
          recipientEmail: trimmedEmail || undefined,
          note: recipientNote.trim() || undefined,
          passThreshold,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "We couldn't save that payment report. Try again.");
        return;
      }
      setApproval(data.approval || null);
      setSendOpen(false);
      if (trimmedEmail) {
        try {
          window.localStorage.setItem("datacert.opsEmail", trimmedEmail);
        } catch {
          /* storage unavailable */
        }
      }
      const link = data.approval?.share_token
        ? `${window.location.origin}/approval/${data.approval.share_token}?stage=finance`
        : "";
      if (copyLink) {
        if (link) copyText("shareLink", link);
        setFeedbackMsg("Payment clearance report link copied to clipboard.");
      } else if (data.emailSent) {
        setFeedbackMsg(`Payment clearance report emailed to ${trimmedEmail}.`);
      } else {
        setWarningMsg(
          `Saved report, but email could not be delivered to ${trimmedEmail}. Copy the share link or download Excel/PDF instead.`
        );
      }
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsBusy(false);
    }
  }

  function copyText(key, text) {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 2200);
  }

  const hasMappedAgents = Boolean(
    activeRun &&
      Array.isArray(activeRun.agent_summaries) &&
      activeRun.agent_summaries.length > 0
  );

  const classifiedAgents = useMemo(() => {
    if (!hasMappedAgents) return [];
    return activeRun.agent_summaries.map((ag) =>
      classifyTabAgent(ag, flaggedRows, passThreshold)
    );
  }, [activeRun, flaggedRows, hasMappedAgents, passThreshold]);

  const tabCounts = useMemo(() => {
    const counts = {
      all: classifiedAgents.length,
      cleared: 0,
      cleared_clean: 0,
      cleared_exception: 0,
      pending_review: 0,
      return_to_field: 0,
    };
    for (const ag of classifiedAgents) {
      counts[ag.tab_bucket] += 1;
      if (ag.is_cleared) {
        if (ag.resolved_count > 0) counts.cleared_exception += 1;
        else counts.cleared_clean += 1;
      }
    }
    return counts;
  }, [classifiedAgents]);

  const filteredAgents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = classifiedAgents.filter((ag) => {
      if (statusFilter !== "all" && ag.tab_bucket !== statusFilter) return false;
      if (!q) return true;
      return (
        String(ag.agent_id || "").toLowerCase().includes(q) ||
        String(ag.agent_name || "").toLowerCase().includes(q) ||
        String(ag.agent_contact || "").toLowerCase().includes(q)
      );
    });
    const effectiveKey =
      statusFilter === "cleared" && (sortBy.key === "issues" || sortBy.key === "score")
        ? "rows"
        : sortBy.key;
    const mul = sortBy.dir === "asc" ? 1 : -1;
    const statusOrder = { return_to_field: 0, pending_review: 1, cleared: 2 };
    return [...list].sort((a, b) => {
      if (effectiveKey === "issues") {
        const diff = (a.open_issue_count - b.open_issue_count) * mul;
        return diff !== 0 ? diff : Number(a.score_pct || 0) - Number(b.score_pct || 0);
      }
      if (effectiveKey === "score") {
        return (Number(a.score_pct || 0) - Number(b.score_pct || 0)) * mul;
      }
      if (effectiveKey === "rows") {
        const diff = (Number(a.clean_rows || 0) - Number(b.clean_rows || 0)) * mul;
        return diff !== 0 ? diff : (Number(a.total_rows || 0) - Number(b.total_rows || 0)) * mul;
      }
      if (effectiveKey === "status") {
        return ((statusOrder[a.tab_bucket] ?? 9) - (statusOrder[b.tab_bucket] ?? 9)) * mul;
      }
      const na = String(a.agent_name || a.agent_id || "");
      const nb = String(b.agent_name || b.agent_id || "");
      return na.localeCompare(nb) * mul;
    });
  }, [classifiedAgents, statusFilter, searchQuery, sortBy]);

  const selectedReportRows = useMemo(
    () =>
      selectedAgentForReport
        ? flaggedRows.filter(
            (f) => f.agent_id === selectedAgentForReport && !LEGACY_REMOVED_CODES.has(f.error_code)
          )
        : [],
    [selectedAgentForReport, flaggedRows]
  );
  const selectedReportOpenRows = useMemo(
    () => selectedReportRows.filter((f) => f.resolution_status === "open"),
    [selectedReportRows]
  );
  const selectedReportFlaggedRowCount = useMemo(
    () => new Set(selectedReportOpenRows.map((f) => f.row_number)).size,
    [selectedReportOpenRows]
  );
  const selectedReportDimGroups = useMemo(
    () => groupFlagsByDimension(selectedReportRows),
    [selectedReportRows]
  );
  const selectedReportVisibleGroups = useMemo(() => {
    if (issueDimensionFilter === "all") return selectedReportDimGroups;
    return selectedReportDimGroups.filter((g) => g.dimension === issueDimensionFilter);
  }, [selectedReportDimGroups, issueDimensionFilter]);
  const selectedReportIndex = selectedAgentForReport
    ? filteredAgents.findIndex((a) => a.agent_id === selectedAgentForReport)
    : -1;
  const selectedReportAgent = classifiedAgents.find(
    (a) => a.agent_id === selectedAgentForReport
  );

  useEffect(() => {
    if (!selectedAgentForReport) return;
    function onKeyDown(e) {
      if (e.key === "Escape") {
        setSelectedAgentForReport(null);
        setClearTarget(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedAgentForReport]);

  if (isLoading) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <section className="saas-card">
          <p className="page-tagline">Loading payment clearance...</p>
        </section>
      </main>
    );
  }

  if (!activeRun) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <section className="saas-card empty-state-box">
          <h1 className="page-heading">Approve Payments</h1>
          <p className="page-tagline">No checks yet.</p>
          <Link href="/check-data" className="btn-primary-cta" style={{ maxWidth: "240px" }}>
            Check data
          </Link>
        </section>
      </main>
    );
  }

  function renderPageHeader() {
    const syncText = formatSyncAgo(activeRun.last_synced_at || activeRun.created_at);
    const qualityScoreHref = `/dqa-score?runId=${activeRun.id}&tab=${encodeURIComponent(
      returnTab || "overview"
    )}`;
    return (
      <div className="clr-header-wrap no-print">
        <nav className="fcx-crumbs" aria-label="Breadcrumb">
          <Link href={qualityScoreHref}>Quality Score</Link>
          <span aria-hidden="true">/</span>
          <span>{activeRun.project_name}</span>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Approve Payments</span>
        </nav>

        <div className="dqs-topbar">
          <div>
            <h1 className="fcx-title">Approve Payments</h1>
            <p className="clr-subtitle tabular-nums">
              {activeRun.project_name} · {Number(activeRun.readiness_score).toFixed(1)}% score
              {syncText ? ` · ${syncText}` : ""}
            </p>
          </div>

          <div className="action-bar">
            <RunSwitcherPopover
              runs={recentRuns}
              activeRunId={activeRun.id}
              onSelectRun={(runId) => {
                setSelectedAgentForReport(null);
                setReplaceAgentId("");
                setClearTarget(null);
                setFeedbackMsg("");
                loadClearance(runId);
              }}
            />
            <RefreshButton
              run={activeRun}
              hideTimestamp
              onRefreshed={(data) => {
                setFeedbackMsg(data.message || "Refreshed.");
                loadClearance(activeRun.id);
              }}
              onError={(msg) => setErrorMessage(msg)}
            />
            <Link href={qualityScoreHref} className="neutral-btn dqs-action-btn">
              ← Quality Score
            </Link>
            {hasMappedAgents && (
              <>
                <ExportMenu
                  triggerClassName="secondary-btn dqs-action-btn"
                  items={[
                    {
                      label: "Download Excel (.xlsx)",
                      icon: "excel",
                      href: `/api/clearance/${encodeURIComponent(activeRun.id)}/excel`,
                    },
                    {
                      label: "Download approved CSV",
                      icon: "csv",
                      disabled: tabCounts.cleared === 0,
                      onSelect: () => downloadClearedCsv(),
                    },
                    {
                      label: "Download held / return-to-field CSV",
                      icon: "csv",
                      disabled: heldTotal === 0,
                      onSelect: () => downloadHeldCsv(),
                    },
                    {
                      label: "Print / Save PDF",
                      icon: "print",
                      onSelect: () => {
                        setSelectedAgentForReport(null);
                        setShowClearedPrintSheet(true);
                        setTimeout(() => window.print(), 150);
                      },
                    },
                  ]}
                />
                <button
                  type="button"
                  className="btn-primary-cta clr-share-cta"
                  disabled={isBusy}
                  onClick={() => {
                    setErrorMessage("");
                    setSendOpen(true);
                  }}
                >
                  Share report
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!hasMappedAgents) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        {renderPageHeader()}

        <section className="saas-card empty-state-box">
          <h2 className="card-subheading">No agents in this data</h2>
          <p className="page-tagline">
            Payments can only be approved when your data has an agent column
            (agent ID, name or phone). This check was set up as{" "}
            <strong>
              {activeRun.check_purpose === "general_dataset"
                ? "pre-analysis"
                : "farmers only"}
            </strong>
            . If that's wrong, update your column matches and run the check again.
          </p>
          <div className="action-bar">
            <Link href={`/dqa-score?runId=${activeRun.id}`} className="secondary-btn">
              View quality score
            </Link>
            <Link href={`/check-data?runId=${activeRun.id}`} className="neutral-btn">
              Change settings
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const shareUrl = approval
    ? `${origin}/approval/${approval.share_token}?stage=finance`
    : "";

  const heldTotal = tabCounts.pending_review + tabCounts.return_to_field;

  return (
    <main id="main-content" className="workspace-stack clr-shell" tabIndex={-1}>
      {renderPageHeader()}

      {/* Summary KPI cards + Instant Export / Share bar */}
      <section className="clr-summary-grid no-print" aria-label="Payment clearance summary">
        <div className="clr-stat-card clr-stat-green">
          <span className="clr-stat-label">Approved for payment</span>
          <strong className="clr-stat-value tabular-nums">
            {tabCounts.cleared} <span className="clr-stat-of">of {tabCounts.all}</span>
          </strong>
          <span className="clr-stat-sub tabular-nums">
            {tabCounts.cleared_clean} clean · {tabCounts.cleared_exception} exception
          </span>
        </div>

        <div className="clr-stat-card clr-stat-warn">
          <span className="clr-stat-label">On hold / Return to field</span>
          <strong className="clr-stat-value tabular-nums">{heldTotal}</strong>
          <span className="clr-stat-sub tabular-nums">
            {tabCounts.pending_review} needs review · {tabCounts.return_to_field} return to field
          </span>
        </div>

        <div className="clr-stat-card">
          <span className="clr-stat-label">Pass mark</span>
          <strong className="clr-stat-value tabular-nums">{passThreshold}%</strong>
          <span className="clr-stat-sub">
            Dataset score: {Number(activeRun.readiness_score).toFixed(1)}%
          </span>
        </div>
      </section>

      {shareUrl && (
        <div className="clr-share-pill no-print">
          <span>
            Saved share link ready ({formatDateTime(approval.me_approved_at)}):
          </span>
          <div className="action-bar">
            <button
              type="button"
              className="neutral-btn"
              onClick={() => copyText("shareLinkInline", shareUrl)}
            >
              {copiedKey === "shareLinkInline" ? "Copied!" : "Copy share link"}
            </button>
            <Link
              href={`/approval/${approval.share_token}?stage=finance`}
              className="secondary-btn"
            >
              Open share page →
            </Link>
          </div>
        </div>
      )}

      {feedbackMsg && (
        <div className="success-banner no-print" role="status">
          <span>{feedbackMsg}</span>
        </div>
      )}

      {warningMsg && (
        <div className="warning-banner no-print" role="status">
          <span>{warningMsg}</span>
        </div>
      )}

      {errorMessage && (
        <div className="inline-error-alert no-print" role="alert">
          <div>{errorMessage}</div>
        </div>
      )}

      {/* Main Agent Roster */}
      <section className="saas-card roster-card no-print" aria-label="Agents">
        <div className="clr-unified-bar">
          <div
            className="slicer clr-status-slicer"
            role="radiogroup"
            aria-label="Filter agents by payment status"
          >
            {STATUS_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="radio"
                aria-checked={statusFilter === t.key}
                className={`slicer-option slicer-${t.key} ${
                  statusFilter === t.key ? "slicer-option-active" : ""
                }`}
                onClick={() => setStatusFilter(t.key)}
              >
                {t.key !== "all" && <span className="status-dot" aria-hidden="true" />}
                <span>{t.label}</span>
                <span className="slicer-count tabular-nums">{tabCounts[t.key]}</span>
              </button>
            ))}
          </div>

          <div className="roster-search clr-search-flex">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="search"
              aria-label="Search agents by name, ID, phone or email"
              className="saas-input"
              placeholder="Search name, ID, phone or email"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="table-scroll-wrap">
          {(() => {
            const isClearedTab = statusFilter === "cleared";
            const colCount = isClearedTab ? 4 : 7;
            const sortGlyph = (k) => {
              const activeKey =
                isClearedTab && (sortBy.key === "issues" || sortBy.key === "score")
                  ? "rows"
                  : sortBy.key;
              if (activeKey !== k) return <span className="clr-sort-idle" aria-hidden="true">↕</span>;
              return (
                <span className="clr-sort-active" aria-hidden="true">
                  {sortBy.dir === "asc" ? "▲" : "▼"}
                </span>
              );
            };
            return (
          <table className="audit-table roster-table">
            <thead>
              <tr>
                <th scope="col">
                  <button type="button" className="clr-sort-btn" onClick={() => toggleSort("name")}>
                    <span>Name</span>
                    {sortGlyph("name")}
                  </button>
                </th>
                <th scope="col" className="num-col">
                  <button type="button" className="clr-sort-btn clr-sort-num" onClick={() => toggleSort("rows")}>
                    <span>{isClearedTab ? "Rows entered" : "Rows passed"}</span>
                    {sortGlyph("rows")}
                  </button>
                </th>
                {!isClearedTab && (
                  <>
                    <th scope="col" className="num-col">
                      <button type="button" className="clr-sort-btn clr-sort-num" onClick={() => toggleSort("score")}>
                        <span>Score</span>
                        {sortGlyph("score")}
                      </button>
                    </th>
                    <th scope="col" className="num-col">
                      <button type="button" className="clr-sort-btn clr-sort-num" onClick={() => toggleSort("issues")}>
                        <span>Issues</span>
                        {sortGlyph("issues")}
                      </button>
                    </th>
                  </>
                )}
                <th scope="col">
                  <button type="button" className="clr-sort-btn" onClick={() => toggleSort("status")}>
                    <span>Status</span>
                    {sortGlyph("status")}
                  </button>
                </th>
                <th scope="col">Reason / Notes</th>
                {!isClearedTab && (
                  <th scope="col" className="actions-col">
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {filteredAgents.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="empty-table-cell">
                    {searchQuery.trim()
                      ? "No agents match your search."
                      : "No agents in this group."}
                  </td>
                </tr>
              ) : (
                filteredAgents.map((ag) => {
                  const badge = CATEGORY_BADGES[ag.badge_key];
                  const isHighRisk =
                    Number(ag.score_pct || 0) < 80 || ag.has_integrity_flag;
                  return (
                    <tr key={ag.agent_id}>
                      <td>
                        <span className="agent-id">
                          {ag.agent_name || ag.agent_id}
                        </span>
                        {ag.agent_contact && (
                          <span className="agent-sub">{ag.agent_contact}</span>
                        )}
                      </td>
                      <td className="num-col tabular-nums">
                        {ag.clean_rows} / {ag.total_rows}
                      </td>
                      {!isClearedTab && (
                        <>
                          <td className="num-col tabular-nums">
                            <strong>{Number(ag.score_pct).toFixed(1)}%</strong>
                          </td>
                          <td className="num-col tabular-nums">
                            {ag.open_issue_count > 0 ? (
                              ag.open_issue_count
                            ) : (
                              <span className="muted-dash">0</span>
                            )}
                          </td>
                        </>
                      )}
                      <td>
                        <span className={`status-pill status-pill-${ag.tab_bucket}`}>
                          <span className="status-dot" aria-hidden="true" />
                          {badge.label}
                        </span>
                      </td>
                      <td className="issue-cell">
                        {ag.is_cleared
                          ? ag.exception_notes?.[0] || "Passed cleanly (no issues)"
                          : ag.hold_areas?.join(", ") || `Below ${passThreshold}%`}
                      </td>
                      {!isClearedTab && (
                        <td className="actions-col">
                          <ExportMenu
                            label="⋯"
                            ariaLabel={`Actions for ${ag.agent_name || ag.agent_id}`}
                            triggerIcon={null}
                            triggerClassName="neutral-btn row-actions-btn history-more-btn"
                            floating
                            showCaret={false}
                            items={[
                              {
                                label: ag.open_issue_count > 0 ? "View issues" : "View details",
                                icon: "eye",
                                onSelect: () => openAgentPanel("report", ag.agent_id),
                              },
                              ...(!ag.is_cleared
                                ? [
                                    {
                                      label: "Mark as OK",
                                      icon: "check",
                                      onSelect: () =>
                                        openAgentPanel("clear", ag.agent_id, {
                                          label: ag.agent_name || ag.agent_id,
                                          isHighRisk,
                                        }),
                                    },
                                    {
                                      label: "Upload corrected file",
                                      icon: "upload",
                                      onSelect: () => openAgentPanel("replace", ag.agent_id),
                                    },
                                  ]
                                : []),
                              ...(ag.open_issue_count > 0
                                ? [
                                    {
                                      label:
                                        copiedKey === `msg-${ag.agent_id}`
                                          ? "Copied!"
                                          : "Copy message for agent",
                                      icon: "copy",
                                      onSelect: () => copyAgentMessage(ag),
                                    },
                                  ]
                                : []),
                            ]}
                          />
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
            );
          })()}
        </div>
      </section>

      <div id="agent-panel" className="workspace-stack">
        {clearTarget && !selectedAgentForReport && (
          <form
            onSubmit={handleManualClearSubmit}
            className="saas-card replace-box no-print"
          >
            <div className="field-label-row">
              <span className="field-label">
                {clearTarget.mode === "agent"
                  ? `Mark all issues for ${clearTarget.label || clearTarget.agentId} as OK`
                  : `Mark this row as OK (${clearTarget.agentId})`}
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
                    High-risk alert (score under 80% or Integrity/GPS flag). Confirm you verified these rows before passing.
                  </span>
                </label>
              </div>
            )}
            <div className="dqs-preset-chips">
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
              placeholder="Audit reason required (min 4 characters)"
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
        )}

        {replaceAgentId && (
          <form
            onSubmit={(e) => handleArchiveReplace(e, replaceAgentId)}
            className="saas-card replace-box no-print"
          >
            <div className="field-label-row">
              <span className="field-label">
                Archive &amp; Replace for {replaceAgentId}
              </span>
              <button
                type="button"
                className="link-inline-btn"
                onClick={() => {
                  setReplaceAgentId("");
                  setReplaceFile(null);
                }}
              >
                Cancel
              </button>
            </div>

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
                onChange={(e) => setReplaceFile(e.target.files?.[0] || null)}
              />
              <span className="dropzone-title">
                {replaceFile ? (
                  replaceFile.name
                ) : (
                  <>
                    Drop corrected .csv or .xlsx file, or{" "}
                    <span className="dropzone-browse">browse</span>
                  </>
                )}
              </span>
            </div>

            <button
              type="submit"
              className="btn-primary-cta"
              style={{ width: "auto", alignSelf: "flex-start" }}
              disabled={isBusy}
            >
              {isBusy
                ? "Checking the corrected file..."
                : "Check and replace old rows"}
            </button>
          </form>
        )}

      </div>

      {/* Centered Quality-Score-style Issue Breakdown Modal */}
      {selectedAgentForReport && (
        <div
          className="dqs-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clr-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedAgentForReport(null);
              setClearTarget(null);
            }
          }}
        >
          <div className="dqs-modal-sheet">
            <div className="print-only-header">
              <img src="/logo.svg" alt="DataCert" className="brand-logo" />
              <span className="gate-badge gate-muted">Agent Correction Sheet</span>
            </div>

            <div className="dqs-modal-top">
              <div>
                <h2 id="clr-modal-title" className="section-heading">
                  {selectedReportAgent?.agent_name || selectedAgentForReport}
                </h2>
                <p className="page-tagline tabular-nums">
                  {activeRun.project_name} ·{" "}
                  {selectedReportOpenRows.length > 0
                    ? `${selectedReportFlaggedRowCount} ${
                        selectedReportFlaggedRowCount === 1 ? "row has" : "rows have"
                      } ${selectedReportOpenRows.length} ${
                        selectedReportOpenRows.length === 1 ? "issue" : "issues"
                      } to fix`
                    : `Score: ${
                        selectedReportAgent
                          ? `${Number(selectedReportAgent.score_pct).toFixed(1)}%`
                          : "N/A"
                      }`}
                </p>
              </div>

              <div className="dqs-modal-nav no-print">
                <button
                  type="button"
                  className="neutral-btn dqs-step-btn"
                  disabled={selectedReportIndex <= 0}
                  aria-label="Previous person"
                  onClick={() => {
                    if (selectedReportIndex > 0) {
                      setClearTarget(null);
                      setIssueDimensionFilter("all");
                      setSelectedAgentForReport(filteredAgents[selectedReportIndex - 1].agent_id);
                    }
                  }}
                >
                  ‹ Prev
                </button>
                <button
                  type="button"
                  className="neutral-btn dqs-step-btn"
                  disabled={
                    selectedReportIndex < 0 || selectedReportIndex >= filteredAgents.length - 1
                  }
                  aria-label="Next person"
                  onClick={() => {
                    if (
                      selectedReportIndex >= 0 &&
                      selectedReportIndex < filteredAgents.length - 1
                    ) {
                      setClearTarget(null);
                      setIssueDimensionFilter("all");
                      setSelectedAgentForReport(filteredAgents[selectedReportIndex + 1].agent_id);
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
                    setSelectedAgentForReport(null);
                    setClearTarget(null);
                  }}
                >
                  Close ×
                </button>
              </div>
            </div>

            <div className="dqs-modal-actions no-print">
              {selectedReportOpenRows.length > 0 && (
                <>
                  <button
                    type="button"
                    className="btn-primary-cta"
                    style={{ width: "auto" }}
                    onClick={() => {
                      const isHighRisk =
                        Number(selectedReportAgent?.score_pct || 0) < 80 ||
                        Boolean(selectedReportAgent?.has_integrity_flag);
                      setClearTarget({
                        mode: "agent",
                        agentId: selectedAgentForReport,
                        label: selectedReportAgent?.agent_name || selectedAgentForReport,
                        isHighRisk,
                      });
                      setClearReason("");
                      setIntegrityConfirmed(false);
                    }}
                  >
                    Mark all as OK
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() =>
                      copyText(
                        "agentErr",
                        buildAgentErrorMessage({
                          agentId: selectedAgentForReport,
                          agentName: selectedReportAgent?.agent_name,
                          projectName: activeRun.project_name,
                          openFlags: selectedReportOpenRows,
                        })
                      )
                    }
                  >
                    {copiedKey === "agentErr" ? "Copied ✓" : "Copy message"}
                  </button>
                </>
              )}
              <ExportMenu
                items={[
                  {
                    label: "Print this report",
                    icon: "print",
                    onSelect: () => {
                      setShowClearedPrintSheet(false);
                      setTimeout(() => window.print(), 120);
                    },
                  },
                  {
                    label: "Download CSV",
                    icon: "csv",
                    onSelect: () =>
                      downloadCsv(
                        `${selectedAgentForReport.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-error-report.csv`,
                        ["Row #", "Unique Key", "Dimension", "Status", "Issue Details"],
                        selectedReportRows.map((r) => [
                          r.row_number,
                          r.unique_key_value,
                          DIMENSION_LABELS[r.dimension_name] || r.dimension_name,
                          r.resolution_status,
                          r.error_message,
                        ])
                      ),
                  },
                ]}
              />
            </div>

            <div className="dqs-modal-body">
              {clearTarget && (
                <form
                  onSubmit={handleManualClearSubmit}
                  className="saas-card replace-box no-print"
                  style={{ marginBottom: "16px" }}
                >
                  <div className="field-label-row">
                    <span className="field-label">
                      {clearTarget.mode === "agent"
                        ? `Mark all issues for ${clearTarget.label || clearTarget.agentId} as OK`
                        : `Mark this row as OK (${clearTarget.agentId})`}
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
                          High-risk alert (score under 80% or Integrity/GPS flag). Confirm you verified these rows before passing.
                        </span>
                      </label>
                    </div>
                  )}
                  <div className="dqs-preset-chips">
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
                    placeholder="Audit reason required (min 4 characters)"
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
              )}

              {selectedReportRows.length === 0 ? (
                <div className="clean-audit-banner">
                  No issues for {selectedReportAgent?.agent_name || selectedAgentForReport}. Approved for payment.
                </div>
              ) : (
                <>
                  {selectedReportDimGroups.length > 1 && (
                    <div
                      className="slicer-pills no-print"
                      role="group"
                      aria-label="Filter issues by dimension"
                      style={{ marginBottom: "14px" }}
                    >
                      <button
                        type="button"
                        className={`slicer-pill ${
                          issueDimensionFilter === "all" ? "slicer-pill-active" : ""
                        }`}
                        onClick={() => setIssueDimensionFilter("all")}
                      >
                        All ({selectedReportRows.length})
                      </button>
                      {selectedReportDimGroups.map((dimGroup) => (
                        <button
                          key={dimGroup.dimension}
                          type="button"
                          className={`slicer-pill ${
                            issueDimensionFilter === dimGroup.dimension ? "slicer-pill-active" : ""
                          }`}
                          onClick={() => setIssueDimensionFilter(dimGroup.dimension)}
                        >
                          {dimGroup.label} ({dimGroup.rows.length})
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="dim-breakdown-stack">
                    {selectedReportVisibleGroups.map((grp) => (
                      <div key={grp.dimension} className="dim-breakdown-card">
                        <div className="table-card-header">
                          <h3 className="card-subheading">
                            {grp.label} Errors ({grp.rows.length})
                          </h3>
                          <span className="dim-pill">{grp.label}</span>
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
                              {grp.rows.map((item) => (
                                <tr key={item.id}>
                                  <td className="row-num-cell">#{item.row_number}</td>
                                  <td className="key-cell">{item.unique_key_value}</td>
                                  <td className="issue-cell">
                                    {item.error_message}
                                    {item.resolution_note ? ` [${item.resolution_note}]` : ""}
                                  </td>
                                  <td className="no-print">
                                    {item.resolution_status === "open" ? (
                                      <button
                                        type="button"
                                        className="neutral-btn"
                                        onClick={() => {
                                          setClearTarget({
                                            mode: "row",
                                            agentId: selectedAgentForReport,
                                            rowId: item.id,
                                            isHighRisk: item.dimension_name === "integrity",
                                          });
                                          setClearReason("");
                                          setIntegrityConfirmed(false);
                                        }}
                                      >
                                        Mark as OK
                                      </button>
                                    ) : (
                                      "Resolved"
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Payment Clearance Printable Report (Approved + Held Return to Field) */}
        {showClearedPrintSheet && (
          <section
            className="printable-sheet"
            aria-label="Payment clearance report"
          >
            <div className="print-only-header">
              <img src="/logo.svg" alt="DataCert" className="brand-logo" />
              <span className="gate-badge gate-green">
                Payment Clearance Report
              </span>
            </div>

            <div className="cert-header">
              <div>
                <h2 className="section-heading">
                  Payment Clearance: {activeRun.project_name}
                </h2>
                <p className="page-tagline">
                  Approver: <strong>{approverName || "Account user"}</strong> ·{" "}
                  {tabCounts.cleared} approved for payment, {heldTotal} held / return to field (pass mark {passThreshold}%)
                </p>
              </div>
              <div className="action-bar no-print">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => window.print()}
                >
                  Print or save PDF
                </button>
                <button
                  type="button"
                  className="neutral-btn"
                  onClick={() => setShowClearedPrintSheet(false)}
                >
                  Close
                </button>
              </div>
            </div>

            <h3 className="card-subheading" style={{ marginBottom: "8px" }}>
              Approved for Payment ({tabCounts.cleared})
            </h3>
            <div className="table-scroll-wrap" style={{ marginBottom: "20px" }}>
              <table className="audit-table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Name</th>
                    <th scope="col">Phone</th>
                    <th scope="col">Passed rows</th>
                    <th scope="col">Score</th>
                    <th scope="col">Status</th>
                    <th scope="col">Exception reason</th>
                  </tr>
                </thead>
                <tbody>
                  {classifiedAgents.filter((a) => a.is_cleared).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="empty-table-cell">
                        No agents approved for payment yet.
                      </td>
                    </tr>
                  ) : (
                    classifiedAgents
                      .filter((a) => a.is_cleared)
                      .map((ag, idx) => (
                        <tr key={ag.agent_id}>
                          <td className="row-num-cell">{idx + 1}</td>
                          <td className="key-cell">{ag.agent_name || ag.agent_id}</td>
                          <td className="tabular-nums">{ag.agent_contact || "-"}</td>
                          <td className="row-num-cell">
                            {ag.clean_rows} / {ag.total_rows}
                          </td>
                          <td className="key-cell">{Number(ag.score_pct).toFixed(1)}%</td>
                          <td>
                            <span className="gate-badge gate-green">
                              {CATEGORY_BADGES[ag.badge_key]?.label || "Passed (Clean)"}
                            </span>
                          </td>
                          <td className="issue-cell">
                            {ag.exception_notes?.join("; ") || "-"}
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>

            {heldTotal > 0 && (
              <>
                <h3 className="card-subheading" style={{ marginBottom: "8px" }}>
                  Held / Return to Field ({heldTotal})
                </h3>
                <div className="table-scroll-wrap">
                  <table className="audit-table">
                    <thead>
                      <tr>
                        <th scope="col">Name</th>
                        <th scope="col">Phone</th>
                        <th scope="col">Score</th>
                        <th scope="col">Status</th>
                        <th scope="col">Problem areas &amp; what to fix</th>
                      </tr>
                    </thead>
                    <tbody>
                      {classifiedAgents
                        .filter((a) => !a.is_cleared)
                        .map((ag) => (
                          <tr key={ag.agent_id}>
                            <td className="key-cell">{ag.agent_name || ag.agent_id}</td>
                            <td className="tabular-nums">{ag.agent_contact || "-"}</td>
                            <td className="key-cell">{Number(ag.score_pct).toFixed(1)}%</td>
                            <td>
                              <span
                                className={`gate-badge ${
                                  ag.tab_bucket === "pending_review"
                                    ? "gate-yellow"
                                    : "gate-red"
                                }`}
                              >
                                {CATEGORY_BADGES[ag.badge_key]?.label}
                              </span>
                            </td>
                            <td className="issue-cell">
                              {ag.hold_areas?.length > 0
                                ? `${ag.hold_areas.join(", ")}: ${ag.hold_summary}`
                                : `Score below ${passThreshold}% pass mark`}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

      {/* Optional Share / Email Dialog */}
      <dialog
        ref={sendDialogRef}
        className="app-dialog"
        aria-labelledby="send-dialog-title"
        onClose={() => setSendOpen(false)}
      >
        <form onSubmit={(e) => handleShareReport(e)} className="app-dialog-body">
          <h2 id="send-dialog-title" className="card-subheading">
            Share Payment Clearance Report
          </h2>
          <p className="send-dialog-summary">
            <strong className="tabular-nums">{tabCounts.cleared}</strong> approved for payment ·{" "}
            <strong className="tabular-nums">{heldTotal}</strong> held / return to field
          </p>
          <div className="field-group">
            <label htmlFor="approver-name-input" className="field-label">
              Approver name
            </label>
            <input
              type="text"
              id="approver-name-input"
              className="saas-input"
              value={approverName}
              onChange={(e) => setApproverName(e.target.value)}
              required
            />
          </div>
          <div className="field-group">
            <label htmlFor="recipient-email-input" className="field-label">
              Recipient email (Finance, Operations, or Superior)
            </label>
            <input
              type="email"
              id="recipient-email-input"
              className="saas-input"
              placeholder="name@organisation.org"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              autoComplete="email"
            />
          </div>
          <div className="field-group">
            <label htmlFor="recipient-note-input" className="field-label">
              Optional note (included in the email)
            </label>
            <input
              type="text"
              id="recipient-note-input"
              className="saas-input"
              placeholder="e.g. Please process approved payouts; held agents notified for rework"
              value={recipientNote}
              onChange={(e) => setRecipientNote(e.target.value)}
            />
          </div>
          {errorMessage && (
            <p className="dialog-error" role="alert">
              {errorMessage}
            </p>
          )}
          <div className="app-dialog-actions">
            <button
              type="button"
              className="link-inline-btn"
              disabled={isBusy}
              onClick={(e) => handleShareReport(e, { copyLink: true })}
            >
              Copy share link instead
            </button>
            <span className="app-dialog-spacer" />
            <button type="button" className="neutral-btn" onClick={() => setSendOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary-cta"
              style={{ width: "auto" }}
              disabled={isBusy || !recipientEmail.trim()}
            >
              {isBusy ? "Sending..." : "Send email"}
            </button>
          </div>
        </form>
      </dialog>
    </main>
  );
}
