"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

function sanitizeNextPath(raw) {
  if (!raw || typeof raw !== "string") return "/";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw.startsWith("/login") || raw.startsWith("/signup")) return "/";
  return raw;
}

export default function SignupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [nextPath, setNextPath] = useState("/");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNextPath(sanitizeNextPath(params.get("next")));
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      setErrorMessage("Enter your full name (at least 2 characters).");
      return;
    }

    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErrorMessage("Enter a valid email address.");
      return;
    }

    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          password,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(
          data.error || "Could not create your account. Please try again."
        );
        return;
      }

      window.location.assign(nextPath);
    } catch {
      setErrorMessage(
        "Network error while creating your account. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const loginHref =
    nextPath && nextPath !== "/"
      ? `/login?next=${encodeURIComponent(nextPath)}`
      : "/login";

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="signup-heading">
        <div className="auth-header">
          <span className="auth-kicker">Extension Africa DataCert</span>
          <h1 id="signup-heading" className="auth-title">
            Create your DataCert account
          </h1>
          <p className="auth-subtitle">
            Each M&amp;E Officer gets a private workspace for audits, form
            checks, and clearance records.
          </p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {errorMessage && (
            <div className="inline-error-alert" role="alert">
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="auth-field">
            <label htmlFor="signup-name" className="field-label">
              Full Name
            </label>
            <input
              id="signup-name"
              type="text"
              className="saas-input"
              placeholder="e.g. Amina Bello"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="auth-field">
            <label htmlFor="signup-email" className="field-label">
              Work Email
            </label>
            <input
              id="signup-email"
              type="email"
              className="saas-input"
              placeholder="name@extensionafrica.org"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="auth-field">
            <label htmlFor="signup-password" className="field-label">
              Password
            </label>
            <input
              id="signup-password"
              type="password"
              className="saas-input"
              placeholder="At least 8 characters"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSubmitting}
              required
            />
            <span className="auth-hint">Minimum 8 characters.</span>
          </div>

          <div className="auth-field">
            <label htmlFor="signup-confirm" className="field-label">
              Confirm Password
            </label>
            <input
              id="signup-confirm"
              type="password"
              className="saas-input"
              placeholder="Re-enter your password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <button
            type="submit"
            className="btn-primary-cta"
            disabled={isSubmitting}
          >
            {isSubmitting && <span className="spinner" aria-hidden="true" />}
            <span>{isSubmitting ? "Creating account..." : "Sign Up"}</span>
          </button>
        </form>

        <div className="auth-footer">
          <span>Already have an account? </span>
          <Link href={loginHref} className="auth-link">
            Sign in
          </Link>
        </div>
      </section>
    </main>
  );
}
