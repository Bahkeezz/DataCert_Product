"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

const PLATFORM_LABELS = {
  kobotoolbox: "KoboToolbox (XLSForm)",
  google_forms: "Google Forms",
  zoho_forms: "Zoho Forms",
};

const AGENT_TYPE_LABELS = {
  both: "Agents and external enumerators",
  internal_farmex: "Our agents only",
  external_excel: "External enumerators only",
};

function Icon({ name, size = 18 }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  switch (name) {
    case "doc":
      return (
        <svg {...common}>
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5M9 13h6M9 17h6" />
        </svg>
      );
    case "xls-upload":
      return (
        <svg {...common}>
          <path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z" />
          <path d="M14 2v5h5" />
          <path d="M8.5 11.5 12 16M12 11.5 8.5 16" />
          <circle cx="16.5" cy="16.5" r="4" fill="#ECFDF5" />
          <path d="M16.5 18.2v-3.4M15.1 16.1l1.4-1.4 1.4 1.4" />
        </svg>
      );
    case "roster-file":
      return (
        <svg {...common}>
          <path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z" />
          <path d="M14 2v5h5" />
          <circle cx="10" cy="11.5" r="1.8" />
          <path d="M7.5 16.5c.4-1.6 1.4-2.4 2.5-2.4s2.1.8 2.5 2.4" />
          <circle cx="16.5" cy="16.5" r="3.6" fill="#F8FAFC" />
          <path d="M15.4 16.5h2.2" />
        </svg>
      );
    case "people":
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3.2" />
          <path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5" />
          <path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.4c1.6.6 2.7 2.2 3 4.6" />
        </svg>
      );
    case "tool":
      return (
        <svg {...common}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
          <path d="M8 9h8M8 12h8M8 15h5" />
        </svg>
      );
    case "download":
      return (
        <svg {...common}>
          <path d="M12 4v12M7 11l5 5 5-5" />
          <path d="M4 20h16" />
        </svg>
      );
    case "check":
      return (
        <svg {...common} strokeWidth={2.4}>
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      );
    case "chevron":
      return (
        <svg {...common}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      );
    default:
      return null;
  }
}

function fileSize(file) {
  const kb = file.size / 1024;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb.toFixed(1)} KB`;
}

function isCheckClosed(fc) {
  return Boolean(fc?.checks_detail?.is_closed);
}

function formatCheckedAt(value) {
  if (!value) return "";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function issueSummaryText(fc) {
  const findings = Array.isArray(fc?.blockers) ? fc.blockers : [];
  const mustFix = findings.filter((f) => f.severity === "blocker").length;
  const warnings = findings.length - mustFix;
  if (mustFix === 0 && warnings === 0) return "No issues found";
  const parts = [];
  if (mustFix > 0) parts.push(`${mustFix} must fix`);
  if (warnings > 0) parts.push(`${warnings} ${warnings === 1 ? "warning" : "warnings"}`);
  return parts.join(", ");
}

function exportFixesCsv(fc) {
  const findings = Array.isArray(fc?.blockers) ? fc.blockers : [];
  const escape = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const lines = [
    ["Severity", "Rule", "What to fix"].map(escape).join(","),
    ...findings.map((item) =>
      [
        item.severity === "blocker" ? "Must fix" : "Warning",
        item.rule || "",
        item.message || "",
      ]
        .map(escape)
        .join(",")
    ),
  ];
  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const slug = String(fc?.form_name || "form-check")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  a.href = url;
  a.download = `${slug}-fixes.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function formatFixChecklistText(fc) {
  const findings = Array.isArray(fc?.blockers) ? fc.blockers : [];
  const blockers = findings.filter((f) => f.severity === "blocker");
  const warnings = findings.filter((f) => f.severity !== "blocker");
  const lines = [`DataCert Form Check: ${fc.form_name}`];
  if (blockers.length > 0) {
    lines.push("", `Must fix before launch (${blockers.length}):`);
    blockers.forEach((b, i) => lines.push(`${i + 1}. [${b.rule}] ${b.message}`));
  }
  if (warnings.length > 0) {
    lines.push("", `Recommended improvements (${warnings.length}):`);
    warnings.forEach((w, i) => lines.push(`${i + 1}. [${w.rule}] ${w.message}`));
  }
  return lines.join("\n");
}

export default function FormCheckerPage() {
  const [formPurpose, setFormPurpose] = useState("field_survey");
  const [platform, setPlatform] = useState("kobotoolbox");
  const [agentType, setAgentType] = useState("both");
  const [formName, setFormName] = useState("");
  const [formFile, setFormFile] = useState(null);
  const [rosterFile, setRosterFile] = useState(null);
  const [dragTarget, setDragTarget] = useState("");
  const [checkSkipLogic, setCheckSkipLogic] = useState(false);
  const [checkCascades, setCheckCascades] = useState(false);
  const [checkRequired, setCheckRequired] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const formInputRef = useRef(null);
  const rosterInputRef = useRef(null);

  const [isLoaded, setIsLoaded] = useState(false);
  const [view, setView] = useState("hub"); // "hub" | "report" | "upload"
  const [recheckSourceName, setRecheckSourceName] = useState("");

  const [statusFilter, setStatusFilter] = useState("all"); // "all" | "blocked" | "certified" | "closed"
  const [searchQuery, setSearchQuery] = useState("");
  const [togglingId, setTogglingId] = useState(null);
  const [copiedId, setCopiedId] = useState("");
  const [statusNotice, setStatusNotice] = useState(null);

  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeCheck, setActiveCheck] = useState(null);
  const [recentChecks, setRecentChecks] = useState([]);

  useEffect(() => {
    let cancelled = false;
    async function loadChecks() {
      try {
        const res = await fetch("/api/form-checks", { cache: "no-store" });
        if (res.status === 401) {
          window.location.assign("/login");
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        const list = data.recentChecks || [];
        setRecentChecks(list);

        const params = new URLSearchParams(window.location.search);
        const wantedId = params.get("id");
        const wantsNew = params.get("new") === "1";
        const wanted = wantedId ? list.find((c) => String(c.id) === wantedId) : null;

        if (wanted) {
          setActiveCheck(wanted);
          setView("report");
        } else if (wantsNew || list.length === 0) {
          setActiveCheck(data.activeCheck || null);
          setView("upload");
        } else {
          setActiveCheck(data.activeCheck || null);
          setView("hub");
        }
      } catch {
        // Ignore initial load error
      } finally {
        if (!cancelled) setIsLoaded(true);
      }
    }
    loadChecks();
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredChecks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recentChecks.filter((fc) => {
      const closed = isCheckClosed(fc);
      if (statusFilter === "blocked" && (closed || fc.status !== "blocked")) return false;
      if (statusFilter === "certified" && (closed || fc.status !== "certified")) return false;
      if (statusFilter === "closed" && !closed) return false;
      if (!q) return true;
      return (
        String(fc.form_name || "").toLowerCase().includes(q) ||
        String(PLATFORM_LABELS[fc.platform] || fc.platform || "")
          .toLowerCase()
          .includes(q)
      );
    });
  }, [recentChecks, statusFilter, searchQuery]);

  const counts = useMemo(() => {
    let blocked = 0;
    let certified = 0;
    let closed = 0;
    for (const fc of recentChecks) {
      if (isCheckClosed(fc)) closed += 1;
      else if (fc.status === "blocked") blocked += 1;
      else certified += 1;
    }
    return { all: recentChecks.length, blocked, certified, closed };
  }, [recentChecks]);

  function openReport(fc) {
    setErrorMessage("");
    setStatusNotice(null);
    setActiveCheck(fc);
    setView("report");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startNewFormCheck() {
    setErrorMessage("");
    setStatusNotice(null);
    setRecheckSourceName("");
    setFormPurpose("field_survey");
    setFormName("");
    setPlatform("kobotoolbox");
    setAgentType("both");
    setFormFile(null);
    setRosterFile(null);
    if (formInputRef.current) formInputRef.current.value = "";
    if (rosterInputRef.current) rosterInputRef.current.value = "";
    setView("upload");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startRecheck(fc) {
    setErrorMessage("");
    setStatusNotice(null);
    setRecheckSourceName(fc.form_name || "");
    setFormPurpose(fc?.checks_detail?.form_purpose === "general_form" ? "general_form" : "field_survey");
    setFormName(fc.form_name || "");
    setPlatform(fc.platform || "kobotoolbox");
    setAgentType(fc.agent_type || "both");
    setFormFile(null);
    setRosterFile(null);
    if (formInputRef.current) formInputRef.current.value = "";
    if (rosterInputRef.current) rosterInputRef.current.value = "";
    setView("upload");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleToggleClosed(fc) {
    const nextClosed = !isCheckClosed(fc);
    setTogglingId(fc.id);
    setStatusNotice(null);
    try {
      const res = await fetch(`/api/form-checks/${encodeURIComponent(fc.id)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closed: nextClosed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNotice({ ok: false, text: data.error || "Could not update form status." });
        return;
      }
      const patchItem = (item) =>
        item && item.id === fc.id
          ? {
              ...item,
              checks_detail: {
                ...(item.checks_detail || {}),
                is_closed: Boolean(data.is_closed),
                closed_at: data.closed_at || null,
              },
            }
          : item;

      setRecentChecks((prev) => prev.map(patchItem));
      setActiveCheck((prev) => patchItem(prev));
      setStatusNotice({
        ok: true,
        text: data.message || (nextClosed ? "Form closed." : "Form reopened."),
      });
      window.dispatchEvent(new Event("datacert-runs-updated"));
    } catch {
      setStatusNotice({ ok: false, text: "Could not reach DataCert to update form status." });
    } finally {
      setTogglingId(null);
    }
  }

  function handleCopyFixList(fc) {
    const text = formatFixChecklistText(fc);
    navigator.clipboard?.writeText(text);
    setCopiedId(fc.id);
    setTimeout(() => setCopiedId(""), 2200);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");
    setStatusNotice(null);

    if (!formName.trim()) {
      setErrorMessage("Enter a form name before checking your form.");
      return;
    }

    if (!formFile) {
      setErrorMessage("Upload your draft form (Excel, CSV or JSON) first.");
      return;
    }

    setIsSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("formPurpose", formPurpose);
      fd.append("platform", platform);
      fd.append("agentType", formPurpose === "general_form" ? "both" : agentType);
      fd.append("formName", formName);
      fd.append("formFile", formFile);
      if (formPurpose === "field_survey" && rosterFile) {
        fd.append("rosterFile", rosterFile);
      }
      fd.append("checkSkipLogic", checkSkipLogic ? "1" : "0");
      fd.append("checkCascades", checkCascades ? "1" : "0");
      fd.append("checkRequired", checkRequired ? "1" : "0");

      const res = await fetch("/api/form-checks", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "We couldn't read this form. Make sure it's an XLSForm, CSV or JSON file.");
        return;
      }
      setRecentChecks(data.recentChecks || []);
      setRecheckSourceName("");
      window.dispatchEvent(new Event("datacert-runs-updated"));
      openReport(data.activeCheck);
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function dropHandlers(target, setFile) {
    return {
      onDragOver: (e) => {
        e.preventDefault();
        setDragTarget(target);
      },
      onDragLeave: () => setDragTarget(""),
      onDrop: (e) => {
        e.preventDefault();
        setDragTarget("");
        setFile(e.dataTransfer?.files?.[0] || null);
        if (errorMessage) setErrorMessage("");
      },
    };
  }

  function openPicker(ref) {
    return {
      onClick: () => ref.current?.click(),
      onKeyDown: (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          ref.current?.click();
        }
      },
    };
  }

  const findings = Array.isArray(activeCheck?.blockers) ? activeCheck.blockers : [];
  const blockers = findings.filter((f) => f.severity === "blocker");
  const warnings = findings.filter((f) => f.severity !== "blocker");
  const activeClosed = isCheckClosed(activeCheck);
  const activeOptions = activeCheck?.checks_detail?.options || {};
  const activeIsGeneral = activeCheck?.checks_detail?.form_purpose === "general_form";
  const uploadIsGeneral = formPurpose === "general_form";

  return (
    <main id="main-content" className="workspace-stack fcx" tabIndex={-1}>
      <div className="fcx-intro no-print">
        <nav className="fcx-crumbs" aria-label="Breadcrumb">
          <span>Forms</span>
          <span aria-hidden="true">/</span>
          {view === "hub" || recentChecks.length === 0 ? (
            <span aria-current="page">Check a Form</span>
          ) : (
            <>
              <button
                type="button"
                className="fcx-crumb-btn"
                onClick={() => {
                  setErrorMessage("");
                  setStatusNotice(null);
                  setView("hub");
                }}
              >
                Check a Form
              </button>
              <span aria-hidden="true">/</span>
              <span aria-current="page">
                {view === "report" && activeCheck
                  ? activeCheck.form_name
                  : recheckSourceName
                    ? `Re-check ${recheckSourceName}`
                    : "New form check"}
              </span>
            </>
          )}
        </nav>

        <div className="cd-header-row">
          <div>
            <h1 className="fcx-title">
              {view === "report" && activeCheck
                ? activeCheck.form_name
                : view === "upload" && recheckSourceName
                  ? `Re-check: ${recheckSourceName}`
                  : "Check a Form"}
            </h1>
            <p className="fcx-tagline">
              {view === "hub"
                ? "Review audited draft forms, upload fixed versions, or close completed checks."
                : view === "report" && activeCheck
                  ? `${PLATFORM_LABELS[activeCheck.platform] || activeCheck.platform} · ${activeIsGeneral ? "General form" : (AGENT_TYPE_LABELS[activeCheck.agent_type] || activeCheck.agent_type)}${activeCheck.created_at ? ` · Checked ${formatCheckedAt(activeCheck.created_at)}` : ""}`
                  : uploadIsGeneral
                    ? "Upload any form (training, registration, internal ops, or survey). We check structure, skip logic, choice lists, and validation rules."
                    : "Upload your draft form before fieldwork. We'll catch logic errors, constraint issues, and agent ID mismatches."}
            </p>
          </div>

          <div className="cd-header-actions">
            {view === "hub" && (
              <button
                type="button"
                className="cd-add-btn"
                onClick={startNewFormCheck}
              >
                + Check new form
              </button>
            )}
            {view !== "hub" && recentChecks.length > 0 && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setErrorMessage("");
                  setStatusNotice(null);
                  setView("hub");
                }}
              >
                &lt;- Back to all forms
              </button>
            )}
          </div>
        </div>
      </div>

      {statusNotice && (
        <div
          className={`${statusNotice.ok ? "success-banner" : "inline-error-alert"} no-print`}
          role={statusNotice.ok ? "status" : "alert"}
        >
          <span>{statusNotice.text}</span>
        </div>
      )}

      {!isLoaded ? (
        <div className="ld-loading-card" aria-busy="true">
          Loading your form checks...
        </div>
      ) : view === "hub" ? (
        /* VIEW 1: FORMS HUB */
        <section className="ld-section" aria-label="Checked forms workspace">
          <div className="fcx-hub-toolbar">
            <div className="slicer-pills" role="group" aria-label="Filter form checks by status">
              {[
                ["all", `All (${counts.all})`],
                ["blocked", `Needs fixes (${counts.blocked})`],
                ["certified", `Ready (${counts.certified})`],
                ["closed", `Closed (${counts.closed})`],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`slicer-pill ${statusFilter === val ? "slicer-pill-active" : ""}`}
                  onClick={() => setStatusFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              type="search"
              aria-label="Search checked forms"
              className="saas-input fcx-hub-search"
              placeholder="Search form name or tool"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="ld-card">
            {filteredChecks.length === 0 ? (
              <div className="empty-state-box" style={{ padding: "36px 20px" }}>
                <p className="page-tagline">
                  No forms match this filter. Try another status tab or check a new form.
                </p>
              </div>
            ) : (
              <div className="ld-table-wrap">
                <table className="ld-table">
                  <thead>
                    <tr>
                      <th scope="col">Form</th>
                      <th scope="col">Tool</th>
                      <th scope="col">Findings</th>
                      <th scope="col">Checked</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="ld-actions-head">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredChecks.map((fc) => {
                      const closed = isCheckClosed(fc);
                      const isReady = fc.status === "certified";
                      return (
                        <tr key={fc.id}>
                          <td>
                            <div className="ld-dataset-name">{fc.form_name}</div>
                            <div className="ld-dataset-sub">
                              {fc?.checks_detail?.form_purpose === "general_form"
                                ? "General form"
                                : AGENT_TYPE_LABELS[fc.agent_type] || fc.agent_type}
                            </div>
                          </td>
                          <td className="ld-synced-cell">
                            {PLATFORM_LABELS[fc.platform] || fc.platform}
                          </td>
                          <td className="ld-synced-cell">
                            {issueSummaryText(fc)}
                          </td>
                          <td className="ld-synced-cell tabular-nums">
                            {formatCheckedAt(fc.created_at) || "Just now"}
                          </td>
                          <td>
                            {closed ? (
                              <span className="status-closed-pill">Closed</span>
                            ) : isReady ? (
                              <span className="ld-badge ld-badge-green">Ready for field</span>
                            ) : (
                              <span className="ld-badge ld-badge-red">Needs fixes</span>
                            )}
                          </td>
                          <td className="ld-actions-cell">
                            <div className="ld-actions">
                              <button
                                type="button"
                                className="ld-open-btn"
                                onClick={() => openReport(fc)}
                              >
                                View report -&gt;
                              </button>
                              <button
                                type="button"
                                className="ld-action-link"
                                onClick={() => startRecheck(fc)}
                              >
                                Re-check
                              </button>
                              <button
                                type="button"
                                className={closed ? "ld-action-link" : "ld-close-btn"}
                                disabled={togglingId === fc.id}
                                onClick={() => handleToggleClosed(fc)}
                              >
                                {togglingId === fc.id
                                  ? "Saving..."
                                  : closed
                                    ? "Reopen"
                                    : "Close"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      ) : view === "upload" ? (
        /* VIEW 3: CHECK / RE-CHECK FORM CARD */
        <section className="fcx-card no-print" aria-labelledby="fcx-setup-heading">
          <div className="fcx-card-head fcx-card-head-between">
            <h2 id="fcx-setup-heading">Form Details &amp; Setup</h2>
            {recheckSourceName && (
              <span className="detected-pill">
                Re-checking: drop updated file to replace pending status
              </span>
            )}
          </div>

          <form onSubmit={handleSubmit} className="fcx-form" noValidate>
            <div className="fcx-fields-grid">
              <div className="fcx-field">
                <label htmlFor="form-purpose-select">What is this form for?</label>
                <div className="fcx-control">
                  <span className="fcx-control-icon"><Icon name="doc" size={16} /></span>
                  <select
                    id="form-purpose-select"
                    value={formPurpose}
                    onChange={(e) => {
                      const next = e.target.value;
                      setFormPurpose(next);
                      if (next === "general_form") {
                        setRosterFile(null);
                        if (rosterInputRef.current) rosterInputRef.current.value = "";
                      }
                      if (errorMessage) setErrorMessage("");
                    }}
                  >
                    <option value="field_survey">Field survey (with agents)</option>
                    <option value="general_form">General form (no agents)</option>
                  </select>
                  <span className="fcx-control-caret"><Icon name="chevron" size={15} /></span>
                </div>
              </div>

              <div className="fcx-field">
                <label htmlFor="form-platform-select">Which form tool?</label>
                <div className="fcx-control">
                  <span className="fcx-control-icon"><Icon name="tool" size={16} /></span>
                  <select
                    id="form-platform-select"
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value)}
                  >
                    <option value="kobotoolbox">KoboToolbox (XLSForm)</option>
                    <option value="google_forms">Google Forms</option>
                    <option value="zoho_forms">Zoho Forms</option>
                  </select>
                  <span className="fcx-control-caret"><Icon name="chevron" size={15} /></span>
                </div>
              </div>

              {!uploadIsGeneral && (
                <div className="fcx-field">
                  <label htmlFor="agent-type-select">Who will fill in the form?</label>
                  <div className="fcx-control">
                    <span className="fcx-control-icon"><Icon name="people" size={16} /></span>
                    <select
                      id="agent-type-select"
                      value={agentType}
                      onChange={(e) => setAgentType(e.target.value)}
                    >
                      <option value="both">Agents and external enumerators</option>
                      <option value="internal_farmex">Our agents only</option>
                      <option value="external_excel">External enumerators only</option>
                    </select>
                    <span className="fcx-control-caret"><Icon name="chevron" size={15} /></span>
                  </div>
                </div>
              )}

              <div className="fcx-field">
                <label htmlFor="form-name-input">Form name</label>
                <div className="fcx-control fcx-control-plain">
                  <input
                    type="text"
                    id="form-name-input"
                    required
                    placeholder={
                      uploadIsGeneral
                        ? "e.g. Farmer Training Attendance"
                        : "e.g. Kano Maize Registration v2"
                    }
                    value={formName}
                    onChange={(e) => {
                      setFormName(e.target.value);
                      if (errorMessage) setErrorMessage("");
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="fcx-divider"><span>{uploadIsGeneral ? "Upload Form" : "Upload Files"}</span></div>

            <div className={`fcx-upload-row ${uploadIsGeneral ? "is-single" : ""}`}>
              <div className="fcx-field">
                <div className="fcx-label-row">
                  <span className="fcx-label">Your draft form</span>
                </div>
                <div
                  className={`fcx-drop fcx-drop-main ${dragTarget === "form" ? "is-dragging" : ""} ${formFile ? "has-file" : ""}`}
                  role="button"
                  tabIndex={0}
                  aria-label="Upload your draft form"
                  {...openPicker(formInputRef)}
                  {...dropHandlers("form", setFormFile)}
                >
                  <input
                    ref={formInputRef}
                    type="file"
                    id="draft-form-file"
                    className="sr-only"
                    accept=".xlsx,.csv,.json"
                    onChange={(e) => {
                      setFormFile(e.target.files?.[0] || null);
                      if (errorMessage) setErrorMessage("");
                    }}
                  />
                  <span className="fcx-drop-glyph"><Icon name={formFile ? "check" : "xls-upload"} size={40} /></span>
                  <span className="fcx-drop-title">
                    {formFile ? (
                      formFile.name
                    ) : (
                      <>Drop draft XLSForm or JSON, or <span className="fcx-browse">browse</span></>
                    )}
                  </span>
                  <span className="fcx-drop-meta">
                    {formFile
                      ? `${fileSize(formFile)} · Click to replace`
                      : "Supported: XLSForm (Excel, CSV), JSON · Max 10 MB"}
                  </span>
                  <span className="fcx-chips">
                    <span className="fcx-chip"><Icon name="check" size={12} /> Checks syntax</span>
                    <span className="fcx-chip"><Icon name="check" size={12} /> Logic loops</span>
                    <span className="fcx-chip"><Icon name="check" size={12} /> Skip conditions</span>
                    {uploadIsGeneral && (
                      <span className="fcx-chip"><Icon name="check" size={12} /> Phone &amp; numeric rules</span>
                    )}
                  </span>
                </div>
              </div>

              {!uploadIsGeneral && (
                <div className="fcx-field">
                  <div className="fcx-label-row">
                    <span className="fcx-label">Agent list (optional)</span>
                  </div>
                  <div
                    className={`fcx-drop fcx-drop-alt ${dragTarget === "roster" ? "is-dragging" : ""} ${rosterFile ? "has-file" : ""}`}
                    role="button"
                    tabIndex={0}
                    aria-label="Upload agent list (optional)"
                    {...openPicker(rosterInputRef)}
                    {...dropHandlers("roster", setRosterFile)}
                  >
                    <input
                      ref={rosterInputRef}
                      type="file"
                      id="optional-roster-file"
                      className="sr-only"
                      accept=".csv,.xlsx"
                      onChange={(e) => setRosterFile(e.target.files?.[0] || null)}
                    />
                    <span className="fcx-drop-glyph"><Icon name={rosterFile ? "check" : "roster-file"} size={40} /></span>
                    <span className="fcx-drop-title">
                      {rosterFile ? (
                        rosterFile.name
                      ) : (
                        <>Drop agent roster for typo check, or <span className="fcx-browse">browse</span></>
                      )}
                    </span>
                    <span className="fcx-drop-meta">
                      {rosterFile
                        ? `${fileSize(rosterFile)} · Click to replace`
                        : "Verify form uses matching agent IDs (.csv, .xlsx)"}
                    </span>
                    <span className="fcx-chips">
                      <span className="fcx-chip fcx-chip-grey"><Icon name="check" size={12} /> Agent ID validation</span>
                      <span className="fcx-chip fcx-chip-grey"><Icon name="check" size={12} /> Typo scan</span>
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="fcx-advanced">
              <button
                type="button"
                className="fcx-advanced-trigger"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((v) => !v)}
              >
                <span className={`fcx-advanced-caret ${showAdvanced ? "is-open" : ""}`}>
                  <Icon name="chevron" size={15} />
                </span>
                <span className="fcx-advanced-title">Advanced options (optional)</span>
              </button>
              {showAdvanced && (
                <div className="fcx-advanced-inline">
                  {!uploadIsGeneral && (
                    <>
                      <label className="fcx-check-inline">
                        <input type="checkbox" checked={checkSkipLogic} onChange={(e) => setCheckSkipLogic(e.target.checked)} />
                        <span>Check skip logic constraints</span>
                      </label>
                      <label className="fcx-check-inline">
                        <input type="checkbox" checked={checkCascades} onChange={(e) => setCheckCascades(e.target.checked)} />
                        <span>Verify cascade choices</span>
                      </label>
                    </>
                  )}
                  <label className="fcx-check-inline">
                    <input type="checkbox" checked={checkRequired} onChange={(e) => setCheckRequired(e.target.checked)} />
                    <span>Check required fields</span>
                  </label>
                  {uploadIsGeneral && (
                    <span className="fcx-advanced-note">
                      Skip logic and choice-list checks always run automatically for General forms.
                    </span>
                  )}
                </div>
              )}
            </div>

            {errorMessage && (
              <div className="inline-error-alert" role="alert">
                <div>{errorMessage}</div>
              </div>
            )}

            <div className="fcx-submit-row">
              <button type="submit" className="fcx-submit" disabled={isSubmitting}>
                {isSubmitting ? "Checking your form..." : "Check my form ->"}
              </button>
              <a href="/sample-xlsform.xlsx" download className="fcx-template-link">
                <Icon name="download" size={14} /> Download sample XLSForm (.xlsx)
              </a>
            </div>
          </form>
        </section>
      ) : activeCheck ? (
        /* VIEW 2: FOCUSED AUDIT REPORT */
        <section
          className={`fcx-report-wrap ${
            activeClosed
              ? "fcx-report-closed"
              : activeCheck.status === "certified"
                ? "certificate-card"
                : "blocked-card"
          }`}
          aria-label="Form check result"
        >
          <div className="print-only-header">
            <img src="/logo.svg" alt="DataCert" className="brand-logo" />
            <span className="gate-badge gate-muted">
              Form check certificate
            </span>
          </div>

          <div className="fcx-verdict-banner">
            <div className="fcx-verdict-main">
              <div className="fcx-verdict-badges">
                <span
                  className={`gate-badge ${
                    activeCheck.status === "certified" ? "gate-green" : "gate-red"
                  }`}
                >
                  {activeCheck.status === "certified"
                    ? "✓ Ready for the field"
                    : "Fix these before launch"}
                </span>
                {activeClosed && (
                  <span className="status-closed-pill">Closed</span>
                )}
              </div>
              <p className="fcx-verdict-summary">
                {activeClosed
                  ? "This form check is marked closed and no longer shows as pending. You can reopen it or upload a new version anytime."
                  : activeCheck.status === "certified"
                    ? activeIsGeneral
                      ? "Your draft form passed all structural and logic checks. Once responses arrive, you can run pre-analysis quality checks in Check data."
                      : "Your draft form passed all mandatory field readiness checks. Once you begin collecting data, score the incoming submissions in Check data."
                    : `Found ${blockers.length} blocker${blockers.length === 1 ? "" : "s"}${warnings.length > 0 ? ` and ${warnings.length} warning${warnings.length === 1 ? "" : "s"}` : ""}. Share the fix list with your form builder, upload the updated file, or close this draft if you're done.`}
              </p>
            </div>

            <div className="fcx-report-actions no-print">
              {activeCheck.status === "certified" ? (
                <>
                  <Link href="/check-data?new=1" className="fcx-submit fcx-cta-link">
                    Check collected data -&gt;
                  </Link>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => window.print()}
                  >
                    Print certificate
                  </button>
                  <button
                    type="button"
                    className="neutral-btn"
                    onClick={() => startRecheck(activeCheck)}
                  >
                    Re-check
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="fcx-submit"
                    onClick={() => startRecheck(activeCheck)}
                  >
                    Upload fixed version -&gt;
                  </button>
                  {findings.length > 0 && (
                    <>
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => handleCopyFixList(activeCheck)}
                      >
                        {copiedId === activeCheck.id ? "Copied!" : "Copy fix list"}
                      </button>
                      <button
                        type="button"
                        className="neutral-btn"
                        onClick={() => exportFixesCsv(activeCheck)}
                      >
                        Export fixes (.csv)
                      </button>
                    </>
                  )}
                </>
              )}
              <button
                type="button"
                className="neutral-btn"
                disabled={togglingId === activeCheck.id}
                onClick={() => handleToggleClosed(activeCheck)}
              >
                {togglingId === activeCheck.id
                  ? "Saving..."
                  : activeClosed
                    ? "Reopen form"
                    : "Close form"}
              </button>
            </div>
          </div>

          <div className="fcx-report-metrics">
            <div className="fcx-metric-tile">
              <span className="fcx-metric-label">Questions checked</span>
              <strong className="fcx-metric-val tabular-nums">
                {activeCheck.checks_detail?.total_questions ?? 0}
              </strong>
            </div>
            <div className="fcx-metric-tile">
              <span className="fcx-metric-label">Must fix (blockers)</span>
              <strong className={`fcx-metric-val tabular-nums ${blockers.length > 0 ? "warn" : "ok"}`}>
                {blockers.length}
              </strong>
            </div>
            <div className="fcx-metric-tile">
              <span className="fcx-metric-label">Warnings</span>
              <strong className="fcx-metric-val tabular-nums">{warnings.length}</strong>
            </div>
            <div className="fcx-metric-tile">
              <span className="fcx-metric-label">
                {activeIsGeneral ? "Form mode" : "Agent roster"}
              </span>
              <strong className="fcx-metric-val">
                {activeIsGeneral
                  ? "General form"
                  : activeCheck.checks_detail?.roster_checked
                    ? "Checked"
                    : "Not uploaded"}
              </strong>
            </div>
          </div>

          <ul className="checklist-rows">
            <li className="checklist-row-item">
              <div>
                <p className="checklist-row-title">
                  {activeIsGeneral
                    ? "1. Form structure and question names are clean"
                    : "1. Agents must pick their ID from a list"}
                </p>
                <p className="checklist-row-desc">
                  {activeIsGeneral
                    ? activeCheck.checks_detail?.structure_note ||
                      "Every question has a valid type and unique field name."
                    : activeCheck.checks_detail?.agent_gate_note ||
                      "Typed-in agent IDs lead to typos and payment mix-ups, so the form should use a list."}
                </p>
              </div>
              <span
                className={`gate-badge ${
                  activeCheck.has_agent_id_gate ? "gate-green" : "gate-red"
                }`}
              >
                {activeCheck.has_agent_id_gate ? "✓ Pass" : "Must fix"}
              </span>
            </li>

            <li className="checklist-row-item">
              <div>
                <p className="checklist-row-title">
                  {activeIsGeneral
                    ? "2. Choice lists and skip logic work properly"
                    : "2. Each response can be traced"}
                </p>
                <p className="checklist-row-desc">
                  {activeIsGeneral
                    ? activeCheck.checks_detail?.logic_note ||
                      "Skip conditions and choice lists match valid fields and options."
                    : "The form records a response ID, start and end time, and GPS location."}
                </p>
              </div>
              <span
                className={`gate-badge ${
                  activeCheck.has_tracking_fields ? "gate-green" : "gate-red"
                }`}
              >
                {activeCheck.has_tracking_fields ? "✓ Pass" : "Must fix"}
              </span>
            </li>

            <li className="checklist-row-item">
              <div>
                <p className="checklist-row-title">
                  {activeIsGeneral
                    ? "3. Phone, number, and text inputs are checked as entered"
                    : "3. Answers are checked as they're entered"}
                </p>
                <p className="checklist-row-desc">
                  {activeIsGeneral
                    ? "Digit checks on phone numbers, min/max limits on numeric questions, and email validation rules."
                    : "Sensible limits on age, farm size and yield, and valid phone format constraints."}
                </p>
              </div>
              <span
                className={`gate-badge ${
                  activeCheck.has_constraints ? "gate-green" : "gate-yellow"
                }`}
              >
                {activeCheck.has_constraints ? "✓ Pass" : "Should fix"}
              </span>
            </li>
          </ul>

          <div className="fcx-optional-status">
            <span className="fcx-optional-label">Optional checks:</span>
            <span className={`fcx-opt-pill ${activeOptions.skipLogic ? (findings.some((f) => f.rule === "SKIP_LOGIC") ? "bad" : "ok") : "muted"}`}>
              Skip logic: {activeOptions.skipLogic ? (findings.some((f) => f.rule === "SKIP_LOGIC") ? "Issue found" : "Passed") : "Not run"}
            </span>
            <span className={`fcx-opt-pill ${activeOptions.cascades ? (findings.some((f) => f.rule === "CHOICE_LISTS") ? "bad" : "ok") : "muted"}`}>
              Cascade choices: {activeOptions.cascades ? (findings.some((f) => f.rule === "CHOICE_LISTS") ? "Issue found" : "Passed") : "Not run"}
            </span>
            <span className={`fcx-opt-pill ${activeOptions.required ? (findings.some((f) => f.rule === "REQUIRED_FIELDS") ? "warn" : "ok") : "muted"}`}>
              Required key fields: {activeOptions.required ? (findings.some((f) => f.rule === "REQUIRED_FIELDS") ? "Warning" : "Passed") : "Not run"}
            </span>
          </div>

          {blockers.length > 0 && (
            <div style={{ marginTop: "18px" }}>
              <h2 className="card-subheading">
                Must fix before launch ({blockers.length})
              </h2>
              <ul className="checklist-rows" style={{ marginTop: "8px" }}>
                {blockers.map((b, idx) => (
                  <li key={idx} className="inline-error-alert">
                    <strong>{b.rule}:</strong> {b.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {warnings.length > 0 && (
            <div style={{ marginTop: "18px" }}>
              <h2 className="card-subheading">
                Recommended improvements ({warnings.length})
              </h2>
              <ul className="checklist-rows" style={{ marginTop: "8px" }}>
                {warnings.map((w, idx) => (
                  <li key={idx} className="checklist-row-item">
                    <span>
                      <strong>{w.rule}:</strong> {w.message}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ) : null}
    </main>
  );
}
