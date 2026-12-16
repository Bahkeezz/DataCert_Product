"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

const PAGE_SIZE = 25;

function GateBadge({ score }) {
  const s = Number(score);
  if (s >= 95) {
    return <span className="gate-badge gate-green">✓ Passed</span>;
  }
  if (s >= 80) {
    return <span className="gate-badge gate-yellow">Needs review</span>;
  }
  return <span className="gate-badge gate-red">Not ready</span>;
}

export default function AuditHistoryPage() {
  const [runs, setRuns] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [togglingId, setTogglingId] = useState(null);
  const [statusNotice, setStatusNotice] = useState(null);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let cancelled = false;
    async function loadHistory() {
      try {
        const res = await fetch("/api/dqa-runs", { cache: "no-store" });
        if (res.status === 401) {
          window.location.assign("/login");
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) {
          setRuns(data.recentRuns || []);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadHistory();
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredRuns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return runs.filter((r) => {
      if (modeFilter !== "all" && r.check_purpose !== modeFilter) return false;
      const isClosed = Boolean(r.column_mapping?.is_closed);
      if (statusFilter === "active" && isClosed) return false;
      if (statusFilter === "closed" && !isClosed) return false;
      if (!q) return true;
      return (
        String(r.project_name || "").toLowerCase().includes(q) ||
        String(r.source_platform || "").toLowerCase().includes(q) ||
        String(r.column_mapping?.unique_key_column || "").toLowerCase().includes(q)
      );
    });
  }, [runs, searchQuery, modeFilter, statusFilter]);

  async function handleToggleStatus(run) {
    const nextClosed = !Boolean(run.column_mapping?.is_closed);
    setTogglingId(run.id);
    setStatusNotice(null);
    try {
      const res = await fetch(`/api/dqa-runs/${encodeURIComponent(run.id)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closed: nextClosed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNotice({ ok: false, text: data.error || "Could not update status." });
        return;
      }
      setRuns((prev) =>
        prev.map((item) =>
          item.id === run.id
            ? {
                ...item,
                column_mapping: {
                  ...(item.column_mapping || {}),
                  is_closed: Boolean(data.is_closed),
                  closed_at: data.closed_at || null,
                },
              }
            : item
        )
      );
      setStatusNotice({
        ok: true,
        text: data.message || (nextClosed ? "Dataset closed." : "Dataset reopened."),
      });
      window.dispatchEvent(new Event("datacert-runs-updated"));
    } catch {
      setStatusNotice({ ok: false, text: "Could not reach DataCert to update status." });
    } finally {
      setTogglingId(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(filteredRuns.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRuns = filteredRuns.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  return (
    <main id="main-content" className="workspace-stack" tabIndex={-1}>
      <div className="page-intro">
        <div>
          <h1 className="page-heading">Past Checks</h1>
          <p className="page-tagline">
            Every data check you've run. Open one to see its score and issues.
          </p>
        </div>
        <Link href="/check-data" className="secondary-btn">
          + New check
        </Link>
      </div>

      <section className="saas-card" aria-label="Saved DQA runs table">
        {statusNotice && (
          <div
            className={statusNotice.ok ? "success-banner" : "inline-error-alert"}
            role={statusNotice.ok ? "status" : "alert"}
            style={{ marginBottom: "14px" }}
          >
            <span>{statusNotice.text}</span>
          </div>
        )}

        <div className="clearance-toolbar">
          <div className="history-filter-cluster">
            <div className="slicer-pills" role="group" aria-label="Filter by mode">
              {[
                ["all", `All (${runs.length})`],
                [
                  "field_survey",
                  `Agent payments (${runs.filter((r) => r.check_purpose === "field_survey").length})`,
                ],
                [
                  "general_dataset",
                  `Analysis only (${runs.filter((r) => r.check_purpose === "general_dataset").length})`,
                ],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`slicer-pill ${modeFilter === val ? "slicer-pill-active" : ""}`}
                  onClick={() => {
                    setModeFilter(val);
                    setPage(1);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="slicer-pills" role="group" aria-label="Filter by status">
              {[
                ["all", "All status"],
                [
                  "active",
                  `Active (${runs.filter((r) => !r.column_mapping?.is_closed).length})`,
                ],
                [
                  "closed",
                  `Closed (${runs.filter((r) => Boolean(r.column_mapping?.is_closed)).length})`,
                ],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`slicer-pill ${statusFilter === val ? "slicer-pill-active" : ""}`}
                  onClick={() => {
                    setStatusFilter(val);
                    setPage(1);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <input
            type="search"
            aria-label="Search past DQA runs"
            className="saas-input clearance-search"
            placeholder="Search by name or source"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>

        {isLoading ? (
          <p className="page-tagline">Loading your past checks…</p>
        ) : pagedRuns.length === 0 ? (
          <div className="empty-state-box">
            <p className="page-tagline">
              {runs.length === 0
                ? "No checks yet."
                : "Nothing matches. Try a different search or filter."}
            </p>
            {runs.length === 0 && (
              <Link href="/check-data" className="btn-primary-cta" style={{ maxWidth: "240px" }}>
                Check data
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="table-scroll-wrap">
              <table className="audit-table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Date</th>
                    <th scope="col">Purpose</th>
                    <th scope="col">Rows</th>
                    <th scope="col">Score</th>
                    <th scope="col">Result</th>
                    <th scope="col"><span className="sr-only">Action</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRuns.map((run) => (
                    <tr key={run.id}>
                      <td>
                        <div className="history-name-row">
                          <span className="key-cell">{run.project_name}</span>
                          {run.column_mapping?.is_closed && (
                            <span className="status-closed-pill">Closed</span>
                          )}
                        </div>
                        <div className="agent-cell">
                          {run.column_mapping?.sheet_name
                            ? `Sheet: ${run.column_mapping.sheet_name} | `
                            : ""}
                          Key: {run.column_mapping?.unique_key_column || run.unique_key_field}
                        </div>
                      </td>
                      <td className="agent-cell tabular-nums">
                        {new Date(run.created_at).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </td>
                      <td className="agent-cell">
                        {run.check_purpose === "field_survey"
                          ? "Agent payments"
                          : "Analysis only"}
                      </td>
                      <td className="row-num-cell">
                        {run.clean_rows} / {run.total_rows}
                      </td>
                      <td className="key-cell">
                        {Number(run.readiness_score).toFixed(1)}%
                      </td>
                      <td>
                        <GateBadge score={run.readiness_score} />
                      </td>
                      <td>
                        <div className="history-row-actions">
                          <Link
                            href={`/dqa-score?runId=${encodeURIComponent(run.id)}`}
                            className="secondary-btn"
                          >
                            Open →
                          </Link>
                          <Link
                            href={`/check-data?runId=${encodeURIComponent(run.id)}`}
                            className="neutral-btn"
                          >
                            Settings
                          </Link>
                          <button
                            type="button"
                            className="neutral-btn"
                            disabled={togglingId === run.id}
                            onClick={() => handleToggleStatus(run)}
                          >
                            {togglingId === run.id
                              ? "Saving..."
                              : run.column_mapping?.is_closed
                                ? "Reopen"
                                : "Close"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="pagination-bar">
                <span className="page-tagline tabular-nums">
                  Page {safePage} of {totalPages} ({filteredRuns.length} runs)
                </span>
                <div className="action-bar">
                  <button
                    type="button"
                    className="neutral-btn"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="neutral-btn"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
