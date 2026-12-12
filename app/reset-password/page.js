"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import AuthSplitShell, { PasswordField } from "../../components/AuthSplitShell";

export default function ResetPasswordPage() {
  const [token, setToken] = useState("");
  const [status, setStatus] = useState("checking"); // checking | ready | invalid
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token") || "";
    setToken(t);
    // Keep the token out of the address bar and browser history.
    window.history.replaceState(null, "", "/reset-password");
    if (!t) {
      setStatus("invalid");
      return;
    }
    fetch(`/api/auth/reset?token=${encodeURIComponent(t)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setStatus(d.valid ? "ready" : "invalid"))
      .catch(() => setStatus("ready"));
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");
    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(data.error || "Something went wrong. Please try again.");
        return;
      }
      window.location.assign("/");
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthSplitShell
      kicker="Forgot password"
      headingId="reset-heading"
      title={status === "invalid" ? "This link has expired" : "Choose a new password"}
      footerPrompt="Remembered it?"
      footerLinkText="Sign in"
      footerLinkHref="/login"
    >
      {status === "checking" && (
        <div className="auth-form">
          <span className="spinner" aria-label="Checking the link" />
        </div>
      )}

      {status === "invalid" && (
        <div className="auth-form">
          <p className="auth-message">Reset links work once, for 1 hour.</p>
          <Link href="/forgot-password" className="btn-primary-cta">
            Get a new link
          </Link>
        </div>
      )}

      {status === "ready" && (
        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {errorMessage && (
            <div className="inline-error-alert" role="alert">
              <span>{errorMessage}</span>
            </div>
          )}
          <PasswordField
            id="reset-password"
            label="New password"
            placeholder="At least 8 characters"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isSubmitting}
          />
          <div className="auth-submit-row">
            <button type="submit" className="btn-primary-cta" disabled={isSubmitting}>
              {isSubmitting && <span className="spinner" aria-hidden="true" />}
              <span>{isSubmitting ? "Saving…" : "Save and sign in"}</span>
            </button>
          </div>
        </form>
      )}
    </AuthSplitShell>
  );
}
