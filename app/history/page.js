"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

const PAGE_SIZE = 25;

function GateBadge({ score }) {
  const s = Number(score);
  if (s >= 95) {
    return <span className="gate-badge gate-green">Green: Cleared</span>;
  }
  if (s >= 80) {
    return <span className="gate-badge gate-yellow">Yellow: Review</span>;
  }
  return <span className="gate-badge gate-red">Red: Hold</span>;
}

export default function AuditHistoryPage() {
  const [runs, setRuns] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState("all");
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
      if (!q) return true;
      return (
        String(r.project_name || "").toLowerCase().includes(q) ||
        String(r.source_platform || "").toLowerCase().includes(q) ||
        String(r.column_mapping?.unique_key_column || "").toLowerCase().includes(q)
      );
    });
  }, [runs, searchQuery, modeFilter]);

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
          <h1 className="page-heading">Audit Run History</h1>
          <p className="page-tagline">
            Review past DQA readiness runs saved in Neon and open any score breakdown.
          </p>
        </div>
        <Link href="/" className="secondary-btn">
          New DQA Audit
        </Link>
      </div>

      <section className="saas-card" aria-label="Saved DQA runs table">
        <div className="clearance-toolbar">
          <div className="slicer-pills" role="group" aria-label="Filter by mode">
            {[
              ["all", `All Runs (${runs.length})`],
              [
                "field_survey",
                `Field Survey (${runs.filter((r) => r.check_purpose === "field_survey").length})`,
              ],
              [
                "general_dataset",
                `Pre-Analysis (${runs.filter((r) => r.check_purpose === "general_dataset").length})`,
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

          <input
            type="search"
            aria-label="Search past DQA runs"
            className="saas-input clearance-search"
            placeholder="Search project, source, or key..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>

        {isLoading ? (
          <p className="page-tagline">Loading run history from Neon...</p>
        ) : pagedRuns.length === 0 ? (
          <div className="empty-state-box">
            <p className="page-tagline">
              {runs.length === 0
                ? "No DQA runs saved yet. Upload a CSV or Excel dataset to run your first check."
                : "No runs match your current search or mode filter."}
            </p>
            {runs.length === 0 && (
              <Link href="/" className="btn-primary-cta" style={{ maxWidth: "240px" }}>
                Go to Upload Data
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="table-scroll-wrap">
              <table className="audit-table">
                <thead>
                  <tr>
                    <th scope="col">Project Name</th>
                    <th scope="col">Date</th>
                    <th scope="col">Mode</th>
                    <th scope="col">Rows</th>
                    <th scope="col">Score</th>
                    <th scope="col">Gate</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRuns.map((run) => (
                    <tr key={run.id}>
                      <td>
                        <div className="key-cell">{run.project_name}</div>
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
                          ? "Field Survey"
                          : "Pre-Analysis"}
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
                        <Link
                          href={`/dqa-score?runId=${encodeURIComponent(run.id)}`}
                          className="secondary-btn"
                        >
                          View Score
                        </Link>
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
