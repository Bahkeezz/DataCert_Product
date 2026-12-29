"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ExportMenu from "./ExportMenu";
import { isLiveRun } from "./RefreshButton";

const PAGE_SIZE = 5;

const SOURCE_META = {
  kobotoolbox_api: { label: "KoboToolbox", logo: "/logos/kobotoolbox.png" },
  google_sheets: { label: "Google Sheets", logo: "/logos/google-sheets.svg" },
  google_forms: { label: "Google Forms", logo: "/logos/google-sheets.svg" },
  zoho_sheet: { label: "Zoho Sheet", logo: "/logos/zoho.png" },
  zoho_forms: { label: "Zoho Forms", logo: "/logos/zoho.png" },
  athena: { label: "AWS Athena", icon: "database" },
};

const GATE = {
  green: { label: "Healthy", cls: "ld-badge-green" },
  yellow: { label: "Needs review", cls: "ld-badge-yellow" },
  red: { label: "Not ready", cls: "ld-badge-red" },
};

function timeAgo(value) {
  if (!value) return "Just synced";
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return "Just synced";
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} ${hrs === 1 ? "hr" : "hrs"} ago`;
  const days = Math.round(hrs / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

function datasetSubtitle(run) {
  if (run.source_config?.table) {
    return run.source_config?.database
      ? `Table: ${run.source_config.database}.${run.source_config.table}`
      : `Table: ${run.source_config.table}`;
  }
  if (run.source_config?.sheetName && run.source_config.sheetName !== "Sheet1") {
    return `Sheet: ${run.source_config.sheetName}`;
  }
  if (run.unique_key_field && run.unique_key_field !== "farmer_id") {
    return `Key: ${run.unique_key_field}`;
  }
  return "";
}

function SourceBadge({ platform }) {
  const meta = SOURCE_META[platform] || { label: "CSV / Excel", icon: "file" };
  return (
    <span className="ld-source">
      {meta.logo ? (
        <img src={meta.logo} alt="" className="ld-source-logo" width="16" height="16" />
      ) : meta.icon === "database" ? (
        <svg className="ld-source-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <ellipse cx="12" cy="5" rx="8" ry="3" />
          <path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
          <path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3" />
        </svg>
      ) : (
        <svg className="ld-source-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
        </svg>
      )}
      <span>{meta.label}</span>
    </span>
  );
}

/**
 * Active datasets table shown on Check data.
 */
export default function ActiveData({ live = [], onRefreshList }) {
  const router = useRouter();
  const [notice, setNotice] = useState(null);
  const [page, setPage] = useState(1);
  const [closingId, setClosingId] = useState(null);
  const [refreshingId, setRefreshingId] = useState(null);
  const [askRun, setAskRun] = useState(null);
  const [secretA, setSecretA] = useState("");
  const [secretB, setSecretB] = useState("");
  const dialogRef = useRef(null);
  const [, forceTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => forceTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (askRun && !d.open) d.showModal();
    if (!askRun && d.open) d.close();
  }, [askRun]);

  async function handleCloseRun(run) {
    setClosingId(run.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/dqa-runs/${encodeURIComponent(run.id)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closed: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({
          ok: false,
          text: data.error || "Could not close that dataset. Try again.",
        });
        return;
      }
      setNotice({
        ok: true,
        text: data.message || `${run.project_name} closed and moved to Past Checks.`,
      });
      window.dispatchEvent(new Event("datacert-runs-updated"));
      onRefreshList?.();
    } catch {
      setNotice({
        ok: false,
        text: "Could not reach DataCert to close that dataset.",
      });
    } finally {
      setClosingId(null);
    }
  }

  async function doRefreshRun(run, secrets = {}) {
    setRefreshingId(run.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/dqa-runs/${encodeURIComponent(run.id)}/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(secrets),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.needs) {
          setSecretA("");
          setSecretB("");
          setAskRun(run);
          return;
        }
        setNotice({
          ok: false,
          text: data.error || "We couldn't refresh this check. Try again.",
        });
        return;
      }
      setAskRun(null);
      setSecretA("");
      setSecretB("");
      setNotice({
        ok: true,
        text: data?.message || `${run.project_name} is up to date.`,
      });
      window.dispatchEvent(new Event("datacert-runs-updated"));
      onRefreshList?.();
    } catch {
      setNotice({
        ok: false,
        text: "We couldn't reach DataCert to refresh this check.",
      });
    } finally {
      setRefreshingId(null);
    }
  }

  function handleRefreshClick(run) {
    const platform = run?.source_config?.platform;
    if (platform === "kobotoolbox_api" || platform === "athena") {
      setSecretA("");
      setSecretB("");
      setAskRun(run);
      return;
    }
    doRefreshRun(run);
  }

  function handleSecretSubmit(e) {
    e.preventDefault();
    if (!askRun) return;
    const isKobo = askRun?.source_config?.platform === "kobotoolbox_api";
    if (isKobo) {
      doRefreshRun(askRun, { koboApiToken: secretA.trim() });
    } else {
      doRefreshRun(askRun, {
        athenaAccessKeyId: secretA.trim(),
        athenaSecretAccessKey: secretB.trim(),
      });
    }
  }

  const totalPages = Math.max(1, Math.ceil(live.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageRows = live.slice(startIdx, startIdx + PAGE_SIZE);

  const rangeLabel =
    live.length <= PAGE_SIZE
      ? `Showing ${live.length} of ${live.length} active datasets`
      : `Showing ${startIdx + 1}-${startIdx + pageRows.length} of ${live.length} active datasets`;

  return (
    <section className="ld-section" aria-labelledby="active-data-title">
      <div className="ld-section-head">
        <h2 id="active-data-title" className="ld-section-title">
          <span className="active-data-dot" aria-hidden="true" />
          <span>Active datasets</span>
        </h2>
        <span className="ld-tab-count">{live.length} active</span>
      </div>

      {notice && (
        <div
          className={notice.ok ? "success-banner" : "inline-error-alert"}
          role={notice.ok ? "status" : "alert"}
        >
          <span>{notice.text}</span>
        </div>
      )}

      <div className="ld-card">
        <div className="ld-table-wrap">
          <table className="ld-table">
            <thead>
              <tr>
                <th scope="col">Dataset</th>
                <th scope="col">Source</th>
                <th scope="col">Rows</th>
                <th scope="col">Quality Score</th>
                <th scope="col">Last Checked</th>
                <th scope="col" className="ld-actions-head">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((run) => {
                const gate = GATE[run.gate_status] || GATE.red;
                const syncedAt = run.last_synced_at || run.created_at;
                const subtitle = datasetSubtitle(run);
                const canRefresh = isLiveRun(run);
                const scoreHref = `/dqa-score?runId=${encodeURIComponent(run.id)}`;
                const settingsHref = `/check-data?runId=${encodeURIComponent(run.id)}`;

                return (
                  <tr
                    key={run.id}
                    className="history-row-clickable"
                    onClick={() => router.push(scoreHref)}
                  >
                    <td>
                      <div className="ld-dataset-name">{run.project_name}</div>
                      {subtitle && <div className="ld-dataset-sub">{subtitle}</div>}
                    </td>
                    <td>
                      <SourceBadge platform={run.source_config?.platform} />
                    </td>
                    <td className="tabular-nums ld-rows-cell">
                      {Number(run.total_rows || 0).toLocaleString()} rows
                    </td>
                    <td>
                      <div className="ld-score-cell">
                        <strong className="ld-score-pct tabular-nums">
                          {Number(run.readiness_score).toFixed(1)}%
                        </strong>
                        <span className={`ld-badge ${gate.cls}`}>{gate.label}</span>
                      </div>
                    </td>
                    <td className="ld-synced-cell tabular-nums" title={syncedAt ? new Date(syncedAt).toLocaleString() : ""}>
                      {timeAgo(syncedAt)}
                    </td>
                    <td
                      className="ld-actions-cell"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <ExportMenu
                        label="⋯"
                        ariaLabel={`Actions for ${run.project_name}`}
                        triggerIcon={null}
                        triggerClassName="neutral-btn row-actions-btn history-more-btn"
                        floating
                        showCaret={false}
                        items={[
                          {
                            label: "Open score",
                            icon: "eye",
                            href: scoreHref,
                          },
                          ...(canRefresh
                            ? [
                                {
                                  label: refreshingId === run.id ? "Refreshing…" : "Refresh",
                                  icon: "refresh",
                                  disabled: refreshingId === run.id,
                                  onSelect: () => handleRefreshClick(run),
                                },
                              ]
                            : []),
                          {
                            label: "Settings",
                            icon: "settings",
                            href: settingsHref,
                          },
                          {
                            label: closingId === run.id ? "Closing…" : "Close",
                            icon: "close",
                            disabled: closingId === run.id,
                            onSelect: () => handleCloseRun(run),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="ld-footer">
          <span className="ld-footer-summary">{rangeLabel}</span>
          <div className="ld-pagination" role="navigation" aria-label="Active datasets pagination">
            <button
              type="button"
              className="ld-page-btn"
              disabled={safePage <= 1}
              aria-label="Previous page"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              ‹
            </button>
            <span className="ld-page-num" aria-current="page">
              {safePage}
            </span>
            <button
              type="button"
              className="ld-page-btn"
              disabled={safePage >= totalPages}
              aria-label="Next page"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              ›
            </button>
          </div>
        </div>
      </div>

      <dialog
        ref={dialogRef}
        className="app-dialog"
        aria-labelledby="ad-refresh-title"
        onClose={() => setAskRun(null)}
      >
        <form onSubmit={handleSecretSubmit} className="app-dialog-body">
          <h2 id="ad-refresh-title" className="card-subheading">
            {askRun?.source_config?.platform === "kobotoolbox_api"
              ? "KoboToolbox API token"
              : "AWS access keys"}
          </h2>
          {askRun?.source_config?.platform === "kobotoolbox_api" ? (
            <div className="field-group">
              <label htmlFor="ad-kobo-token" className="field-label">API token</label>
              <input
                id="ad-kobo-token"
                type="password"
                className="saas-input"
                autoComplete="off"
                value={secretA}
                onChange={(e) => setSecretA(e.target.value)}
                required
              />
            </div>
          ) : (
            <>
              <div className="field-group">
                <label htmlFor="ad-aws-key" className="field-label">AWS access key ID</label>
                <input
                  id="ad-aws-key"
                  type="text"
                  className="saas-input"
                  autoComplete="off"
                  value={secretA}
                  onChange={(e) => setSecretA(e.target.value)}
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="ad-aws-secret" className="field-label">AWS secret access key</label>
                <input
                  id="ad-aws-secret"
                  type="password"
                  className="saas-input"
                  autoComplete="off"
                  value={secretB}
                  onChange={(e) => setSecretB(e.target.value)}
                  required
                />
              </div>
            </>
          )}
          <p className="field-hint">Used once to fetch new rows. Not saved.</p>
          <div className="app-dialog-actions">
            <button type="button" className="neutral-btn" onClick={() => setAskRun(null)}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary-cta"
              style={{ width: "auto" }}
              disabled={refreshingId === askRun?.id}
            >
              {refreshingId === askRun?.id ? "Refreshing..." : "Refresh now"}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
