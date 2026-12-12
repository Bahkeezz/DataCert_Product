"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import AuthSplitShell, { PasswordField } from "../../components/AuthSplitShell";

function sanitizeNextPath(raw) {
  if (!raw || typeof raw !== "string") return "/";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw.startsWith("/login") || raw.startsWith("/signup")) return "/";
  return raw;
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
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
          remember,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(
          data.error || "That email and password don't match. Check them and try again."
        );
        return;
      }

      window.location.assign(nextPath);
    } catch {
      setErrorMessage("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const signupHref =
    nextPath && nextPath !== "/"
      ? `/signup?next=${encodeURIComponent(nextPath)}`
      : "/signup";

  return (
    <AuthSplitShell
      kicker="Welcome back"
      headingId="login-heading"
      title="Sign in to DataCert"
      footerPrompt="New to DataCert?"
      footerLinkText="Create an account"
      footerLinkHref={signupHref}
    >
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {errorMessage && (
          <div className="inline-error-alert" role="alert">
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="auth-field">
          <label htmlFor="login-email" className="field-label">
            Email address
          </label>
          <input
            id="login-email"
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

        <PasswordField
          id="login-password"
          label="Password"
          placeholder="Enter your password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={isSubmitting}
        />

        <div className="auth-options-row">
          <label className="auth-check">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              disabled={isSubmitting}
            />
            <span>Keep me signed in</span>
          </label>
          <Link href="/forgot-password" className="auth-link">
            Forgot password?
          </Link>
        </div>

        <div className="auth-submit-row">
          <button
            type="submit"
            className="btn-primary-cta"
            disabled={isSubmitting}
          >
            {isSubmitting && <span className="spinner" aria-hidden="true" />}
            <span>{isSubmitting ? "Signing in…" : "Sign in"}</span>
          </button>
        </div>
      </form>
    </AuthSplitShell>
  );
}
