"use client";

import { useState } from "react";
import AuthSplitShell from "../../components/AuthSplitShell";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !trimmed.includes("@")) {
      setErrorMessage("Enter a valid email address.");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(data.error || "Something went wrong. Please try again.");
        return;
      }
      setSentTo(trimmed);
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthSplitShell
      kicker="Forgot password"
      headingId="forgot-heading"
      title={sentTo ? "Check your email" : "Reset your password"}
      footerPrompt="Remembered it?"
      footerLinkText="Sign in"
      footerLinkHref="/login"
    >
      {sentTo ? (
        <div className="auth-form">
          <p className="auth-message">
            If <strong>{sentTo}</strong> has a DataCert account, a reset link is on its
            way. It works for 1 hour.
          </p>
          <button type="button" className="neutral-btn" onClick={() => setSentTo("")}>
            Use a different email
          </button>
        </div>
      ) : (
        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {errorMessage && (
            <div className="inline-error-alert" role="alert">
              <span>{errorMessage}</span>
            </div>
          )}
          <div className="auth-field">
            <label htmlFor="forgot-email" className="field-label">
              Email address
            </label>
            <input
              id="forgot-email"
              type="email"
              className="saas-input"
              placeholder="name@yourorganisation.org"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>
          <div className="auth-submit-row">
            <button type="submit" className="btn-primary-cta" disabled={isSubmitting}>
              {isSubmitting && <span className="spinner" aria-hidden="true" />}
              <span>{isSubmitting ? "Sending…" : "Send reset link"}</span>
            </button>
          </div>
        </form>
      )}
    </AuthSplitShell>
  );
}
