"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

function formatShortDate(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

/**
 * Searchable dataset picker with Newest / A-Z sort and Past Checks link.
 */
export default function RunSwitcherPopover({
  runs = [],
  activeRunId,
  onSelectRun,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState("date"); // "date" | "az"
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    function onKeyDown(e) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setQuery("");
    }
  }, [open]);

  const visibleRuns = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? runs.filter((r) =>
          String(r.project_name || "").toLowerCase().includes(q)
        )
      : runs;
    if (sortBy === "az") {
      return [...filtered].sort((a, b) =>
        String(a.project_name || "").localeCompare(String(b.project_name || ""))
      );
    }
    return filtered;
  }, [runs, query, sortBy]);

  if (!runs || runs.length === 0) return null;

  return (
    <div ref={wrapRef} className="rsp-wrap no-print">
      <button
        type="button"
        className={`neutral-btn rsp-trigger ${open ? "rsp-trigger-open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>Switch dataset</span>
        <span className="rsp-caret" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>

      {open && (
        <div
          className="rsp-popover"
          role="dialog"
          aria-label="Switch active dataset"
        >
          <input
            ref={inputRef}
            type="search"
            className="saas-input rsp-search"
            aria-label="Search active datasets"
            placeholder="Search active datasets..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <div className="rsp-meta-row">
            <span className="rsp-count tabular-nums">
              Active datasets ({visibleRuns.length})
            </span>
            <div className="rsp-sort" role="group" aria-label="Sort datasets">
              <button
                type="button"
                className={`rsp-sort-btn ${sortBy === "date" ? "is-active" : ""}`}
                onClick={() => setSortBy("date")}
              >
                Newest
              </button>
              <button
                type="button"
                className={`rsp-sort-btn ${sortBy === "az" ? "is-active" : ""}`}
                onClick={() => setSortBy("az")}
              >
                A–Z
              </button>
            </div>
          </div>

          <div className="rsp-list" role="listbox" aria-label="Datasets">
            {visibleRuns.length === 0 ? (
              <div className="rsp-empty">No matching active datasets</div>
            ) : (
              visibleRuns.map((r) => {
                const isActive = r.id === activeRunId;
                const dateText = formatShortDate(r.last_synced_at || r.created_at);
                const isClosed = Boolean(r.column_mapping?.is_closed);
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    className={`rsp-item ${isActive ? "is-active" : ""}`}
                    onClick={() => {
                      setOpen(false);
                      if (r.id !== activeRunId) {
                        onSelectRun(r.id);
                      }
                    }}
                  >
                    <span className="rsp-item-main">
                      <span className="rsp-item-name">{r.project_name}</span>
                      {(dateText || isClosed) && (
                        <span className="rsp-item-date">
                          {dateText ? `· ${dateText}` : ""}
                          {isClosed ? " · Closed" : ""}
                        </span>
                      )}
                    </span>
                    <span className="rsp-item-score tabular-nums">
                      {Number(r.readiness_score).toFixed(1)}%
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="rsp-footer">
            <span>Closed or older checks?</span>
            <Link
              href="/history"
              className="rsp-footer-link"
              onClick={() => setOpen(false)}
            >
              Past Checks →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
