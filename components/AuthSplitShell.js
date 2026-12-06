"use client";

import { useState } from "react";
import Link from "next/link";

const PREVIEW_DIMENSIONS = [
  "Completeness",
  "Accuracy",
  "Consistency",
  "Validity",
  "Timeliness",
  "Integrity",
];

export function PasswordField({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  disabled,
  hint,
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="auth-field">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <div className="password-input-wrap">
        <input
          id={id}
          type={visible ? "text" : "password"}
          className="saas-input password-input-padded"
          placeholder={placeholder}
          autoComplete={autoComplete}
          value={value}
          onChange={onChange}
          disabled={disabled}
          required
        />
        <button
          type="button"
          className="password-toggle-btn"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          disabled={disabled}
        >
          {visible ? (
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
              <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
              <line x1="1" y1="1" x2="23" y2="23" />
            </svg>
          ) : (
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      </div>
      {hint && <span className="auth-hint">{hint}</span>}
    </div>
  );
}

export default function AuthSplitShell({
  kicker,
  headingId,
  title,
  subtitle,
  children,
  footerPrompt,
  footerLinkText,
  footerLinkHref,
}) {
  return (
    <main id="main-content" className="auth-split-shell" tabIndex={-1}>
      <section className="auth-split-left" aria-labelledby={headingId}>
        <div className="auth-split-top">
          <Link href="/" className="brand-link" aria-label="Back to DataCert home">
            <img src="/logo.svg" alt="DataCert" className="brand-logo" />
          </Link>
        </div>

        <div className="auth-split-body">
          <div className="auth-split-form-box">
            <div className="auth-header">
              <span className="auth-kicker">{kicker}</span>
              <h1 id={headingId} className="auth-title">
                {title}
              </h1>
              <p className="auth-subtitle">{subtitle}</p>
            </div>

            {children}

            <div className="auth-footer">
              <span>{footerPrompt} </span>
              <Link href={footerLinkHref} className="auth-link">
                {footerLinkText}
              </Link>
            </div>

            <p className="auth-security-note">
              Protected Workspace: isolated per M&amp;E Officer with encrypted
              HTTP-only sessions.
            </p>
          </div>
        </div>
      </section>

      <aside
        className="auth-split-right"
        aria-label="DataCert Automated Quality Assurance Overview"
      >
        <div className="auth-showcase-inner">
          <div className="auth-preview-card">
            <div className="auth-preview-top">
              <span className="auth-preview-label">DQA Readiness</span>
              <span className="auth-preview-badge">Green Gate: Cleared</span>
            </div>

            <div className="auth-preview-metric tabular-nums">97.4%</div>

            <div className="auth-preview-chips">
              {PREVIEW_DIMENSIONS.map((dim) => (
                <span key={dim} className="auth-preview-chip">
                  {dim}
                </span>
              ))}
            </div>
          </div>

          <div className="auth-showcase-copy">
            <h2 className="auth-showcase-title">
              Verify. Approve. Trusted field data with automated quality
              assurance.
            </h2>
            <p className="auth-showcase-subtext">
              Standardize M&amp;E dataset validation, route cleared agent rosters
              to Operations, and lock payroll-ready records for Finance sign-off.
            </p>
          </div>
        </div>
      </aside>
    </main>
  );
}
