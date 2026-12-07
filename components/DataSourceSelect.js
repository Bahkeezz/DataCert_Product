"use client";

import { useEffect, useId, useRef, useState } from "react";

// Logos identify each integration. Files live in /public/logos.
export const DATA_SOURCES = [
  { value: "kobotoolbox_api", label: "KoboToolbox", group: "Online", logo: "/logos/kobotoolbox.png" },
  { value: "google_sheets", label: "Google Sheets", group: "Online", logo: "/logos/google-sheets.svg" },
  { value: "zoho_sheet", label: "Zoho", group: "Online", logo: "/logos/zoho.png" },
  { value: "athena", label: "Amazon Athena", group: "Database", icon: "database" },
  { value: "excel_csv", label: "Upload CSV or Excel", group: "File", icon: "upload" },
];

const GROUPS = ["Online", "Database", "File"];

function SourceMark({ source }) {
  if (source.logo) {
    return <img src={source.logo} alt="" className="ds-logo" width="20" height="20" />;
  }
  const props = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  return (
    <span className={`ds-icon ds-icon-${source.icon}`}>
      {source.icon === "database" ? (
        <svg {...props}>
          <ellipse cx="12" cy="5" rx="8" ry="3" />
          <path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
          <path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3" />
        </svg>
      ) : (
        <svg {...props}>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </svg>
      )}
    </span>
  );
}

export default function DataSourceSelect({ value, onChange, id, labelId }) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();

  const selected = DATA_SOURCES.find((s) => s.value === value) || null;

  useEffect(() => {
    if (!open) return;
    setActiveIndex(Math.max(0, DATA_SOURCES.findIndex((s) => s.value === value)));
    listRef.current?.focus();
    const onPointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, value]);

  function choose(index) {
    const src = DATA_SOURCES[index];
    setOpen(false);
    buttonRef.current?.focus();
    if (src && src.value !== value) onChange(src.value);
  }

  function onListKeyDown(e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(DATA_SOURCES.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIndex(DATA_SOURCES.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(activeIndex);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div ref={wrapRef} className="ds-select">
      <button
        ref={buttonRef}
        id={id}
        type="button"
        className={`ds-trigger ${open ? "ds-trigger-open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={labelId ? `${labelId} ${id}` : undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {selected ? (
          <>
            <SourceMark source={selected} />
            <span className="ds-trigger-label">{selected.label}</span>
          </>
        ) : (
          <span className="ds-trigger-label ds-placeholder">Select a data source</span>
        )}
        <svg
          className="ds-caret"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={labelId}
          aria-activedescendant={`${listId}-opt-${activeIndex}`}
          className="ds-list"
          onKeyDown={onListKeyDown}
        >
          {GROUPS.map((group) => (
            <li key={group} role="presentation">
              <span className="ds-group-label" aria-hidden="true">
                {group}
              </span>
              <ul role="group" aria-label={group} className="ds-group">
                {DATA_SOURCES.map((src, i) =>
                  src.group !== group ? null : (
                    <li
                      key={src.value}
                      id={`${listId}-opt-${i}`}
                      role="option"
                      aria-selected={src.value === value}
                      className={`ds-option ${i === activeIndex ? "ds-option-active" : ""}`}
                      onMouseEnter={() => setActiveIndex(i)}
                      onClick={() => choose(i)}
                    >
                      <SourceMark source={src} />
                      <span>{src.label}</span>
                      {src.value === value && (
                        <svg
                          className="ds-check"
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </li>
                  )
                )}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
