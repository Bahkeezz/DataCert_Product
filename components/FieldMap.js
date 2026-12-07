"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState } from "react";

export const FLAG_LABELS = {
  TOO_FAST: "Too fast",
  BACK_TO_BACK: "Back-to-back",
  OVERLAP: "Overlapping",
  ODD_HOURS: "Odd hours",
  TIME_ORDER: "End before start",
  SAME_SPOT: "Same spot",
  SAME_COORDS: "Copied GPS point",
  IMPOSSIBLE_TRAVEL: "Impossible travel",
};

const LOCATION_CODES = new Set(["SAME_SPOT", "SAME_COORDS", "IMPOSSIBLE_TRAVEL"]);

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
 * Where responses were collected. Heat map shows where most interviews happened;
 * Points shows each response, coloured by warning type.
 * points: [{ r, a, la, lo, t, d, f: [codes] }]
 */
export default function FieldMap({ points, agents = [] }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const leafletRef = useRef(null);
  const layerRef = useRef(null);
  const lastBoundsKey = useRef("");
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [mode, setMode] = useState("heat");
  const [agentFilter, setAgentFilter] = useState("all");
  const [onlyWarnings, setOnlyWarnings] = useState(false);

  const agentOptions = useMemo(() => {
    const names = new Map(agents.map((a) => [a.agent_id, a.agent_name]));
    const counts = new Map();
    for (const p of points) counts.set(p.a, (counts.get(p.a) || 0) + 1);
    return Array.from(counts.keys())
      .sort()
      .map((id) => ({ id, name: names.get(id) || "", count: counts.get(id) }));
  }, [points, agents]);

  const visible = useMemo(
    () =>
      points.filter(
        (p) =>
          (agentFilter === "all" || p.a === agentFilter) &&
          (!onlyWarnings || (p.f && p.f.length > 0))
      ),
    [points, agentFilter, onlyWarnings]
  );

  // Create the map once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const L = (await import("leaflet")).default;
        window.L = L; // the heat map plugin expects a global L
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
        map.setView([9.08, 8.68], 6); // Nigeria until data loads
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

  // Draw the current layer
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;

    if (layerRef.current) {
      map.removeLayer(layerRef.current);
      layerRef.current = null;
    }
    if (visible.length === 0) return;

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
      // Draw warnings last so they sit on top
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
        marker.bindPopup(
          `<div class="map-popup">
            <strong>${escapeHtml(p.a)}</strong>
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

    // Re-centre only when the set of points changes, not when switching view
    const boundsKey = `${agentFilter}|${onlyWarnings}|${visible.length}`;
    if (boundsKey !== lastBoundsKey.current) {
      lastBoundsKey.current = boundsKey;
      const bounds = L.latLngBounds(visible.map((p) => [p.la, p.lo]));
      map.fitBounds(bounds.pad(0.15), { maxZoom: 15 });
    }
  }, [ready, visible, mode, agentFilter, onlyWarnings]);

  const warningCount = visible.filter((p) => p.f && p.f.length > 0).length;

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

        <select
          aria-label="Show one agent on the map"
          className="run-switcher-select"
          value={agentFilter}
          onChange={(e) => setAgentFilter(e.target.value)}
        >
          <option value="all">All agents ({points.length})</option>
          {agentOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {o.id}
              {o.name && o.name !== o.id ? ` · ${o.name}` : ""} ({o.count})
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
          <p className="field-map-empty">No responses to show.</p>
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
