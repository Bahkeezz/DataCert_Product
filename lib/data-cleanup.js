import {
  COUNTRIES,
  COUNTRY_CODES,
  countryFromCoords,
  countryFromPhone,
  matchCountry,
  matchLevel1,
  matchLevel2,
  readPhone,
} from "./geo/countries.js";

/**
 * Desk fixes: problems a data person can fix at a desk (spelling, case, spaces,
 * phone format, date format, Yes/YES/y). They never count against an agent.
 * Field problems (missing, duplicates, wrong numbers, timing, location) still do.
 */

const MAX_ITEMS_PER_COLUMN = 300;
const MAX_RULES = 5000;

/* ---------------- Applying saved fixes ---------------- */

/**
 * Apply accepted find -> replace rules to the data. The original file is never changed;
 * this works on a copy every time the check is scored.
 * rules: [{ column, find, replace }]          one value -> another
 *        [{ column, transform }]              a whole-column fix:
 *          "phone_local" | "phone_intl" | "date_iso" | "spaces"
 * A value rule wins over a whole-column fix for the same value.
 */
export const COLUMN_TRANSFORMS = ["phone_local", "phone_intl", "date_iso", "spaces"];

function transformValue(kind, raw) {
  if (!raw || !raw.trim()) return raw;
  if (kind === "spaces") return trimmedSpaces(raw);
  if (kind === "date_iso") {
    const d = readDate(raw);
    return d ? d.iso : raw;
  }
  if (kind === "phone_local" || kind === "phone_intl") {
    const v = readPhone(raw, null);
    if ((v.status !== "valid" && v.status !== "untidy") || !v.country) return raw;
    if (kind === "phone_local") return v.clean;
    return `+${COUNTRIES[v.country].dialCode}${v.clean.slice(1)}`;
  }
  return raw;
}

export function applyCleanupRules(headers, rows, rules) {
  if (!Array.isArray(rules) || rules.length === 0) return { rows, changed: 0 };
  const byCol = new Map(); // idx -> { values: Map, transform }
  for (const rule of rules.slice(0, MAX_RULES)) {
    const idx = headers.indexOf(rule.column);
    if (idx === -1) continue;
    if (!byCol.has(idx)) byCol.set(idx, { values: new Map(), transform: null });
    const entry = byCol.get(idx);
    if (rule.transform && COLUMN_TRANSFORMS.includes(rule.transform)) {
      entry.transform = rule.transform;
    } else if (rule.find !== undefined && rule.replace !== undefined) {
      entry.values.set(String(rule.find), String(rule.replace));
    }
  }
  if (byCol.size === 0) return { rows, changed: 0 };
  let changed = 0;
  const out = rows.map((row) => {
    let copy = null;
    for (const [idx, entry] of byCol) {
      const cur = String(row[idx] ?? "");
      let next = cur;
      if (entry.values.has(cur)) next = entry.values.get(cur);
      else if (entry.transform) next = transformValue(entry.transform, cur);
      if (next !== cur) {
        if (!copy) copy = [...row];
        copy[idx] = next;
        changed += 1;
      }
    }
    return copy || row;
  });
  return { rows: out, changed };
}

/* ---------------- Dates ---------------- */

function pad2(n) {
  return String(n).padStart(2, "0");
}

function validYmd(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Read a date written many ways.
 * Returns { ms, iso, format, ambiguous } or null when it isn't a date.
 */
export function readDate(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return null;

  // ISO and ISO with time: 2024-03-25, 2024-03-25T10:00:00.000+01:00
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?.*)?$/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!validYmd(y, mo, d)) return null;
    const ms = Date.parse(s.length > 10 ? s : `${m[1]}-${pad2(mo)}-${pad2(d)}`);
    return {
      ms: Number.isNaN(ms) ? Date.UTC(y, mo - 1, d) : ms,
      iso: `${y}-${pad2(mo)}-${pad2(d)}`,
      format: "iso",
      ambiguous: false,
    };
  }

  // yyyy/mm/dd
  m = s.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!validYmd(y, mo, d)) return null;
    return { ms: Date.UTC(y, mo - 1, d), iso: `${y}-${pad2(mo)}-${pad2(d)}`, format: "ymd", ambiguous: false };
  }

  // dd/mm/yyyy or mm/dd/yyyy (also - and .), optional time after
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?)?$/i);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    let y = Number(m[3]);
    if (m[3].length === 2) y += 2000;
    let d = a;
    let mo = b;
    let format = "dmy";
    let ambiguous = a <= 12 && b <= 12 && a !== b;
    if (a <= 12 && b > 12) {
      d = b;
      mo = a;
      format = "mdy";
      ambiguous = false;
    }
    if (!validYmd(y, mo, d)) return null;
    return { ms: Date.UTC(y, mo - 1, d), iso: `${y}-${pad2(mo)}-${pad2(d)}`, format, ambiguous };
  }

  // 25 Mar 2024, March 25, 2024 and similar
  if (/[a-z]/i.test(s) && /\d{4}/.test(s)) {
    const ms = Date.parse(s);
    if (!Number.isNaN(ms)) {
      const dt = new Date(ms);
      return {
        ms,
        iso: `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`,
        format: "text",
        ambiguous: false,
      };
    }
  }

  // Excel serial day number (e.g. 45376)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) {
      const ms = Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000;
      const dt = new Date(ms);
      return {
        ms,
        iso: `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`,
        format: "excel",
        ambiguous: false,
      };
    }
  }
  return null;
}

/* ---------------- Building the clean-up guide ---------------- */

function makeCollector() {
  const columns = new Map(); // key -> { column, kind, label, items: Map(find -> item), rowSet }
  const rowsAffected = new Set();
  return {
    add(column, kind, label, r, find, item) {
      const key = `${kind}|${column}`;
      if (!columns.has(key)) columns.set(key, { column, kind, label, items: new Map(), rowSet: new Set() });
      const col = columns.get(key);
      col.rowSet.add(r);
      rowsAffected.add(r);
      const existing = col.items.get(find);
      if (existing) existing.rows += 1;
      else col.items.set(find, { find, rows: 1, ...item });
    },
    result(totalRows) {
      const list = Array.from(columns.values())
        .map((c) => {
          const items = Array.from(c.items.values()).sort((a, b) => b.rows - a.rows);
          return {
            column: c.column,
            kind: c.kind,
            label: c.label,
            rows: c.rowSet.size,
            values: items.length,
            truncated: items.length > MAX_ITEMS_PER_COLUMN,
            items: items.slice(0, MAX_ITEMS_PER_COLUMN),
          };
        })
        .sort((a, b) => b.values - a.values || b.rows - a.rows);
      return {
        rows_affected: rowsAffected.size,
        pct_rows: totalRows ? Number(((rowsAffected.size / totalRows) * 100).toFixed(1)) : 0,
        columns: list,
      };
    },
  };
}

function trimmedSpaces(v) {
  return v.replace(/\s+/g, " ").trim();
}

// Map common Yes/No spellings
const YES = new Set(["yes", "y", "yeah", "yep", "true", "1"]);
const NO = new Set(["no", "n", "nope", "false", "0"]);

/**
 * Look at the data once and work out:
 *  - each row's country, state/county and LGA/sub-county (official names)
 *  - desk fixes for the clean-up guide
 *  - per-row phone verdicts the engine uses for its validity check
 */
export function analyseData({
  headers,
  rows,
  countryIdx = -1,
  stateIdx = -1,
  lgaIdx = -1,
  phoneIdxs = [],
  dateIdx = -1,
  geoOf = null,
  fallbackCountries = [],
  skipIdxs = [],
}) {
  const total = rows.length;
  const collector = makeCollector();
  const fallback = (Array.isArray(fallbackCountries) ? fallbackCountries : [])
    .map((c) => String(c).toUpperCase())
    .filter((c) => COUNTRIES[c]);

  /* ---- 1. Country for each row ---- */
  const rowCountry = new Array(total).fill(null);
  const countryMethod = { column: 0, state: 0, gps: 0, phone: 0, chosen: 0, unknown: 0 };
  const stateMatchCache = new Map();
  const stateHit = (cc, raw) => {
    const key = cc + "|" + raw;
    if (!stateMatchCache.has(key)) stateMatchCache.set(key, matchLevel1(cc, raw));
    return stateMatchCache.get(key);
  };

  for (let r = 0; r < total; r++) {
    const row = rows[r];
    if (countryIdx !== -1) {
      const raw = String(row[countryIdx] ?? "").trim();
      const cc = matchCountry(raw);
      if (cc) {
        rowCountry[r] = cc;
        countryMethod.column++;
        if (raw !== COUNTRIES[cc].name) {
          collector.add(headers[countryIdx], "country", "Country names", r, raw, {
            replace: COUNTRIES[cc].name,
            confidence: "sure",
          });
        }
        continue;
      }
      if (raw) {
        collector.add(headers[countryIdx], "country", "Country names", r, raw, {
          replace: "",
          confidence: "none",
          options: COUNTRY_CODES.map((c) => COUNTRIES[c].name),
        });
      }
    }
    if (stateIdx !== -1) {
      const raw = String(row[stateIdx] ?? "").trim();
      if (raw) {
        const hits = COUNTRY_CODES.filter((cc) => {
          const h = stateHit(cc, raw);
          return h && h.confidence !== "check";
        });
        if (hits.length === 1) {
          rowCountry[r] = hits[0];
          countryMethod.state++;
          continue;
        }
      }
    }
    if (geoOf) {
      const g = geoOf(row);
      const cc = g ? countryFromCoords(g.lat, g.lon) : null;
      if (cc) {
        rowCountry[r] = cc;
        countryMethod.gps++;
        continue;
      }
    }
    let phoneCc = null;
    for (const idx of phoneIdxs) {
      phoneCc = countryFromPhone(row[idx]);
      if (phoneCc) break;
    }
    if (phoneCc) {
      rowCountry[r] = phoneCc;
      countryMethod.phone++;
      continue;
    }
    if (fallback.length === 1) {
      rowCountry[r] = fallback[0];
      countryMethod.chosen++;
      continue;
    }
    countryMethod.unknown++;
  }

  // Rows we couldn't place go with the data's only country, when there is just one
  const found = new Set(rowCountry.filter(Boolean));
  if (countryMethod.unknown > 0) {
    let only = null;
    if (found.size === 1) only = Array.from(found)[0];
    else if (found.size === 0 && fallback.length === 1) only = fallback[0];
    if (only) {
      for (let r = 0; r < total; r++) {
        if (!rowCountry[r]) rowCountry[r] = only;
      }
      countryMethod.unknown = 0;
    }
  }

  /* ---- 2. State / LGA names ---- */
  const rowState = new Array(total).fill(null);
  const rowLga = new Array(total).fill(null);
  const lgaCache = new Map();
  for (let r = 0; r < total; r++) {
    const cc = rowCountry[r];
    const row = rows[r];
    const level1Label = cc ? `${COUNTRIES[cc].level1} names` : "State names";
    const level2Label = cc ? `${COUNTRIES[cc].level2} names` : "LGA names";
    if (stateIdx !== -1) {
      const raw = String(row[stateIdx] ?? "").trim();
      if (raw && cc) {
        const hit = stateHit(cc, raw);
        if (hit) {
          if (hit.confidence !== "check") rowState[r] = hit.name;
          if (raw !== hit.name) {
            collector.add(headers[stateIdx], "place_l1", level1Label, r, raw, {
              replace: hit.name,
              confidence: hit.confidence === "check" ? "check" : "sure",
              country: cc,
            });
          }
        } else {
          collector.add(headers[stateIdx], "place_l1", level1Label, r, raw, {
            replace: "",
            confidence: "none",
            country: cc,
          });
        }
      }
    }
    if (lgaIdx !== -1) {
      const raw = String(row[lgaIdx] ?? "").trim();
      if (raw && cc) {
        const key = `${cc}|${rowState[r] || ""}|${raw}`;
        if (!lgaCache.has(key)) lgaCache.set(key, matchLevel2(cc, raw, rowState[r]));
        const hit = lgaCache.get(key);
        if (hit) {
          if (hit.confidence !== "check") {
            rowLga[r] = hit.name;
            if (!rowState[r] && hit.state) rowState[r] = hit.state;
          }
          if (raw !== hit.name) {
            collector.add(headers[lgaIdx], "place_l2", level2Label, r, raw, {
              replace: hit.name,
              confidence: hit.confidence === "check" ? "check" : "sure",
              country: cc,
              state: rowState[r] || hit.state || null,
              ...(hit.note ? { note: hit.note } : {}),
            });
          }
        } else {
          collector.add(headers[lgaIdx], "place_l2", level2Label, r, raw, {
            replace: "",
            confidence: "none",
            country: cc,
            state: rowState[r] || null,
          });
        }
      }
    }
  }

  /* ---- 3. Phones ---- */
  const phoneVerdicts = new Map(); // idx -> array of verdicts per row
  for (const idx of phoneIdxs) {
    const verdicts = new Array(total);
    for (let r = 0; r < total; r++) {
      const raw = String(rows[r][idx] ?? "");
      const v = readPhone(raw, rowCountry[r]);
      verdicts[r] = v;
      if (v.status === "untidy") {
        collector.add(headers[idx], "phone", "Phone format", r, raw, {
          replace: v.clean,
          confidence: "sure",
          country: v.country,
        });
      } else if (v.status === "foreign") {
        collector.add(headers[idx], "phone_foreign", "Phone from another country", r, raw, {
          replace: raw,
          confidence: "check",
          note: `${COUNTRIES[v.country].name} number`,
        });
      }
    }
    phoneVerdicts.set(idx, verdicts);
  }

  /* ---- 4. Dates ---- */
  const rowDates = dateIdx !== -1 ? new Array(total).fill(null) : null;
  if (dateIdx !== -1) {
    const formats = {};
    for (let r = 0; r < total; r++) {
      const d = readDate(rows[r][dateIdx]);
      rowDates[r] = d;
      if (d) formats[d.format] = (formats[d.format] || 0) + 1;
    }
    const mainFormat = Object.entries(formats).sort((a, b) => b[1] - a[1])[0]?.[0];
    const mixed = Object.keys(formats).length > 1;
    // Only suggest changes when the column mixes formats, or uses a hard-to-read one
    if (mixed || (mainFormat && !["iso", "dmy", "ymd"].includes(mainFormat))) {
      const dmyCount = formats.dmy || 0;
      const mdyCount = formats.mdy || 0;
      for (let r = 0; r < total; r++) {
        const d = rowDates[r];
        if (!d || d.format === "iso") continue;
        const raw = String(rows[r][dateIdx] ?? "").trim();
        collector.add(headers[dateIdx], "date", "Date formats", r, raw, {
          replace: d.iso,
          // day/month order is a guess when both parts are 12 or less
          confidence: d.ambiguous && mdyCount > 0 && dmyCount > 0 ? "check" : "sure",
        });
      }
    }
  }

  /* ---- 5. Extra spaces and Yes/YES/y variants in other text columns ---- */
  const handled = new Set(
    [countryIdx, stateIdx, lgaIdx, dateIdx, ...phoneIdxs, ...skipIdxs].filter((i) => i !== -1)
  );
  for (let c = 0; c < headers.length; c++) {
    if (handled.has(c)) continue;
    const groups = new Map(); // normalised -> Map(raw -> count)
    let filled = 0;
    let tooMany = false;
    for (let r = 0; r < total; r++) {
      const raw = String(rows[r][c] ?? "");
      if (!raw.trim()) continue;
      filled++;
      if (tooMany) continue;
      const key = trimmedSpaces(raw).toLowerCase();
      if (!groups.has(key)) {
        if (groups.size >= 40) {
          tooMany = true;
          continue;
        }
        groups.set(key, new Map());
      }
      const g = groups.get(key);
      g.set(raw, (g.get(raw) || 0) + 1);
    }
    const isCategory = !tooMany && filled >= 10 && groups.size <= 30;

    if (isCategory) {
      // Pick the standard spelling for each group: the most common one, but a
      // properly capitalised form (Yes, Male) wins unless another is far more common
      const looksProper = (v) => /^[A-Z]/.test(v) && !(v.length > 3 && v === v.toUpperCase());
      const standard = new Map();
      for (const [key, spellings] of groups) {
        const counts = new Map();
        for (const [raw, n] of spellings) {
          const t = trimmedSpaces(raw);
          counts.set(t, (counts.get(t) || 0) + n);
        }
        const ranked = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
        const proper = ranked.find(([v]) => looksProper(v));
        const best = proper && proper[1] * 3 >= ranked[0][1] ? proper[0] : ranked[0][0];
        standard.set(key, best);
      }
      // y / n / true / false go to Yes / No when the column uses Yes / No
      const yesKey = standard.has("yes") ? "yes" : null;
      const noKey = standard.has("no") ? "no" : null;
      const maleKey = standard.has("male") ? "male" : null;
      const femaleKey = standard.has("female") ? "female" : null;
      for (let r = 0; r < total; r++) {
        const raw = String(rows[r][c] ?? "");
        if (!raw.trim()) continue;
        const key = trimmedSpaces(raw).toLowerCase();
        let target = standard.get(key);
        if (yesKey && key !== "yes" && YES.has(key)) target = standard.get(yesKey);
        if (noKey && key !== "no" && NO.has(key)) target = standard.get(noKey);
        if (maleKey && key === "m") target = standard.get(maleKey);
        if (femaleKey && key === "f") target = standard.get(femaleKey);
        if (target !== raw) {
          collector.add(headers[c], "category", "Same answer written differently", r, raw, {
            replace: target,
            confidence: "sure",
          });
        }
      }
    } else {
      for (let r = 0; r < total; r++) {
        const raw = String(rows[r][c] ?? "");
        if (!raw.trim() || raw.includes("\n")) continue;
        const tidy = trimmedSpaces(raw);
        if (tidy !== raw) {
          collector.add(headers[c], "spaces", "Extra spaces", r, raw, {
            replace: tidy,
            confidence: "sure",
          });
        }
      }
    }
  }

  /* ---- 6. Area dictionary ---- */
  const areaIndex = new Map();
  const areas = [];
  const rowAreas = new Array(total);
  for (let r = 0; r < total; r++) {
    const c = rowCountry[r];
    if (!c) {
      rowAreas[r] = -1;
      continue;
    }
    const key = `${c}|${rowState[r] || ""}|${rowLga[r] || ""}`;
    if (!areaIndex.has(key)) {
      areaIndex.set(key, areas.length);
      areas.push({ c, s: rowState[r] || null, l: rowLga[r] || null });
    }
    rowAreas[r] = areaIndex.get(key);
  }

  const countriesFound = Array.from(new Set(rowCountry.filter(Boolean)));
  const methods = Object.entries(countryMethod)
    .filter(([k, n]) => n > 0 && k !== "unknown")
    .sort((a, b) => b[1] - a[1]);

  return {
    rowCountry,
    rowState,
    rowLga,
    rowDates,
    phoneVerdicts,
    areas,
    rowAreas,
    cleanup: collector.result(total),
    location: {
      countries: countriesFound,
      country_source: methods[0]?.[0] || null,
      rows_without_country: countryMethod.unknown,
      has_level1: stateIdx !== -1,
      has_level2: lgaIdx !== -1,
      located_rows: rowAreas.filter((a) => a !== -1).length,
    },
  };
}
