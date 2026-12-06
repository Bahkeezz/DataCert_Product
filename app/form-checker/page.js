"use client";

import { useEffect, useRef, useState } from "react";

const PLATFORM_LABELS = {
  kobotoolbox: "KoboToolbox (XLSForm)",
  google_forms: "Google Forms",
  zoho_forms: "Zoho Forms",
};

const AGENT_TYPE_LABELS = {
  internal_farmex: "Our FBAs",
  external_excel: "External Enumerators (Excel Roster)",
  both: "FBAs and external enumerators",
};

export default function FormCheckerPage() {
  const [platform, setPlatform] = useState("kobotoolbox");
  const [agentType, setAgentType] = useState("both");
  const [formName, setFormName] = useState("");
  const [formFile, setFormFile] = useState(null);
  const [rosterFile, setRosterFile] = useState(null);
  const [dragTarget, setDragTarget] = useState("");
  const formInputRef = useRef(null);
  const rosterInputRef = useRef(null);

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
        if (!cancelled) {
          setActiveCheck(data.activeCheck || null);
          setRecentChecks(data.recentChecks || []);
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

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");

    if (!formFile) {
      setErrorMessage(
        "Upload your draft form (Excel, CSV or JSON) first."
      );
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

      const res = await fetch("/api/form-checks", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "We couldn't read this form. Make sure it's an XLSForm, CSV or JSON file.");
        return;
      }
      setActiveCheck(data.activeCheck);
      setRecentChecks(data.recentChecks || []);
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const findings = Array.isArray(activeCheck?.blockers)
    ? activeCheck.blockers
    : [];
  const blockers = findings.filter((f) => f.severity === "blocker");
  const warnings = findings.filter((f) => f.severity !== "blocker");

  return (
    <main id="main-content" className="workspace-stack" tabIndex={-1}>
      <div className="page-intro no-print">
        <div>
          <h1 className="page-heading">Check a Form</h1>
          <p className="page-tagline">
            Upload your draft form before fieldwork. We'll catch problems that
            would give you bad data later.
          </p>
        </div>
        <a
          href="/sample-xlsform.csv"
          download
          className="sample-download-link"
        >
          Try with a sample form
        </a>
      </div>

      <section className="saas-card no-print" aria-label="Audit draft form">
        <form onSubmit={handleSubmit} className="form-stack" noValidate>
          <div className="controls-grid-3">
            <div className="field-group">
              <label htmlFor="form-platform-select" className="field-label">
                Which form tool?
              </label>
              <select
                id="form-platform-select"
                className="saas-select"
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
              >
                <option value="kobotoolbox">KoboToolbox (XLSForm)</option>
                <option value="google_forms">Google Forms</option>
                <option value="zoho_forms">Zoho Forms</option>
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="agent-type-select" className="field-label">
                Who will fill in the form?
              </label>
              <select
                id="agent-type-select"
                className="saas-select"
                value={agentType}
                onChange={(e) => setAgentType(e.target.value)}
              >
                <option value="both">FBAs and external enumerators</option>
                <option value="internal_farmex">Our FBAs only</option>
                <option value="external_excel">External enumerators only</option>
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="form-name-input" className="field-label">
                Form name (optional)
              </label>
              <input
                type="text"
                id="form-name-input"
                className="saas-input"
                placeholder="e.g. Kano Maize Registration v2"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
              />
            </div>
          </div>

          <div className="controls-grid">
            <div className="field-group">
              <span className="field-label">
                Your draft form
              </span>
              <div
                className={`dropzone dropzone-compact ${
                  dragTarget === "form" ? "dropzone-dragging" : ""
                } ${formFile ? "dropzone-active-file" : ""}`}
                role="button"
                tabIndex={0}
                aria-label="Upload your draft form"
                onClick={() => formInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    formInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTarget("form");
                }}
                onDragLeave={() => setDragTarget("")}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragTarget("");
                  const file = e.dataTransfer?.files?.[0] || null;
                  setFormFile(file);
                  if (errorMessage) setErrorMessage("");
                }}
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
                <span className="dropzone-title">
                  {formFile ? (
                    formFile.name
                  ) : (
                    <>
                      Drop draft XLSForm or JSON, or{" "}
                      <span className="dropzone-browse">browse</span>
                    </>
                  )}
                </span>
                <span className="dropzone-meta">
                  {formFile
                    ? `${(formFile.size / 1024).toFixed(1)} KB | Click to replace`
                    : "XLSForm (Excel or CSV) or JSON"}
                </span>
              </div>
            </div>

            <div className="field-group">
              <span className="field-label">
                Agent list (optional)
              </span>
              <div
                className={`dropzone dropzone-compact ${
                  dragTarget === "roster" ? "dropzone-dragging" : ""
                } ${rosterFile ? "dropzone-active-file" : ""}`}
                role="button"
                tabIndex={0}
                aria-label="Upload agent list (optional)"
                onClick={() => rosterInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    rosterInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTarget("roster");
                }}
                onDragLeave={() => setDragTarget("")}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragTarget("");
                  setRosterFile(e.dataTransfer?.files?.[0] || null);
                }}
              >
                <input
                  ref={rosterInputRef}
                  type="file"
                  id="optional-roster-file"
                  className="sr-only"
                  accept=".csv,.xlsx"
                  onChange={(e) => setRosterFile(e.target.files?.[0] || null)}
                />
                <span className="dropzone-title">
                  {rosterFile ? (
                    rosterFile.name
                  ) : (
                    <>
                      Drop agent roster for typo check, or{" "}
                      <span className="dropzone-browse">browse</span>
                    </>
                  )}
                </span>
                <span className="dropzone-meta">
                  {rosterFile
                    ? `${(rosterFile.size / 1024).toFixed(1)} KB | Click to replace`
                    : "Add your agent list and we'll check the form uses the same IDs"}
                </span>
              </div>
            </div>
          </div>

          {errorMessage && (
            <div className="inline-error-alert" role="alert">
              <div>{errorMessage}</div>
            </div>
          )}

          <button
            type="submit"
            className="btn-primary-cta"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Checking your form…" : "Check my form"}
          </button>
        </form>
      </section>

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

      {recentChecks.length > 0 && (
        <section className="saas-card no-print" aria-label="Recent form checks">
          <div className="table-card-header">
            <h2 className="card-subheading">Your recent form checks</h2>
            <span className="gate-badge gate-muted tabular-nums">
              {recentChecks.length} forms
            </span>
          </div>
          <div className="table-scroll-wrap">
            <table className="audit-table">
              <thead>
                <tr>
                  <th scope="col">Form</th>
                  <th scope="col">Tool</th>
                  <th scope="col">Status</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {recentChecks.map((fc) => (
                  <tr key={fc.id}>
                    <td className="key-cell">{fc.form_name}</td>
                    <td className="agent-cell">
                      {PLATFORM_LABELS[fc.platform] || fc.platform}
                    </td>
                    <td>
                      <span
                        className={`gate-badge ${
                          fc.status === "certified" ? "gate-green" : "gate-red"
                        }`}
                      >
                        {fc.status === "certified" ? "✓ Ready" : "Needs fixes"}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="neutral-btn"
                        onClick={() => setActiveCheck(fc)}
                      >
                        Open →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
