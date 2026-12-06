"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildAgentErrorMessage,
  DIMENSION_LABELS,
  downloadCsv,
  formatDateTime,
  groupFlagsByDimension,
} from "../../lib/report-utils";

const STAGE_TABS = [
  { key: "me_review", label: "1. M&E Review & Sign-Off" },
  { key: "ops_status", label: "2. Operations Status" },
  { key: "finance_clearance", label: "3. Finance Clearance" },
];

const STATUS_TABS = [
  { key: "all", label: "All Agents" },
  { key: "cleared", label: "Cleared (Ready for Operations)" },
  { key: "pending_review", label: "Pending Review" },
  { key: "return_to_field", label: "Return to Field (Blocking Flags)" },
];

const CATEGORY_BADGES = {
  cleared: { label: "Cleared", cls: "gate-green" },
  cleared_exception: { label: "Cleared (Exception)", cls: "gate-green" },
  pending_review: { label: "Pending Review", cls: "gate-yellow" },
  return_to_field: { label: "Return to Field", cls: "gate-red" },
};

function classifyTabAgent(agent, allFlags, thresholdPct) {
  const agentFlags = allFlags.filter((f) => f.agent_id === agent.agent_id);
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

  let tabBucket = "pending_review";
  let badgeKey = "pending_review";

  if (openCount === 0 && scorePct >= thresholdPct) {
    tabBucket = "cleared";
    badgeKey = resolvedCount > 0 ? "cleared_exception" : "cleared";
  } else if (hasIntegrity || scorePct < 80) {
    tabBucket = "return_to_field";
    badgeKey = "return_to_field";
  } else {
    tabBucket = "pending_review";
    badgeKey = "pending_review";
  }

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
  const [passThreshold, setPassThreshold] = useState(95);

  const [selectedAgentForReport, setSelectedAgentForReport] = useState(null);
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

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rId = params.get("runId") || "";
    const aId = params.get("agentId") || "";
    if (aId) setSelectedAgentForReport(aId);
    loadClearance(rId);
  }, []);

  async function handleArchiveReplace(event, agentId) {
    event.preventDefault();
    setErrorMessage("");
    setFeedbackMsg("");
    setWarningMsg("");

    if (!replaceFile) {
      setErrorMessage(
        "Drop or choose the agent's corrected .csv or .xlsx replacement file first."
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
        setErrorMessage(data.error || "Replacement verification failed.");
        return;
      }

      setActiveRun(data.activeRun);
      setFlaggedRows(data.flaggedRows || []);
      setRecentRuns(data.recentRuns || []);
      setApproval(data.approval || null);
      setFeedbackMsg(data.message || "Replacement approved and old rows archived.");
      setReplaceAgentId("");
      setReplaceFile(null);
    } catch {
      setErrorMessage("Network error during Archive and Replace.");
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
        setErrorMessage(data.error || "Could not complete Manual Clear.");
        return;
      }
      setActiveRun(data.activeRun);
      setFlaggedRows(data.flaggedRows || []);
      setRecentRuns(data.recentRuns || []);
      setApproval(data.approval || null);
      setFeedbackMsg(
        clearTarget.mode === "agent"
          ? `Manually cleared all open flags for ${clearTarget.agentId}.`
          : "Row exception approved and scores updated."
      );
      setClearTarget(null);
      setClearReason("");
    } catch {
      setErrorMessage("Network error while logging Manual Clear.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleMeApprove(event) {
    event.preventDefault();
    setErrorMessage("");
    setFeedbackMsg("");
    setWarningMsg("");

    const trimmedEmail = operationsEmail.trim();
    if (meApproverName.trim().length < 2) {
      setErrorMessage("Enter your name as M&E Officer to generate the Operations link.");
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage("Enter a valid Operations Lead email address or leave it blank.");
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
        setErrorMessage(data.error || "Could not save M&E approval.");
        return;
      }
      setApproval(data.approval || null);
      if (trimmedEmail) {
        if (data.emailSent) {
          setFeedbackMsg(`Approval saved and email sent to ${trimmedEmail}.`);
        } else {
          setFeedbackMsg("Approval saved and Operations Approval Link generated.");
          setWarningMsg(
            `Email could not be sent to ${trimmedEmail}: ${data.emailError || "Email not configured"}. Copy and share the Operations Approval Link below manually.`
          );
        }
      } else {
        setFeedbackMsg(data.message || "Operations approval link created.");
      }
      setStageTab("ops_status");
    } catch {
      setErrorMessage("Network error while creating Operations approval link.");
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
        String(ag.agent_name || "").toLowerCase().includes(q)
      );
    });
  }, [classifiedAgents, statusFilter, searchQuery]);

  if (isLoading) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <section className="saas-card">
          <p className="page-tagline">Loading Agent Clearance workspace from Neon...</p>
        </section>
      </main>
    );
  }

  if (!activeRun) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <section className="saas-card empty-state-box">
          <h1 className="page-heading">Agent Clearance &amp; Digital Sign-Off</h1>
          <p className="page-tagline">
            No DQA runs saved yet. Upload a dataset with mapped Agent columns to
            manage agent clearance and Finance sign-off.
          </p>
          <Link href="/" className="btn-primary-cta" style={{ maxWidth: "240px" }}>
            Go to Upload Data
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
            <h1 className="page-heading">Agent Clearance &amp; Digital Sign-Off</h1>
            <p className="page-tagline">
              {activeRun.project_name} | Score:{" "}
              {Number(activeRun.readiness_score).toFixed(1)}%
            </p>
          </div>
          {recentRuns.length > 1 && (
            <select
              aria-label="Select DQA run"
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
          <h2 className="card-subheading">No Mapped Agents in This Run</h2>
          <p className="page-tagline">
            Agent Clearance applies only to datasets with a mapped Agent / FBA ID,
            Agent Name, or Agent Phone / Email column. This run was audited as a{" "}
            <strong>
              {activeRun.check_purpose === "general_dataset"
                ? "Pre-Analysis (No Agent Column)"
                : "Farmer-only"}
            </strong>{" "}
            dataset, so no agent payout clearance is required.
          </p>
          <div className="action-bar">
            <Link href={`/dqa-score?runId=${activeRun.id}`} className="secondary-btn">
              View DQA Readiness Score
            </Link>
            <Link href="/?editDraft=1" className="neutral-btn">
              Edit Mapping on Upload Data
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const allCleared = tabCounts.all > 0 && tabCounts.cleared === tabCounts.all;
  const openFlagsCount = flaggedRows.filter(
    (f) => f.resolution_status === "open"
  ).length;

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
    ? `Hi Operations Lead,\n\nM&E Officer (${approval.me_approved_by}) has cleared ${snapshotCleared.length} of ${tabCounts.all} field agents for "${activeRun.project_name}" (Dataset DQA Score: ${Number(activeRun.readiness_score).toFixed(1)}%).\n\nPlease review and approve for Finance payment here:\n${opsUrl}`
    : "";

  return (
    <main id="main-content" className="workspace-stack" tabIndex={-1}>
      <div className="results-topbar no-print">
        <div>
          <h1 className="page-heading">Agent Clearance &amp; Digital Sign-Off</h1>
          <p className="page-tagline">
            {activeRun.project_name} | {tabCounts.cleared} of {tabCounts.all}{" "}
            agents cleared | Dataset Score:{" "}
            {Number(activeRun.readiness_score).toFixed(1)}%
          </p>
        </div>

        <div className="action-bar">
          {recentRuns.length > 1 && (
            <select
              aria-label="Select DQA run"
              className="run-switcher-select"
              value={activeRun.id}
              onChange={(e) => {
                setSelectedAgentForReport(null);
                setReplaceAgentId("");
                setClearTarget(null);
                loadClearance(e.target.value);
              }}
            >
              {recentRuns.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.project_name} ({Number(r.readiness_score).toFixed(1)}%)
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Clearance pass threshold"
            className="run-switcher-select"
            value={passThreshold}
            onChange={(e) => setPassThreshold(Number(e.target.value))}
          >
            <option value={95}>Pass Gate: 95%+ (PRD)</option>
            <option value={98}>Pass Gate: 98%+ (Strict)</option>
          </select>

          <a
            href="/sample-replacement-fba014.csv"
            download
            className="sample-download-link"
          >
            Sample Replacement CSV
          </a>
        </div>
      </div>

      {/* Top 3-Stage Sub-Navigation Bar */}
      <nav className="subnav-bar no-print" aria-label="Clearance pipeline stages">
        <div className="clearance-tabs" role="tablist">
          {STAGE_TABS.map((t) => {
            const doneBadge =
              t.key === "me_review" && approval?.me_status === "approved"
                ? "Verified"
                : t.key === "ops_status" && opsApproved
                  ? "Approved"
                  : t.key === "finance_clearance" && opsApproved
                    ? "Unlocked"
                    : null;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={stageTab === t.key}
                className={`clearance-tab ${
                  stageTab === t.key ? "clearance-tab-active" : ""
                }`}
                onClick={() => setStageTab(t.key)}
              >
                <span>{t.label}</span>
                {doneBadge && <span className="tab-count">{doneBadge}</span>}
              </button>
            );
          })}
        </div>

        <Link href={`/dqa-score?runId=${activeRun.id}`} className="neutral-btn">
          Back to DQA Score
        </Link>
      </nav>

      {allCleared && openFlagsCount === 0 && (
        <div className="clean-audit-banner no-print" role="status">
          <span>
            All Agents Cleared for Payment ({tabCounts.cleared} of{" "}
            {tabCounts.all} agents verified with 0 open flags).
          </span>
        </div>
      )}

      {migrationPending && (
        <div className="inline-error-alert no-print" role="status">
          <div>
            Digital approvals table is not created yet. Run{" "}
            <code>docs/migration_approvals.sql</code> in the Neon SQL Editor to
            enable M&amp;E to Operations to Finance approval links.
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

      {/* SUB-VIEW 1: 1. M&E Review & Sign-Off */}
      {stageTab === "me_review" && (
        <div className="workspace-stack">
          {/* Stage 1 M&E Approval Form */}
          <section
            className="saas-card no-print"
            aria-label="Send Cleared Agents to Operations"
          >
            <div className="cert-header">
              <div>
                <span className="step-pill">Stage 1: M&amp;E Sign-Off</span>
                <h2 className="section-heading" style={{ marginTop: "6px" }}>
                  Send Cleared Agents to Operations
                </h2>
                <p className="page-tagline">
                  {tabCounts.cleared} cleared agent(s) ready for Operations sign-off
                  {tabCounts.all - tabCounts.cleared > 0
                    ? ` | ${tabCounts.all - tabCounts.cleared} held / awaiting resolution`
                    : ""}
                </p>
              </div>
              {approval?.me_status === "approved" && (
                <span className="gate-badge gate-green">
                  Approved by {approval.me_approved_by}
                </span>
              )}
            </div>

            <form onSubmit={handleMeApprove} className="approval-inline-form">
              <div className="field-group" style={{ flex: "1 1 220px" }}>
                <label htmlFor="me-approver-name" className="field-label">
                  M&amp;E Officer Name
                </label>
                <input
                  type="text"
                  id="me-approver-name"
                  className="saas-input"
                  placeholder="e.g. Sunday Amos"
                  value={meApproverName}
                  onChange={(e) => setMeApproverName(e.target.value)}
                />
              </div>
              <div className="field-group" style={{ flex: "1 1 240px" }}>
                <label htmlFor="ops-lead-email" className="field-label">
                  Operations Lead Email (Optional)
                </label>
                <input
                  type="email"
                  id="ops-lead-email"
                  className="saas-input"
                  placeholder="ops.lead@extensionafrica.org"
                  value={operationsEmail}
                  onChange={(e) => setOperationsEmail(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn-primary-cta"
                style={{ width: "auto", minWidth: "240px" }}
                disabled={isBusy || tabCounts.cleared === 0 || migrationPending}
              >
                {isBusy
                  ? "Saving Approval..."
                  : approval
                    ? "Re-Approve & Update Operations Link"
                    : "Approve & Generate Operations Link"}
              </button>
            </form>
          </section>

          {/* Cleared Agents Printable Roster */}
          {showClearedPrintSheet && (
            <section
              className="printable-sheet"
              aria-label="Cleared Agents Printable List"
            >
              <div className="print-only-header">
                <img src="/logo.svg" alt="DataCert" className="brand-logo" />
                <span className="gate-badge gate-green">
                  Cleared Agents ({tabCounts.cleared})
                </span>
              </div>

              <div className="cert-header">
                <div>
                  <h2 className="section-heading">
                    Cleared Agents Roster: {activeRun.project_name}
                  </h2>
                  <p className="page-tagline">
                    {tabCounts.cleared} of {tabCounts.all} agents cleared at{" "}
                    {passThreshold}%+ threshold (0 open flags)
                  </p>
                </div>
                <div className="action-bar no-print">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => window.print()}
                  >
                    Print / Save PDF
                  </button>
                  <button
                    type="button"
                    className="neutral-btn"
                    onClick={() => setShowClearedPrintSheet(false)}
                  >
                    Close Preview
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
                      <th scope="col">Rows (Clean / Total)</th>
                      <th scope="col">DQA Score</th>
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

          {/* Itemized Agent Error Report Sheet */}
          {selectedAgentForReport && (
            <section
              className="printable-sheet"
              aria-label="Agent Error Report Sheet"
            >
              <div className="print-only-header">
                <img src="/logo.svg" alt="DataCert" className="brand-logo" />
                <span className="gate-badge gate-muted">FBA Correction Sheet</span>
              </div>

              <div className="cert-header">
                <div>
                  <h2 className="section-heading">
                    Error Report: {selectedAgentForReport}
                    {selectedReportAgent?.agent_name
                      ? ` (${selectedReportAgent.agent_name})`
                      : ""}
                  </h2>
                  <p className="page-tagline">
                    Project: {activeRun.project_name} | Agent Score:{" "}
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
                        Manual Clear All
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
                          ? "Copied Message"
                          : "Copy Message"}
                      </button>
                      <button
                        type="button"
                        className="neutral-btn"
                        onClick={() =>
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
                          )
                        }
                      >
                        Download CSV
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="neutral-btn"
                    onClick={() => {
                      setShowClearedPrintSheet(false);
                      setTimeout(() => window.print(), 120);
                    }}
                  >
                    Print Report
                  </button>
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
                  Zero flagged rows for {selectedAgentForReport}. Ready for
                  Operations clearance.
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
                              <th scope="col">Unique Key</th>
                              <th scope="col">Status</th>
                              <th scope="col">What to Fix / Note</th>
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
                                      Manual Clear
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

          {/* Inline Manual Clear Modal/Form (row or agent-wide) */}
          {clearTarget && (
            <form
              onSubmit={handleManualClearSubmit}
              className="saas-card replace-box no-print"
            >
              <div className="field-label-row">
                <span className="field-label">
                  {clearTarget.mode === "agent"
                    ? `Manual Clear All Open Flags for ${clearTarget.agentId}`
                    : `Manual Clear Row for ${clearTarget.agentId}`}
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
                placeholder="Enter M&E audit reason (e.g. Verified farmer phone directly with supervisor)"
                value={clearReason}
                onChange={(e) => setClearReason(e.target.value)}
              />
              <button
                type="submit"
                className="secondary-btn"
                style={{ alignSelf: "flex-start" }}
                disabled={isBusy}
              >
                {isBusy ? "Saving..." : "Confirm Manual Clear"}
              </button>
            </form>
          )}

          {/* 4 Status Filter Tabs + Agent Roster Table */}
          <section
            className="saas-card no-print"
            aria-label="Agent clearance roster"
          >
            <div className="clearance-toolbar">
              <div
                className="clearance-tabs"
                role="tablist"
                aria-label="Agent clearance status tabs"
              >
                {STATUS_TABS.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === t.key}
                    className={`clearance-tab ${
                      statusFilter === t.key ? "clearance-tab-active" : ""
                    }`}
                    onClick={() => setStatusFilter(t.key)}
                  >
                    <span>{t.label}</span>
                    <span className="tab-count tabular-nums">
                      {tabCounts[t.key]}
                    </span>
                  </button>
                ))}
              </div>

              <div className="action-bar">
                {tabCounts.cleared > 0 && (
                  <>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => {
                        setSelectedAgentForReport(null);
                        setShowClearedPrintSheet(true);
                        setTimeout(() => window.print(), 150);
                      }}
                    >
                      Print Cleared Agents
                    </button>
                    <button
                      type="button"
                      className="neutral-btn"
                      onClick={() => {
                        const slug = String(activeRun.project_name || "datacert")
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "-");
                        downloadCsv(
                          `cleared-agents-${slug}.csv`,
                          [
                            "Agent ID",
                            "Agent Name",
                            "Clean Rows",
                            "Total Rows",
                            "DQA Score (%)",
                            "Status",
                          ],
                          classifiedAgents
                            .filter((a) => a.is_cleared)
                            .map((ag) => [
                              ag.agent_id,
                              ag.agent_name || "Unlisted",
                              ag.clean_rows,
                              ag.total_rows,
                              Number(ag.score_pct).toFixed(1),
                              CATEGORY_BADGES[ag.badge_key]?.label || "Cleared",
                            ])
                        );
                      }}
                    >
                      Download Cleared CSV
                    </button>
                  </>
                )}

                <input
                  type="search"
                  aria-label="Search agent ID or name"
                  className="saas-input clearance-search"
                  placeholder="Search Agent ID or Name..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>

            <div className="table-scroll-wrap">
              <table className="audit-table">
                <thead>
                  <tr>
                    <th scope="col">Agent ID</th>
                    <th scope="col">Agent Name</th>
                    <th scope="col">Rows (Clean / Total)</th>
                    <th scope="col">DQA Score</th>
                    <th scope="col">Issues</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAgents.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="empty-table-cell">
                        No agents match this status filter or search query.
                      </td>
                    </tr>
                  ) : (
                    filteredAgents.map((ag) => {
                      const badge = CATEGORY_BADGES[ag.badge_key];
                      return (
                        <tr key={ag.agent_id}>
                          <td className="key-cell">{ag.agent_id}</td>
                          <td className="agent-cell">
                            {ag.agent_name || "Unlisted"}
                          </td>
                          <td className="row-num-cell">
                            {ag.clean_rows} / {ag.total_rows}
                          </td>
                          <td className="key-cell">
                            {Number(ag.score_pct).toFixed(1)}%
                          </td>
                          <td className="row-num-cell">
                            {ag.open_issue_count > 0
                              ? `${ag.open_issue_count} open`
                              : ag.resolved_count > 0
                                ? `${ag.resolved_count} resolved`
                                : "0"}
                          </td>
                          <td>
                            <span className={`gate-badge ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td>
                            <div className="action-bar">
                              <button
                                type="button"
                                className="neutral-btn"
                                onClick={() => {
                                  setShowClearedPrintSheet(false);
                                  setSelectedAgentForReport(ag.agent_id);
                                }}
                              >
                                {ag.open_issue_count > 0
                                  ? "Error Report"
                                  : "View Audit"}
                              </button>

                              {!ag.is_cleared && (
                                <>
                                  <button
                                    type="button"
                                    className="neutral-btn"
                                    onClick={() => {
                                      setClearTarget({
                                        mode: "agent",
                                        agentId: ag.agent_id,
                                      });
                                      setClearReason("");
                                    }}
                                  >
                                    Manual Clear
                                  </button>
                                  <button
                                    type="button"
                                    className="secondary-btn"
                                    onClick={() => {
                                      setReplaceAgentId(
                                        replaceAgentId === ag.agent_id
                                          ? ""
                                          : ag.agent_id
                                      );
                                      setReplaceFile(null);
                                    }}
                                  >
                                    Replace
                                  </button>
                                </>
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

            {replaceAgentId && (
              <form
                onSubmit={(e) => handleArchiveReplace(e, replaceAgentId)}
                className="replace-box"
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
                    ? "Verifying Replacement..."
                    : "Verify & Archive Old Rows"}
                </button>
              </form>
            )}
          </section>
        </div>
      )}

      {/* SUB-VIEW 2: 2. Operations Status */}
      {stageTab === "ops_status" && (
        <section className="workspace-stack" aria-label="Operations approval status">
          {!approval ? (
            <section className="saas-card empty-state-box">
              <h2 className="card-subheading">Not Yet Sent to Operations</h2>
              <p className="page-tagline">
                Complete Stage 1 M&amp;E Sign-Off first to generate the live
                Operations Approval Link and lock in the cleared vs. held snapshot.
              </p>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setStageTab("me_review")}
              >
                Go to 1. M&amp;E Review &amp; Sign-Off
              </button>
            </section>
          ) : (
            <>
              <section className="saas-card">
                <div className="cert-header">
                  <div>
                    <span className="step-pill">Stage 2: Operations Status</span>
                    <h2 className="section-heading" style={{ marginTop: "6px" }}>
                      {opsApproved
                        ? `Approved by ${approval.ops_approved_by}`
                        : "Awaiting Operations Lead Review"}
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
                    {opsApproved ? "Operations Approved" : "Pending Operations"}
                  </span>
                </div>

                <div className="approval-links-box" style={{ marginTop: 0, borderTop: "none", paddingTop: 0 }}>
                  <div className="approval-link-row">
                    <div>
                      <span className="field-label">Operations Approval Link</span>
                      <p className="page-tagline">{opsUrl}</p>
                    </div>
                    <div className="action-bar">
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => copyText("opsLink2", opsUrl)}
                      >
                        {copiedKey === "opsLink2" ? "Copied Link" : "Copy Ops Link"}
                      </button>
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => copyText("opsMsg2", opsMessage)}
                      >
                        {copiedKey === "opsMsg2"
                          ? "Copied Message"
                          : "Copy Message for Operations"}
                      </button>
                      <Link
                        href={`/approval/${approval.share_token}?stage=ops`}
                        className="btn-primary-cta"
                        style={{ width: "auto" }}
                      >
                        Open Operations Review
                      </Link>
                    </div>
                  </div>
                </div>
              </section>

              {/* Snapshot Preview sent to Operations */}
              <section className="saas-card">
                <div className="table-card-header">
                  <h3 className="card-subheading">
                    Snapshot Sent to Operations ({snapshotCleared.length} Cleared |{" "}
                    {snapshotHeld.length} Held)
                  </h3>
                  <span className="gate-badge gate-green">Ready for Ops Review</span>
                </div>

                <div className="table-scroll-wrap">
                  <table className="audit-table">
                    <thead>
                      <tr>
                        <th scope="col">Agent ID</th>
                        <th scope="col">Agent Name</th>
                        <th scope="col">Clean / Total</th>
                        <th scope="col">DQA Score</th>
                        <th scope="col">Snapshot Status</th>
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
                              {ag.status_label || "Cleared"}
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
              Finance Payment Authorization
            </span>
          </div>

          {!approval ? (
            <section className="saas-card empty-state-box">
              <h2 className="card-subheading">Finance Clearance Locked</h2>
              <p className="page-tagline">
                Complete Stage 1 M&amp;E Sign-Off and Stage 2 Operations Approval to
                unlock Finance Payment Filing.
              </p>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setStageTab("me_review")}
              >
                Go to 1. M&amp;E Review &amp; Sign-Off
              </button>
            </section>
          ) : !opsApproved ? (
            <section className="saas-card empty-state-box">
              <span className="gate-badge gate-yellow">
                Locked: Pending Operations Sign-Off
              </span>
              <h2 className="card-subheading">
                Finance View Unlocks After Operations Approves
              </h2>
              <p className="page-tagline">
                M&amp;E Officer ({approval.me_approved_by}) has approved{" "}
                {snapshotCleared.length} agents. Share the Stage 2 Operations link{" "}
                <strong>{opsUrl}</strong> so Operations Lead can verify and unlock
                Finance filing.
              </p>
              <div className="action-bar">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setStageTab("ops_status")}
                >
                  Open 2. Operations Status
                </button>
                <button
                  type="button"
                  className="neutral-btn"
                  onClick={() => copyText("finLockCopy", financeUrl)}
                >
                  {copiedKey === "finLockCopy"
                    ? "Copied Finance Link"
                    : "Copy Finance Link"}
                </button>
              </div>
            </section>
          ) : (
            <>
              <div className="results-topbar no-print">
                <div>
                  <h2 className="section-heading">
                    Finance Payment Authorization Unlocked
                  </h2>
                  <p className="page-tagline">
                    Verified digitally by M&amp;E and Operations. Ready for Finance
                    filing with zero manual signature lines.
                  </p>
                </div>
                <div className="action-bar">
                  <button
                    type="button"
                    className="neutral-btn"
                    onClick={() => copyText("finUnlocked", financeUrl)}
                  >
                    {copiedKey === "finUnlocked"
                      ? "Copied Finance Link"
                      : "Copy Finance Link"}
                  </button>
                  <button
                    type="button"
                    className="btn-primary-cta"
                    style={{ width: "auto" }}
                    onClick={() => window.print()}
                  >
                    Print / Save PDF
                  </button>
                </div>
              </div>

              <div className="approval-chain-grid">
                <div className="approval-stamp-card approval-stamp-done">
                  <span className="step-pill">Stage 1: M&amp;E Verified</span>
                  <strong className="stamp-name">{approval.me_approved_by}</strong>
                  <span className="stamp-time tabular-nums">
                    {formatDateTime(approval.me_approved_at)}
                  </span>
                </div>
                <div className="approval-stamp-card approval-stamp-done">
                  <span className="step-pill">Stage 2: Operations Verified</span>
                  <strong className="stamp-name">{approval.ops_approved_by}</strong>
                  <span className="stamp-time tabular-nums">
                    {formatDateTime(approval.ops_approved_at)}
                  </span>
                </div>
                <div className="approval-stamp-card approval-stamp-done">
                  <span className="step-pill">Stage 3: Finance Filing</span>
                  <strong className="stamp-name">Authorized for Payout</strong>
                  <span className="stamp-time">
                    {snapshotCleared.length} Approved | {snapshotHeld.length} Held
                  </span>
                </div>
              </div>

              <section className="saas-card">
                <div className="table-card-header">
                  <h3 className="card-subheading">
                    Approved for Payment ({snapshotCleared.length})
                  </h3>
                  <span className="gate-badge gate-green">Cleared Roster</span>
                </div>
                <div className="table-scroll-wrap">
                  <table className="audit-table">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">Agent ID</th>
                        <th scope="col">Agent Name</th>
                        <th scope="col">Clean / Total</th>
                        <th scope="col">DQA Score</th>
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
                              {ag.status_label || "Cleared"}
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
                      Held / Not Cleared ({snapshotHeld.length})
                    </h3>
                    <span className="gate-badge gate-red">
                      Excluded from Payout
                    </span>
                  </div>
                  <div className="table-scroll-wrap">
                    <table className="audit-table">
                      <thead>
                        <tr>
                          <th scope="col">Agent ID</th>
                          <th scope="col">Agent Name</th>
                          <th scope="col">Clean / Total</th>
                          <th scope="col">DQA Score</th>
                          <th scope="col">Open Flags</th>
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
