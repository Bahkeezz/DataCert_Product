"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

const DIMENSIONS = [
  { key: "completeness", label: "Complete" },
  { key: "accuracy", label: "Accurate" },
  { key: "consistency", label: "Consistent" },
  { key: "validity", label: "Valid" },
  { key: "timeliness", label: "On time" },
  { key: "integrity", label: "Genuine" },
];

const GATE = {
  green: { label: "Passed", tone: "ok" },
  yellow: { label: "Needs Review", tone: "warn" },
  red: { label: "Not Ready", tone: "bad" },
};

const TABS = [
  { key: "all", label: "All Activity" },
  { key: "form", label: "Forms" },
  { key: "data", label: "Data Batches" },
  { key: "pay", label: "Payments" },
];

function greeting(name) {
  const hour = new Date().getHours();
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = String(name || "").trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

function n(value) {
  return Number(value || 0).toLocaleString();
}

function pct(value) {
  return `${Number(value).toFixed(1)}%`;
}

function timeAgo(value) {
  const t = new Date(value).getTime();
  if (!Number.isFinite(t)) return "";
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function Icon({ name, size = 22 }) {
  const p = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  if (name === "doc") {
    return (
      <svg {...p}>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <polyline points="14 3 14 8 19 8" />
        <line x1="9" y1="13" x2="15" y2="13" />
        <line x1="9" y1="17" x2="15" y2="17" />
      </svg>
    );
  }
  if (name === "db") {
    return (
      <svg {...p}>
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
        <path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6" />
      </svg>
    );
  }
  if (name === "card") {
    return (
      <svg {...p}>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <line x1="3" y1="10" x2="21" y2="10" />
        <line x1="7" y1="15" x2="10" y2="15" />
      </svg>
    );
  }
  if (name === "search") {
    return (
      <svg {...p}>
        <circle cx="11" cy="11" r="7" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </svg>
    );
  }
  if (name === "bars") {
    return (
      <svg {...p}>
        <line x1="6" y1="20" x2="6" y2="14" />
        <line x1="12" y1="20" x2="12" y2="8" />
        <line x1="18" y1="20" x2="18" y2="4" />
      </svg>
    );
  }
  if (name === "trend") {
    return (
      <svg {...p}>
        <polyline points="3 17 9 11 13 15 21 7" />
        <polyline points="15 7 21 7 21 13" />
      </svg>
    );
  }
  if (name === "arrow") {
    return (
      <svg {...p}>
        <line x1="5" y1="12" x2="19" y2="12" />
        <polyline points="13 6 19 12 13 18" />
      </svg>
    );
  }
  return (
    <svg {...p}>
      <polyline points="5 12 10 17 19 7" />
    </svg>
  );
}

function buildActivity(data) {
  if (!data) return [];
  const rows = [];
  for (const r of data.runs || []) {
    const gate = GATE[r.gate] || GATE.red;
    const fix = r.gate !== "green" && r.flagged > 0;
    rows.push({
      key: `d-${r.id}`,
      kind: "data",
      at: r.at,
      label: `Batch #${String(r.batch).padStart(3, "0")}`,
      name: r.name,
      size: `${n(r.rows)} rows`,
      result: `Score: ${pct(r.score)}`,
      badge: gate,
      action: fix ? `Fix ${n(r.flagged)} errors` : "View report",
      href: `/dqa-score?runId=${encodeURIComponent(r.id)}`,
    });
  }
  for (const f of data.forms || []) {
    const ok = f.status === "certified";
    rows.push({
      key: `f-${f.id}`,
      kind: "form",
      at: f.at,
      label: "Form Check",
      name: f.name,
      size: f.questions ? `${n(f.questions)} fields` : "—",
      result: ok ? "Verified" : `${n(f.issues)} issues`,
      badge: ok ? { label: "Passed", tone: "ok" } : { label: "Fix First", tone: "bad" },
      action: "View form",
      href: `/form-checker?id=${encodeURIComponent(f.id)}`,
    });
  }
  for (const p of data.payments || []) {
    rows.push({
      key: `p-${p.id}`,
      kind: "pay",
      at: p.at,
      label: "Payment",
      name: p.name,
      size: `${n(p.cleared + p.held)} agents`,
      result: `${n(p.cleared)} ready`,
      badge: p.approved ? { label: "Approved", tone: "ok" } : { label: "Pending", tone: "warn" },
      action: "Review payouts",
      href: `/clearance?runId=${encodeURIComponent(p.runId)}`,
    });
  }
  return rows.sort((a, b) => new Date(b.at) - new Date(a.at));
}

export default function HomeDashboard({ userName = "" }) {
  const [hello, setHello] = useState("Welcome");
  const [today, setToday] = useState("");
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    setHello(greeting(userName));
    setToday(new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }));
  }, [userName]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/home", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("failed"))))
      .then((d) => !cancelled && setData(d))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const activity = useMemo(() => buildActivity(data), [data]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activity
      .filter((a) => tab === "all" || a.kind === tab)
      .filter((a) => !q || `${a.label} ${a.name} ${a.badge.label}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [activity, tab, query]);

  const counts = data?.counts || {};
  const latest = data?.latest || null;
  const gate = latest ? GATE[latest.gate] || GATE.red : null;
  const dimScores = Object.fromEntries((latest?.dimensions || []).map((d) => [d.name, d.score]));
  const change = data?.weekChange;

  const cards = [
    {
      n: 1,
      title: "Check a Form",
      icon: "doc",
      text: "Validate survey questionnaires, logic, and field constraints.",
      stats: data
        ? [`${n(data.formsChecked)} forms checked`, data.lastFormAt ? `Last run ${timeAgo(data.lastFormAt)}` : "No runs yet"]
        : [],
      badge: counts.pendingForms > 0 ? { label: `${counts.pendingForms} Pending`, tone: "warn" } : null,
      cta: "Start form check",
      href: "/form-checker",
    },
    {
      n: 2,
      title: "Check Data",
      icon: "db",
      text: "Scan row-level records, detect errors, and score agent inputs.",
      stats: latest ? [`${n(latest.rows)} rows processed`, `${pct(latest.score)} score`] : data ? ["No data checked yet"] : [],
      badge: counts.liveSources > 0 ? { label: "Active", tone: "info" } : null,
      cta: "Run data verification",
      href: "/check-data",
    },
    {
      n: 3,
      title: "Approve Payments",
      icon: "card",
      text: "Review verified agents and release payments for passing rows.",
      stats: counts.paymentRunId
        ? [`${n(counts.readyAgents)} agents certified`, `${n(counts.sentBackAgents)} sent back`]
        : data
        ? ["No agents to review yet"]
        : [],
      badge: counts.readyAgents > 0 ? { label: `${counts.readyAgents} Ready`, tone: "ok" } : null,
      cta: "Review payouts",
      href: counts.paymentRunId ? `/clearance?runId=${encodeURIComponent(counts.paymentRunId)}` : "/clearance",
    },
  ];

  return (
    <div className="hd">
      <header className="hd-top">
        <div className="hd-top-text">
          <h1 className="hd-hello">
            {hello} <span aria-hidden="true">👋</span>
          </h1>
          <p className="hd-date">
            {today}
            {today && " • "}Quality Overview
          </p>
        </div>
        <label className="hd-search">
          <Icon name="search" size={18} />
          <span className="sr-only">Search recent checks</span>
          <input
            type="search"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </header>

      <div className="hd-body">
        <section className="hd-hero" aria-labelledby="hd-hero-title">
          <div className="hd-hero-copy">
            <h2 id="hd-hero-title" className="hd-hero-title">
              Check the data. Fix the errors. Pay the right agents.
            </h2>
            <p className="hd-hero-text">
              DataCert scores every survey row, tells agents what to correct, and shows which
              agents are ready to be paid.
            </p>
            {data && (
              <span className="hd-hero-stat">
                <Icon name="bars" size={16} />
                {data.month.rows > 0 ? (
                  <>
                    {n(data.month.rows)} survey rows scored this month
                    {data.month.cleanPct != null && (
                      <>
                        <span className="hd-dot" aria-hidden="true">•</span>
                        {pct(data.month.cleanPct)} average verification rate
                      </>
                    )}
                  </>
                ) : (
                  "No survey rows scored this month yet"
                )}
              </span>
            )}
          </div>

          <div className="hd-score">
            <div className="hd-score-top">
              <span className="hd-score-label">Quality score</span>
              {gate && <span className={`hd-pill hd-pill-${gate.tone}`}>{gate.label}</span>}
            </div>
            <div className="hd-score-row">
              <span className="hd-score-value tabular-nums">{latest ? pct(latest.score) : "—"}</span>
              {change != null && change !== 0 && (
                <span className={`hd-trend ${change < 0 ? "hd-trend-down" : ""}`}>
                  <Icon name="trend" size={30} />
                  <span>
                    {change > 0 ? "+" : ""}
                    {change.toFixed(1)}% this week
                  </span>
                </span>
              )}
            </div>
            <div className="hd-score-chips">
              {DIMENSIONS.map((d) => (
                <span key={d.key} className="hd-chip">
                  <Icon name="check" size={14} />
                  {d.label}
                  {dimScores[d.key] != null && ` ${Math.round(dimScores[d.key])}%`}
                </span>
              ))}
            </div>
            {latest?.id && (
              <div className="hd-score-foot">
                <Link
                  href={`/dqa-score?runId=${encodeURIComponent(latest.id)}`}
                  className="hd-score-cta"
                >
                  View full report →
                </Link>
              </div>
            )}
          </div>
        </section>

        <h2 className="hd-ask">What would you like to do today?</h2>

        <div className="hd-cards">
          {cards.map((c) => (
            <Link key={c.n} href={c.href} className="hd-card">
              <div className="hd-card-top">
                <span className="hd-card-icon">
                  <Icon name={c.icon} />
                </span>
                {c.badge && <span className={`hd-pill hd-pill-${c.badge.tone}`}>{c.badge.label}</span>}
              </div>
              <h3 className="hd-card-title">
                {c.n}. {c.title}
              </h3>
              <p className="hd-card-text">{c.text}</p>
              <p className="hd-card-stats">
                {c.stats.map((s, i) => (
                  <span key={s}>
                    {i > 0 && <span className="hd-dot" aria-hidden="true">•</span>}
                    {s}
                  </span>
                ))}
              </p>
              <span className="hd-card-cta">
                {c.cta} <Icon name="arrow" size={18} />
              </span>
            </Link>
          ))}
        </div>

        <section className="hd-activity" aria-labelledby="hd-activity-title">
          <div className="hd-activity-head">
            <h2 id="hd-activity-title" className="hd-activity-title">
              Recent Checks &amp; Activities
            </h2>
            <div className="hd-tabs" role="tablist" aria-label="Filter activity">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  className={`hd-tab ${tab === t.key ? "hd-tab-active" : ""}`}
                  onClick={() => setTab(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {!data && !failed && <p className="hd-empty">Loading…</p>}
          {failed && <p className="hd-empty">Couldn&apos;t load your activity. Refresh to try again.</p>}
          {data && shown.length === 0 && (
            <p className="hd-empty">{query ? "Nothing matches your search." : "No activity yet."}</p>
          )}

          {shown.length > 0 && (
            <ul className="hd-rows">
              {shown.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className="hd-row">
                    <span className="hd-cell hd-cell-label">{a.label}</span>
                    <span className="hd-cell hd-cell-name">{a.name}</span>
                    <span className="hd-cell hd-cell-size tabular-nums">{a.size}</span>
                    <span className="hd-cell hd-cell-result tabular-nums">{a.result}</span>
                    <span className="hd-cell hd-cell-badge">
                      <span className={`hd-pill hd-pill-${a.badge.tone}`}>{a.badge.label}</span>
                    </span>
                    <span className="hd-cell hd-cell-action">{a.action} →</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
