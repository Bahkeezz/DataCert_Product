"use client";

import { useState } from "react";
import { PasswordField } from "./AuthSplitShell";

function Notice({ notice }) {
  if (!notice) return null;
  return (
    <div
      className={notice.ok ? "account-saved" : "inline-error-alert"}
      role={notice.ok ? "status" : "alert"}
    >
      <span>{notice.text}</span>
    </div>
  );
}

export default function AccountView({ user }) {
  const [name, setName] = useState(user.name || "");
  const [savedName, setSavedName] = useState(user.name || "");
  const [nameBusy, setNameBusy] = useState(false);
  const [nameNotice, setNameNotice] = useState(null);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwNotice, setPwNotice] = useState(null);

  const [signingOut, setSigningOut] = useState(false);

  async function saveName(event) {
    event.preventDefault();
    setNameNotice(null);
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setNameNotice({ ok: false, text: "Enter your full name." });
      return;
    }
    setNameBusy(true);
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNameNotice({ ok: false, text: data.error || "Couldn't save. Please try again." });
        return;
      }
      setName(data.user.name);
      setSavedName(data.user.name);
      setNameNotice({ ok: true, text: "✓ Saved" });
      // Refresh so the menu shows the new name.
      window.location.reload();
    } catch {
      setNameNotice({ ok: false, text: "We couldn't reach DataCert. Try again." });
    } finally {
      setNameBusy(false);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    setPwNotice(null);
    if (!current) {
      setPwNotice({ ok: false, text: "Enter your current password." });
      return;
    }
    if (next.length < 8) {
      setPwNotice({ ok: false, text: "New password must be at least 8 characters long." });
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPwNotice({ ok: false, text: data.error || "Couldn't save. Please try again." });
        return;
      }
      setCurrent("");
      setNext("");
      setPwNotice({ ok: true, text: "✓ Password changed" });
    } catch {
      setPwNotice({ ok: false, text: "We couldn't reach DataCert. Try again." });
    } finally {
      setPwBusy(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.assign("/");
    }
  }

  return (
    <main id="main-content" className="account-page" tabIndex={-1}>
      <h1 className="page-heading">Account</h1>

      <section className="saas-card account-card" aria-labelledby="acc-profile">
        <h2 id="acc-profile" className="account-card-title">Profile</h2>
        <form className="account-form" onSubmit={saveName} noValidate>
          <Notice notice={nameNotice} />
          <div className="auth-field">
            <label htmlFor="acc-name" className="field-label">Full name</label>
            <input
              id="acc-name"
              type="text"
              className="saas-input"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={nameBusy}
            />
          </div>
          <div className="auth-field">
            <label htmlFor="acc-email" className="field-label">Email address</label>
            <input id="acc-email" type="email" className="saas-input" value={user.email} readOnly disabled />
          </div>
          <div className="account-actions">
            <button
              type="submit"
              className="btn-primary-cta"
              disabled={nameBusy || name.trim() === savedName}
            >
              {nameBusy ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </section>

      <section className="saas-card account-card" aria-labelledby="acc-password">
        <h2 id="acc-password" className="account-card-title">Password</h2>
        <form className="account-form" onSubmit={changePassword} noValidate>
          <Notice notice={pwNotice} />
          <PasswordField
            id="acc-current"
            label="Current password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            disabled={pwBusy}
          />
          <PasswordField
            id="acc-new"
            label="New password"
            placeholder="At least 8 characters"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            disabled={pwBusy}
          />
          <div className="account-actions">
            <button type="submit" className="btn-primary-cta" disabled={pwBusy || !current || !next}>
              {pwBusy ? "Saving…" : "Change password"}
            </button>
          </div>
        </form>
      </section>

      <div className="account-signout">
        <button type="button" className="neutral-btn" onClick={signOut} disabled={signingOut}>
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </main>
  );
}
