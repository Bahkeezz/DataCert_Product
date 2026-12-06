"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

function sanitizeNextPath(raw) {
  if (!raw || typeof raw !== "string") return "/";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw.startsWith("/login") || raw.startsWith("/signup")) return "/";
  return raw;
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErrorMessage("Enter a valid work email address.");
      return;
    }

    if (!password) {
      setErrorMessage("Enter your password.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          password,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(
          data.error || "Sign-in failed. Check your credentials and try again."
        );
        return;
      }

      window.location.assign(nextPath);
    } catch {
      setErrorMessage("Network error while signing in. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const signupHref =
    nextPath && nextPath !== "/"
      ? `/signup?next=${encodeURIComponent(nextPath)}`
      : "/signup";

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="login-heading">
        <div className="auth-header">
          <span className="auth-kicker">Extension Africa DataCert</span>
          <h1 id="login-heading" className="auth-title">
            Sign in to your workspace
          </h1>
          <p className="auth-subtitle">
            Access your saved DQA audits, agent clearance workflows, and form
            checks.
          </p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {errorMessage && (
            <div className="inline-error-alert" role="alert">
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="auth-field">
            <label htmlFor="login-email" className="field-label">
              Email Address
            </label>
            <input
              id="login-email"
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
            <label htmlFor="login-password" className="field-label">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              className="saas-input"
              placeholder="Enter your password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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
            <span>{isSubmitting ? "Signing in..." : "Sign In"}</span>
          </button>
        </form>

        <div className="auth-footer">
          <span>New to DataCert? </span>
          <Link href={signupHref} className="auth-link">
            Create an account
          </Link>
        </div>
      </section>
    </main>
  );
}
