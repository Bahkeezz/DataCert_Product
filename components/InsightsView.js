"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { COUNTRIES } from "../lib/geo/countries";
import { agentStatus, STATUS_LABELS } from "../lib/agent-status";

const AreaMap = dynamic(() => import("./AreaMap"), {
  ssr: false,
  loading: () => <div className="area-map area-map-loading">Loading map…</div>,
});

const FEW = 5; // areas with fewer agents are shown but not ranked
const SEQ = ["#D3E8DA", "#A3CDB2", "#6FAE88", "#3A8A5F", "#185C3A"]; // forest, light -> dark
const FEWFILL = "#CBD5E1";
const ISEQ = ["#FFF7E6", "#FDE3B0", "#F8C36B", "#E0A526", "#B45309"]; // amber, light -> dark
const IBINS = [2, 4, 7, 10];

const ISSUE_DIMENSIONS = [
  { key: "completeness", label: "Missing answers" },
  { key: "integrity", label: "Duplicates" },
  { key: "validity", label: "Wrong values" },
  { key: "consistency", label: "Answers that don't add up" },
  { key: "timeliness", label: "Interview timing" },
  { key: "accuracy", label: "GPS and location" },
];

const PILL = {
  ready: "cleared",
  review: "pending_review",
  back: "return_to_field",
};

const fmtPct = (v) => `${(Math.round(v * 10) / 10).toFixed(1)}%`;
const fmtInt = (v) => Number(v || 0).toLocaleString("en-GB");
const plural = (n, one, many) => `${fmtInt(n)} ${n === 1 ? one : many}`;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

function levelWords(cc, which) {
  const c = COUNTRIES[cc];
  if (!c) return which === 1 ? { one: "State", many: "States" } : { one: "LGA", many: "LGAs" };
  return which === 1
    ? { one: c.level1, many: c.level1Plural }
    : { one: c.level2, many: c.level2Plural };
}

const lower = (w) => (w === "LGA" || w === "LGAs" ? w : w.toLowerCase());

function emptySummary() {
  return { n: 0, ready: 0, review: 0, back: 0, scoreSum: 0, responses: 0, passed: 0, issues: {} };
}

function finish(sm) {
  return {
    ...sm,
    avg: sm.n ? sm.scoreSum / sm.n : 0,
    passAgents: sm.n ? (sm.ready / sm.n) * 100 : 0,
    passResponses: sm.responses ? (sm.passed / sm.responses) * 100 : 0,
  };
}

/* A small floating tooltip that follows the pointer. It keeps its own state so
   moving the mouse doesn't redraw the whole page. */
const TipLayer = forwardRef(function TipLayer(_, ref) {
  const [tip, setTip] = useState(null);
  useImperativeHandle(
    ref,
    () => ({
      show: (e, content) => setTip({ x: e.clientX, y: e.clientY, content }),
      move: (e) => setTip((t) => (t ? { ...t, x: e.clientX, y: e.clientY } : t)),
      hide: () => setTip(null),
    }),
    []
  );
  if (!tip) return null;
  return (
    <div
      className="ins-tip"
      role="tooltip"
      style={{
        left: Math.max(8, Math.min(tip.x + 14, window.innerWidth - 280)),
        top: tip.y + 14,
      }}
    >
      {tip.content}
    </div>
  );
});

export default function InsightsView({ run, agents, flaggedRows, dimensions, passMark = 95, initialScope = null }) {
  const mapping = run?.column_mapping || {};
  const areas = useMemo(() => (Array.isArray(mapping.areas) ? mapping.areas : []), [mapping.areas]);
  const rowAreas = useMemo(
    () => (Array.isArray(mapping.row_areas) ? mapping.row_areas : []),
    [mapping.row_areas]
  );
  const hasAgents = agents.length > 0 && mapping.has_mapped_agents !== false;

  const [S, setS] = useState(() => ({ country: "ALL", state: null, lga: null, ...(initialScope || {}) }));
  const [basis, setBasis] = useState(hasAgents ? "agents" : "responses");
  const [tableView, setTableView] = useState(false);
  const tipRef = useRef(null);
  const show = useCallback((e, content) => tipRef.current?.show(e, content), []);
  const move = useCallback((e) => tipRef.current?.move(e), []);
  const hide = useCallback(() => tipRef.current?.hide(), []);

  useEffect(() => {
    setS({ country: "ALL", state: null, lga: null, ...(initialScope || {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.id]);
  useEffect(() => {
    if (!hasAgents) setBasis("responses");
  }, [hasAgents]);

  const issueDims = useMemo(() => {
    const applicable = new Set(
      (dimensions || []).filter((d) => d.is_applicable).map((d) => d.dimension_name)
    );
    return ISSUE_DIMENSIONS.filter((d) => applicable.size === 0 || applicable.has(d.key));
  }, [dimensions]);

  /* ---- Per-row and per-agent facts ---- */
  const facts = useMemo(() => {
    const LEGACY_REMOVED_CODES = new Set(["BACK_TO_BACK", "IMPOSSIBLE_TRAVEL"]);
    const open = flaggedRows.filter(
      (f) => f.resolution_status === "open" && !LEGACY_REMOVED_CODES.has(f.error_code)
    );
    const rowDims = new Map(); // row_number -> Set(dimension)
    const agentOpen = new Map(); // agent_id -> { count, integrity, dims: {dim: Set(rows)}, rows:Set }
    for (const f of open) {
      if (!rowDims.has(f.row_number)) rowDims.set(f.row_number, new Set());
      rowDims.get(f.row_number).add(f.dimension_name);
      const id = f.agent_id || "Dataset";
      if (!agentOpen.has(id)) agentOpen.set(id, { count: 0, integrity: false, dims: {}, rows: new Set() });
      const a = agentOpen.get(id);
      a.count += 1;
      a.rows.add(f.row_number);
      if (f.dimension_name === "integrity") a.integrity = true;
      if (!a.dims[f.dimension_name]) a.dims[f.dimension_name] = new Set();
      a.dims[f.dimension_name].add(f.row_number);
    }

    // Rows per area
    const perArea = areas.map(() => ({ responses: 0, passed: 0, issues: {} }));
    let unplaced = 0;
    for (let r = 0; r < rowAreas.length; r++) {
      const idx = rowAreas[r];
      if (idx === -1 || idx === undefined || !perArea[idx]) {
        unplaced += 1;
        continue;
      }
      const pa = perArea[idx];
      pa.responses += 1;
      const dims = rowDims.get(r + 2);
      if (!dims) pa.passed += 1;
      else for (const d of dims) pa.issues[d] = (pa.issues[d] || 0) + 1;
    }

    const agentList = agents.map((a) => {
      const o = agentOpen.get(a.agent_id) || { count: 0, integrity: false, dims: {}, rows: new Set() };
      const status = agentStatus({
        scorePct: a.score_pct,
        openCount: o.count,
        hasIntegrity: Boolean(a.has_integrity_flag) || o.integrity,
        passMark,
      });
      const issues = {};
      for (const [d, set] of Object.entries(o.dims)) issues[d] = set.size;
      const area = a.home_area !== null && a.home_area !== undefined ? areas[a.home_area] : null;
      return {
        id: a.agent_id,
        name: a.agent_name || "",
        score: Number(a.score_pct || 0),
        responses: Number(a.total_rows || 0),
        passed: Math.max(0, Number(a.total_rows || 0) - o.rows.size),
        status,
        issues,
        area,
      };
    });
    return { perArea, agentList, unplaced };
  }, [flaggedRows, agents, areas, rowAreas, passMark]);

  const countriesInData = useMemo(
    () => Object.keys(COUNTRIES).filter((cc) => areas.some((a) => a.c === cc)),
    [areas]
  );

  // Jump straight into the only country when there is just one
  useEffect(() => {
    if (countriesInData.length === 1 && S.country === "ALL") {
      setS({ country: countriesInData[0], state: null, lga: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countriesInData.length]);

  const inScope = useCallback(
    (area) =>
      area &&
      (S.country === "ALL" || area.c === S.country) &&
      (!S.state || area.s === S.state) &&
      (!S.lga || area.l === S.lga),
    [S]
  );

  // What the bars and map break down by
  const level = useMemo(() => {
    if (S.lga) return null;
    if (S.state) {
      const w = levelWords(S.country, 2);
      return { key: "l", ...w };
    }
    if (S.country !== "ALL") {
      const w = levelWords(S.country, 1);
      return { key: "s", ...w };
    }
    return { key: "c", one: "Country", many: "Countries" };
  }, [S]);

  const summarise = useCallback(
    (areaFilter) => {
      const sm = emptySummary();
      areas.forEach((a, idx) => {
        if (!areaFilter(a)) return;
        const pa = facts.perArea[idx];
        sm.responses += pa.responses;
        sm.passed += pa.passed;
        for (const [d, n] of Object.entries(pa.issues)) sm.issues[d] = (sm.issues[d] || 0) + n;
      });
      const list = facts.agentList.filter((ag) => ag.area && areaFilter(ag.area));
      for (const ag of list) {
        sm.n += 1;
        sm[ag.status] += 1;
        sm.scoreSum += ag.score;
      }
      return { sm: finish(sm), list };
    },
    [areas, facts]
  );

  const metric = useCallback(
    (sm) => (basis === "agents" ? sm.passAgents : sm.passResponses),
    [basis]
  );
  const isFew = useCallback((sm) => basis === "agents" && sm.n < FEW, [basis]);

  const groups = useMemo(() => {
    if (!level) return [];
    const keys = new Map();
    for (const a of areas) {
      if (!inScope(a)) continue;
      const k = a[level.key];
      if (!k) continue;
      if (!keys.has(k)) keys.set(k, { key: k, cc: a.c, state: a.s });
    }
    return Array.from(keys.values()).map((g) => {
      const { sm, list } = summarise((a) => inScope(a) && a[level.key] === g.key);
      return {
        ...g,
        name: level.key === "c" ? COUNTRIES[g.key]?.name || g.key : g.key,
        sm,
        list,
      };
    });
  }, [level, areas, inScope, summarise]);

  const scopeSummary = useMemo(() => summarise(inScope), [summarise, inScope]);
  const ranked = groups.filter((g) => !isFew(g.sm)).sort((a, b) => metric(b.sm) - metric(a.sm));
  const few = groups.filter((g) => isFew(g.sm)).sort((a, b) => metric(b.sm) - metric(a.sm));
  const unknownInScope = useMemo(() => {
    if (!level || level.key === "c") return 0;
    let n = 0;
    areas.forEach((a, idx) => {
      if (inScope(a) && !a[level.key]) n += facts.perArea[idx].responses;
    });
    return n;
  }, [areas, inScope, level, facts]);

  function drill(g) {
    if (S.country === "ALL") setS({ country: g.key, state: null, lga: null });
    else if (!S.state) setS({ ...S, state: g.key, lga: null });
    else if (!S.lga) setS({ ...S, lga: g.key });
    hide();
  }
  function back() {
    if (S.lga) setS({ ...S, lga: null });
    else if (S.state) setS({ ...S, state: null });
    else setS({ country: "ALL", state: null, lga: null });
  }

  const measure = basis === "agents" ? "agents ready to pay" : "responses passed";
  const bins = basis === "agents" ? [20, 40, 60, 80] : [80, 85, 90, 95];
  const binColor = (v) => SEQ[bins.filter((b) => v >= b).length];

  const coverageText = (cc, areaFilter) => {
    const set1 = new Set();
    const set2 = new Set();
    for (const a of areas) {
      if (a.c !== cc || !areaFilter(a)) continue;
      if (a.s) set1.add(a.s);
      if (a.s && a.l) set2.add(`${a.s}|${a.l}`);
    }
    const w1 = levelWords(cc, 1);
    const w2 = levelWords(cc, 2);
    const parts = [];
    if (set1.size) parts.push(`${set1.size} ${set1.size === 1 ? lower(w1.one) : lower(w1.many)}`);
    if (set2.size) parts.push(`${set2.size} ${set2.size === 1 ? lower(w2.one) : lower(w2.many)}`);
    return parts.join(" · ");
  };

  const areaTip = (g) => (
    <>
      <b>{g.name}</b>
      {S.country === "ALL" && <span className="ins-tip-sub">{coverageText(g.key, () => true)}</span>}
      {hasAgents && (
        <span>
          Agents ready to pay: {g.sm.ready} of {g.sm.n} ({fmtPct(g.sm.passAgents)})
        </span>
      )}
      <span>
        Responses passed: {fmtInt(g.sm.passed)} of {fmtInt(g.sm.responses)} ({fmtPct(g.sm.passResponses)})
      </span>
      {hasAgents && <span>Average agent score: {fmtPct(g.sm.avg)}</span>}
      {isFew(g.sm) && <i>Few agents: read with care</i>}
    </>
  );
  const areaTipHtml = (g) =>
    `<b>${escapeHtml(g.name)}</b>` +
    (hasAgents ? `Agents ready to pay: ${g.sm.ready} of ${g.sm.n} (${fmtPct(g.sm.passAgents)})<br>` : "") +
    `Responses passed: ${fmtInt(g.sm.passed)} of ${fmtInt(g.sm.responses)} (${fmtPct(g.sm.passResponses)})` +
    (hasAgents ? `<br>Average agent score: ${fmtPct(g.sm.avg)}` : "") +
    (isFew(g.sm) ? "<br><i>Few agents: read with care</i>" : "") +
    (level ? '<br><span class="area-tip-go">Click to open ›</span>' : "");

  /* ---- Empty state ---- */
  if (areas.length === 0) {
    return (
      <section className="saas-card ins-empty">
        <h2 className="card-title">No location in this check</h2>
        <p>Match a Country, State or LGA column at Upload to see results by area.</p>
      </section>
    );
  }

  const sm = scopeSummary.sm;
  const best = ranked[0];
  const worst = ranked.length > 1 ? ranked[ranked.length - 1] : null;
  const mainProblem = (s) => {
    let top = null;
    for (const d of issueDims) if ((s.issues[d.key] || 0) > (top ? s.issues[top.key] || 0 : 0)) top = d;
    return top;
  };
  const scopeProblem = mainProblem(sm);

  /* ---- Map setup ---- */
  const mapCountries = S.country === "ALL" ? countriesInData : [S.country];
  const groupByName = new Map(groups.map((g) => [g.key, g]));
  const styleForCountry = (cc) => (name) => {
    if (level?.key === "c") {
      // Option A: covered states take their country's colour
      const g = groupByName.get(cc);
      if (!g) return null;
      const covered = areas.some((a) => a.c === cc && a.s === name);
      if (!covered) return null;
      return {
        fill: isFew(g.sm) ? FEWFILL : binColor(metric(g.sm)),
        tip: areaTipHtml({ ...g, name: `${name}, ${g.name}` }).replace('<br><span class="area-tip-go">Click to open ›</span>', "") +
          '<br><span class="area-tip-go">Click to open ' + escapeHtml(g.name) + " ›</span>",
        clickable: true,
      };
    }
    const g = groupByName.get(name);
    if (!g) return null;
    return {
      fill: isFew(g.sm) ? FEWFILL : binColor(metric(g.sm)),
      tip: areaTipHtml(g),
      clickable: true,
    };
  };

  /* ---- Issue grid rows ---- */
  const gridRows = level
    ? [...groups].sort((a, b) => metric(a.sm) - metric(b.sm)).map((g) => ({
        name: g.name,
        few: isFew(g.sm),
        responses: g.sm.responses,
        issues: g.sm.issues,
        onClick: () => drill(g),
      }))
    : scopeSummary.list
        .slice()
        .sort((a, b) => a.score - b.score)
        .map((ag) => ({
          name: `${ag.id}${ag.name && ag.name !== ag.id ? ` · ${ag.name}` : ""}`,
          few: false,
          responses: ag.responses,
          issues: ag.issues,
        }));

  const allRankedItems = useMemo(() => [...ranked, ...few], [ranked, few]);
  const showShortSummary = Boolean(level && allRankedItems.length > 0 && allRankedItems.length <= 4);
  const hasFewOnMap = Boolean(hasAgents && basis === "agents" && few.length > 0);
  const visibleIssueDims = useMemo(() => {
    const nonEmpty = issueDims.filter((d) =>
      gridRows.some((r) => r.responses > 0 && ((r.issues[d.key] || 0) / r.responses) * 100 >= 0.05)
    );
    return nonEmpty;
  }, [issueDims, gridRows]);
  const hasGridPrimaryHighlight = useMemo(
    () =>
      visibleIssueDims.length > 0 &&
      gridRows.some((r) => {
        const pcts = visibleIssueDims.map((d) =>
          r.responses ? ((r.issues[d.key] || 0) / r.responses) * 100 : 0
        );
        return Math.max(...pcts, 0) >= 4;
      }),
    [visibleIssueDims, gridRows]
  );

  const c = COUNTRIES[S.country];
  const crumbs = [{ label: "All countries", go: () => setS({ country: "ALL", state: null, lga: null }) }];
  if (S.country !== "ALL") crumbs.push({ label: c?.name || S.country, go: () => setS({ ...S, state: null, lga: null }) });
  if (S.state) crumbs.push({ label: S.state, go: () => setS({ ...S, lga: null }) });
  if (S.lga) crumbs.push({ label: S.lga });

  const lvl2 = S.country !== "ALL" ? levelWords(S.country, 2) : null;

  return (
    <div className="ins-wrap">
      {/* Filters */}
      <div className="filter-bar" role="region" aria-label="Filters">
        <span className="filter-bar-title">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
          </svg>
          Filters
        </span>
        <div className="filter-group">
          <label className="filter-label" htmlFor="ins-country">Country</label>
          <span className="filter-select">
            <select
              id="ins-country"
              value={S.country}
              onChange={(e) => setS({ country: e.target.value, state: null, lga: null })}
            >
              {countriesInData.length > 1 && <option value="ALL">All countries</option>}
              {countriesInData.map((cc) => (
                <option key={cc} value={cc}>
                  {COUNTRIES[cc].name}
                </option>
              ))}
            </select>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </span>
        </div>
        {hasAgents && (
          <div className="filter-group">
            <span className="filter-label" id="ins-basis">Count by</span>
            <div className="chips" role="radiogroup" aria-labelledby="ins-basis">
              {[
                ["agents", "Agents ready to pay"],
                ["responses", "Responses passed"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={basis === key}
                  className={`chip ${basis === key ? "chip-on" : ""}`}
                  onClick={() => setBasis(key)}
                >
                  {basis === key && (
                    <svg className="chip-check" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <button
          type="button"
          className="filter-reset"
          onClick={() => {
            setS({ country: countriesInData.length === 1 ? countriesInData[0] : "ALL", state: null, lga: null });
            setBasis(hasAgents ? "agents" : "responses");
          }}
        >
          Reset filters
        </button>
      </div>

      <nav className="crumbs" aria-label="You are here">
        {(S.state || S.lga || (S.country !== "ALL" && countriesInData.length > 1)) && (
          <button type="button" className="back-btn" onClick={back}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Back
          </button>
        )}
        <span className="crumbs-label">You are here:</span>
        {crumbs
          .filter((p, i) => !(i === 0 && countriesInData.length === 1))
          .map((p, i, arr) => (
            <span key={p.label} className="crumb-part">
              {i > 0 && <span className="sep" aria-hidden="true">›</span>}
              {i === arr.length - 1 ? (
                <span className="here" aria-current="location">{p.label}</span>
              ) : (
                <button type="button" className="crumb-link" onClick={p.go}>
                  {p.label}
                </button>
              )}
            </span>
          ))}
      </nav>

      {/* Tiles */}
      <div className="ins-tiles">
        {hasAgents && (
          <div className="tile">
            <div className="tile-label">Agents</div>
            <div className="tile-value tabular-nums">{fmtInt(sm.n)}</div>
            <div className="tile-sub">{plural(sm.responses, "response", "responses")}</div>
          </div>
        )}
        <div className="tile">
          <div className="tile-label">{basis === "agents" ? "Agents ready to pay" : "Responses passed"}</div>
          <div className="tile-value tabular-nums">{fmtPct(metric(sm))}</div>
          <div className="tile-sub">
            {basis === "agents"
              ? `${fmtInt(sm.ready)} of ${plural(sm.n, "agent", "agents")}`
              : `${fmtInt(sm.passed)} of ${plural(sm.responses, "response", "responses")}`}
          </div>
        </div>
        {hasAgents && (
          <div className="tile">
            <div className="tile-label">Average agent score</div>
            <div className="tile-value tabular-nums">{fmtPct(sm.avg)}</div>
            <div className="tile-sub">Pass mark {passMark}%</div>
          </div>
        )}
        <div className="tile">
          <div className="tile-label">{level && best ? `Best ${lower(level.one)}` : "Status"}</div>
          <div className="tile-value small">
            {level && best ? (
              <>
                <span className="status-ico ico-good" aria-hidden="true">▲</span>
                {best.name}
              </>
            ) : (
              `${fmtInt(sm.ready)} ready · ${fmtInt(sm.review)} review`
            )}
          </div>
          <div className="tile-sub">
            {level && best
              ? `${fmtPct(metric(best.sm))} ${measure}`
              : `${plural(sm.back, "agent", "agents")} sent back`}
          </div>
        </div>
        <div className="tile">
          <div className="tile-label">{level && worst ? "Needs attention" : "Main problem"}</div>
          <div className="tile-value small">
            {level && worst ? (
              <>
                <span className="status-ico ico-bad" aria-hidden="true">▼</span>
                {worst.name}
              </>
            ) : (
              scopeProblem?.label || "None"
            )}
          </div>
          <div className="tile-sub">
            {level && worst
              ? `${fmtPct(metric(worst.sm))} ${measure}${mainProblem(worst.sm) ? ` · ${mainProblem(worst.sm).label.toLowerCase()}` : ""}`
              : scopeProblem
                ? `${fmtInt(sm.issues[scopeProblem.key] || 0)} responses`
                : ""}
          </div>
        </div>
      </div>

      {!S.lga && (
        <div className="coverage">
          <span className="coverage-label">In this data:</span>
          {(S.country === "ALL" ? countriesInData : [S.country]).map((cc) => {
            const agentsHere = facts.agentList.filter((ag) => ag.area && ag.area.c === cc && inScope(ag.area)).length;
            const text = S.state
              ? (() => {
                  const n = new Set(areas.filter((a) => a.c === cc && a.s === S.state && a.l).map((a) => a.l)).size;
                  return `${n} ${n === 1 ? lower(levelWords(cc, 2).one) : lower(levelWords(cc, 2).many)}`;
                })()
              : coverageText(cc, () => true);
            return (
              <span key={cc} className="coverage-item">
                <strong>{S.state || COUNTRIES[cc].name}</strong> {text}
                {hasAgents ? ` · ${plural(agentsHere, "agent", "agents")}` : ""}
              </span>
            );
          })}
          {facts.unplaced > 0 && S.country === "ALL" && (
            <span className="coverage-item coverage-muted">
              {plural(facts.unplaced, "response", "responses")} with no location
            </span>
          )}
          {unknownInScope > 0 && (
            <span className="coverage-item coverage-muted">
              {plural(unknownInScope, "response", "responses")} with a name we couldn't match (see Clean-up guide)
            </span>
          )}
        </div>
      )}

      {/* Bars + map */}
      <div className="ins-grid">
        <section className="ins-card">
          <div className="ins-card-head">
            <div>
              <h2 className="card-title">
                {level ? `${level.many}, ranked` : `Agent scores in ${S.lga}`}
              </h2>
              <p className="card-sub">
                {level ? `% of ${measure}.` : "Lowest first."}
              </p>
            </div>
            {level && (
              <button type="button" className="btn-sm" onClick={() => setTableView((v) => !v)}>
                {tableView ? "Chart view" : "Table view"}
              </button>
            )}
          </div>

          {level && tableView ? (
            <>
              <div className="table-scroll-wrap ins-tv-wrap">
                <table className="tv">
                  <thead>
                    <tr>
                      <th scope="col">{level.one}</th>
                      {level.key === "c" && <th scope="col">Covers</th>}
                      {hasAgents && <th scope="col" className="num">Agents</th>}
                      {hasAgents && <th scope="col" className="num">Ready to pay</th>}
                      <th scope="col" className="num">Responses passed</th>
                      {hasAgents && <th scope="col" className="num">Avg score</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {allRankedItems.map((g) => (
                      <tr key={g.key}>
                        <td>
                          {g.name}
                          {isFew(g.sm) && <span className="few-tag">few agents</span>}
                        </td>
                        {level.key === "c" && <td>{coverageText(g.key, () => true)}</td>}
                        {hasAgents && <td className="num">{fmtInt(g.sm.n)}</td>}
                        {hasAgents && <td className="num">{fmtPct(g.sm.passAgents)}</td>}
                        <td className="num">{fmtPct(g.sm.passResponses)}</td>
                        {hasAgents && <td className="num">{fmtPct(g.sm.avg)}</td>}
                      </tr>
                    ))}
                  </tbody>
                  {allRankedItems.length > 1 && (
                    <tfoot>
                      <tr className="tv-total-row">
                        <td>All {fmtInt(allRankedItems.length)} {lower(level.many)}</td>
                        {level.key === "c" && <td />}
                        {hasAgents && <td className="num">{fmtInt(sm.n)}</td>}
                        {hasAgents && <td className="num">{fmtPct(sm.passAgents)}</td>}
                        <td className="num">{fmtPct(sm.passResponses)}</td>
                        {hasAgents && <td className="num">{fmtPct(sm.avg)}</td>}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
              {showShortSummary && (
                <div className="ins-mini-summary">
                  <div className="ins-mini-tile">
                    <span className="ins-mini-label">Top {lower(level.one)}</span>
                    <strong className="ins-mini-val">
                      {best ? `${best.name} (${fmtPct(metric(best.sm))})` : "--"}
                    </strong>
                  </div>
                  <div className="ins-mini-tile">
                    <span className="ins-mini-label">Needs attention</span>
                    <strong className="ins-mini-val warn">
                      {worst ? `${worst.name} (${fmtPct(metric(worst.sm))})` : "--"}
                    </strong>
                  </div>
                  <div className="ins-mini-tile">
                    <span className="ins-mini-label">Main issue</span>
                    <strong className="ins-mini-val">{scopeProblem?.label || "None"}</strong>
                  </div>
                </div>
              )}
            </>
          ) : level ? (
            <>
              <div className="bars">
                {ranked.map((g) => (
                  <BarRow key={g.key} g={g} value={metric(g.sm)} few={false} measure={measure} passMark={passMark} tip={areaTip(g)} show={show} move={move} hide={hide} onClick={() => drill(g)} />
                ))}
                {few.length > 0 && (
                  <>
                    <div className="divider-label">Fewer than {FEW} agents, not ranked</div>
                    {few.map((g) => (
                      <BarRow key={g.key} g={g} value={metric(g.sm)} few measure={measure} passMark={passMark} tip={areaTip(g)} show={show} move={move} hide={hide} onClick={() => drill(g)} />
                    ))}
                  </>
                )}
                {groups.length === 0 && <p className="card-sub">No {lower(level.many)} matched in this data.</p>}
              </div>
              <BarAxis />
              <p className="card-sub ins-note">Grey line: {passMark}% pass mark.</p>
              {showShortSummary && (
                <div className="ins-area-breakdown">
                  <div className="ins-area-breakdown-title">{level.one} summary</div>
                  <div className="ins-area-breakdown-list">
                    {allRankedItems.map((g) => {
                      const topIssue = mainProblem(g.sm);
                      const subCoverage =
                        level.key === "c"
                          ? coverageText(g.key, () => true)
                          : level.key === "s"
                            ? (() => {
                                const n = new Set(
                                  areas.filter((a) => a.c === g.cc && a.s === g.key && a.l).map((a) => a.l)
                                ).size;
                                const w = levelWords(g.cc, 2);
                                return n > 0 ? `${n} ${n === 1 ? lower(w.one) : lower(w.many)}` : "";
                              })()
                            : "";
                      return (
                        <button
                          key={g.key}
                          type="button"
                          className="ins-area-card"
                          onClick={() => drill(g)}
                        >
                          <div className="ins-area-card-main">
                            <div className="ins-area-card-name">
                              <strong>{g.name}</strong>
                              {subCoverage && <span> · {subCoverage}</span>}
                            </div>
                            <div className="ins-area-card-meta">
                              {hasAgents && `${g.sm.ready}/${g.sm.n} agents ready · `}
                              {`${fmtPct(g.sm.passResponses)} responses passed`}
                              {topIssue ? ` · Primary issue: ${topIssue.label}` : ""}
                            </div>
                          </div>
                          {hasAgents && (
                            <span className="ins-area-card-avg tabular-nums">
                              Avg {fmtPct(g.sm.avg)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="bars">
                {scopeSummary.list
                  .slice()
                  .sort((a, b) => a.score - b.score)
                  .map((ag) => (
                    <div key={ag.id} className="bar-row bar-row-static">
                      <span className="bar-name">
                        {ag.id}
                        {ag.name && ag.name !== ag.id && <small>{ag.name}</small>}
                      </span>
                      <span className="bar-track">
                        <span className="bar-target" style={{ left: `${passMark}%` }} />
                        <span className="bar-fill" style={{ width: `${Math.max(0.5, ag.score)}%` }} />
                      </span>
                      <span className="bar-val tabular-nums">{Math.round(ag.score)}%</span>
                      <span />
                    </div>
                  ))}
                {scopeSummary.list.length === 0 && <p className="card-sub">No agents are based here.</p>}
              </div>
              <BarAxis />
              <p className="card-sub ins-note">Grey line: {passMark}% pass mark.</p>
            </>
          )}
        </section>

        <section className="ins-card">
          <div className="ins-card-head">
            <div>
              <h2 className="card-title">
                {!level
                  ? `Where ${S.lga} is`
                  : S.state
                    ? `${lvl2?.many || "LGAs"} in ${S.state}`
                    : S.country === "ALL"
                      ? "Countries"
                      : `${levelWords(S.country, 1).many} in ${c?.name}`}
              </h2>
              <p className="card-sub">
                {!level
                  ? ""
                  : S.country === "ALL"
                    ? `Areas in this data, coloured by their country's % of ${measure}.`
                    : `Areas in this data, coloured by % of ${measure}.`}
              </p>
            </div>
          </div>
          <div className={mapCountries.length > 1 ? "map-pair" : ""}>
            {mapCountries.map((cc) => (
              <div key={cc}>
                {mapCountries.length > 1 && <p className="map-cap">{COUNTRIES[cc].name}</p>}
                <AreaMap
                  cc={cc}
                  level={S.state ? 2 : 1}
                  state={S.state}
                  highlight={S.lga}
                  height={mapCountries.length > 1 ? 300 : 380}
                  areaStyle={styleForCountry(cc)}
                  styleKey={`${S.country}|${S.state}|${S.lga}|${basis}|${run.id}|${flaggedRows.length}`}
                  onPick={(name) => {
                    if (level?.key === "c") drill({ key: cc });
                    else {
                      const g = groupByName.get(name);
                      if (g) drill(g);
                    }
                  }}
                />
              </div>
            ))}
          </div>
          {level && (
            <div className="seq-legend" aria-label="Map key">
              <div className="seq-scale">
                {[`<${bins[0]}%`, `${bins[0]}–${bins[1]}%`, `${bins[1]}–${bins[2]}%`, `${bins[2]}–${bins[3]}%`, `${bins[3]}%+`].map((t, i) => (
                  <span key={t} className="sw">
                    <i style={{ background: SEQ[i] }} />
                    {t}
                  </span>
                ))}
              </div>
              <div className="seq-extras">
                {hasFewOnMap && (
                  <span className="nodata">
                    <i style={{ background: FEWFILL, borderColor: FEWFILL }} />
                    Few agents
                  </span>
                )}
                <span className="nodata">
                  <i />
                  No data
                </span>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Issue grid */}
      {visibleIssueDims.length > 0 && (
        <section className="ins-card ins-full">
          <div className="ins-card-head">
            <div>
              <h2 className="card-title">
                {level ? `Where the problems are by ${lower(level.one)}` : `Where the problems are by agent in ${S.lga}`}
              </h2>
              <p className="card-sub">% of responses with each field problem.</p>
            </div>
            {hasGridPrimaryHighlight && (
              <span className="ins-top-pill">
                <i aria-hidden="true" />
                {level ? `Primary issue per ${lower(level.one)}` : "Primary issue per agent"}
              </span>
            )}
          </div>
          <div className="grid-wrap">
            <table className="igrid">
              <thead>
                <tr>
                  <th scope="col">{level ? level.one : "Agent"}</th>
                  {visibleIssueDims.map((d) => (
                    <th scope="col" key={d.key}>{d.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {gridRows.map((r) => {
                  const pcts = visibleIssueDims.map((d) => (r.responses ? ((r.issues[d.key] || 0) / r.responses) * 100 : 0));
                  const topIdx = pcts.indexOf(Math.max(...pcts));
                  return (
                    <tr key={r.name} className={r.onClick ? "click" : ""}>
                      <td className="area">
                        {r.onClick ? (
                          <button type="button" className="igrid-link" onClick={r.onClick}>
                            {r.name}
                          </button>
                        ) : (
                          r.name
                        )}
                        {r.few && <span className="few-tag">few agents</span>}
                      </td>
                      {pcts.map((p, i) => {
                        const bg = ISEQ[IBINS.filter((b) => p >= b).length];
                        const dark = ISEQ.indexOf(bg) >= 3;
                        const d = visibleIssueDims[i];
                        return (
                          <td
                            key={d.key}
                            className={`cell tabular-nums ${i === topIdx && p >= 4 ? "top" : ""}`}
                            style={{ background: bg, color: dark ? "#fff" : "#3B2A0A" }}
                            onMouseEnter={(e) =>
                              show(e, (
                                <>
                                  <b>{r.name}</b>
                                  <span>
                                    {d.label}: {fmtInt(r.issues[d.key] || 0)} of {plural(r.responses, "response", "responses")} ({p.toFixed(1)}%)
                                  </span>
                                </>
                              ))
                            }
                            onMouseMove={move}
                            onMouseLeave={hide}
                          >
                            {p < 0.05 ? "--" : `${p.toFixed(1)}%`}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="seq-legend" aria-label="Grid key">
            <div className="seq-scale">
              {["<2%", "2–4%", "4–7%", "7–10%", "10%+"].map((t, i) => (
                <span key={t} className="sw">
                  <i style={{ background: ISEQ[i] }} />
                  {t}
                </span>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Status stacks */}
      {level && hasAgents && (
        <section className="ins-card ins-full">
          <div className="ins-card-head">
            <h2 className="card-title">Agent status by {lower(level.one)}</h2>
            <div className="legend">
              <span><i style={{ background: "#15803D" }} />Ready to pay</span>
              <span><i style={{ background: "#D97706" }} />Needs review</span>
              <span><i style={{ background: "#B91C1C" }} />Send back to field</span>
            </div>
          </div>
          {[...groups]
            .filter((g) => g.sm.n > 0)
            .sort((a, b) => b.sm.passAgents - a.sm.passAgents)
            .map((g) => (
              <div key={g.key} className="stack-row">
                <span className="bar-name">
                  {g.name}
                  {isFew(g.sm) && <span className="few-tag">few agents</span>}
                </span>
                <span className="stack">
                  {[
                    ["g", "ready"],
                    ["a", "review"],
                    ["r", "back"],
                  ]
                    .filter(([, k]) => g.sm[k] > 0)
                    .map(([cls, k]) => (
                      <span
                        key={k}
                        className={`seg ${cls}`}
                        style={{ flex: g.sm[k] }}
                        onMouseEnter={(e) =>
                          show(e, (
                            <>
                              <b>{g.name}</b>
                              <span>
                                {STATUS_LABELS[k]}: {g.sm[k]} of {plural(g.sm.n, "agent", "agents")} ({fmtPct((g.sm[k] / g.sm.n) * 100)})
                              </span>
                            </>
                          ))
                        }
                        onMouseMove={move}
                        onMouseLeave={hide}
                      >
                        <span className="seg-label">{g.sm[k]}</span>
                      </span>
                    ))}
                </span>
                <span className="stack-n tabular-nums">{plural(g.sm.n, "agent", "agents")}</span>
              </div>
            ))}
        </section>
      )}

      {/* Agents at the lowest level */}
      {!level && hasAgents && (
        <section className="ins-card ins-full">
          <div className="ins-card-head">
            <h2 className="card-title">Agents in {S.lga}</h2>
          </div>
          <div className="table-scroll-wrap ins-tv-wrap">
            <table className="audit-table roster-table">
              <thead>
                <tr>
                  <th scope="col">Agent</th>
                  <th scope="col" className="num-col">Rows passed</th>
                  <th scope="col" className="num-col">Score</th>
                  <th scope="col">Main problem</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="actions-col"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {scopeSummary.list
                  .slice()
                  .sort((a, b) => a.score - b.score)
                  .map((ag) => {
                    const top = mainProblem({ issues: ag.issues });
                    return (
                      <tr key={ag.id}>
                        <td>
                          <span className="agent-id">{ag.id}</span>
                          {ag.name && ag.name !== ag.id && <span className="agent-sub">{ag.name}</span>}
                        </td>
                        <td className="num-col tabular-nums">
                          {fmtInt(ag.passed)} / {fmtInt(ag.responses)}
                        </td>
                        <td className="num-col tabular-nums">
                          <strong>{fmtPct(ag.score)}</strong>
                        </td>
                        <td>{top ? top.label : "--"}</td>
                        <td>
                          <span className={`status-pill status-pill-${PILL[ag.status]}`}>
                            <span className="status-dot" aria-hidden="true" />
                            {STATUS_LABELS[ag.status]}
                          </span>
                        </td>
                        <td className="actions-col">
                          <Link
                            href={`/clearance?runId=${run.id}&agentId=${encodeURIComponent(ag.id)}`}
                            className="neutral-btn row-actions-btn"
                          >
                            Review →
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <TipLayer ref={tipRef} />
    </div>
  );
}

function BarRow({ g, value, few, measure, passMark, tip, show, move, hide, onClick }) {
  return (
    <button
      type="button"
      className="bar-row"
      aria-label={`${g.name}: ${fmtPct(value)} ${measure}. Open ${g.name}.`}
      onMouseEnter={(e) => show(e, tip)}
      onMouseMove={move}
      onMouseLeave={hide}
      onFocus={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        show({ clientX: r.left + 160, clientY: r.bottom }, tip);
      }}
      onBlur={hide}
      onClick={onClick}
    >
      <span className="bar-name">
        {g.name}
        {few && <span className="few-tag">few agents</span>}
      </span>
      <span className="bar-track">
        <span className="bar-target" style={{ left: `${passMark}%` }} />
        <span className={`bar-fill ${few ? "few" : ""}`} style={{ width: `${Math.max(0.5, value)}%` }} />
      </span>
      <span className="bar-val tabular-nums">{Math.round(value)}%</span>
      <svg className="bar-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </button>
  );
}

function BarAxis() {
  return (
    <div className="bar-axis" aria-hidden="true">
      <span />
      <span className="bar-axis-scale">
        {[0, 25, 50, 75, 100].map((t) => (
          <span key={t} style={{ left: `${t}%` }}>
            {t}%
          </span>
        ))}
      </span>
      <span />
      <span />
    </div>
  );
}
