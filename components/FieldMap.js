"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { COUNTRIES } from "../lib/geo/countries";
import { resolveFieldPoints } from "../lib/geo/resolve-points";

export const FLAG_LABELS = {
  TOO_FAST: "Too fast",
  OVERLAP: "Overlapping",
  ODD_HOURS: "Odd hours",
  TIME_ORDER: "End before start",
  SAME_SPOT: "Same spot",
  SAME_COORDS: "Copied GPS",
};

const LOCATION_CODES = new Set(["SAME_SPOT", "SAME_COORDS"]);

const COLORS = {
  ok: "#206542",
  timing: "#D97706",
  location: "#B91C1C",
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

function fmtSeconds(secs) {
  if (secs === null || secs === undefined) return "";
  const s = Math.max(0, Math.round(secs));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m}m ${r}s` : `${m} min`;
}

function pointKind(p) {
  if (!p.f || p.f.length === 0) return "ok";
  return p.f.some((c) => LOCATION_CODES.has(c)) ? "location" : "timing";
}

/**
 * Where responses were collected across Africa. Includes Country, State/Region,
 * and Agent slicers (auto-detecting Country and State from GPS coordinates even
 * when those columns are absent), plus Heat map / Points view toggle.
 */
export default function FieldMap({
  points = [],
  agents = [],
  resolvedData = null,
  countryFilter: controlledCountry,
  onCountryChange,
  stateFilter: controlledState,
  onStateChange,
  agentFilter: controlledAgent,
  onAgentChange,
  mode: controlledMode,
  onModeChange,
  onlyWarnings: controlledWarnings,
  onOnlyWarningsChange,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const leafletRef = useRef(null);
  const layerRef = useRef(null);
  const boundaryLayerRef = useRef(null);
  const lastBoundsKey = useRef("");

  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [localGeoData, setLocalGeoData] = useState({ points, loadedGeos: {} });

  const [internalMode, setInternalMode] = useState("heat");
  const [internalCountry, setInternalCountry] = useState("all");
  const [internalState, setInternalState] = useState("all");
  const [internalAgent, setInternalAgent] = useState("all");
  const [internalWarnings, setInternalWarnings] = useState(false);

  const mode = controlledMode !== undefined ? controlledMode : internalMode;
  const setMode = onModeChange || setInternalMode;

  const countryFilter = controlledCountry !== undefined ? controlledCountry : internalCountry;
  const setCountryFilter = (val) => {
    if (onCountryChange) onCountryChange(val);
    else {
      setInternalCountry(val);
      setInternalState("all");
      setInternalAgent("all");
    }
  };

  const stateFilter = controlledState !== undefined ? controlledState : internalState;
  const setStateFilter = (val) => {
    if (onStateChange) onStateChange(val);
    else {
      setInternalState(val);
      setInternalAgent("all");
    }
  };

  const agentFilter = controlledAgent !== undefined ? controlledAgent : internalAgent;
  const setAgentFilter = onAgentChange || setInternalAgent;

  const onlyWarnings = controlledWarnings !== undefined ? controlledWarnings : internalWarnings;
  const setOnlyWarnings = onOnlyWarningsChange || setInternalWarnings;

  useEffect(() => {
    if (resolvedData) return;
    let cancelled = false;
    setLocalGeoData({ points, loadedGeos: {} });
    resolveFieldPoints(points).then((res) => {
      if (!cancelled) setLocalGeoData(res);
    });
    return () => {
      cancelled = true;
    };
  }, [points, resolvedData]);

  const effectivePoints = resolvedData?.points || localGeoData.points || points;
  const loadedGeos = resolvedData?.loadedGeos || localGeoData.loadedGeos || {};

  const agentNames = useMemo(
    () => new Map(agents.map((a) => [a.agent_id, a.agent_name || a.agent_id])),
    [agents]
  );

  // Country slicer options built from resolved points
  const countryOptions = useMemo(() => {
    const counts = new Map();
    for (const p of effectivePoints) {
      if (!p.c) continue;
      const cur = counts.get(p.c) || { code: p.c, name: p.cn || COUNTRIES[p.c]?.name || p.c, count: 0 };
      cur.count += 1;
      counts.set(p.c, cur);
    }
    return Array.from(counts.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [effectivePoints]);

  // State/Region slicer options filtered by selected country (or across all countries)
  const stateOptions = useMemo(() => {
    const counts = new Map();
    for (const p of effectivePoints) {
      if (countryFilter !== "all" && p.c !== countryFilter) continue;
      if (!p.s) continue;
      const key = countryFilter === "all" ? `${p.c || ""}|${p.s}` : p.s;
      const cur = counts.get(key) || {
        value: p.s,
        cc: p.c || "",
        label: countryFilter === "all" && countryOptions.length > 1 && p.cn ? `${p.s} (${p.cn})` : p.s,
        count: 0,
      };
      cur.count += 1;
      counts.set(key, cur);
    }
    return Array.from(counts.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [effectivePoints, countryFilter, countryOptions.length]);

  const stateLevelLabel = useMemo(() => {
    if (countryFilter !== "all" && COUNTRIES[countryFilter]?.level1Plural) {
      return `All ${COUNTRIES[countryFilter].level1Plural.toLowerCase()}`;
    }
    return "All states / regions";
  }, [countryFilter]);

  // Points matching Country + State slicers (used to scope the Agent dropdown)
  const locationPoints = useMemo(
    () =>
      effectivePoints.filter(
        (p) =>
          (countryFilter === "all" || p.c === countryFilter) &&
          (stateFilter === "all" || p.s === stateFilter)
      ),
    [effectivePoints, countryFilter, stateFilter]
  );

  const agentOptions = useMemo(() => {
    const counts = new Map();
    for (const p of locationPoints) counts.set(p.a, (counts.get(p.a) || 0) + 1);
    return Array.from(counts.keys())
      .map((id) => ({
        id,
        name: agentNames.get(id) || id,
        count: counts.get(id),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [locationPoints, agentNames]);

  const visible = useMemo(
    () =>
      locationPoints.filter(
        (p) =>
          (agentFilter === "all" || p.a === agentFilter) &&
          (!onlyWarnings || (p.f && p.f.length > 0))
      ),
    [locationPoints, agentFilter, onlyWarnings]
  );

  // Create the map once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const L = (await import("leaflet")).default;
        window.L = L;
        await import("leaflet.heat");
        if (cancelled || !containerRef.current || mapRef.current) return;
        const map = L.map(containerRef.current, {
          zoomControl: true,
          scrollWheelZoom: false,
          attributionControl: true,
        });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(map);
        map.setView([9.08, 8.68], 6);
        map.on("focus", () => map.scrollWheelZoom.enable());
        map.on("blur", () => map.scrollWheelZoom.disable());
        leafletRef.current = L;
        mapRef.current = map;
        setReady(true);
      } catch {
        if (!cancelled) setLoadError("The map couldn't load. Check your internet connection.");
      }
    })();
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Draw optional selected State polygon outline + data layer
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;

    if (boundaryLayerRef.current) {
      map.removeLayer(boundaryLayerRef.current);
      boundaryLayerRef.current = null;
    }

    if (stateFilter !== "all") {
      const candidateCodes =
        countryFilter !== "all"
          ? [countryFilter]
          : Array.from(new Set(locationPoints.map((p) => p.c).filter(Boolean)));
      for (const cc of candidateCodes) {
        const geo = loadedGeos[cc]?.geoJson;
        if (!geo?.features) continue;
        const matchFeature = geo.features.find((f) => f.properties?.name === stateFilter);
        if (matchFeature) {
          boundaryLayerRef.current = L.geoJSON(matchFeature, {
            style: {
              color: "#206542",
              weight: 2,
              dashArray: "5 4",
              fillColor: "#206542",
              fillOpacity: 0.04,
            },
            interactive: false,
          }).addTo(map);
          break;
        }
      }
    }

    if (layerRef.current) {
      map.removeLayer(layerRef.current);
      layerRef.current = null;
    }

    if (visible.length === 0) {
      if (boundaryLayerRef.current) {
        map.fitBounds(boundaryLayerRef.current.getBounds().pad(0.1), { maxZoom: 12 });
      }
      return;
    }

    if (mode === "heat") {
      layerRef.current = L.heatLayer(
        visible.map((p) => [p.la, p.lo, 0.6]),
        {
          radius: 22,
          blur: 18,
          maxZoom: 14,
          minOpacity: 0.35,
          gradient: { 0.2: "#8FC2A3", 0.45: "#B3C03E", 0.7: "#E0A526", 1: "#B91C1C" },
        }
      ).addTo(map);
    } else {
      const group = L.featureGroup();
      const ordered = [...visible].sort(
        (a, b) => (a.f?.length ? 1 : 0) - (b.f?.length ? 1 : 0)
      );
      for (const p of ordered) {
        const kind = pointKind(p);
        const marker = L.circleMarker([p.la, p.lo], {
          radius: kind === "ok" ? 5 : 6.5,
          color: "#ffffff",
          weight: 1.5,
          fillColor: COLORS[kind],
          fillOpacity: 0.9,
        });
        const issues = (p.f || []).map((c) => FLAG_LABELS[c] || c);
        const displayName = agentNames.get(p.a) || p.a;
        const placeLabel = [p.s, p.cn].filter(Boolean).join(", ");
        marker.bindPopup(
          `<div class="map-popup">
            <strong>${escapeHtml(displayName)}</strong>
            ${placeLabel ? `<span class="map-popup-place">${escapeHtml(placeLabel)}</span>` : ""}
            <span>Row ${escapeHtml(p.r)}${p.t ? ` · ${escapeHtml(p.t)}` : ""}${
              p.d !== null && p.d !== undefined ? ` · ${escapeHtml(fmtSeconds(p.d))}` : ""
            }</span>
            ${
              issues.length
                ? `<span class="map-popup-issues">${issues.map(escapeHtml).join(", ")}</span>`
                : `<span class="map-popup-ok">No location or timing warnings</span>`
            }
          </div>`
        );
        group.addLayer(marker);
      }
      layerRef.current = group.addTo(map);
    }

    const boundsKey = `${countryFilter}|${stateFilter}|${agentFilter}|${onlyWarnings}|${visible.length}`;
    if (boundsKey !== lastBoundsKey.current) {
      lastBoundsKey.current = boundsKey;
      const bounds = L.latLngBounds(visible.map((p) => [p.la, p.lo]));
      map.fitBounds(bounds.pad(0.15), { maxZoom: 15 });
    }
  }, [ready, visible, mode, countryFilter, stateFilter, agentFilter, onlyWarnings, agentNames, loadedGeos, locationPoints]);

  const warningCount = visible.filter((p) => p.f && p.f.length > 0).length;
  const hasActiveFilter =
    countryFilter !== "all" ||
    stateFilter !== "all" ||
    agentFilter !== "all" ||
    onlyWarnings;

  return (
    <section className="saas-card field-map-card" aria-label="Where data was collected">
      <div className="field-map-toolbar">
        <div className="slicer" role="radiogroup" aria-label="Map view">
          {[
            { key: "heat", label: "Heat map" },
            { key: "points", label: "Points" },
          ].map((m) => (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={mode === m.key}
              className={`slicer-option ${mode === m.key ? "slicer-option-active" : ""}`}
              onClick={() => setMode(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>

        {countryOptions.length > 0 && (
          <select
            aria-label="Filter by country"
            className="run-switcher-select field-map-select"
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
          >
            <option value="all">All countries ({effectivePoints.length})</option>
            {countryOptions.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.count})
              </option>
            ))}
          </select>
        )}

        {stateOptions.length > 0 && (
          <select
            aria-label="Filter by state or region"
            className="run-switcher-select field-map-select"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
          >
            <option value="all">
              {stateLevelLabel} ({stateOptions.length})
            </option>
            {stateOptions.map((s) => (
              <option key={`${s.cc}|${s.value}`} value={s.value}>
                {s.label} ({s.count})
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Show one agent on the map"
          className="run-switcher-select field-map-select"
          value={agentFilter}
          onChange={(e) => setAgentFilter(e.target.value)}
        >
          <option value="all">All agents ({agentOptions.length})</option>
          {agentOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} ({o.count})
            </option>
          ))}
        </select>

        <label className="fb-toggle">
          <input
            type="checkbox"
            checked={onlyWarnings}
            onChange={(e) => setOnlyWarnings(e.target.checked)}
          />
          Only warnings
        </label>

        {hasActiveFilter && (
          <button
            type="button"
            className="neutral-btn field-map-reset"
            onClick={() => {
              if (onCountryChange) {
                onCountryChange("all");
                onStateChange?.("all");
                onAgentChange?.("all");
                onOnlyWarningsChange?.(false);
              } else {
                setInternalCountry("all");
                setInternalState("all");
                setInternalAgent("all");
                setInternalWarnings(false);
              }
            }}
          >
            Reset
          </button>
        )}

        <span className="field-map-count tabular-nums">
          {visible.length} responses · {warningCount} with warnings
        </span>
      </div>

      <div className="field-map-frame">
        <div
          ref={containerRef}
          className="field-map"
          role="application"
          aria-label="Map of response locations"
          tabIndex={0}
        />
        {loadError && <p className="field-map-error">{loadError}</p>}
        {ready && visible.length === 0 && (
          <p className="field-map-empty">No responses match the selected filters.</p>
        )}
      </div>

      {mode === "points" && (
        <div className="field-map-legend" aria-hidden="true">
          <span>
            <i style={{ background: COLORS.ok }} /> No warnings
          </span>
          <span>
            <i style={{ background: COLORS.timing }} /> Timing warning
          </span>
          <span>
            <i style={{ background: COLORS.location }} /> Location warning
          </span>
        </div>
      )}
      {mode === "heat" && (
        <div className="field-map-legend field-map-legend-heat" aria-hidden="true">
          <span>Fewer</span>
          <i className="heat-scale" />
          <span>More interviews</span>
        </div>
      )}
    </section>
  );
}
