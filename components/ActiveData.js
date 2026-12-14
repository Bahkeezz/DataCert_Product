"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import RefreshButton from "./RefreshButton";

const PLATFORM_LABELS = {
  kobotoolbox_api: "KoboToolbox",
  google_sheets: "Google Sheet",
  google_forms: "Google Form",
  zoho_sheet: "Zoho Sheet",
  zoho_forms: "Zoho Form",
  athena: "Amazon Athena",
};

const GATE = {
  green: { label: "Passed", cls: "gate-green" },
  yellow: { label: "Needs review", cls: "gate-yellow" },
  red: { label: "Not ready", cls: "gate-red" },
};

/**
 * Live sources already connected (the "active" count in the menu).
 * Shown at the top of Check data so they can be refreshed or opened.
 */
export default function ActiveData() {
  const [live, setLive] = useState([]);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/home?live=1", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setLive(data.live || []);
    } catch {
      // The section is optional; a new check still works without it.
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (live.length === 0) return null;

  return (
    <section className="active-data" aria-labelledby="active-data-title">
      <div className="active-data-head">
        <h2 id="active-data-title" className="active-data-title">
          <span className="active-data-dot" aria-hidden="true" />
          Live data
          <span className="active-data-count">{live.length} active</span>
        </h2>
      </div>

      {notice && (
        <div className={notice.ok ? "success-banner" : "inline-error-alert"} role={notice.ok ? "status" : "alert"}>
          <span>{notice.text}</span>
        </div>
      )}

      <ul className="active-data-list">
        {live.map((run) => {
          const gate = GATE[run.gate_status] || GATE.red;
          return (
            <li key={run.id} className="active-data-item">
              <div className="active-data-main">
                <span className="active-data-source">
                  {PLATFORM_LABELS[run.source_config?.platform] || "Live source"}
                </span>
                <span className="active-data-name">{run.project_name}</span>
                <span className="active-data-meta tabular-nums">
                  {Number(run.total_rows || 0).toLocaleString()} rows
                </span>
              </div>
              <div className="active-data-score">
                <span className="active-data-pct tabular-nums">
                  {Number(run.readiness_score).toFixed(1)}%
                </span>
                <span className={`gate-badge ${gate.cls}`}>{gate.label}</span>
              </div>
              <div className="active-data-actions">
                <RefreshButton
                  run={run}
                  onRefreshed={(data) => {
                    setNotice({ ok: true, text: data?.message || `${run.project_name} is up to date.` });
                    load();
                  }}
                  onError={(msg) => setNotice({ ok: false, text: msg })}
                />
                <Link href={`/dqa-score?runId=${encodeURIComponent(run.id)}`} className="neutral-btn">
                  Open score ›
                </Link>
              </div>
            </li>
          );
        })}
      </ul>

      <h2 className="active-data-new">Check new data</h2>
    </section>
  );
}
