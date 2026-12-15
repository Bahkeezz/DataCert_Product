"use client";

import Link from "next/link";
import ExportMenu from "../../components/ExportMenu";
import RefreshButton from "../../components/RefreshButton";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildAgentErrorMessage,
  DIMENSION_LABELS,
  downloadCsv,
  formatDateTime,
  groupFlagsByDimension,
} from "../../lib/report-utils";
import { agentStatus } from "../../lib/agent-status";

const STAGE_TABS = [
  { key: "me_review", label: "M&E Officer" },
  { key: "ops_status", label: "Operations Officer" },
  { key: "finance_clearance", label: "Finance Approval" },
];

const STATUS_TABS = [
  { key: "all", label: "All agents" },
  { key: "cleared", label: "Ready to pay" },
  { key: "pending_review", label: "Needs review" },
  { key: "return_to_field", label: "Send back to field" },
];

const CATEGORY_BADGES = {
  cleared: { label: "Ready to pay", cls: "gate-green" },
  cleared_exception: { label: "Ready (marked OK)", cls: "gate-green" },
  pending_review: { label: "Needs review", cls: "gate-yellow" },
  return_to_field: { label: "Send back to field", cls: "gate-red" },
};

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

  return {
    ...agent,
    open_issue_count: openCount,
    resolved_count: resolvedCount,
    has_integrity_flag: hasIntegrity,
    tab_bucket: tabBucket,
    badge_key: badgeKey,
    is_cleared: tabBucket === "cleared",
  };
}

export default function ClearanceReportPage() {
  const [activeRun, setActiveRun] = useState(null);
  const [flaggedRows, setFlaggedRows] = useState([]);
  const [recentRuns, setRecentRuns] = useState([]);
  const [approval, setApproval] = useState(null);
  const [migrationPending, setMigrationPending] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const [stageTab, setStageTab] = useState("me_review"); // "me_review" | "ops_status" | "finance_clearance"
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");


  const [selectedAgentForReport, setSelectedAgentForReport] = useState(null);
  const [returnTab, setReturnTab] = useState("overview");
  const [showClearedPrintSheet, setShowClearedPrintSheet] = useState(false);

  // Archive & Replace state
  const [replaceAgentId, setReplaceAgentId] = useState("");
  const [replaceFile, setReplaceFile] = useState(null);
  const [isDraggingReplace, setIsDraggingReplace] = useState(false);
  const replaceInputRef = useRef(null);

  // Manual Clear (Overlook) state (row or whole agent)
  const [clearTarget, setClearTarget] = useState(null); // { mode: "agent" | "row", agentId, rowId? }
  const [clearReason, setClearReason] = useState("");

  // Stage 1 M&E Approval state
  const [meApproverName, setMeApproverName] = useState("");
  const [operationsEmail, setOperationsEmail] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [knownName, setKnownName] = useState("");
  const [sendOpen, setSendOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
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
      setMigrationPending(Boolean(data.migrationPending));
    } finally {
      setIsLoading(false);
    }
  }

  // Pass mark is chosen at upload and saved with the check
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

    // Ops email is remembered on this device; the M&E name comes from the account
    try {
      const savedEmail = window.localStorage.getItem("datacert.opsEmail");
      if (savedEmail) setOperationsEmail(savedEmail);
    } catch {
      /* storage unavailable */
    }
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const name = String(d?.user?.name || "").trim();
        if (name.length >= 2) {
          setKnownName(name);
          setMeApproverName(name);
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

  // Open the issue list, "Mark as OK" or "Upload corrected file" panel for one agent
  function openAgentPanel(kind, agentId) {
    setShowClearedPrintSheet(false);
    if (kind === "report") {
      setSelectedAgentForReport(agentId);
    } else if (kind === "clear") {
      setReplaceAgentId("");
      setClearTarget({ mode: "agent", agentId });
      setClearReason("");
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
      `ready-to-pay-${runSlug()}.csv`,
      ["Agent ID", "Agent Name", "Phone / Email", "Rows passed", "Total rows", "Score (%)", "Status"],
      classifiedAgents
        .filter((a) => a.is_cleared)
        .map((ag) => [
          ag.agent_id,
          ag.agent_name || "Unlisted",
          ag.agent_contact || "",
          ag.clean_rows,
          ag.total_rows,
          Number(ag.score_pct).toFixed(1),
          CATEGORY_BADGES[ag.badge_key]?.label || "Ready to pay",
        ])
    );
  }

  function downloadAllAgentsCsv(list = classifiedAgents) {
    const suffix = statusFilter === "all" ? "" : `-${statusFilter.replace(/_/g, "-")}`;
    downloadCsv(
      `agents${suffix}-${runSlug()}.csv`,
      ["Agent ID", "Agent Name", "Phone / Email", "Rows passed", "Total rows", "Score (%)", "Open issues", "Status"],
      list.map((ag) => [
        ag.agent_id,
        ag.agent_name || "Unlisted",
        ag.agent_contact || "",
        ag.clean_rows,
        ag.total_rows,
        Number(ag.score_pct).toFixed(1),
        ag.open_issue_count,
        CATEGORY_BADGES[ag.badge_key]?.label || "",
      ])
    );
  }

  async function handleArchiveReplace(event, agentId) {
    event.preventDefault();
    setErrorMessage("");
    setFeedbackMsg("");
    setWarningMsg("");

    if (!replaceFile) {
      setErrorMessage(
        "Choose the agent's corrected CSV or Excel file first."
      );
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
        setErrorMessage(data.error || "We couldn't accept that file. Check it has the same columns as the original.");
        return;
      }

      setActiveRun(data.activeRun);
      setFlaggedRows(data.flaggedRows || []);
      setRecentRuns(data.recentRuns || []);
      setApproval(data.approval || null);
      setFeedbackMsg(data.message || "Corrected data accepted. The old rows are saved in the archive.");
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
          ? `All issues for ${clearTarget.agentId} marked as OK.`
          : "Row marked as OK. Scores updated."
      );
      setClearTarget(null);
      setClearReason("");
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleMeApprove(event, { copyLink = false } = {}) {
    event?.preventDefault();
    setErrorMessage("");
    setFeedbackMsg("");
    setWarningMsg("");

    const trimmedEmail = copyLink ? "" : operationsEmail.trim();
    if (meApproverName.trim().length < 2) {
      setErrorMessage("Enter your name so the Operations Officer knows who approved this.");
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
          action: "me_approve",
          runId: activeRun.id,
          approverName: meApproverName.trim(),
          operationsEmail: trimmedEmail || undefined,
          passThreshold,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "We couldn't save your approval. Try again.");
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
        ? `${window.location.origin}/approval/${data.approval.share_token}?stage=ops`
        : "";
      if (copyLink) {
        if (link) copyText("opsLink2", link);
        setFeedbackMsg("Approved. Link copied. Paste it to your Operations Officer.");
      } else if (data.emailSent) {
        setFeedbackMsg(`Sent to ${trimmedEmail}.`);
      } else {
        setWarningMsg(
          `Approved, but we couldn't email ${trimmedEmail}. Copy the link below and send it yourself.`
        );
      }
      setStageTab("ops_status");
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
      pending_review: 0,
      return_to_field: 0,
    };
    for (const ag of classifiedAgents) {
      counts[ag.tab_bucket] += 1;
    }
    return counts;
  }, [classifiedAgents]);

  const filteredAgents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classifiedAgents.filter((ag) => {
      if (statusFilter !== "all" && ag.tab_bucket !== statusFilter) return false;
      if (!q) return true;
      return (
        String(ag.agent_id || "").toLowerCase().includes(q) ||
        String(ag.agent_name || "").toLowerCase().includes(q) ||
        String(ag.agent_contact || "").toLowerCase().includes(q)
      );
    });
  }, [classifiedAgents, statusFilter, searchQuery]);

  if (isLoading) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <section className="saas-card">
          <p className="page-tagline">Loading payment approvals…</p>
        </section>
      </main>
    );
  }

  if (!activeRun) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <section className="saas-card empty-state-box">
          <h1 className="page-heading">Approve Payments</h1>
          <p className="page-tagline">
            No checks yet.
          </p>
          <Link href="/check-data" className="btn-primary-cta" style={{ maxWidth: "240px" }}>
            Check data
          </Link>
        </section>
      </main>
    );
  }

  if (!hasMappedAgents) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <div className="page-intro">
          <div>
            <h1 className="page-heading">Approve Payments</h1>
            <p className="page-tagline">
              {activeRun.project_name} | Score:{" "}
              {Number(activeRun.readiness_score).toFixed(1)}%
            </p>
          </div>
          {recentRuns.length > 1 && (
            <select
              aria-label="Choose which check to work on"
              className="run-switcher-select"
              value={activeRun.id}
              onChange={(e) => loadClearance(e.target.value)}
            >
              {recentRuns.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.project_name} ({Number(r.readiness_score).toFixed(1)}%)
                </option>
              ))}
            </select>
          )}
        </div>

        <section className="saas-card empty-state-box">
          <h2 className="card-subheading">No agents in this data</h2>
          <p className="page-tagline">
            Payments can only be approved when your data has an agent column
            (agent ID, name or phone). This check was set up as{" "}
            <strong>
              {activeRun.check_purpose === "general_dataset"
                ? "analysis only"
                : "farmers only"}
            </strong>
            , so there are no agents to pay. If that's wrong, change your
            column matches and run the check again.
          </p>
          <div className="action-bar">
            <Link href={`/dqa-score?runId=${activeRun.id}`} className="secondary-btn">
              View quality score
            </Link>
            <Link href="/check-data?editDraft=1" className="neutral-btn">
              Change column matches
            </Link>
          </div>
        </section>
      </main>
    );
  }


  const selectedReportRows = selectedAgentForReport
    ? flaggedRows.filter((f) => f.agent_id === selectedAgentForReport)
    : [];
  const selectedReportOpenRows = selectedReportRows.filter(
    (f) => f.resolution_status === "open"
  );
  const selectedReportAgent = classifiedAgents.find(
    (a) => a.agent_id === selectedAgentForReport
  );

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const opsUrl = approval
    ? `${origin}/approval/${approval.share_token}?stage=ops`
    : "";
  const financeUrl = approval
    ? `${origin}/approval/${approval.share_token}?stage=finance`
    : "";

  const snapshotCleared = Array.isArray(approval?.cleared_agents_snapshot)
    ? approval.cleared_agents_snapshot
    : [];
  const snapshotHeld = Array.isArray(approval?.held_agents_snapshot)
    ? approval.held_agents_snapshot
    : [];
  const opsApproved = approval?.ops_status === "approved";

  const opsMessage = approval
    ? `Hi,\n\n${approval.me_approved_by} (M&E Officer) has approved ${snapshotCleared.length} of ${tabCounts.all} field agents for payment on "${activeRun.project_name}" (quality score: ${Number(activeRun.readiness_score).toFixed(1)}%).\n\nPlease review and approve here:\n${opsUrl}`
    : "";

  const stageDone = {
    me_review: approval?.me_status === "approved",
    ops_status: opsApproved,
    finance_clearance: false,
  };
  const historyItems = [
    approval?.me_approved_by && {
      role: "M&E Officer",
      name: approval.me_approved_by,
      at: approval.me_approved_at,
    },
    opsApproved && {
      role: "Operations Officer",
      name: approval.ops_approved_by,
      at: approval.ops_approved_at,
    },
  ].filter(Boolean);

  return (
    <main id="main-content" className="workspace-stack" tabIndex={-1}>
      <div className="results-topbar no-print">
        <div className="clearance-title-group">
          <Link
            href={`/dqa-score?runId=${activeRun.id}&tab=${encodeURIComponent(returnTab || "overview")}`}
            className="neutral-btn clearance-back-btn"
          >
            &lt;- Back to Quality Score
          </Link>
          <h1 className="page-heading">Approve Payments</h1>
        </div>

        <div className="action-bar">
          <RefreshButton
            run={activeRun}
            onRefreshed={(data) => {
              setFeedbackMsg(data.message || "Refreshed.");
              loadClearance(activeRun.id);
            }}
            onError={(msg) => setErrorMessage(msg)}
          />
          <select
            aria-label="Choose which check to work on"
            className="run-switcher-select"
            value={activeRun.id}
            onChange={(e) => {
              setSelectedAgentForReport(null);
              setReplaceAgentId("");
              setClearTarget(null);
              setFeedbackMsg("");
              loadClearance(e.target.value);
            }}
          >
            {recentRuns.map((r) => (
              <option key={r.id} value={r.id}>
                {r.project_name} ({Number(r.readiness_score).toFixed(1)}%)
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Approval stages: one compact row */}
      <nav className="stage-chips no-print" aria-label="Approval stages">
        <ol className="stage-chip-list">
          {STAGE_TABS.map((t, i) => (
            <li key={t.key} className="stage-chip-item">
              {i > 0 && (
                <span className="stage-chip-sep" aria-hidden="true">
                  →
                </span>
              )}
              <button
                type="button"
                className={`stage-chip ${stageTab === t.key ? "stage-chip-current" : ""} ${
                  stageDone[t.key] ? "stage-chip-done" : ""
                }`}
                aria-current={stageTab === t.key ? "step" : undefined}
                onClick={() => setStageTab(t.key)}
              >
                <span className="stage-chip-dot" aria-hidden="true">
                  {stageDone[t.key] ? "✓" : ""}
                </span>
                {t.label}
                {stageDone[t.key] && <span className="sr-only"> (approved)</span>}
              </button>
            </li>
          ))}
        </ol>

        <div className="stage-history">
          <button
            type="button"
            className="link-inline-btn"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((v) => !v)}
          >
            History
          </button>
          {historyOpen && (
            <div className="stage-history-pop" role="region" aria-label="Approval history">
              {historyItems.length === 0 ? (
                <p className="stage-history-empty">No approvals yet.</p>
              ) : (
                <ul>
                  {historyItems.map((h) => (
                    <li key={h.role}>
                      <strong>{h.role}</strong>
                      <span>{h.name}</span>
                      <span className="tabular-nums">{formatDateTime(h.at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </nav>

      {migrationPending && (
        <div className="inline-error-alert no-print" role="status">
          <div>
            Payment approvals aren't switched on for this workspace yet. Ask
            your administrator to finish setup, then refresh this page.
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

      {/* M&E Officer view */}
      {stageTab === "me_review" && (
        <div className="workspace-stack">
          <section className="saas-card roster-card no-print" aria-label="Agents">
            <div className="slicer-row">
              <span className="slicer-label" id="status-slicer-label">
                Status
              </span>
              <div
                className="slicer"
                role="radiogroup"
                aria-labelledby="status-slicer-label"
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
            </div>

            <div className="roster-toolbar">
              <div className="roster-search">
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
              <ExportMenu
                items={[
                  {
                    label: "Print ready-to-pay list",
                    icon: "print",
                    disabled: tabCounts.cleared === 0,
                    onSelect: () => {
                      setSelectedAgentForReport(null);
                      setShowClearedPrintSheet(true);
                      setTimeout(() => window.print(), 150);
                    },
                  },
                  {
                    label: "Download ready-to-pay CSV",
                    icon: "csv",
                    disabled: tabCounts.cleared === 0,
                    onSelect: () => downloadClearedCsv(),
                  },
                  {
                    label:
                      statusFilter === "all"
                        ? "Download all agents CSV"
                        : `Download "${STATUS_TABS.find((t) => t.key === statusFilter)?.label}" CSV`,
                    icon: "csv",
                    onSelect: () => downloadAllAgentsCsv(filteredAgents),
                  },
                ]}
              />
            </div>

            <div className="table-scroll-wrap">
              <table className="audit-table roster-table">
                <thead>
                  <tr>
                    <th scope="col">Agent</th>
                    <th scope="col" className="num-col">Rows passed</th>
                    <th scope="col" className="num-col">Score</th>
                    <th scope="col" className="num-col">Issues</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="actions-col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAgents.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty-table-cell">
                        {searchQuery.trim()
                          ? "No agents match your search."
                          : "No agents in this group."}
                      </td>
                    </tr>
                  ) : (
                    filteredAgents.map((ag) => {
                      const badge = CATEGORY_BADGES[ag.badge_key];
                      return (
                        <tr key={ag.agent_id}>
                          <td>
                            <span className="agent-id">{ag.agent_id}</span>
                            <span className="agent-sub">
                              {ag.agent_name || "Unlisted"}
                              {ag.agent_contact ? ` · ${ag.agent_contact}` : ""}
                            </span>
                          </td>
                          <td className="num-col tabular-nums">
                            {ag.clean_rows} / {ag.total_rows}
                          </td>
                          <td className="num-col tabular-nums">
                            <strong>{Number(ag.score_pct).toFixed(1)}%</strong>
                          </td>
                          <td className="num-col tabular-nums">
                            {ag.open_issue_count > 0
                              ? ag.open_issue_count
                              : <span className="muted-dash">0</span>}
                          </td>
                          <td>
                            <span className={`status-pill status-pill-${ag.tab_bucket}`}>
                              <span className="status-dot" aria-hidden="true" />
                              {badge.label}
                            </span>
                          </td>
                          <td className="actions-col">
                            <ExportMenu
                              label="Actions"
                              ariaLabel={`Actions for ${ag.agent_id}`}
                              triggerIcon={null}
                              triggerClassName="neutral-btn row-actions-btn"
                              floating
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
                                        onSelect: () => openAgentPanel("clear", ag.agent_id),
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
                                            ? "Copied ✓"
                                            : "Copy message for agent",
                                        icon: "copy",
                                        onSelect: () => copyAgentMessage(ag),
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div id="agent-panel" className="workspace-stack">
          {/* Inline Manual Clear Modal/Form (row or agent-wide) */}
          {clearTarget && (
            <form
              onSubmit={handleManualClearSubmit}
              className="saas-card replace-box no-print"
            >
              <div className="field-label-row">
                <span className="field-label">
                  {clearTarget.mode === "agent"
                    ? `Mark all issues for ${clearTarget.agentId} as OK`
                    : `Mark this row as OK (${clearTarget.agentId})`}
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
                placeholder="Why is this OK? (e.g. Supervisor confirmed the phone number)"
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
                    ? "Checking the corrected file…"
                    : "Check and replace old rows"}
                </button>
              </form>
            )}
          {/* Itemized Agent Error Report Sheet */}
          {selectedAgentForReport && (
            <section
              className="printable-sheet"
              aria-label="Agent Error Report Sheet"
            >
              <div className="print-only-header">
                <img src="/logo.svg" alt="DataCert" className="brand-logo" />
                <span className="gate-badge gate-muted">Agent Correction Sheet</span>
              </div>

              <div className="cert-header">
                <div>
                  <h2 className="section-heading">
                    Issues for {selectedAgentForReport}
                    {selectedReportAgent?.agent_name
                      ? ` (${selectedReportAgent.agent_name})`
                      : ""}
                  </h2>
                  <p className="page-tagline">
                    {activeRun.project_name} · Agent score:{" "}
                    {selectedReportAgent
                      ? `${Number(selectedReportAgent.score_pct).toFixed(1)}%`
                      : "N/A"}
                  </p>
                </div>
                <div className="action-bar no-print">
                  {selectedReportOpenRows.length > 0 && (
                    <>
                      <button
                        type="button"
                        className="btn-primary-cta"
                        style={{ width: "auto" }}
                        onClick={() => {
                          setClearTarget({
                            mode: "agent",
                            agentId: selectedAgentForReport,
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
                        {copiedKey === "agentErr"
                          ? "Copied ✓"
                          : "Copy message for agent"}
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
                  <button
                    type="button"
                    className="neutral-btn"
                    onClick={() => setSelectedAgentForReport(null)}
                  >
                    Close
                  </button>
                </div>
              </div>

              {selectedReportRows.length === 0 ? (
                <div className="clean-audit-banner">
                  No issues for {selectedAgentForReport}. Ready to pay.
                </div>
              ) : (
                <div className="dim-breakdown-stack">
                  {groupFlagsByDimension(selectedReportRows).map((grp) => (
                    <div key={grp.dimension} className="dim-breakdown-card">
                      <div className="table-card-header">
                        <h3 className="card-subheading">
                          {grp.label} ({grp.rows.length})
                        </h3>
                        <span className="dim-pill">{grp.label}</span>
                      </div>
                      <div className="table-scroll-wrap">
                        <table className="audit-table">
                          <thead>
                            <tr>
                              <th scope="col">Row #</th>
                              <th scope="col">Response ID</th>
                              <th scope="col">Status</th>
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
                                <td className="key-cell">
                                  {item.unique_key_value}
                                </td>
                                <td className="agent-cell">
                                  {item.resolution_status}
                                </td>
                                <td className="issue-cell">
                                  {item.error_message}
                                  {item.resolution_note
                                    ? ` [${item.resolution_note}]`
                                    : ""}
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
                                        });
                                        setClearReason("");
                                      }}
                                    >
                                      Mark OK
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
              )}
            </section>
          )}

          {/* Cleared Agents Printable Roster */}
          {showClearedPrintSheet && (
            <section
              className="printable-sheet"
              aria-label="Ready-to-pay list"
            >
              <div className="print-only-header">
                <img src="/logo.svg" alt="DataCert" className="brand-logo" />
                <span className="gate-badge gate-green">
                  Ready to pay ({tabCounts.cleared})
                </span>
              </div>

              <div className="cert-header">
                <div>
                  <h2 className="section-heading">
                    Ready to pay: {activeRun.project_name}
                  </h2>
                  <p className="page-tagline">
                    {tabCounts.cleared} of {tabCounts.all} agents ready to pay
                    (pass mark {passThreshold}%, no issues left)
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

              <div className="table-scroll-wrap">
                <table className="audit-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Agent ID</th>
                      <th scope="col">Agent Name</th>
                      <th scope="col">Passed rows</th>
                      <th scope="col">Score</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classifiedAgents
                      .filter((a) => a.is_cleared)
                      .map((ag, idx) => (
                        <tr key={ag.agent_id}>
                          <td className="row-num-cell">{idx + 1}</td>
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
                              {CATEGORY_BADGES[ag.badge_key]?.label || "Cleared"}
                            </span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          </div>

          {/* Send bar */}
          <div className="send-bar no-print">
            <span className="send-bar-count">
              <strong className="tabular-nums">
                {tabCounts.cleared} of {tabCounts.all}
              </strong>{" "}
              ready to pay
            </span>
            <button
              type="button"
              className="btn-primary-cta"
              style={{ width: "auto" }}
              disabled={isBusy || tabCounts.cleared === 0 || migrationPending}
              onClick={() => {
                setErrorMessage("");
                setSendOpen(true);
              }}
            >
              {approval ? "Resend to Operations Officer →" : "Send to Operations Officer →"}
            </button>
          </div>

          <dialog
            ref={sendDialogRef}
            className="app-dialog"
            aria-labelledby="send-dialog-title"
            onClose={() => setSendOpen(false)}
          >
            <form onSubmit={(e) => handleMeApprove(e)} className="app-dialog-body">
              <h2 id="send-dialog-title" className="card-subheading">
                Send to Operations Officer
              </h2>
              <p className="send-dialog-summary">
                <strong className="tabular-nums">{tabCounts.cleared}</strong> of{" "}
                <span className="tabular-nums">{tabCounts.all}</span> agents ready to pay
              </p>
              {!knownName && (
                <div className="field-group">
                  <label htmlFor="me-approver-name" className="field-label">
                    Your name
                  </label>
                  <input
                    type="text"
                    id="me-approver-name"
                    className="saas-input"
                    value={meApproverName}
                    onChange={(e) => setMeApproverName(e.target.value)}
                    required
                  />
                </div>
              )}
              <div className="field-group">
                <label htmlFor="ops-lead-email" className="field-label">
                  Operations Officer's email
                </label>
                <input
                  type="email"
                  id="ops-lead-email"
                  className="saas-input"
                  placeholder="name@organisation.org"
                  value={operationsEmail}
                  onChange={(e) => setOperationsEmail(e.target.value)}
                  autoComplete="email"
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
                  onClick={(e) => handleMeApprove(e, { copyLink: true })}
                >
                  Copy the link instead
                </button>
                <span className="app-dialog-spacer" />
                <button type="button" className="neutral-btn" onClick={() => setSendOpen(false)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary-cta"
                  style={{ width: "auto" }}
                  disabled={isBusy || !operationsEmail.trim()}
                >
                  {isBusy ? "Sending…" : "Send for approval"}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      )}
      {/* SUB-VIEW 2: 2. Operations Status */}
      {stageTab === "ops_status" && (
        <section className="workspace-stack" aria-label="Operations approval status">
          {!approval ? (
            <section className="saas-card empty-state-box">
              <h2 className="card-subheading">Not sent to the Operations Officer yet</h2>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setStageTab("me_review")}
              >
                ← Back to M&amp;E Officer
              </button>
            </section>
          ) : (
            <>
              <section className="saas-card">
                <div className="cert-header">
                  <div>
                    <h2 className="section-heading">
                      {opsApproved
                        ? `Approved by ${approval.ops_approved_by}`
                        : "Waiting for the Operations Officer"}
                    </h2>
                    <p className="page-tagline tabular-nums">
                      M&amp;E Officer ({approval.me_approved_by}) approved on{" "}
                      {formatDateTime(approval.me_approved_at)}
                      {opsApproved
                        ? ` | Operations approved on ${formatDateTime(approval.ops_approved_at)}`
                        : ""}
                    </p>
                  </div>
                  <span
                    className={`gate-badge ${
                      opsApproved ? "gate-green" : "gate-yellow"
                    }`}
                  >
                    {opsApproved ? "Approved" : "Waiting"}
                  </span>
                </div>

                <div className="approval-links-box" style={{ marginTop: 0, borderTop: "none", paddingTop: 0 }}>
                  <div className="approval-link-row">
                    <div>
                      <span className="field-label">Link for the Operations Officer</span>
                      <p className="page-tagline">{opsUrl}</p>
                    </div>
                    <div className="action-bar">
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => copyText("opsLink2", opsUrl)}
                      >
                        {copiedKey === "opsLink2" ? "Copied ✓" : "Copy link"}
                      </button>
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => copyText("opsMsg2", opsMessage)}
                      >
                        {copiedKey === "opsMsg2"
                          ? "Copied ✓"
                          : "Copy message"}
                      </button>
                      <Link
                        href={`/approval/${approval.share_token}?stage=ops`}
                        className="btn-primary-cta"
                        style={{ width: "auto" }}
                      >
                        Open approval page
                      </Link>
                    </div>
                  </div>
                </div>
              </section>

              {/* Snapshot Preview sent to Operations */}
              <section className="saas-card">
                <div className="table-card-header">
                  <h3 className="card-subheading">
                    Sent for approval · {snapshotCleared.length} to pay ·{" "}
                    {snapshotHeld.length} on hold
                  </h3>
                </div>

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
                      {snapshotCleared.map((ag) => (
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
                              {ag.status_label || "Ready to pay"}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {snapshotHeld.map((ag) => (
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
                            <span className="gate-badge gate-red">
                              {ag.status_label || "Held"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </section>
      )}

      {/* SUB-VIEW 3: 3. Finance Clearance */}
      {stageTab === "finance_clearance" && (
        <section className="workspace-stack" aria-label="Finance clearance status">
          <div className="print-only-header">
            <img src="/logo.svg" alt="DataCert" className="brand-logo" />
            <span className="gate-badge gate-green">
              Payment approval for Finance
            </span>
          </div>

          {!approval ? (
            <section className="saas-card empty-state-box">
              <h2 className="card-subheading">
                Opens after the M&amp;E Officer and Operations Officer approve
              </h2>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setStageTab("me_review")}
              >
                ← Back to M&amp;E Officer
              </button>
            </section>
          ) : !opsApproved ? (
            <section className="saas-card empty-state-box">
              <h2 className="card-subheading">
                Waiting for the Operations Officer
              </h2>
              <div className="action-bar">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setStageTab("ops_status")}
                >
                  Go to Operations Officer
                </button>
                <button
                  type="button"
                  className="neutral-btn"
                  onClick={() => copyText("finLockCopy", financeUrl)}
                >
                  {copiedKey === "finLockCopy"
                    ? "Copied ✓"
                    : "Copy link for Finance"}
                </button>
              </div>
            </section>
          ) : (
            <>
              <div className="results-topbar no-print">
                <div>
                  <h2 className="section-heading">
                    Ready for Finance to pay
                  </h2>
                </div>
                <div className="action-bar">
                  <button
                    type="button"
                    className="neutral-btn"
                    onClick={() => copyText("finUnlocked", financeUrl)}
                  >
                    {copiedKey === "finUnlocked"
                      ? "Copied ✓"
                      : "Copy link for Finance"}
                  </button>
                  <button
                    type="button"
                    className="btn-primary-cta"
                    style={{ width: "auto" }}
                    onClick={() => window.print()}
                  >
                    Print or save PDF
                  </button>
                </div>
              </div>

              <div className="approval-chain-grid">
                <div className="approval-stamp-card approval-stamp-done">
                  <span className="step-pill">✓ M&amp;E Officer</span>
                  <strong className="stamp-name">{approval.me_approved_by}</strong>
                  <span className="stamp-time tabular-nums">
                    {formatDateTime(approval.me_approved_at)}
                  </span>
                </div>
                <div className="approval-stamp-card approval-stamp-done">
                  <span className="step-pill">✓ Operations Officer</span>
                  <strong className="stamp-name">{approval.ops_approved_by}</strong>
                  <span className="stamp-time tabular-nums">
                    {formatDateTime(approval.ops_approved_at)}
                  </span>
                </div>
                <div className="approval-stamp-card approval-stamp-done">
                  <span className="step-pill">Finance Approval</span>
                  <strong className="stamp-name">Ready to pay</strong>
                  <span className="stamp-time">
                    {snapshotCleared.length} to pay · {snapshotHeld.length} on hold
                  </span>
                </div>
              </div>

              <section className="saas-card">
                <div className="table-card-header">
                  <h3 className="card-subheading">
                    To pay ({snapshotCleared.length})
                  </h3>
                </div>
                <div className="table-scroll-wrap">
                  <table className="audit-table">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">Agent ID</th>
                        <th scope="col">Agent Name</th>
                        <th scope="col">Passed rows</th>
                        <th scope="col">Score</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshotCleared.map((ag, idx) => (
                        <tr key={ag.agent_id}>
                          <td className="row-num-cell">{idx + 1}</td>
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
                              {ag.status_label || "Ready to pay"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {snapshotHeld.length > 0 && (
                <section className="saas-card">
                  <div className="table-card-header">
                    <h3 className="card-subheading">
                      On hold ({snapshotHeld.length})
                    </h3>
                  </div>
                  <div className="table-scroll-wrap">
                    <table className="audit-table">
                      <thead>
                        <tr>
                          <th scope="col">Agent ID</th>
                          <th scope="col">Agent Name</th>
                          <th scope="col">Passed rows</th>
                          <th scope="col">Score</th>
                          <th scope="col">Issues left</th>
                          <th scope="col">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {snapshotHeld.map((ag) => (
                          <tr key={ag.agent_id}>
                            <td className="key-cell">{ag.agent_id}</td>
                            <td>{ag.agent_name || "Unlisted"}</td>
                            <td className="row-num-cell">
                              {ag.clean_rows} / {ag.total_rows}
                            </td>
                            <td className="key-cell">
                              {Number(ag.score_pct).toFixed(1)}%
                            </td>
                            <td className="row-num-cell">
                              {ag.open_issue_count}
                            </td>
                            <td>
                              <span className="gate-badge gate-red">
                                {ag.status_label || "Held"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
}
