"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ADMIN_AREAS } from "../lib/geo/admin-areas";
import { COUNTRIES, normalisePlace } from "../lib/geo/countries";
import { loadAuditDraft } from "../lib/draft-storage";
import { downloadCsv } from "../lib/report-utils";

const CHECK = (
  <svg className="chip-check" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const CONFIDENCE = {
  sure: { cls: "high", label: "Sure" },
  check: { cls: "med", label: "Check" },
  none: { cls: "none", label: "Couldn't match" },
};

const fmtInt = (n) => Number(n || 0).toLocaleString("en-GB");

function itemKey(col, item) {
  return `${col.kind}\u0000${col.column}\u0000${item.find}`;
}

function showSpaces(value) {
  return String(value).replace(/^ +| +$/g, (m) => "␣".repeat(m.length)).replace(/ {2,}/g, (m) => "␣".repeat(m.length));
}

// A few words on why we suggest the change
function whyText(kind, item) {
  const find = String(item.find);
  const to = String(item.replace || "");
  if (item.note) return item.note;
  if (kind === "spaces") return "Extra spaces";
  if (kind === "phone_foreign") return "Number from another country";
  if (kind === "phone") {
    const digits = find.replace(/\D/g, "");
    if (/[eE]\+?\d/.test(find)) return "Excel changed the number";
    if (find.trim().startsWith("+") || (digits.length > 11 && !digits.startsWith("0"))) return "Has the country code";
    if (/[\s().-]/.test(find)) return "Spaces or dashes inside";
    if (!digits.startsWith("0")) return "Leading 0 dropped";
    return "Written differently";
  }
  if (kind === "date") {
    if (/^\d{5}/.test(find)) return "Excel date number";
    if (/^\d{4}[/.]/.test(find)) return "Year/month/day";
    if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(find)) {
      const [a, b] = find.split(/[/.-]/).map(Number);
      return a <= 12 && b > 12 ? "Month/day/year" : "Day/month/year";
    }
    return "Written in words";
  }
  if (!to) return "";
  if (find.replace(/\s+/g, " ").trim() === to) return "Extra spaces";
  if (find.trim().toLowerCase() === to.toLowerCase()) return "Capital letters";
  if (kind === "category") return "Short form";
  if (normalisePlace(find) === normalisePlace(to)) return "Extra word or spelling";
  return item.confidence === "sure" ? "Typing error" : "Close match";
}

function optionsFor(col, item) {
  if (item.options) return item.options;
  const cc = item.country;
  if (!cc || !ADMIN_AREAS[cc]) return [];
  if (col.kind === "place_l1") return Object.keys(ADMIN_AREAS[cc]);
  if (col.kind === "place_l2") {
    if (item.state && ADMIN_AREAS[cc][item.state]) return ADMIN_AREAS[cc][item.state];
    return Object.values(ADMIN_AREAS[cc]).flat().sort();
  }
  return [];
}

function pickLabel(col, item) {
  const c = COUNTRIES[item.country];
  if (col.kind === "place_l1") return `Choose a ${c ? c.level1.toLowerCase() : "state"}…`;
  if (col.kind === "place_l2") return `Choose ${c?.level2 === "LGA" ? "an LGA" : `a ${c ? c.level2.toLowerCase() : "LGA"}`}…`;
  return "Choose…";
}

function toInternational(local, cc) {
  const c = COUNTRIES[cc];
  if (!c || !/^0\d+$/.test(local)) return local;
  return `+${c.dialCode}${local.slice(1)}`;
}

export default function CleanupGuide({ run, onApplied, onError }) {
  const mapping = run?.column_mapping || {};
  const cleanup = mapping.cleanup;
  const columns = useMemo(
    () =>
      Array.isArray(cleanup?.columns)
        ? [...cleanup.columns].sort((a, b) => (b.values || 0) - (a.values || 0) || (b.rows || 0) - (a.rows || 0))
        : [],
    [cleanup]
  );
  const history = Array.isArray(mapping.cleanup_log) ? mapping.cleanup_log : [];
  const savedRules = Array.isArray(mapping.cleanup_rules) ? mapping.cleanup_rules : [];
  const platform = run?.source_config?.platform || "";
  const isLive = Boolean(run?.source_config?.platform);

  const [open, setOpen] = useState(() => new Set());
  const [edits, setEdits] = useState({}); // key -> { replace, on }
  const [phoneStyle, setPhoneStyle] = useState("local");
  const [colOff, setColOff] = useState({}); // whole-column fixes switched off
  const [busy, setBusy] = useState("");
  const [ask, setAsk] = useState(null); // { action, needs }
  const [askFile, setAskFile] = useState(null);
  const [secretA, setSecretA] = useState("");
  const [secretB, setSecretB] = useState("");
  const [askError, setAskError] = useState("");
  const dialogRef = useRef(null);

  // Reset choices when the check changes
  useEffect(() => {
    setEdits({});
    setColOff({});
    setOpen(new Set());
  }, [run?.id, columns]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (ask && !d.open) d.showModal();
    if (!ask && d.open) d.close();
  }, [ask]);

  // Phones, dates and extra spaces follow one rule, so they can be fixed for the
  // whole column at once (the list shows examples and lets you keep any value as it is)
  const transformOf = (col) =>
    col.kind === "phone"
      ? phoneStyle === "international"
        ? "phone_intl"
        : "phone_local"
      : col.kind === "date"
        ? "date_iso"
        : col.kind === "spaces"
          ? "spaces"
          : null;
  const colKeyOf = (col) => `${col.kind}|${col.column}`;
  const wholeOn = (col) => Boolean(transformOf(col)) && !colOff[colKeyOf(col)];

  const stateOf = (col, item) => {
    const e = edits[itemKey(col, item)];
    let replace = e?.replace ?? item.replace ?? "";
    if (e?.replace === undefined && col.kind === "phone" && phoneStyle === "international") {
      replace = toInternational(replace, item.country);
    }
    const on = e?.on ?? (wholeOn(col) || (item.confidence === "sure" && replace !== ""));
    return { replace, on: on && replace !== "", edited: e?.replace !== undefined };
  };

  const plan = useMemo(() => {
    const rules = [];
    let fixes = 0;
    let rows = 0;
    for (const col of columns) {
      if (wholeOn(col)) {
        rules.push({ column: col.column, transform: transformOf(col) });
        let keptValues = 0;
        let keptRows = 0;
        for (const item of col.items) {
          const s = stateOf(col, item);
          if (!s.on) {
            rules.push({ column: col.column, find: item.find, replace: item.find });
            keptValues += 1;
            keptRows += item.rows;
          } else if (s.edited) {
            rules.push({ column: col.column, find: item.find, replace: s.replace });
          }
        }
        fixes += Math.max(0, col.values - keptValues);
        rows += Math.max(0, col.rows - keptRows);
        continue;
      }
      for (const item of col.items) {
        const s = stateOf(col, item);
        if (s.on && s.replace !== item.find) {
          rules.push({ column: col.column, find: item.find, replace: s.replace });
          fixes += 1;
          rows += item.rows;
        }
      }
    }
    return { rules, fixes, rows };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, edits, phoneStyle, colOff]);
  const selected = { length: plan.fixes };
  const selectedRows = plan.rows;

  function setItem(col, item, patch) {
    const key = itemKey(col, item);
    setEdits((prev) => {
      const cur = prev[key] || {};
      return { ...prev, [key]: { ...cur, ...patch } };
    });
  }

  function toggleCol(col) {
    const k = `${col.kind}|${col.column}`;
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }

  function downloadList() {
    const rows = [];
    for (const col of columns) {
      for (const item of col.items) {
        const s = stateOf(col, item);
        rows.push([
          col.column,
          item.find,
          s.replace,
          item.rows,
          CONFIDENCE[item.confidence]?.label || "",
          s.on ? "Yes" : "No",
        ]);
      }
    }
    const base = String(mapping.file_name || run.project_name || "data").replace(/\.(csv|xlsx|xls)$/i, "");
    downloadCsv(`${base}-replacement-list.csv`, ["Column", "Found", "Replace with", "Rows", "How sure", "Use"], rows);
  }

  async function send(action, extra = {}) {
    const rules = plan.rules;
    const fd = new FormData();
    fd.append("action", action);
    fd.append("rules", JSON.stringify(rules));
    if (extra.file) fd.append("file", extra.file);
    for (const [k, v] of Object.entries(extra.secrets || {})) fd.append(k, v);

    setBusy(action);
    try {
      const res = await fetch(`/api/dqa-runs/${run.id}/cleanup`, { method: "POST", body: fd });
      if (action === "download" && res.ok) {
        const blob = await res.blob();
        const cd = res.headers.get("Content-Disposition") || "";
        const name = (cd.match(/filename="([^"]+)"/) || [])[1] || "cleaned.csv";
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        URL.revokeObjectURL(url);
        setAsk(null);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.needs) {
          setAskError(extra.file || extra.secrets ? data.error || "" : "");
          setAsk({ action, needs: data.needs });
          return;
        }
        if (ask) setAskError(data.error || "Something went wrong. Try again.");
        else onError?.(data.error || "We couldn't apply the fixes. Try again.");
        return;
      }
      setAsk(null);
      setEdits({});
      onApplied?.(data);
    } catch {
      onError?.("We couldn't reach DataCert. Check your internet connection and try again.");
    } finally {
      setBusy("");
    }
  }

  async function start(action) {
    setAskError("");
    setAskFile(null);
    setSecretA("");
    setSecretB("");
    if (isLive) {
      if (platform === "kobotoolbox_api") return setAsk({ action, needs: "kobo" });
      if (platform === "athena") return setAsk({ action, needs: "athena" });
      return send(action);
    }
    // Uploaded file: reuse the copy saved in this browser at upload, if it is the same file
    try {
      const draft = await loadAuditDraft();
      if (draft?.file && draft.file.name === mapping.file_name) {
        return send(action, { file: draft.file });
      }
    } catch {
      /* fall through to asking */
    }
    setAsk({ action, needs: "file" });
  }

  function submitAsk(e) {
    e.preventDefault();
    if (!ask) return;
    if (ask.needs === "file") {
      if (!askFile) return setAskError("Choose the file first.");
      return send(ask.action, { file: askFile });
    }
    if (ask.needs === "kobo") return send(ask.action, { secrets: { koboApiToken: secretA.trim() } });
    return send(ask.action, {
      secrets: { athenaAccessKeyId: secretA.trim(), athenaSecretAccessKey: secretB.trim() },
    });
  }

  if (!cleanup) {
    return (
      <section className="saas-card cg-empty">
        <p>Refresh or upload this check again to see the clean-up guide.</p>
      </section>
    );
  }

  const maxValues = Math.max(1, ...columns.map((c) => c.values || 0));

  return (
    <div className="cg-wrap">
      <div className="cg-summary">
        <div className="cg-summary-top">
          <div className="cg-summary-headline">
            <strong className="cg-big tabular-nums">
              {Number(cleanup.pct_rows || 0).toFixed(1)}%
            </strong>
            <span className="cg-summary-lead">of rows need text/format cleanup</span>
            <span className="cg-summary-note">· Doesn&apos;t affect scores or payments</span>
          </div>
          <span className="cg-note">✓ Original file is never changed</span>
        </div>

        <div className="cg-bar no-print">
          <span className="cg-bar-count tabular-nums">
            <strong>{fmtInt(selected.length)}</strong> fixes selected ·{" "}
            <strong>{fmtInt(selectedRows)}</strong> rows
          </span>
          <span className="cg-spacer" />
          <button
            type="button"
            className="neutral-btn"
            onClick={downloadList}
            disabled={columns.length === 0}
          >
            Download replacement list
          </button>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => start("download")}
            disabled={Boolean(busy) || (selected.length === 0 && savedRules.length === 0)}
          >
            {busy === "download" ? "Preparing…" : "Download cleaned file"}
          </button>
          <button
            type="button"
            className="btn-primary-cta"
            style={{ width: "auto" }}
            onClick={() => start("apply")}
            disabled={Boolean(busy) || selected.length === 0}
          >
            {busy === "apply" ? "Applying…" : "Apply fixes and re-score"}
          </button>
        </div>
      </div>

      {columns.length === 0 ? (
        <section className="saas-card cg-empty">
          <p>Nothing to clean. Names, phone numbers and dates look tidy.</p>
        </section>
      ) : (
        <>
          <div className="cg-start">Start here</div>
          {columns.map((col, idx) => {
            const k = `${col.kind}|${col.column}`;
            const isOpen = open.has(k);
            const unmatched = col.items.filter((i) => i.confidence === "none").length;
            return (
              <div key={k} className={`cg-col ${isOpen ? "open" : ""}`}>
                <button
                  type="button"
                  className="cg-col-head"
                  aria-expanded={isOpen}
                  onClick={() => toggleCol(col)}
                >
                  <span className="cg-rank">{idx + 1}</span>
                  <span className="cg-name">
                    {col.column}
                    <small>
                      {col.label}
                      {unmatched > 0 && <span className="cg-unmatched"> · {unmatched} couldn't match</span>}
                    </small>
                  </span>
                  <span className="cg-meter" aria-hidden="true">
                    <i
                      style={{
                        width: `${((col.values || 0) / maxValues) * 100}%`,
                        minWidth: col.values > 0 ? "4px" : 0,
                      }}
                    />
                  </span>
                  <span className="cg-count tabular-nums">
                    <strong>{fmtInt(col.values)}</strong> {col.values === 1 ? "value" : "values"} · {fmtInt(col.rows)}{" "}
                    {col.rows === 1 ? "row" : "rows"}
                  </span>
                  <svg className="cg-caret" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>

                {isOpen && (
                  <div className="cg-body">
                    {transformOf(col) && (
                      <div className="cg-opt">
                        <button
                          type="button"
                          className="toggle"
                          role="switch"
                          aria-checked={wholeOn(col)}
                          aria-labelledby={`cg-all-${idx}`}
                          onClick={() =>
                            setColOff((prev) => ({ ...prev, [colKeyOf(col)]: !prev[colKeyOf(col)] }))
                          }
                        />
                        <span id={`cg-all-${idx}`}>
                          <strong>Fix all {fmtInt(col.values)} {col.values === 1 ? "value" : "values"}</strong>
                          {wholeOn(col) && " · switch off any below to keep it as it is"}
                        </span>
                      </div>
                    )}
                    {col.kind === "phone" && (
                      <div className="cg-opt">
                        <strong>Write phone numbers as</strong>
                        <div className="chips" role="radiogroup" aria-label="Phone format">
                          {[
                            ["local", "Local (0803…)"],
                            ["international", "International (+234…)"],
                          ].map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              role="radio"
                              aria-checked={phoneStyle === key}
                              className={`chip ${phoneStyle === key ? "chip-on" : ""}`}
                              onClick={() => setPhoneStyle(key)}
                            >
                              {phoneStyle === key && CHECK}
                              <span>{label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="table-scroll-wrap cg-scroll">
                      <table className="cg-table">
                        <thead>
                          <tr>
                            <th scope="col">Found</th>
                            <th scope="col" className="num">Rows</th>
                            <th scope="col" aria-hidden="true"></th>
                            <th scope="col">Replace with</th>
                            <th scope="col">How sure</th>
                            <th scope="col">Use</th>
                          </tr>
                        </thead>
                        <tbody>
                          {col.items.map((item) => {
                            const s = stateOf(col, item);
                            const conf = CONFIDENCE[item.confidence] || CONFIDENCE.check;
                            const opts = optionsFor(col, item);
                            const usePicker = item.confidence === "none" && opts.length > 0;
                            const label = `Replace ${item.find} with`;
                            return (
                              <tr key={item.find}>
                                <td>
                                  <span className="found">{showSpaces(item.find)}</span>
                                </td>
                                <td className="num tabular-nums">{fmtInt(item.rows)}</td>
                                <td className="arrow" aria-hidden="true">→</td>
                                <td>
                                  {usePicker ? (
                                    <select
                                      aria-label={label}
                                      value={s.replace}
                                      onChange={(e) =>
                                        setItem(col, item, { replace: e.target.value, on: Boolean(e.target.value) })
                                      }
                                    >
                                      <option value="">{pickLabel(col, item)}</option>
                                      {opts.map((o) => (
                                        <option key={o} value={o}>
                                          {o}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      type="text"
                                      aria-label={label}
                                      value={s.replace}
                                      onChange={(e) => setItem(col, item, { replace: e.target.value })}
                                    />
                                  )}
                                  {whyText(col.kind, { ...item, replace: s.replace }) && (
                                    <div className="why">{whyText(col.kind, { ...item, replace: s.replace })}</div>
                                  )}
                                </td>
                                <td>
                                  <span className={`conf ${conf.cls}`}>
                                    <i aria-hidden="true" />
                                    {conf.label}
                                  </span>
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="toggle"
                                    role="switch"
                                    aria-checked={s.on}
                                    aria-label={`Use fix for ${item.find}`}
                                    disabled={!s.replace}
                                    onClick={() => setItem(col, item, { on: !s.on, replace: s.replace })}
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {col.truncated && (
                      <p className="why">
                        Showing {fmtInt(col.items.length)} of {fmtInt(col.values)} values.
                        {wholeOn(col) ? " The rest are fixed the same way." : ""}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </>
      )}

      {history.length > 0 && (
        <section className="cg-history" aria-label="Fix history">
          <h3>Fix history</h3>
          <ul>
            {[...history].reverse().map((h, i) => (
              <li key={`${h.at}-${i}`}>
                <span className="tabular-nums">
                  {new Date(h.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
                </span>
                <span>{h.by}</span>
                <span>
                  {fmtInt(h.fixes)} {h.fixes === 1 ? "fix" : "fixes"}
                  {Array.isArray(h.columns) && h.columns.length > 0 ? ` in ${h.columns.join(", ")}` : ""}
                </span>
              </li>
            ))}
          </ul>
          <p className="why">Applied fixes stay with this check and are used again when you refresh.</p>
        </section>
      )}

      <dialog
        ref={dialogRef}
        className="app-dialog"
        aria-labelledby="cg-dialog-title"
        onClose={() => setAsk(null)}
      >
        <form onSubmit={submitAsk} className="app-dialog-body">
          <h2 id="cg-dialog-title" className="card-subheading">
            {ask?.needs === "file"
              ? "Choose the original file"
              : ask?.needs === "kobo"
                ? "KoboToolbox API token"
                : "AWS access keys"}
          </h2>
          {ask?.needs === "file" && (
            <div className="field-group">
              <label htmlFor="cg-file" className="field-label">
                {mapping.file_name || "Original file"}
              </label>
              <input
                id="cg-file"
                type="file"
                accept=".csv,.xlsx"
                className="saas-input"
                onChange={(e) => setAskFile(e.target.files?.[0] || null)}
              />
            </div>
          )}
          {ask?.needs === "kobo" && (
            <div className="field-group">
              <label htmlFor="cg-kobo" className="field-label">API token</label>
              <input
                id="cg-kobo"
                type="password"
                className="saas-input"
                autoComplete="off"
                value={secretA}
                onChange={(e) => setSecretA(e.target.value)}
                required
              />
            </div>
          )}
          {ask?.needs === "athena" && (
            <>
              <div className="field-group">
                <label htmlFor="cg-aws-key" className="field-label">AWS access key ID</label>
                <input id="cg-aws-key" type="text" className="saas-input" autoComplete="off" value={secretA} onChange={(e) => setSecretA(e.target.value)} required />
              </div>
              <div className="field-group">
                <label htmlFor="cg-aws-secret" className="field-label">AWS secret access key</label>
                <input id="cg-aws-secret" type="password" className="saas-input" autoComplete="off" value={secretB} onChange={(e) => setSecretB(e.target.value)} required />
              </div>
            </>
          )}
          {ask?.needs !== "file" && <p className="field-hint">Used once. Not saved.</p>}
          {askError && (
            <p className="field-error" role="alert">
              {askError}
            </p>
          )}
          <div className="app-dialog-actions">
            <button type="button" className="neutral-btn" onClick={() => setAsk(null)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary-cta" style={{ width: "auto" }} disabled={Boolean(busy)}>
              {busy ? "Working…" : ask?.action === "download" ? "Download" : "Apply fixes"}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
