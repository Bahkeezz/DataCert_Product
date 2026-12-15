/**
 * Pure JS point-in-polygon and bounding-box utilities for Africa GeoJSON boundaries.
 * Safe in both browser (FieldMap) and Node (server-side DQA evaluation).
 */

function ringContainsPoint(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function polygonContainsPoint(lon, lat, rings) {
  if (!rings || rings.length === 0) return false;
  if (!ringContainsPoint(lon, lat, rings[0])) return false;
  // Exclude interior holes
  for (let k = 1; k < rings.length; k += 1) {
    if (ringContainsPoint(lon, lat, rings[k])) return false;
  }
  return true;
}

export function geometryContainsPoint(lon, lat, geometry) {
  if (!geometry) return false;
  if (geometry.type === "Polygon") {
    return polygonContainsPoint(lon, lat, geometry.coordinates);
  }
  if (geometry.type === "MultiPolygon") {
    for (const poly of geometry.coordinates) {
      if (polygonContainsPoint(lon, lat, poly)) return true;
    }
  }
  return false;
}

export function computeFeatureBbox(geometry) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  const walk = (ring) => {
    for (const pt of ring) {
      const lon = pt[0];
      const lat = pt[1];
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  };
  if (geometry?.type === "Polygon") geometry.coordinates.forEach(walk);
  else if (geometry?.type === "MultiPolygon") {
    geometry.coordinates.forEach((poly) => poly.forEach(walk));
  }
  return [minLon, minLat, maxLon, maxLat];
}

export function indexGeoFeatures(geoJson) {
  if (!geoJson || !Array.isArray(geoJson.features)) return [];
  return geoJson.features
    .filter((f) => f && f.geometry && f.properties?.name)
    .map((f) => ({
      name: String(f.properties.name),
      geometry: f.geometry,
      bbox: computeFeatureBbox(f.geometry),
    }));
}

export function matchPointInIndexedFeatures(lon, lat, indexedFeatures) {
  for (const item of indexedFeatures) {
    const [minLon, minLat, maxLon, maxLat] = item.bbox;
    if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) continue;
    if (geometryContainsPoint(lon, lat, item.geometry)) return item.name;
  }
  return null;
}

/**
 * Return candidate country codes whose bounding box contains (lon, lat),
 * sorted smallest bbox area first so enclaves (e.g. Lesotho, Gambia, Eswatini)
 * are checked before larger neighbours.
 */
export function countryCandidatesForCoords(lon, lat, africaIndex) {
  if (!Array.isArray(africaIndex)) return [];
  const hits = [];
  for (const c of africaIndex) {
    const [minLon, minLat, maxLon, maxLat] = c.bbox || [];
    if (
      lon >= minLon &&
      lon <= maxLon &&
      lat >= minLat &&
      lat <= maxLat
    ) {
      const area = Math.max(0.0001, (maxLon - minLon) * (maxLat - minLat));
      hits.push({ code: c.code, area });
    }
  }
  hits.sort((a, b) => a.area - b.area);
  return hits.map((h) => h.code);
}
