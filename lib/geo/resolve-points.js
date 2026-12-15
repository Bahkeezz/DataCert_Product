import {
  countryCandidatesForCoords,
  indexGeoFeatures,
  matchPointInIndexedFeatures,
} from "./polygon";
import { COUNTRIES } from "./countries";

let indexPromise = null;
const countryCache = new Map();

export async function loadAfricaIndex() {
  if (!indexPromise) {
    indexPromise = fetch("/geo/africa-index.json")
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load Africa boundary index");
        return res.json();
      })
      .catch((err) => {
        indexPromise = null;
        throw err;
      });
  }
  return indexPromise;
}

export async function loadCountryBoundaries(cc) {
  if (!cc) return null;
  const code = String(cc).toUpperCase();
  if (!countryCache.has(code)) {
    countryCache.set(
      code,
      fetch(`/geo/${code}-1.json`)
        .then((res) => {
          if (!res.ok) throw new Error(`Failed to load ${code} boundaries`);
          return res.json();
        })
        .then((geoJson) => ({
          geoJson,
          indexed: indexGeoFeatures(geoJson),
        }))
        .catch(() => {
          countryCache.delete(code);
          return null;
        })
    );
  }
  return countryCache.get(code);
}

/**
 * Enrich GPS points [{ r, a, la, lo, t, d, f, c?, s? }] with Country code (`c`),
 * Country name (`cn`), and State/Region/Province (`s`) using explicit column
 * values when present and lazy-loaded Africa GeoJSON polygons when missing.
 */
export async function resolveFieldPoints(points) {
  if (!Array.isArray(points) || points.length === 0) {
    return { points: [], loadedGeos: {} };
  }

  const needsLookup = points.some((p) => !p.c || !p.s);
  let africaIndex = [];
  if (needsLookup) {
    try {
      africaIndex = await loadAfricaIndex();
    } catch {
      africaIndex = [];
    }
  }

  const countryByCode = new Map(africaIndex.map((c) => [c.code, c]));
  const neededCodes = new Set();

  for (const p of points) {
    if (p.c && p.s) continue;
    if (p.c && countryByCode.has(p.c)) neededCodes.add(p.c);
    for (const cand of countryCandidatesForCoords(p.lo, p.la, africaIndex)) {
      neededCodes.add(cand);
    }
  }

  const loadedGeos = {};
  if (neededCodes.size > 0) {
    const entries = await Promise.all(
      Array.from(neededCodes).map(async (code) => [code, await loadCountryBoundaries(code)])
    );
    for (const [code, data] of entries) {
      if (data) loadedGeos[code] = data;
    }
  }

  // Round coordinates to 3 decimals as a quick memo key for dense clusters
  const coordMemo = new Map();

  const resolved = points.map((p) => {
    let cc = p.c ? String(p.c).toUpperCase() : "";
    let state = p.s ? String(p.s).trim() : "";

    if ((!cc || !state) && africaIndex.length > 0) {
      const memoKey = `${cc}|${Math.round(p.la * 500)},${Math.round(p.lo * 500)}`;
      let hit = coordMemo.get(memoKey);
      if (!hit) {
        const candidates = [];
        if (cc && loadedGeos[cc]) candidates.push(cc);
        for (const cand of countryCandidatesForCoords(p.lo, p.la, africaIndex)) {
          if (!candidates.includes(cand)) candidates.push(cand);
        }
        let matchedCc = "";
        let matchedState = "";
        for (const cand of candidates) {
          const entry = loadedGeos[cand];
          if (!entry) continue;
          const sName = matchPointInIndexedFeatures(p.lo, p.la, entry.indexed);
          if (sName) {
            matchedCc = cand;
            matchedState = sName;
            break;
          }
        }
        if (!matchedCc && cc) matchedCc = cc;
        else if (!matchedCc && candidates.length === 1) matchedCc = candidates[0];
        hit = { cc: matchedCc, state: matchedState };
        coordMemo.set(memoKey, hit);
      }
      if (!cc && hit.cc) cc = hit.cc;
      if (!state && hit.state) state = hit.state;
    }

    const countryName =
      (cc && (COUNTRIES[cc]?.name || countryByCode.get(cc)?.name)) || cc || "";

    return {
      ...p,
      c: cc || null,
      cn: countryName || null,
      s: state || null,
    };
  });

  return { points: resolved, loadedGeos };
}
