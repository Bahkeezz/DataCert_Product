"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";

const NODATA = "#F1F3F5";
const geoCache = new Map();

async function loadGeo(cc, level) {
  const key = `${cc}-${level}`;
  if (!geoCache.has(key)) {
    geoCache.set(
      key,
      fetch(`/geo/${key}.json`).then((r) => {
        if (!r.ok) throw new Error("geo");
        return r.json();
      })
    );
  }
  try {
    return await geoCache.get(key);
  } catch (e) {
    geoCache.delete(key);
    throw e;
  }
}

/**
 * Coloured map of states (level 1) or LGAs in one state (level 2).
 * Only areas in the data are coloured; everything else stays light grey.
 *   areaStyle(name) -> { fill, tip, clickable } | null
 */
export default function AreaMap({ cc, level, state = null, highlight = null, areaStyle, styleKey = "", onPick, height = 360 }) {
  const boxRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const LRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const styleRef = useRef(areaStyle);
  const pickRef = useRef(onPick);
  styleRef.current = areaStyle;
  pickRef.current = onPick;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const L = (await import("leaflet")).default;
        if (cancelled || !boxRef.current || mapRef.current) return;
        const map = L.map(boxRef.current, {
          zoomControl: true,
          attributionControl: true,
          scrollWheelZoom: false,
          zoomSnap: 0.25,
        });
        map.attributionControl.setPrefix(false);
        map.attributionControl.addAttribution("Boundaries: geoBoundaries");
        LRef.current = L;
        mapRef.current = map;
        setReady(true);
      } catch {
        if (!cancelled) setError("The map couldn't load.");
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

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      let geo;
      let effectiveLevel = level === 2 ? 2 : 1;
      let effectiveHighlight = highlight;
      try {
        geo = await loadGeo(cc, effectiveLevel);
      } catch {
        if (effectiveLevel === 2) {
          try {
            geo = await loadGeo(cc, 1);
            effectiveLevel = 1;
            effectiveHighlight = state || highlight;
          } catch {
            if (!cancelled) setError("The map couldn't load. Check your internet connection.");
            return;
          }
        } else {
          if (!cancelled) setError("The map couldn't load. Check your internet connection.");
          return;
        }
      }
      if (cancelled || !mapRef.current) return;
      const L = LRef.current;
      const map = mapRef.current;
      if (layerRef.current) {
        map.removeLayer(layerRef.current);
        layerRef.current = null;
      }
      const features =
        effectiveLevel === 2 ? geo.features.filter((f) => f.properties.state === state) : geo.features;
      const styleFor = (f) => {
        const name = f.properties.name;
        if (effectiveHighlight) {
          return {
            color: "#fff",
            weight: 1,
            fillColor: name === effectiveHighlight ? "#206542" : NODATA,
            fillOpacity: 1,
          };
        }
        const s = styleRef.current?.(name);
        return s
          ? { color: "#fff", weight: 1.2, fillColor: s.fill, fillOpacity: 1 }
          : { color: "#D5DBE1", weight: 0.7, fillColor: NODATA, fillOpacity: 1 };
      };
      const layer = L.geoJSON(
        { type: "FeatureCollection", features },
        {
          style: styleFor,
          onEachFeature: (f, l) => {
            const name = f.properties.name;
            const s = effectiveHighlight ? null : styleRef.current?.(name);
            l.bindTooltip(s?.tip || `<b>${escapeHtml(name)}</b><br>No data in this check`, {
              sticky: true,
              className: "area-tip",
              direction: "top",
              offset: [0, -8],
            });
            l.on("mouseover", () => {
              if (s) {
                l.setStyle({ weight: 2.5, color: "#0F172A" });
                l.bringToFront();
              }
            });
            l.on("mouseout", () => layer.resetStyle(l));
            if (s?.clickable) {
              l.on("click", () => pickRef.current?.(name));
            }
          },
        }
      ).addTo(map);
      layerRef.current = layer;

      const inData = features.filter((f) =>
        effectiveHighlight ? f.properties.name === effectiveHighlight : styleRef.current?.(f.properties.name)
      );
      const fitLayer =
        effectiveLevel === 2 || inData.length === 0
          ? layer
          : L.geoJSON({ type: "FeatureCollection", features: inData });
      const bounds = fitLayer.getBounds();
      if (bounds.isValid()) map.fitBounds(bounds.pad(level === 2 ? 0.04 : 0.3));
    })();
    return () => {
      cancelled = true;
    };
    // areaStyle is read through a ref; styleKey says when what it shows has changed
  }, [ready, cc, level, state, highlight, styleKey]);

  return (
    <div className="area-map-frame">
      <div
        ref={boxRef}
        className="area-map"
        style={{ height }}
        role="img"
        aria-label={`Map of ${level === 2 ? `areas in ${state}` : "areas"}`}
      />
      {error && <p className="field-map-error">{error}</p>}
    </div>
  );
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

