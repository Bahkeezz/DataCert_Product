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

async function loadBgGeo() {
  if (!geoCache.has("africa-bg")) {
    geoCache.set(
      "africa-bg",
      fetch("/geo/africa-bg.json").then((r) => {
        if (!r.ok) throw new Error("geo-bg");
        return r.json();
      })
    );
  }
  try {
    return await geoCache.get("africa-bg");
  } catch (e) {
    geoCache.delete("africa-bg");
    throw e;
  }
}

/**
 * Coloured map of countries (when `countries` array is passed), states (level 1), or LGAs in one state (level 2).
 * Only areas in the data are coloured; everything else stays light grey.
 *   areaStyle(name, cc) -> { fill, tip, clickable } | null
 */
export default function AreaMap({
  cc = null,
  countries = null,
  level,
  state = null,
  highlight = null,
  areaStyle,
  styleKey = "",
  onPick,
  height = 360,
}) {
  const boxRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const boundsRef = useRef(null);
  const LRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const styleRef = useRef(areaStyle);
  const pickRef = useRef(onPick);
  styleRef.current = areaStyle;
  pickRef.current = onPick;

  useEffect(() => {
    let cancelled = false;
    let ro = null;
    (async () => {
      try {
        const L = (await import("leaflet")).default;
        if (cancelled || !boxRef.current || mapRef.current) return;
        const map = L.map(boxRef.current, {
          zoomControl: true,
          attributionControl: true,
          scrollWheelZoom: false,
          zoomSnap: 0.1,
        });
        map.attributionControl.setPrefix(false);
        map.attributionControl.addAttribution("Boundaries: geoBoundaries");
        LRef.current = L;
        mapRef.current = map;
        if (typeof ResizeObserver !== "undefined" && boxRef.current) {
          ro = new ResizeObserver(() => {
            if (!mapRef.current) return;
            mapRef.current.invalidateSize({ animate: false });
            if (boundsRef.current?.isValid()) {
              mapRef.current.fitBounds(boundsRef.current, { animate: false });
            }
          });
          ro.observe(boxRef.current);
        }
        setReady(true);
      } catch {
        if (!cancelled) setError("The map couldn't load.");
      }
    })();
    return () => {
      cancelled = true;
      ro?.disconnect();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const activeCountries = Array.isArray(countries) && countries.length > 0 ? countries : null;
    const countriesKey = activeCountries ? activeCountries.join(",") : "";

    (async () => {
      const L = LRef.current;
      const map = mapRef.current;
      if (!L || !map) return;

      if (layerRef.current) {
        map.removeLayer(layerRef.current);
        layerRef.current = null;
      }

      if (activeCountries) {
        let loaded = [];
        let bgGeo = null;
        try {
          const [bg, ...countryGeos] = await Promise.all([
            loadBgGeo().catch(() => null),
            ...activeCountries.map((code) => loadGeo(code, 1).then((g) => ({ code, g }))),
          ]);
          bgGeo = bg;
          loaded = countryGeos;
        } catch {
          if (!cancelled) setError("The map couldn't load. Check your internet connection.");
          return;
        }
        if (cancelled || !mapRef.current) return;

        const group = L.layerGroup();
        const activeSet = new Set(activeCountries);

        if (bgGeo?.features?.length) {
          const otherFeatures = bgGeo.features.filter((f) => !activeSet.has(f.properties?.cc));
          if (otherFeatures.length) {
            L.geoJSON(
              { type: "FeatureCollection", features: otherFeatures },
              {
                interactive: false,
                style: { color: "#E4E8ED", weight: 1, fillColor: "#E4E8ED", fillOpacity: 1 },
              }
            ).addTo(group);
          }
        }

        const fitFeatures = [];
        for (const { code, g } of loaded) {
          const features = g.features || [];
          features.forEach((f) => fitFeatures.push(f));
          L.geoJSON(
            { type: "FeatureCollection", features },
            {
              style: (f) => {
                const s = styleRef.current?.(f.properties.name, code);
                return s
                  ? { color: "#fff", weight: 1, fillColor: s.fill, fillOpacity: 1 }
                  : { color: "#CBD5E1", weight: 0.7, fillColor: "#F3F5F7", fillOpacity: 1 };
              },
              onEachFeature: (f, l) => {
                const name = f.properties.name;
                const s = styleRef.current?.(name, code);
                l.bindTooltip(s?.tip || `<b>${escapeHtml(name)}</b><br>No data in this check`, {
                  sticky: true,
                  className: "area-tip",
                  direction: "top",
                  offset: [0, -8],
                });
                l.on("mouseover", () => {
                  if (s) {
                    l.setStyle({ weight: 2.2, color: "#0F172A" });
                    l.bringToFront();
                  }
                });
                l.on("mouseout", (ev) => {
                  const target = ev.target;
                  if (target && typeof target.setStyle === "function") {
                    target.setStyle(
                      s
                        ? { color: "#fff", weight: 1, fillColor: s.fill, fillOpacity: 1 }
                        : { color: "#CBD5E1", weight: 0.7, fillColor: "#F3F5F7", fillOpacity: 1 }
                    );
                  }
                });
                if (s?.clickable) {
                  l.on("click", () => pickRef.current?.(name, code));
                }
              },
            }
          ).addTo(group);
        }

        group.addTo(map);
        layerRef.current = group;

        if (fitFeatures.length > 0) {
          const bounds = L.geoJSON({ type: "FeatureCollection", features: fitFeatures }).getBounds();
          if (bounds.isValid()) {
            const padded = bounds.pad(0.08);
            boundsRef.current = padded;
            map.invalidateSize({ animate: false });
            map.fitBounds(padded, { animate: false });
          }
        }
        return;
      }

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
        const s = styleRef.current?.(name, cc);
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
            const s = effectiveHighlight ? null : styleRef.current?.(name, cc);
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
              l.on("click", () => pickRef.current?.(name, cc));
            }
          },
        }
      ).addTo(map);
      layerRef.current = layer;

      const inData = features.filter((f) =>
        effectiveHighlight ? f.properties.name === effectiveHighlight : styleRef.current?.(f.properties.name, cc)
      );
      const fitLayer =
        effectiveLevel === 2 || inData.length === 0
          ? layer
          : L.geoJSON({ type: "FeatureCollection", features: inData });
      const bounds = fitLayer.getBounds();
      if (bounds.isValid()) {
        const padded = bounds.pad(0.06);
        boundsRef.current = padded;
        map.invalidateSize({ animate: false });
        map.fitBounds(padded, { animate: false });
      }
    })();
    return () => {
      cancelled = true;
    };
    // areaStyle is read through a ref; styleKey says when what it shows has changed
  }, [ready, cc, countries, level, state, highlight, styleKey, height]);

  return (
    <div className="area-map-frame">
      <div
        ref={boxRef}
        className="area-map"
        style={height ? { height } : undefined}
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

