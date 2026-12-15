import { ADMIN_AREAS } from "./admin-areas.js";
import { AFRICA_COUNTRIES } from "./africa-countries.js";

/**
 * Countries DataCert understands. Nigeria & Kenya carry full ADM2 (LGA/Sub-county)
 * plus strict mobile prefix checks; all 54 African countries carry ADM1 boundaries.
 */
export const COUNTRIES = {
  NG: {
    code: "NG",
    name: "Nigeria",
    level1: "State",
    level1Plural: "States",
    level2: "LGA",
    level2Plural: "LGAs",
    dialCode: "234",
    // National number without the leading 0: 10 digits, e.g. 803 123 4567
    nationalLength: 10,
    mobilePattern: /^[789][01]\d{8}$/,
    bounds: { minLat: 4, maxLat: 14, minLon: 2.5, maxLon: 15 },
    aliases: ["nigeria", "ng", "nga", "naija", "federal republic of nigeria"],
  },
  KE: {
    code: "KE",
    name: "Kenya",
    level1: "County",
    level1Plural: "Counties",
    level2: "Sub-county",
    level2Plural: "Sub-counties",
    dialCode: "254",
    // National number without the leading 0: 9 digits, e.g. 712 345 678
    nationalLength: 9,
    mobilePattern: /^[17]\d{8}$/,
    bounds: { minLat: -4.8, maxLat: 5.1, minLon: 33.8, maxLon: 42 },
    aliases: ["kenya", "ke", "ken", "republic of kenya"],
  },
  ...AFRICA_COUNTRIES,
};

export const COUNTRY_CODES = Object.keys(COUNTRIES);

// Common other spellings people type. Keys and values are matched after normalising.
const LEVEL1_ALIASES = {
  NG: {
    fct: "Federal Capital Territory",
    abuja: "Federal Capital Territory",
    "fct abuja": "Federal Capital Territory",
    "abuja fct": "Federal Capital Territory",
    "federal capital territory abuja": "Federal Capital Territory",
    "abuja federal capital territory": "Federal Capital Territory",
    nassarawa: "Nasarawa",
    "akwa-ibom": "Akwa Ibom",
    akwaibom: "Akwa Ibom",
    "cross-river": "Cross River",
    crossriver: "Cross River",
  },
  KE: {
    nairobi: "Nairobi",
    "nairobi city": "Nairobi",
    "elgeyo marakwet": "Elgeyo-Marakwet",
    "tharaka nithi": "Tharaka",
    "tharaka-nithi": "Tharaka",
    "muranga": "Murang'a",
    "homabay": "Homa Bay",
    "taita-taveta": "Taita Taveta",
    "trans-nzoia": "Trans Nzoia",
  },
};

const LEVEL2_ALIASES = {
  NG: {
    otukpo: "Oturkpo",
    "amac": "Municipal Area Council",
    "abuja municipal": "Municipal Area Council",
    "abuja municipal area council": "Municipal Area Council",
    "jemaa": "Jema'a",
    "kaduna north lga": "Kaduna North",
    "ifako ijaiye": "Ifako-Ijaye",
    "ifako-ijaiye": "Ifako-Ijaye",
  },
  KE: {},
};

// Words that often sit around a place name and should not affect matching
const NOISE_WORDS = /\b(state|lga|l\.g\.a|local government area|local government|local govt|lg|county|sub[\s-]?county|district|province|region)\b/g;

// Short forms people write for compass words
const SHORT_FORMS = [
  [/\b(sth|so)\b/g, "south"],
  [/\b(nth|no)\b/g, "north"],
  [/\b(est)\b/g, "east"],
  [/\b(wst|wt)\b/g, "west"],
  [/\b(cent|ctrl|cntrl)\b/g, "central"],
  [/ e$/, " east"],
  [/ w$/, " west"],
  [/ n$/, " north"],
  [/ s$/, " south"],
  [/ c$/, " central"],
];

export function normalisePlace(value) {
  let s = String(value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’`]/g, "'")
    .replace(NOISE_WORDS, " ")
    .replace(/[^a-z0-9' -]/g, " ")
    .replace(/'/g, "")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [re, word] of SHORT_FORMS) s = s.replace(re, word);
  return s;
}

function levenshtein(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// Build lookup indexes once
const INDEX = {};
for (const cc of COUNTRY_CODES) {
  const states = ADMIN_AREAS[cc] || {};
  const l1 = new Map();
  const l2ByState = new Map();
  const l2All = new Map(); // normalised name -> [{ state, name }]
  for (const [state, lgas] of Object.entries(states)) {
    l1.set(normalisePlace(state), state);
    const m = new Map();
    for (const lga of lgas) {
      const n = normalisePlace(lga);
      m.set(n, lga);
      if (!l2All.has(n)) l2All.set(n, []);
      l2All.get(n).push({ state, name: lga });
    }
    l2ByState.set(state, m);
  }
  for (const [alias, target] of Object.entries(LEVEL1_ALIASES[cc] || {})) {
    l1.set(normalisePlace(alias), target);
  }
  INDEX[cc] = { l1, l2ByState, l2All };
}

function fuzzyPick(norm, map) {
  if (!norm) return null;
  if (map.has(norm)) return { name: map.get(norm), confidence: "exact" };
  const max = norm.length <= 5 ? 1 : 2;
  let best = null;
  let bestD = max + 1;
  let tie = false;
  for (const [key, name] of map) {
    const d = levenshtein(norm, key, max);
    if (d < bestD) {
      bestD = d;
      best = name;
      tie = false;
    } else if (d === bestD && name !== best) {
      tie = true;
    }
  }
  if (!best || bestD > max) return null;
  // One letter off on a longer name is safe; anything else asks a person to check
  const confidence = !tie && bestD === 1 && norm.length >= 5 ? "sure" : "check";
  return { name: best, confidence };
}

/** Match a country value like "Nigeria", "NG", "nigeria " */
export function matchCountry(value) {
  const n = normalisePlace(value);
  if (!n) return null;
  for (const cc of COUNTRY_CODES) {
    if (COUNTRIES[cc].aliases.includes(n)) return cc;
  }
  for (const cc of COUNTRY_CODES) {
    const name = normalisePlace(COUNTRIES[cc].name);
    if (n.length >= 5 && levenshtein(n, name, 2) <= 2) return cc;
  }
  return null;
}

/**
 * Match a first-level area (State / County).
 * Returns { name, confidence: exact|alias|sure|check } or null.
 */
export function matchLevel1(cc, value) {
  const idx = INDEX[cc];
  if (!idx) return null;
  const n = normalisePlace(value);
  if (!n) return null;
  const aliasTarget = (LEVEL1_ALIASES[cc] || {})[n];
  if (aliasTarget) return { name: aliasTarget, confidence: "alias" };
  return fuzzyPick(n, idx.l1);
}

/**
 * Match a second-level area (LGA / Sub-county), inside the state when known.
 */
export function matchLevel2(cc, value, state) {
  const idx = INDEX[cc];
  if (!idx) return null;
  const n = normalisePlace(value);
  if (!n) return null;
  const aliasTarget = (LEVEL2_ALIASES[cc] || {})[n];
  if (aliasTarget) {
    const owner = (idx.l2All.get(normalisePlace(aliasTarget)) || [])[0];
    const wrongState = Boolean(state && owner?.state && owner.state !== state);
    return {
      name: aliasTarget,
      state: owner?.state || state || null,
      confidence: wrongState ? "check" : "alias",
      note: wrongState ? `In ${owner.state}` : undefined,
    };
  }
  if (state && idx.l2ByState.has(state)) {
    const hit = fuzzyPick(n, idx.l2ByState.get(state));
    if (hit) return { ...hit, state };
  }
  // Not found in that state: try the whole country, exact only
  const all = idx.l2All.get(n);
  if (all && all.length === 1) {
    return {
      name: all[0].name,
      state: all[0].state,
      confidence: state ? "check" : "exact",
      note: state ? `In ${all[0].state}` : undefined,
    };
  }
  return null;
}

/** Which countries does a list of first-level names point to? */
export function countriesFromLevel1(values) {
  const votes = {};
  for (const v of values) {
    for (const cc of COUNTRY_CODES) {
      const hit = matchLevel1(cc, v);
      if (hit && (hit.confidence === "exact" || hit.confidence === "alias")) {
        votes[cc] = (votes[cc] || 0) + 1;
      }
    }
  }
  return votes;
}

export function countryFromCoords(lat, lon) {
  let best = null;
  let bestArea = Infinity;
  for (const cc of COUNTRY_CODES) {
    const b = COUNTRIES[cc].bounds;
    if (!b) continue;
    if (lat >= b.minLat && lat <= b.maxLat && lon >= b.minLon && lon <= b.maxLon) {
      const area = Math.max(0.0001, (b.maxLon - b.minLon) * (b.maxLat - b.minLat));
      if (area < bestArea) {
        bestArea = area;
        best = cc;
      }
    }
  }
  return best;
}

/* ---------------- Phone numbers ---------------- */

function hasRepeatedRun(digits) {
  return /(\d)\1{6,}/.test(digits);
}

/**
 * Read a phone number for one country.
 * Accepts 0803…, +234 803…, 234803…, 803… (leading 0 dropped by Excel).
 * Returns { status: "valid" | "untidy" | "invalid" | "foreign" | "empty", clean, country, reason }.
 *  - valid: already written the standard way (local format with 0)
 *  - untidy: a real number written another way; clean is the tidy version (desk fix)
 *  - invalid: wrong length, impossible prefix or repeated digits (field problem)
 *  - foreign: a valid number for another supported country (needs review)
 */
export function readPhone(raw, cc) {
  const original = String(raw ?? "").trim();
  if (!original) return { status: "empty" };
  let s = original;
  // Excel sometimes stores 8.03123e9 or 8031234567.0
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, "");
  if (/^\d(\.\d+)?e\+?\d+$/i.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) s = String(Math.round(n));
  }
  const digits = s.replace(/\D/g, "");
  if (!digits) return { status: "invalid", reason: "no digits" };

  const tryCountry = (code) => {
    const c = COUNTRIES[code];
    if (!c?.nationalLength || !c?.mobilePattern) return null;
    let nsn = null;
    if (digits.startsWith("00" + c.dialCode)) nsn = digits.slice(2 + c.dialCode.length);
    else if (digits.startsWith(c.dialCode) && digits.length === c.dialCode.length + c.nationalLength) nsn = digits.slice(c.dialCode.length);
    else if (digits.startsWith(c.dialCode + "0") && digits.length === c.dialCode.length + c.nationalLength + 1) nsn = digits.slice(c.dialCode.length + 1);
    else if (digits.startsWith("0") && digits.length === c.nationalLength + 1) nsn = digits.slice(1);
    else if (digits.length === c.nationalLength) nsn = digits.startsWith("0") ? digits.slice(1) : digits;
    if (nsn === null) return null;
    if (nsn.length !== c.nationalLength) return { ok: false, reason: "wrong number of digits" };
    if (hasRepeatedRun(nsn)) return { ok: false, reason: "repeated digits" };
    if (!c.mobilePattern.test(nsn)) return { ok: false, reason: `no ${c.name} number starts like this` };
    return { ok: true, clean: "0" + nsn };
  };

  if (cc && COUNTRIES[cc]) {
    const own = tryCountry(cc);
    if (own?.ok) {
      return own.clean === original
        ? { status: "valid", clean: own.clean, country: cc }
        : { status: "untidy", clean: own.clean, country: cc };
    }
    // Is it clearly another country's number (has that country's dial code)?
    for (const other of COUNTRY_CODES) {
      if (other === cc) continue;
      const d = COUNTRIES[other].dialCode;
      if (!d) continue;
      if (digits.startsWith(d) || digits.startsWith("00" + d)) {
        const r = tryCountry(other);
        if (r?.ok) return { status: "foreign", clean: "+" + d + r.clean.slice(1), country: other };
      }
    }
    if (own) return { status: "invalid", reason: own.reason };
    // Countries without a strict local mobile pattern still validate general phone length
    if (!COUNTRIES[cc].nationalLength || !COUNTRIES[cc].mobilePattern) {
      if (digits.length < 8 || digits.length > 15) return { status: "invalid", reason: "wrong number of digits" };
      if (hasRepeatedRun(digits)) return { status: "invalid", reason: "repeated digits" };
      return { status: "valid", clean: original, country: cc };
    }
    return { status: "invalid", reason: "wrong number of digits" };
  }

  // Country unknown: any supported country, else generic 10-15 digit check
  for (const code of COUNTRY_CODES) {
    const r = tryCountry(code);
    if (r?.ok) return r.clean === original ? { status: "valid", clean: r.clean, country: code } : { status: "untidy", clean: r.clean, country: code };
  }
  if (digits.length < 9 || digits.length > 15) return { status: "invalid", reason: "wrong number of digits" };
  if (hasRepeatedRun(digits)) return { status: "invalid", reason: "repeated digits" };
  return { status: "valid", clean: original };
}

/** Guess a country from phone numbers that carry a dial code. */
export function countryFromPhone(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  for (const cc of COUNTRY_CODES) {
    const d = COUNTRIES[cc].dialCode;
    const nLen = COUNTRIES[cc].nationalLength;
    if (!d) continue;
    if (nLen) {
      if ((digits.startsWith(d) && digits.length === d.length + nLen) || digits.startsWith("00" + d)) return cc;
    } else if (
      (digits.startsWith(d) && digits.length >= d.length + 7 && digits.length <= d.length + 11) ||
      digits.startsWith("00" + d)
    ) {
      return cc;
    }
  }
  return null;
}
