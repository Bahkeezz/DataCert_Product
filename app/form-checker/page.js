"use client";

import { useEffect, useRef, useState } from "react";

const PLATFORM_LABELS = {
  kobotoolbox: "KoboToolbox (XLSForm)",
  google_forms: "Google Forms",
  zoho_forms: "Zoho Forms",
};

const AGENT_TYPE_LABELS = {
  internal_farmex: "Our agents",
  external_excel: "External enumerators (Excel roster)",
  both: "Agents and enumerators",
};

const HOW_IT_WORKS = [
  {
    icon: "doc",
    title: "Syntax & Schema",
    text: "We read your survey and choices sheets and make sure every question type and choice list is set up correctly.",
  },
  {
    icon: "branch",
    title: "Skip Logic & Constraints",
    text: "We check that skip rules point to real questions and that answers like phone numbers, farm size and yield have sensible limits.",
  },
  {
    icon: "people",
    title: "Agent ID Alignment",
    text: "Agents must pick their ID from a list. Add your agent list and we'll flag any ID in the form that doesn't match it.",
  },
  {
    icon: "bolt",
    title: "Instant Scorecard",
    text: "See what must be fixed and what should be fixed in seconds. Print a certificate once the form is ready.",
  },
];

function Icon({ name, size = 18 }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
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
    case "branch":
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="2.2" />
          <circle cx="6" cy="18" r="2.2" />
          <circle cx="18" cy="9" r="2.2" />
          <path d="M6 8.2v7.6M8 6.8c5 0 8 .2 8 2.2" />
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
    case "person":
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="3.6" />
          <path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6" />
        </svg>
      );
    case "bolt":
      return (
        <svg {...common}>
          <path d="M13 2 4 14h7l-1 8 9-12h-7z" />
        </svg>
      );
    case "tool":
      return (
        <svg {...common}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
          <path d="M8 9h8M8 12h8M8 15h5" />
        </svg>
      );
    case "tag":
      return (
        <svg {...common}>
          <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" />
          <circle cx="7.5" cy="7.5" r="1.4" />
        </svg>
      );
    case "upload":
      return (
        <svg {...common}>
          <path d="M12 16V4M7 9l5-5 5 5" />
          <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
        </svg>
      );
    case "sheet":
      return (
        <svg {...common}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" />
          <path d="M3.5 9h17M3.5 14.5h17M9.5 9v11.5" />
        </svg>
      );
    case "download":
      return (
        <svg {...common}>
          <path d="M12 4v12M7 11l5 5 5-5" />
          <path d="M4 20h16" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="10" cy="17" r="2" />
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
    case "history":
      return (
        <svg {...common}>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5M12 7v5l3 2" />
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

function checkSummary(fc) {
  const findings = Array.isArray(fc.blockers) ? fc.blockers : [];
  const mustFix = findings.filter((f) => f.severity === "blocker").length;
  const shouldFix = findings.length - mustFix;
  if (fc.status === "certified") {
    return shouldFix > 0
      ? `${shouldFix} to review • Passed`
      : "No issues • Passed";
  }
  return `${mustFix} to fix • Needs fixes`;
}

export default function FormCheckerPage() {
  const [platform, setPlatform] = useState("kobotoolbox");
  const [agentType, setAgentType] = useState("both");
  const [formName, setFormName] = useState("");
  const [formFile, setFormFile] = useState(null);
  const [rosterFile, setRosterFile] = useState(null);
  const [dragTarget, setDragTarget] = useState("");
  const [checkSkipLogic, setCheckSkipLogic] = useState(true);
  const [checkCascades, setCheckCascades] = useState(true);
  const [checkRequired, setCheckRequired] = useState(true);
  const formInputRef = useRef(null);
  const rosterInputRef = useRef(null);
  const resultRef = useRef(null);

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
        const wantedId = new URLSearchParams(window.location.search).get("id");
        const wanted = wantedId ? list.find((c) => String(c.id) === wantedId) : null;
        setActiveCheck(wanted || data.activeCheck || null);
        setRecentChecks(list);
        if (wanted) {
          setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
        }
      } catch {
        // Ignore initial load error
      }
    }
    loadChecks();
    return () => {
      cancelled = true;
    };
  }, []);

  function openCheck(fc) {
    setActiveCheck(fc);
    setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");

    if (!formFile) {
      setErrorMessage("Upload your draft form (Excel, CSV or JSON) first.");
      return;
    }

    setIsSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("platform", platform);
      fd.append("agentType", agentType);
      fd.append("formName", formName);
      fd.append("formFile", formFile);
      if (rosterFile) {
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
      openCheck(data.activeCheck);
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

  const findings = Array.isArray(activeCheck?.blockers)
    ? activeCheck.blockers
    : [];
  const blockers = findings.filter((f) => f.severity === "blocker");
  const warnings = findings.filter((f) => f.severity !== "blocker");
  const advancedOff = [checkSkipLogic, checkCascades, checkRequired].filter((v) => !v).length;

  return (
    <main id="main-content" className="workspace-stack fcx" tabIndex={-1}>
      <div className="fcx-intro no-print">
        <nav className="fcx-crumbs" aria-label="Breadcrumb">
          <span>Forms</span>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Check a Form</span>
        </nav>
        <h1 className="fcx-title">Check a Form</h1>
        <p className="fcx-tagline">
          Upload your draft form before fieldwork. We'll catch logic errors,
          constraint issues, and agent ID mismatches before fieldwork begins.
        </p>
      </div>

      <div className="fcx-grid no-print">
        <section className="fcx-card" aria-labelledby="fcx-setup-heading">
          <div className="fcx-card-head">
            <span className="fcx-head-icon"><Icon name="settings" /></span>
            <h2 id="fcx-setup-heading">Form Details &amp; Setup</h2>
          </div>

          <form onSubmit={handleSubmit} className="fcx-form" noValidate>
            <div className="fcx-fields">
              <div className="fcx-field">
                <label htmlFor="form-platform-select">Which form tool?</label>
                <div className="fcx-control">
                  <span className="fcx-control-icon"><Icon name="tool" size={17} /></span>
                  <select
                    id="form-platform-select"
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value)}
                  >
                    <option value="kobotoolbox">KoboToolbox (XLSForm)</option>
                    <option value="google_forms">Google Forms</option>
                    <option value="zoho_forms">Zoho Forms</option>
                  </select>
                  <span className="fcx-control-caret"><Icon name="chevron" size={16} /></span>
                </div>
              </div>

              <div className="fcx-field">
                <label htmlFor="agent-type-select">Who will fill in the form?</label>
                <div className="fcx-control">
                  <span className="fcx-control-icon"><Icon name="person" size={17} /></span>
                  <select
                    id="agent-type-select"
                    value={agentType}
                    onChange={(e) => setAgentType(e.target.value)}
                  >
                    <option value="both">Agents and enumerators</option>
                    <option value="internal_farmex">Our agents only</option>
                    <option value="external_excel">External enumerators only</option>
                  </select>
                  <span className="fcx-control-caret"><Icon name="chevron" size={16} /></span>
                </div>
              </div>

              <div className="fcx-field fcx-field-wide">
                <label htmlFor="form-name-input">Form name (optional)</label>
                <div className="fcx-control">
                  <span className="fcx-control-icon"><Icon name="tag" size={17} /></span>
                  <input
                    type="text"
                    id="form-name-input"
                    placeholder="e.g. Kano Maize Registration v2"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="fcx-divider"><span>Upload Files</span></div>

            <div className="fcx-field">
              <span className="fcx-label">Your draft form</span>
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
                <span className="fcx-drop-icon"><Icon name={formFile ? "check" : "upload"} size={22} /></span>
                <span className="fcx-drop-title">
                  {formFile ? (
                    formFile.name
                  ) : (
                    <>Drop draft XLSForm or JSON, or <span className="fcx-browse">browse</span></>
                  )}
                </span>
                <span className="fcx-drop-meta">
                  {formFile
                    ? `${fileSize(formFile)} • Click to replace`
                    : "Supported: XLSForm (Excel .xlsx or .csv) or JSON • Max 4MB"}
                </span>
                <span className="fcx-chips">
                  <span className="fcx-chip"><Icon name="check" size={12} /> Checks syntax</span>
                  <span className="fcx-chip"><Icon name="check" size={12} /> Logic loops</span>
                  <span className="fcx-chip"><Icon name="check" size={12} /> Skip conditions</span>
                </span>
              </div>
            </div>

            <div className="fcx-field">
              <span className="fcx-label">
                Agent list (optional) <span className="fcx-optional">Optional</span>
              </span>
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
                <span className="fcx-drop-icon"><Icon name={rosterFile ? "check" : "people"} size={20} /></span>
                <span className="fcx-drop-title">
                  {rosterFile ? (
                    rosterFile.name
                  ) : (
                    <>Drop agent roster for typo check, or <span className="fcx-browse">browse</span></>
                  )}
                </span>
                <span className="fcx-drop-meta">
                  {rosterFile
                    ? `${fileSize(rosterFile)} • Click to replace`
                    : "Verify form uses matching agent IDs (.csv, .xlsx)"}
                </span>
                <span className="fcx-chips">
                  <span className="fcx-chip fcx-chip-grey">Agent ID validation</span>
                  <span className="fcx-chip fcx-chip-grey">Typo scan</span>
                </span>
              </div>
            </div>

            <details className="fcx-advanced">
              <summary>
                <span className="fcx-advanced-title">
                  <Icon name="settings" size={16} /> Advanced options (optional)
                </span>
                <span className="fcx-advanced-note">
                  {advancedOff === 0 ? "All checks on" : `${3 - advancedOff} of 3 on`}
                </span>
                <span className="fcx-advanced-caret"><Icon name="chevron" size={16} /></span>
              </summary>
              <div className="fcx-advanced-body">
                <label className="fcx-check">
                  <input type="checkbox" checked={checkSkipLogic} onChange={(e) => setCheckSkipLogic(e.target.checked)} />
                  <span>
                    <strong>Check skip logic constraints</strong>
                    <small>Skip rules must point to questions that exist in the form.</small>
                  </span>
                </label>
                <label className="fcx-check">
                  <input type="checkbox" checked={checkCascades} onChange={(e) => setCheckCascades(e.target.checked)} />
                  <span>
                    <strong>Verify cascade choices</strong>
                    <small>Every select question must use a choice list from the choices sheet.</small>
                  </span>
                </label>
                <label className="fcx-check">
                  <input type="checkbox" checked={checkRequired} onChange={(e) => setCheckRequired(e.target.checked)} />
                  <span>
                    <strong>Check required fields</strong>
                    <small>The agent ID and farmer ID or phone questions can't be skipped.</small>
                  </span>
                </label>
              </div>
            </details>

            {errorMessage && (
              <div className="inline-error-alert" role="alert">
                <div>{errorMessage}</div>
              </div>
            )}

            <button type="submit" className="fcx-submit" disabled={isSubmitting}>
              {isSubmitting ? "Checking your form…" : "Check my form →"}
            </button>
            <p className="fcx-speed">
              <Icon name="bolt" size={14} /> Checks take a few seconds • Results show instantly
            </p>
          </form>
        </section>

        <aside className="fcx-side">
          <section className="fcx-card" aria-labelledby="fcx-how-heading">
            <div className="fcx-card-head">
              <span className="fcx-head-icon"><Icon name="doc" /></span>
              <h2 id="fcx-how-heading">How Form Check Works</h2>
            </div>
            <ol className="fcx-steps">
              {HOW_IT_WORKS.map((step) => (
                <li key={step.title}>
                  <span className="fcx-step-icon"><Icon name={step.icon} size={18} /></span>
                  <div>
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="fcx-template">
              <span className="fcx-template-icon"><Icon name="sheet" size={20} /></span>
              <div>
                <p className="fcx-template-title">Need a template?</p>
                <a href="/sample-xlsform.xlsx" download className="fcx-template-link">
                  <Icon name="download" size={14} /> Download sample XLSForm (Excel)
                </a>
              </div>
            </div>
          </section>

          <section className="fcx-card" aria-labelledby="fcx-recent-heading">
            <div className="fcx-card-head">
              <span className="fcx-head-icon"><Icon name="history" /></span>
              <h2 id="fcx-recent-heading">Recently Checked Forms</h2>
            </div>
            {recentChecks.length === 0 ? (
              <p className="fcx-empty">Forms you check will show here.</p>
            ) : (
              <ul className="fcx-recent">
                {recentChecks.slice(0, 5).map((fc) => (
                  <li key={fc.id}>
                    <button
                      type="button"
                      className={`fcx-recent-row ${activeCheck?.id === fc.id ? "is-open" : ""}`}
                      onClick={() => openCheck(fc)}
                    >
                      <span className={`fcx-recent-icon ${fc.status === "certified" ? "ok" : "bad"}`}>
                        <Icon name="doc" size={16} />
                      </span>
                      <span className="fcx-recent-text">
                        <span className="fcx-recent-name">{fc.form_name}</span>
                        <span className={`fcx-recent-meta ${fc.status === "certified" ? "ok" : "bad"}`}>
                          {checkSummary(fc)}
                        </span>
                      </span>
                      <span className="fcx-recent-arrow" aria-hidden="true">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <div ref={resultRef} className="fcx-result-anchor" />
      {activeCheck && (
        <section
          className={
            activeCheck.status === "certified"
              ? "certificate-card"
              : "blocked-card"
          }
          aria-label="Form check result"
        >
          <div className="print-only-header">
            <img src="/logo.svg" alt="DataCert" className="brand-logo" />
            <span className="gate-badge gate-muted">
              Form check certificate
            </span>
          </div>

          <div className="cert-header">
            <div>
              <h2 className="section-heading">{activeCheck.form_name}</h2>
              <p className="page-tagline">
                {PLATFORM_LABELS[activeCheck.platform] || activeCheck.platform}{" "}
                ·{" "}
                {AGENT_TYPE_LABELS[activeCheck.agent_type] || activeCheck.agent_type}
              </p>
            </div>

            <div className="action-bar">
              <span
                className={`gate-badge ${
                  activeCheck.status === "certified"
                    ? "gate-green"
                    : "gate-red"
                }`}
              >
                {activeCheck.status === "certified"
                  ? "✓ Ready for the field"
                  : "Fix these before launch"}
              </span>

              {activeCheck.status === "certified" && (
                <button
                  type="button"
                  className="secondary-btn no-print"
                  onClick={() => window.print()}
                >
                  Print certificate
                </button>
              )}
            </div>
          </div>

          <ul className="checklist-rows">
            <li className="checklist-row-item">
              <div>
                <p className="checklist-row-title">
                  1. Agents must pick their ID from a list
                </p>
                <p className="checklist-row-desc">
                  {activeCheck.checks_detail?.agent_gate_note ||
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
                  2. Each response can be traced
                </p>
                <p className="checklist-row-desc">
                  The form records a response ID, start and end time, and GPS
                  location.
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
                  3. Answers are checked as they're entered
                </p>
                <p className="checklist-row-desc">
                  Sensible limits on age, farm size and yield, and phone numbers
                  must be 11 digits.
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

          {blockers.length > 0 && (
            <div style={{ marginTop: "16px" }}>
              <h3 className="card-subheading">
                Must fix before launch ({blockers.length})
              </h3>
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
            <div style={{ marginTop: "16px" }}>
              <h3 className="card-subheading">
                Warnings ({warnings.length})
              </h3>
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
      )}

    </main>
  );
}
