"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

function formatDateTime(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function DigitalApprovalPage() {
  const params = useParams();
  const token = String(params?.token || "");

  const [stage, setStage] = useState("ops");
  const [approval, setApproval] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [feedbackMsg, setFeedbackMsg] = useState("");
  const [opsName, setOpsName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const search = new URLSearchParams(window.location.search);
    const s = search.get("stage");
    if (s === "finance" || s === "ops") {
      setStage(s);
    }

    let cancelled = false;
    async function load() {
      setIsLoading(true);
      try {
        const res = await fetch(
          `/api/approvals/${encodeURIComponent(token)}`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (!res.ok) {
          if (!cancelled) {
            setErrorMessage(data.error || "Approval link not found.");
          }
          return;
        }
        if (!cancelled) {
          setApproval(data.approval);
        }
      } catch {
        if (!cancelled) {
          setErrorMessage("Network error while loading approval link.");
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    if (token) load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleOpsApprove(event) {
    event.preventDefault();
    setErrorMessage("");
    setFeedbackMsg("");

    if (opsName.trim().length < 2) {
      setErrorMessage("Enter your full name as Operations Lead to sign off.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/approvals/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approverName: opsName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Could not record Operations approval.");
        return;
      }
      setApproval(data.approval);
      setFeedbackMsg(data.message || "Operations approval recorded.");
      setStage("finance");
    } catch {
      setErrorMessage("Network error while saving Operations approval.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isLoading) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <section className="saas-card">
          <p className="page-tagline">Loading verified digital clearance record...</p>
        </section>
      </main>
    );
  }

  if (!approval) {
    return (
      <main id="main-content" className="workspace-stack" tabIndex={-1}>
        <section className="saas-card empty-state-box">
          <h1 className="page-heading">Digital Approval Link Unavailable</h1>
          <p className="page-tagline">
            {errorMessage || "This approval link could not be found."}
          </p>
          <Link href="/clearance" className="secondary-btn">
            Return to Agent Clearance
          </Link>
        </section>
      </main>
    );
  }

  const clearedAgents = Array.isArray(approval.cleared_agents_snapshot)
    ? approval.cleared_agents_snapshot
    : [];
  const heldAgents = Array.isArray(approval.held_agents_snapshot)
    ? approval.held_agents_snapshot
    : [];
  const opsApproved = approval.ops_status === "approved";

  return (
    <main id="main-content" className="workspace-stack" tabIndex={-1}>
      <div className="print-only-header">
        <img src="/logo.svg" alt="DataCert" className="brand-logo" />
        <span className="gate-badge gate-green">
          Verified Digital Payment Clearance
        </span>
      </div>

      <div className="results-topbar no-print">
        <div>
          <h1 className="page-heading">3-Stage Digital Payment Clearance</h1>
          <p className="page-tagline">
            {approval.project_name} | Dataset Score:{" "}
            {Number(approval.readiness_score).toFixed(1)}% ({approval.clean_rows}{" "}
            / {approval.total_rows} clean rows)
          </p>
        </div>

        <div className="clearance-tabs" role="tablist" aria-label="Approval stages">
          <button
            type="button"
            role="tab"
            aria-selected={stage === "ops"}
            className={`clearance-tab ${stage === "ops" ? "clearance-tab-active" : ""}`}
            onClick={() => setStage("ops")}
          >
            Stage 2: Operations Review
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stage === "finance"}
            className={`clearance-tab ${stage === "finance" ? "clearance-tab-active" : ""}`}
            onClick={() => setStage("finance")}
          >
            Stage 3: Finance View
          </button>
        </div>
      </div>

      {/* 3-Stage Chain Status Cards */}
      <section className="approval-chain-grid" aria-label="Approval verification trail">
        <div className="approval-stamp-card approval-stamp-done">
          <span className="step-pill">Stage 1: M&amp;E Officer</span>
          <strong className="stamp-name">{approval.me_approved_by}</strong>
          <span className="stamp-time tabular-nums">
            Verified {formatDateTime(approval.me_approved_at)}
          </span>
        </div>

        <div
          className={`approval-stamp-card ${
            opsApproved ? "approval-stamp-done" : "approval-stamp-pending"
          }`}
        >
          <span className="step-pill">Stage 2: Operations Lead</span>
          <strong className="stamp-name">
            {opsApproved ? approval.ops_approved_by : "Awaiting Sign-Off"}
          </strong>
          <span className="stamp-time tabular-nums">
            {opsApproved
              ? `Verified ${formatDateTime(approval.ops_approved_at)}`
              : "Review cleared & held agents below"}
          </span>
        </div>

        <div
          className={`approval-stamp-card ${
            opsApproved ? "approval-stamp-done" : ""
          }`}
        >
          <span className="step-pill">Stage 3: Finance Filing</span>
          <strong className="stamp-name">
            {opsApproved ? "Unlocked for Payment" : "Locked"}
          </strong>
          <span className="stamp-time">
            {opsApproved
              ? `${clearedAgents.length} agents authorized`
              : "Unlocks after Operations approves"}
          </span>
        </div>
      </section>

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

      {/* Stage 3 Locked Guard */}
      {stage === "finance" && !opsApproved ? (
        <section className="saas-card empty-state-box">
          <h2 className="card-subheading">Finance View Locked</h2>
          <p className="page-tagline">
            Both M&amp;E Officer and Operations Lead must approve before Finance
            payment filing is unlocked. Switch to Stage 2: Operations Review to
            sign off.
          </p>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => setStage("ops")}
          >
            Go to Operations Review
          </button>
        </section>
      ) : (
        <>
          {/* Operations Sign-Off Action Form (Stage 2 when pending) */}
          {stage === "ops" && !opsApproved && (
            <section className="saas-card no-print" aria-label="Approve as Operations">
              <h2 className="card-subheading" style={{ marginBottom: "8px" }}>
                Approve as Operations
              </h2>
              <p className="page-tagline" style={{ marginBottom: "16px" }}>
                Confirm you have reviewed the {clearedAgents.length} Cleared
                agents and {heldAgents.length} Held agents submitted by{" "}
                <strong>{approval.me_approved_by}</strong>.
              </p>

              <form onSubmit={handleOpsApprove} className="approval-inline-form">
                <div className="field-group" style={{ flex: "1 1 260px" }}>
                  <label htmlFor="ops-approver-name" className="field-label">
                    Operations Lead Full Name
                  </label>
                  <input
                    type="text"
                    id="ops-approver-name"
                    className="saas-input"
                    placeholder="e.g. Ibrahim Musa"
                    value={opsName}
                    onChange={(e) => setOpsName(e.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  className="btn-primary-cta"
                  style={{ width: "auto", minWidth: "220px" }}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? "Recording Sign-Off..." : "Approve as Operations"}
                </button>
              </form>
            </section>
          )}

          {/* Finance Print Bar (when unlocked) */}
          {stage === "finance" && opsApproved && (
            <div className="results-topbar no-print">
              <div>
                <h2 className="section-heading">Finance Payment Authorization</h2>
                <p className="page-tagline">
                  Digitally verified by M&amp;E ({approval.me_approved_by}) and
                  Operations ({approval.ops_approved_by}). No handwritten
                  signatures needed.
                </p>
              </div>
              <button
                type="button"
                className="btn-primary-cta"
                style={{ width: "auto", minWidth: "180px" }}
                onClick={() => window.print()}
              >
                Print / Save PDF
              </button>
            </div>
          )}

          {/* Approved for Payment Agents */}
          <section className="saas-card" aria-label="Approved for payment agents">
            <div className="table-card-header">
              <h2 className="card-subheading">
                Approved for Payment ({clearedAgents.length})
              </h2>
              <span className="gate-badge gate-green">Cleared Roster</span>
            </div>

            <div className="table-scroll-wrap">
              <table className="audit-table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Agent ID</th>
                    <th scope="col">Agent Name</th>
                    <th scope="col">Clean / Total Rows</th>
                    <th scope="col">DQA Score</th>
                    <th scope="col">Verification Status</th>
                  </tr>
                </thead>
                <tbody>
                  {clearedAgents.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty-table-cell">
                        No cleared agents recorded in this snapshot.
                      </td>
                    </tr>
                  ) : (
                    clearedAgents.map((ag, idx) => (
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
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Held / Not Cleared Agents */}
          {heldAgents.length > 0 && (
            <section className="saas-card" aria-label="Held and not cleared agents">
              <div className="table-card-header">
                <h2 className="card-subheading">
                  Held / Not Cleared ({heldAgents.length})
                </h2>
                <span className="gate-badge gate-red">Excluded from Payout</span>
              </div>

              <div className="table-scroll-wrap">
                <table className="audit-table">
                  <thead>
                    <tr>
                      <th scope="col">Agent ID</th>
                      <th scope="col">Agent Name</th>
                      <th scope="col">Clean / Total Rows</th>
                      <th scope="col">DQA Score</th>
                      <th scope="col">Open Flags</th>
                      <th scope="col">Hold Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {heldAgents.map((ag) => (
                      <tr key={ag.agent_id}>
                        <td className="key-cell">{ag.agent_id}</td>
                        <td>{ag.agent_name || "Unlisted"}</td>
                        <td className="row-num-cell">
                          {ag.clean_rows} / {ag.total_rows}
                        </td>
                        <td className="key-cell">
                          {Number(ag.score_pct).toFixed(1)}%
                        </td>
                        <td className="row-num-cell">{ag.open_issue_count}</td>
                        <td>
                          <span className="gate-badge gate-red">
                            {ag.status_label || "Return to Field"}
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
    </main>
  );
}
