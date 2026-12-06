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
            setErrorMessage(data.error || "This approval link doesn't work. It may have been replaced by a newer one.");
          }
          return;
        }
        if (!cancelled) {
          setApproval(data.approval);
        }
      } catch {
        if (!cancelled) {
          setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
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
      setErrorMessage("Enter your full name to approve.");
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
        setErrorMessage(data.error || "We couldn't save your approval. Try again.");
        return;
      }
      setApproval(data.approval);
      setFeedbackMsg(data.message || "Thanks, your approval is saved. Finance can now see this list.");
      setStage("finance");
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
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
            Go to DataCert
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
          Payment approval
        </span>
      </div>

      <div className="results-topbar no-print">
        <div>
          <h1 className="page-heading">Agent payment approval</h1>
          <p className="page-tagline">
            {approval.project_name} · Quality score:{" "}
            {Number(approval.readiness_score).toFixed(1)}% ({approval.clean_rows}{" "}
            of {approval.total_rows} rows passed)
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
            Operations
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stage === "finance"}
            className={`clearance-tab ${stage === "finance" ? "clearance-tab-active" : ""}`}
            onClick={() => setStage("finance")}
          >
            Finance
          </button>
        </div>
      </div>

      {/* 3-Stage Chain Status Cards */}
      <section className="approval-chain-grid" aria-label="Approval verification trail">
        <div className="approval-stamp-card approval-stamp-done">
          <span className="step-pill">Step 1 · M&amp;E</span>
          <strong className="stamp-name">{approval.me_approved_by}</strong>
          <span className="stamp-time tabular-nums">
            Approved {formatDateTime(approval.me_approved_at)}
          </span>
        </div>

        <div
          className={`approval-stamp-card ${
            opsApproved ? "approval-stamp-done" : "approval-stamp-pending"
          }`}
        >
          <span className="step-pill">Step 2 · Operations</span>
          <strong className="stamp-name">
            {opsApproved ? approval.ops_approved_by : "Waiting for approval"}
          </strong>
          <span className="stamp-time tabular-nums">
            {opsApproved
              ? `Approved ${formatDateTime(approval.ops_approved_at)}`
              : "Check the list below, then approve"}
          </span>
        </div>

        <div
          className={`approval-stamp-card ${
            opsApproved ? "approval-stamp-done" : ""
          }`}
        >
          <span className="step-pill">Step 3 · Finance</span>
          <strong className="stamp-name">
            {opsApproved ? "Ready to pay" : "Not yet"}
          </strong>
          <span className="stamp-time">
            {opsApproved
              ? `${clearedAgents.length} agents approved`
              : "Opens after Operations approves"}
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
          <h2 className="card-subheading">Not ready for Finance yet</h2>
          <p className="page-tagline">
            Operations needs to approve this list first. If you're from
            Operations, approve it on the Operations tab.
          </p>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => setStage("ops")}
          >
            Go to Operations
          </button>
        </section>
      ) : (
        <>
          {/* Operations Sign-Off Action Form (Stage 2 when pending) */}
          {stage === "ops" && !opsApproved && (
            <section className="saas-card no-print" aria-label="Approve as Operations">
              <h2 className="card-subheading" style={{ marginBottom: "8px" }}>
                Approve this list
              </h2>
              <p className="page-tagline" style={{ marginBottom: "16px" }}>
                Confirm you have reviewed the {clearedAgents.length} Cleared
                agents and {heldAgents.length} Held agents submitted by{" "}
                <strong>{approval.me_approved_by}</strong>.
              </p>

              <form onSubmit={handleOpsApprove} className="approval-inline-form">
                <div className="field-group" style={{ flex: "1 1 260px" }}>
                  <label htmlFor="ops-approver-name" className="field-label">
                    Your full name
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
                  {isSubmitting ? "Saving…" : "Approve payments"}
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
                Print or save PDF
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
                    <th scope="col">Passed rows</th>
                    <th scope="col">Score</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {clearedAgents.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty-table-cell">
                        No agents were approved in this list.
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
                      <th scope="col">Passed rows</th>
                      <th scope="col">Score</th>
                      <th scope="col">Issues left</th>
                      <th scope="col">Why on hold</th>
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
                            {ag.status_label || "Send back to field"}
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
