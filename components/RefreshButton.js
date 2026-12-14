"use client";

import { useEffect, useRef, useState } from "react";

const LIVE_PLATFORMS = [
  "kobotoolbox_api",
  "google_sheets",
  "google_forms",
  "zoho_sheet",
  "zoho_forms",
  "athena",
];

export function isLiveRun(run) {
  const platform = run?.source_config?.platform;
  return Boolean(platform && LIVE_PLATFORMS.includes(platform));
}

function timeAgo(value) {
  if (!value) return "";
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return "";
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? "" : "s"} ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * Manual "Refresh" for checks connected to a live source.
 * Kobo and Athena need a secret each time; it is sent once and never saved.
 */
export default function RefreshButton({ run, onRefreshed, onError, hideTimestamp = false }) {
  const [busy, setBusy] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [secretA, setSecretA] = useState("");
  const [secretB, setSecretB] = useState("");
  const [, forceTick] = useState(0);
  const dialogRef = useRef(null);
  const platform = run?.source_config?.platform;

  // Keep "x min ago" current
  useEffect(() => {
    const t = setInterval(() => forceTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (askOpen && !d.open) d.showModal();
    if (!askOpen && d.open) d.close();
  }, [askOpen]);

  if (!isLiveRun(run)) return null;

  const needsKobo = platform === "kobotoolbox_api";
  const needsAthena = platform === "athena";

  async function doRefresh(secrets = {}) {
    setBusy(true);
    try {
      const res = await fetch(`/api/dqa-runs/${run.id}/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(secrets),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.needs) {
          setAskOpen(true);
          return;
        }
        onError?.(data.error || "We couldn't refresh this check. Try again.");
        return;
      }
      setAskOpen(false);
      setSecretA("");
      setSecretB("");
      onRefreshed?.(data);
    } catch {
      onError?.("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleClick() {
    if (needsKobo || needsAthena) {
      setAskOpen(true);
    } else {
      doRefresh();
    }
  }

  function handleDialogSubmit(e) {
    e.preventDefault();
    if (needsKobo) doRefresh({ koboApiToken: secretA.trim() });
    else doRefresh({ athenaAccessKeyId: secretA.trim(), athenaSecretAccessKey: secretB.trim() });
  }

  const ago = timeAgo(run.last_synced_at);

  return (
    <div className="refresh-control no-print">
      {ago && !hideTimestamp && (
        <span className="refresh-ago tabular-nums" title={new Date(run.last_synced_at).toLocaleString()}>
          Last refreshed {ago}
        </span>
      )}
      <button
        type="button"
        className="secondary-btn refresh-btn"
        onClick={handleClick}
        disabled={busy}
        aria-busy={busy || undefined}
      >
        <svg
          className={busy ? "refresh-spin" : ""}
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="23 4 23 10 17 10" />
          <polyline points="1 20 1 14 7 14" />
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
        </svg>
        <span>{busy ? "Refreshing…" : "Refresh"}</span>
      </button>

      <dialog
        ref={dialogRef}
        className="app-dialog"
        aria-labelledby="refresh-dialog-title"
        onClose={() => setAskOpen(false)}
      >
        <form onSubmit={handleDialogSubmit} className="app-dialog-body">
          <h2 id="refresh-dialog-title" className="card-subheading">
            Refresh from {needsKobo ? "KoboToolbox" : "Amazon Athena"}
          </h2>
          {needsKobo ? (
            <div className="field-group">
              <label htmlFor="refresh-kobo-token" className="field-label">
                KoboToolbox API token
              </label>
              <input
                id="refresh-kobo-token"
                type="password"
                className="saas-input"
                autoComplete="off"
                value={secretA}
                onChange={(e) => setSecretA(e.target.value)}
                required
              />
            </div>
          ) : (
            <>
              <div className="field-group">
                <label htmlFor="refresh-aws-key" className="field-label">
                  AWS access key ID
                </label>
                <input
                  id="refresh-aws-key"
                  type="text"
                  className="saas-input"
                  autoComplete="off"
                  value={secretA}
                  onChange={(e) => setSecretA(e.target.value)}
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="refresh-aws-secret" className="field-label">
                  AWS secret access key
                </label>
                <input
                  id="refresh-aws-secret"
                  type="password"
                  className="saas-input"
                  autoComplete="off"
                  value={secretB}
                  onChange={(e) => setSecretB(e.target.value)}
                  required
                />
              </div>
            </>
          )}
          <p className="field-hint">Used for this refresh only. Not saved.</p>
          <div className="app-dialog-actions">
            <button type="button" className="neutral-btn" onClick={() => setAskOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary-cta" style={{ width: "auto" }} disabled={busy}>
              {busy ? "Refreshing…" : "Refresh now"}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
