"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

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
  const router = useRouter();
  const [runs, setRuns] = useState([]);
  const [counts, setCounts] = useState({
    all: 0,
    field_survey: 0,
    general_dataset: 0,
    active: 0,
    closed: 0,
  });
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [modeFilter, setModeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [togglingId, setTogglingId] = useState(null);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [menuPos, setMenuPos] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [statusNotice, setStatusNotice] = useState(null);
  const [page, setPage] = useState(1);
  const tableRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (!openMenuId) return;
    function onDocClick(e) {
      if (tableRef.current && !tableRef.current.contains(e.target)) {
        setOpenMenuId(null);
        setConfirmDeleteId(null);
      } else if (!e.target.closest?.(".history-more-wrap")) {
        setOpenMenuId(null);
        setConfirmDeleteId(null);
      }
    }
    function onKeyDown(e) {
      if (e.key === "Escape") {
        setOpenMenuId(null);
        setConfirmDeleteId(null);
      }
    }
    function onScrollResize(e) {
      if (e?.target && e.target.closest?.(".history-more-menu")) return;
      setOpenMenuId(null);
      setConfirmDeleteId(null);
    }
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScrollResize, true);
    window.addEventListener("resize", onScrollResize);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScrollResize, true);
      window.removeEventListener("resize", onScrollResize);
    };
  }, [openMenuId]);

  const loadHistory = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        history: "1",
        page: String(page),
        pageSize: String(PAGE_SIZE),
        mode: modeFilter,
        status: statusFilter,
      });
      if (debouncedQuery) params.set("q", debouncedQuery);

      const res = await fetch(`/api/dqa-runs?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        window.location.assign("/login");
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setRuns(data.runs || []);
      setTotalFiltered(Number(data.totalFiltered || 0));
      if (data.counts) setCounts(data.counts);
    } finally {
      setIsLoading(false);
    }
  }, [page, modeFilter, statusFilter, debouncedQuery]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  async function handleToggleStatus(run) {
    const nextClosed = !Boolean(run.column_mapping?.is_closed);
    setTogglingId(run.id);
    setOpenMenuId(null);
    setConfirmDeleteId(null);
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
      setStatusNotice({
        ok: true,
        text: data.message || (nextClosed ? "Dataset closed." : "Dataset reopened."),
      });
      window.dispatchEvent(new Event("datacert-runs-updated"));
      await loadHistory();
    } catch {
      setStatusNotice({ ok: false, text: "Could not reach DataCert to update status." });
    } finally {
      setTogglingId(null);
    }
  }

  async function handlePermanentDelete(run) {
    setDeletingId(run.id);
    setStatusNotice(null);
    try {
      const res = await fetch(`/api/dqa-runs/${encodeURIComponent(run.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNotice({
          ok: false,
          text: data.error || "Could not delete that dataset.",
        });
        return;
      }
      setConfirmDeleteId(null);
      setOpenMenuId(null);
      setStatusNotice({
        ok: true,
        text: data.message || `"${run.project_name}" permanently deleted.`,
      });
      window.dispatchEvent(new Event("datacert-runs-updated"));
      await loadHistory();
    } catch {
      setStatusNotice({
        ok: false,
        text: "Could not reach DataCert to delete that dataset.",
      });
    } finally {
      setDeletingId(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  return (
    <main id="main-content" className="workspace-stack" tabIndex={-1}>
      <div className="page-intro">
        <div>
          <h1 className="page-heading">Past Checks</h1>
          <p className="page-tagline">
            Closed checks can be recalled anytime with Reopen, or permanently deleted.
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
          <div className="slicer-pills" role="group" aria-label="Filter by mode">
            {[
              ["all", `All (${counts.all})`],
              ["field_survey", `Agent payments (${counts.field_survey})`],
              ["general_dataset", `Analysis only (${counts.general_dataset})`],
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

          <div className="history-controls-right">
            <select
              aria-label="Filter by status"
              className="history-status-select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">Status: All ({counts.all})</option>
              <option value="active">Active ({counts.active})</option>
              <option value="closed">Closed ({counts.closed})</option>
            </select>

            <input
              type="search"
              aria-label="Search past DQA runs"
              className="saas-input history-search-input"
              placeholder="Search by name or source"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        {isLoading ? (
          <p className="page-tagline">Loading your past checks…</p>
        ) : runs.length === 0 ? (
          <div className="empty-state-box">
            <p className="page-tagline">
              {counts.all === 0
                ? "No checks yet."
                : "Nothing matches. Try a different search or filter."}
            </p>
            {counts.all === 0 && (
              <Link href="/check-data" className="btn-primary-cta" style={{ maxWidth: "240px" }}>
                Check data
              </Link>
            )}
          </div>
        ) : (
          <>
            <div ref={tableRef} className="table-scroll-wrap">
              <table className="audit-table history-table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Date</th>
                    <th scope="col">Rows</th>
                    <th scope="col" className="history-score-th">Score</th>
                    <th scope="col" className="history-status-th">Status</th>
                    <th scope="col" className="history-actions-th">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => {
                    const isClosed = Boolean(run.column_mapping?.is_closed);
                    const hasApproval = Boolean(run.has_approval);
                    const isMenuOpen = openMenuId === run.id;
                    const isConfirming = confirmDeleteId === run.id;
                    const reportHref = `/dqa-score?runId=${encodeURIComponent(run.id)}`;
                    const purposeLabel =
                      run.check_purpose === "field_survey"
                        ? "Agent payments"
                        : "Analysis only";
                    return (
                      <tr
                        key={run.id}
                        className="history-clickable-row"
                        onClick={() => router.push(reportHref)}
                      >
                        <td className="history-name-td">
                          <div className="history-name-row">
                            <span className="key-cell">{run.project_name}</span>
                            {hasApproval && (
                              <span className="history-audit-pill">Approval saved</span>
                            )}
                          </div>
                          <div className="agent-cell history-sub-cell">
                            {purposeLabel} ·{" "}
                            {run.column_mapping?.sheet_name
                              ? `Sheet: ${run.column_mapping.sheet_name} · `
                              : ""}
                            Key: {run.column_mapping?.unique_key_column || run.unique_key_field}
                          </div>
                        </td>
                        <td className="agent-cell tabular-nums" style={{ whiteSpace: "nowrap" }}>
                          {new Date(run.created_at).toLocaleDateString("en-GB", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </td>
                        <td className="row-num-cell" style={{ whiteSpace: "nowrap" }}>
                          {run.clean_rows} / {run.total_rows}
                        </td>
                        <td className="history-score-cell">
                          <div className="history-score-pair">
                            <span className="key-cell tabular-nums">
                              {Number(run.readiness_score).toFixed(1)}%
                            </span>
                            <GateBadge score={run.readiness_score} />
                          </div>
                        </td>
                        <td className="history-status-cell">
                          {isClosed ? (
                            <span className="status-closed-pill">Closed</span>
                          ) : (
                            <span className="history-active-pill">Active</span>
                          )}
                        </td>
                        <td
                          className="history-actions-td"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="history-row-actions">
                            <div className="history-more-wrap">
                              <button
                                type="button"
                                className={`neutral-btn history-more-btn ${isMenuOpen ? "is-open" : ""}`}
                                aria-label={`Actions for ${run.project_name}`}
                                aria-expanded={isMenuOpen}
                                onClick={(e) => {
                                  setConfirmDeleteId(null);
                                  if (isMenuOpen) {
                                    setOpenMenuId(null);
                                    return;
                                  }
                                  const r = e.currentTarget.getBoundingClientRect();
                                  const estHeight = isClosed && !hasApproval ? 165 : 120;
                                  const openUp =
                                    r.bottom + estHeight > window.innerHeight && r.top > estHeight;
                                  setMenuPos({
                                    position: "fixed",
                                    right: Math.max(10, window.innerWidth - r.right),
                                    top: openUp ? undefined : r.bottom + 6,
                                    bottom: openUp ? window.innerHeight - r.top + 6 : undefined,
                                    maxHeight: "calc(100vh - 16px)",
                                    overflowY: "auto",
                                  });
                                  setOpenMenuId(run.id);
                                }}
                              >
                                ⋯
                              </button>

                              {isMenuOpen && (
                                <div
                                  className="history-more-menu"
                                  style={menuPos || undefined}
                                  role="menu"
                                >
                                  <Link
                                    href={reportHref}
                                    className="history-more-item"
                                    role="menuitem"
                                    onClick={() => setOpenMenuId(null)}
                                  >
                                    View
                                  </Link>

                                  <button
                                    type="button"
                                    role="menuitem"
                                    className={`history-more-item ${isClosed ? "is-copper" : ""}`}
                                    disabled={togglingId === run.id}
                                    onClick={() => handleToggleStatus(run)}
                                  >
                                    {togglingId === run.id
                                      ? "Saving..."
                                      : isClosed
                                        ? "Reopen"
                                        : "Close"}
                                  </button>

                                  <Link
                                    href={`/check-data?runId=${encodeURIComponent(run.id)}`}
                                    className="history-more-item"
                                    role="menuitem"
                                    onClick={() => setOpenMenuId(null)}
                                  >
                                    Settings
                                  </Link>

                                  {isClosed && !hasApproval && (
                                    <>
                                      <div className="history-more-sep" />
                                      {!isConfirming ? (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          className="history-more-item is-danger"
                                          onClick={() => setConfirmDeleteId(run.id)}
                                        >
                                          Delete
                                        </button>
                                      ) : (
                                        <>
                                          <button
                                            type="button"
                                            role="menuitem"
                                            className="history-more-item is-danger"
                                            disabled={deletingId === run.id}
                                            onClick={() => handlePermanentDelete(run)}
                                          >
                                            {deletingId === run.id
                                              ? "Deleting..."
                                              : "Confirm delete"}
                                          </button>
                                          <button
                                            type="button"
                                            role="menuitem"
                                            className="history-more-item"
                                            disabled={deletingId === run.id}
                                            onClick={() => setConfirmDeleteId(null)}
                                          >
                                            Cancel
                                          </button>
                                        </>
                                      )}
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="pagination-bar">
                <span className="page-tagline tabular-nums">
                  Page {safePage} of {totalPages} ({totalFiltered} runs)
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
